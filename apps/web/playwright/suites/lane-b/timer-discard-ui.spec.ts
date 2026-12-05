import { reloadAndReadTimerStatus } from '../../timer-status';
import { expect, test } from '../../fixtures';
import { MOCK_ORIGIN } from '../../test-servers';

test('a running timer outlives its discard window and can still be stopped', async ({ app, fixture, mock, page }) => {
	const runId = 'c0d0a700-b133-4000-8000-000000000003';
	const scope = { tenantId: fixture.ids.tenantA, organizationId: fixture.ids.organizationA };
	const timerPath = '/api/timesheet/timer/';
	const organizationPath = '/api/organization/' + scope.organizationId;
	const startedAt = '2027-01-15T10:00:00Z';
	await page.clock.install({ time: new Date('2027-01-15T10:01:00Z') });

	await mock.scenario({
		manager: false,
		timerRunning: true,
		timerLogId: runId,
		timerStartedAt: startedAt
	});

	await page.route(
		(url) => url.origin === MOCK_ORIGIN && url.pathname === organizationPath,
		async (route) => {
			if (route.request().method() !== 'GET') return route.fallback();
			const response = await route.fetch();
			return route.fulfill({
				response,
				json: { ...(await response.json()), allowDiscardTimer: true, discardTimerWithinMinutes: 2 }
			});
		}
	);

	await app('/', { requireShell: false });

	const timer = page.locator('[data-timer-surface]:visible');
	const more = timer.getByRole('button', { name: 'More timer actions', exact: true });
	const stop = timer.getByRole('button', { name: 'Stop timer', exact: true });
	const discardAction = page.getByRole('menuitem', { name: 'Discard this run', exact: true });
	const dialog = page.getByRole('alertdialog', { name: 'Discard this run?' });

	await expect(more).toBeVisible();
	await expect(stop).toBeVisible();

	await more.click();
	await expect(discardAction).toBeVisible();
	await discardAction.click();
	await expect(dialog.getByText('Nothing is saved.', { exact: true })).toBeVisible();
	await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
	await expect(dialog).toBeHidden();

	await page.clock.fastForward(120_000);

	await expect(more).toBeHidden();

	await expect(stop).toBeVisible();
	expect((await mock.calls(timerPath)).filter((req) => req.method === 'POST')).toEqual([]);

	expect(await reloadAndReadTimerStatus(page)).toMatchObject({
		running: true,
		lastLog: { id: runId }
	});

	await expect(stop).toBeVisible();

	await expect(more).toBeHidden();

	expect((await mock.calls(timerPath)).filter((req) => req.method === 'POST')).toEqual([]);

	await Promise.all([
		page.waitForResponse(
			(response) =>
				response.ok() &&
				response.request().method() === 'POST' &&
				response.url() === MOCK_ORIGIN + timerPath + 'stop'
		),
		stop.click()
	]);

	await expect(timer.getByRole('button', { name: 'Start timer', exact: true })).toBeVisible();
	expect((await mock.calls(timerPath)).filter((req) => req.method === 'POST').map((req) => req.path)).toEqual([
		timerPath + 'stop'
	]);
});

test('cancel keeps an accidental run and confirm discards the selected run', async ({ app, fixture, mock, page }) => {
	const runId = 'c0d0a700-b133-4000-8000-000000000003';
	const scope = { tenantId: fixture.ids.tenantA, organizationId: fixture.ids.organizationA };
	const timerPath = '/api/timesheet/timer/';
	const organizationPath = '/api/organization/' + scope.organizationId;
	const discards: Record<string, unknown>[] = [];
	await mock.scenario({
		manager: false,
		timerRunning: true,
		timerLogId: runId,
		timerStartedAt: new Date(Date.now() - 120_000).toISOString()
	});
	await page.route(
		(url) => url.origin === MOCK_ORIGIN && url.pathname === organizationPath,
		async (route) => {
			if (route.request().method() !== 'GET') return route.fallback();
			const response = await route.fetch();
			return route.fulfill({ response, json: { ...(await response.json()), allowDiscardTimer: true } });
		}
	);
	await page.route(MOCK_ORIGIN + timerPath + 'discard', async (route) => {
		if (route.request().method() !== 'POST') return route.fallback();
		const body = route.request().postDataJSON() as Record<string, unknown>;
		discards.push(body);
		if (
			body.timeLogId !== runId ||
			body.tenantId !== scope.tenantId ||
			body.organizationId !== scope.organizationId
		)
			return route.fulfill({ status: 409, json: { message: 'Run changed' } });
		await mock.scenario({ timerRunning: false });
		return route.fulfill({ json: { success: true } });
	});

	await app('/');
	const timer = page.locator('[data-timer-surface]:visible');
	const more = timer.getByRole('button', { name: 'More timer actions', exact: true });
	const dialog = page.getByRole('alertdialog', { name: 'Discard this run?' });
	const openConfirmation = async () => {
		await more.click();
		await page.getByRole('menuitem', { name: 'Discard this run', exact: true }).click();
		await expect(dialog.getByText('Nothing is saved.', { exact: true })).toBeVisible();
	};
	await openConfirmation();
	await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
	await expect(dialog).toBeHidden();
	expect(await reloadAndReadTimerStatus(page)).toMatchObject({ running: true, lastLog: { id: runId } });
	await expect(timer.getByRole('button', { name: 'Stop timer', exact: true })).toBeVisible();
	expect(discards).toEqual([]);

	await openConfirmation();
	await dialog.getByRole('button', { name: 'Discard', exact: true }).click();
	await expect(dialog).toBeHidden();
	await expect(page.getByText('Run discarded', { exact: true })).toBeVisible();
	const start = timer.getByRole('button', { name: 'Start timer', exact: true });
	await expect(start).toHaveAttribute('aria-disabled', 'false');
	expect(await reloadAndReadTimerStatus(page)).toMatchObject({ running: false });
	await expect(start).toBeVisible();
	await expect(start).toBeEnabled();
	await expect(more).toHaveCount(0);
	expect(discards).toEqual([{ ...scope, timeLogId: runId }]);
	expect(
		(await mock.requests()).filter(
			(req) => req.method === 'POST' && [timerPath + 'stop', timerPath + 'start'].includes(req.path)
		)
	).toEqual([]);
});

test('stopping an unattended timer keeps time only through its last recorded heartbeat', async ({
	page,
	app,
	mock,
	fixture
}) => {
	const now = Date.now();
	const startedAt = new Date(now - 50 * 60_000).toISOString();
	const heartbeat = new Date(now - 7 * 60_000).toISOString();
	const id = 'c0d0a700-b133-4000-8000-000000000300';
	const scope = { tenantId: fixture.ids.tenantA, organizationId: fixture.ids.organizationA };
	const timerPath = '/api/timesheet/timer/';
	await mock.scenario({ manager: false, timerRunning: true, timerLogId: id, timerStartedAt: startedAt });
	let running = true;
	const stopUrl = MOCK_ORIGIN + timerPath + 'stop';
	page.on('response', (resp) => {
		if (resp.url() === stopUrl && resp.request().method() === 'POST' && resp.ok()) running = false;
	});
	// The shared employee fixture normally reports no tracked work, including when a timer is seeded.
	await page.route(
		(url) => url.origin === MOCK_ORIGIN && url.pathname === '/api/user/me',
		async (route) => {
			if (route.request().method() !== 'GET') return route.fallback();
			const response = await route.fetch();
			const user = await response.json();
			return route.fulfill({
				response,
				json: { ...user, employee: { ...user.employee, isTrackingTime: running } }
			});
		}
	);
	await page.route(
		(url) =>
			url.origin === MOCK_ORIGIN &&
			url.pathname === timerPath + 'status/worked' &&
			url.searchParams.get('employeeId') === fixture.ids.employee,
		async (route) => {
			if (route.request().method() !== 'GET') return route.fallback();
			const response = await route.fetch();
			const url = new URL(route.request().url());
			expect(Object.fromEntries(url.searchParams)).toEqual({ ...scope, employeeId: fixture.ids.employee });
			const lastLog = {
				id,
				taskId: fixture.ids.task,
				source: 'TEAMS',
				isRunning: running,
				startedAt,
				stoppedAt: heartbeat
			};
			return route.fulfill({
				response,
				headers: {
					...response.headers(),
					date: new Date(now).toUTCString(),
					'access-control-expose-headers': 'Date'
				},
				json: [{ running, lastLog }]
			});
		}
	);
	await app('/', { requireShell: false });
	const dialog = page.getByRole('alertdialog', { name: 'Your timer ran without the app', exact: true });
	await expect(dialog.getByRole('button', { name: 'Keep this time', exact: true })).toBeVisible();
	const stop = dialog.getByRole('button', { name: /^Stop at / });
	await expect(stop).toBeFocused();
	expect((await mock.calls(timerPath)).filter((req) => req.method === 'POST')).toEqual([]);
	const [response] = await Promise.all([
		page.waitForResponse((resp) => resp.url() === stopUrl && resp.request().method() === 'POST'),
		page.keyboard.press('Enter')
	]);
	expect(response.ok()).toBe(true);
	expect(response.request().postDataJSON()).toMatchObject({
		...scope,
		source: 'TEAMS',
		logType: 'TRACKED',
		timeLogId: id,
		startedAt,
		stoppedAt: heartbeat
	});
	await expect(dialog).toBeHidden();
	await expect(page.getByText('You chose not to keep the time after that.', { exact: true })).toBeVisible();
	const start = page
		.locator('[data-timer-surface]:visible')
		.getByRole('button', { name: 'Start timer', exact: true });
	await expect(start).toBeVisible();
	expect(await reloadAndReadTimerStatus(page)).toMatchObject({ running: false, lastLog: { id, startedAt } });
	await expect(start).toBeVisible();
	expect((await mock.calls(timerPath)).filter((req) => req.method === 'POST').map((req) => req.path)).toEqual([
		timerPath + 'stop'
	]);
	expect((await mock.calls('/api/timesheet/time-slot')).filter((req) => req.method === 'POST')).toEqual([]);
});
