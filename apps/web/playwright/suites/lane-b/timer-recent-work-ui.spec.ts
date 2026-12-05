import { expect, test } from '../../fixtures';
import { MOCK_ORIGIN } from '../../test-servers';
import { reloadAndReadTimerStatus } from '../../timer-status';

const dayMs = 86_400_000;
function isRecentWindow(url: URL, employeeId: string) {
	const query = url.searchParams;
	const start = Date.parse(query.get('startDate') ?? '');
	const end = Date.parse(query.get('endDate') ?? '');
	return (
		url.origin === MOCK_ORIGIN &&
		url.pathname === '/api/timesheet/time-log' &&
		query.get('employeeIds[0]') === employeeId &&
		Math.round((end - start) / dayMs) === 14
	);
}

test('starting recent work uses the selected team task once after repeated entries', async ({
	page,
	app,
	fixture,
	mock
}) => {
	const { ids } = fixture;
	const targetId = '54426900-0000-4000-8000-000000000221';
	const targetTitle = 'Review the client brief';
	const removedId = '54426900-0000-4000-8000-000000000222';
	await page.route(
		(url) => url.origin === MOCK_ORIGIN && url.pathname === '/api/tasks/team',
		async (route) => {
			if (route.request().method() !== 'GET') return route.fallback();
			const response = await route.fetch();
			const body = (await response.json()) as { items: Array<{ id: string }>; total: number };
			const base = body.items.find((task) => task.id === ids.task);
			if (!base) throw new Error('The active team task is missing');
			const target = { ...base, id: targetId, title: targetTitle, number: 22 };
			return route.fulfill({
				response,
				json: { ...body, items: [...body.items, target], total: body.total + 1 }
			});
		}
	);
	const reads: URL[] = [];
	await page.route(
		(url) => url.origin === MOCK_ORIGIN && url.pathname === '/api/timesheet/time-log',
		async (route) => {
			const req = route.request();
			const url = new URL(req.url());
			if (req.method() !== 'GET' || !isRecentWindow(url, ids.employee)) return route.fallback();
			const to = Date.parse(url.searchParams.get('endDate')!);
			reads.push(url);
			const recent = (id: string, taskId: string, daysAgo: number) => ({
				id,
				taskId,
				employeeId: ids.employee,
				startedAt: new Date(to - daysAgo * dayMs).toISOString(),
				stoppedAt: new Date(to - daysAgo * dayMs + 600_000).toISOString(),
				duration: 600
			});
			const response = await route.fetch();
			return route.fulfill({
				response,
				json: [
					recent('last-active', ids.task, 1),
					recent('first-review', targetId, 4),
					recent('former-task', removedId, 0.5),
					recent('last-review', targetId, 2)
				]
			});
		}
	);
	await app('/', { scenario: { manager: false, timerRunning: false, requirePlanToTrack: false, hasPlan: false } });
	await page.getByPlaceholder('What are you working on?', { exact: true }).click();
	const recent = page.getByRole('region', { name: 'Recent', exact: true });
	const buttons = recent.getByRole('button');
	await expect(buttons).toHaveCount(2);
	await expect(buttons.nth(0)).toHaveAccessibleName('Start the timer on ' + fixture.names.task);
	await expect(buttons.nth(1)).toHaveAccessibleName('Start the timer on ' + targetTitle);
	expect(reads.length).toBeGreaterThan(0);
	const query = reads[0].searchParams;
	expect(query.get('organizationId')).toBe(ids.organizationA);
	expect(query.get('tenantId')).toBe(ids.tenantA);
	expect([...query.keys()].filter((key) => key.startsWith('employeeIds['))).toEqual(['employeeIds[0]']);
	expect(query.get('timeZone')).toBe(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone));
	const startPath = '/api/timesheet/timer/start';
	expect((await mock.calls(startPath)).filter((req) => req.method === 'POST')).toHaveLength(0);
	// The lane service stores the running flag but always returns the default task in lastLog.
	// Keep its real start handler and carry the accepted task into this case's later status reads.
	let acceptedTask: string | undefined;
	await page.route(
		(url) => url.origin === MOCK_ORIGIN && url.pathname === startPath,
		async (route) => {
			const req = route.request();
			if (req.method() !== 'POST') return route.fallback();
			const response = await route.fetch();
			if (response.ok()) acceptedTask = req.postDataJSON().taskId;
			return route.fulfill({ response });
		}
	);
	await page.route(
		(url) => url.origin === MOCK_ORIGIN && url.pathname === '/api/timesheet/timer/status',
		async (route) => {
			if (route.request().method() !== 'GET' || acceptedTask === undefined) return route.fallback();
			const response = await route.fetch();
			const status = await response.json();
			const task = status.lastWorkedTask;
			return route.fulfill({
				response,
				json: {
					...status,
					lastLog: { ...status.lastLog, taskId: acceptedTask },
					lastWorkedTask:
						acceptedTask === targetId ? { ...task, id: targetId, title: targetTitle, number: 22 } : task
				}
			});
		}
	);
	const started = page.waitForResponse(
		(resp) => resp.request().method() === 'POST' && resp.url() === MOCK_ORIGIN + startPath
	);
	await recent.getByRole('button', { name: 'Start the timer on ' + targetTitle, exact: true }).click();
	const write = await started;
	expect(write.ok()).toBe(true);
	expect(write.request().postDataJSON()).toMatchObject({
		taskId: targetId,
		tenantId: ids.tenantA,
		organizationId: ids.organizationA,
		organizationTeamId: ids.teamA,
		source: 'TEAMS'
	});
	await expect(recent).toBeHidden();
	expect(await reloadAndReadTimerStatus(page)).toMatchObject({ running: true, lastLog: { taskId: targetId } });
	await expect(
		page.locator('[data-timer-surface]:visible').getByRole('button', { name: 'Stop timer', exact: true })
	).toBeVisible();
	expect((await mock.calls(startPath)).filter((req) => req.path === startPath && req.method === 'POST')).toHaveLength(
		1
	);
});

test('retrying recent work restores the task without starting its timer until selected', async ({
	page,
	app,
	fixture,
	mock
}) => {
	const { ids } = fixture;
	const startPath = '/api/timesheet/timer/start';
	const match = (url: URL) => isRecentWindow(url, ids.employee);
	let available = false;
	const refusal = page.waitForResponse(
		(resp) =>
			resp.request().frame() === page.mainFrame() &&
			resp.request().method() === 'GET' &&
			match(new URL(resp.url())) &&
			resp.status() === 503
	);
	await page.route(match, async (route) => {
		const req = route.request();
		if (req.method() !== 'GET') return route.fallback();
		const response = await route.fetch();
		if (!available)
			return route.fulfill({
				response,
				status: 503,
				json: { statusCode: 503, message: 'Recent time unavailable' }
			});
		const end = Date.parse(new URL(req.url()).searchParams.get('endDate')!) - dayMs;
		return route.fulfill({
			response,
			json: [
				{
					id: '33000000-0000-4000-8000-000000000001',
					employeeId: ids.employee,
					taskId: ids.task,
					startedAt: new Date(end - 600000).toISOString(),
					stoppedAt: new Date(end).toISOString(),
					duration: 600
				}
			]
		});
	});
	await app('/', { scenario: { manager: false, timerRunning: false, requirePlanToTrack: false, hasPlan: false } });
	await page.getByPlaceholder('What are you working on?', { exact: true }).click();
	const recent = page.getByRole('region', { name: 'Recent', exact: true });
	await expect(recent.getByRole('alert')).toContainText('Your recent tasks could not be loaded.');
	expect(await (await refusal).json()).toMatchObject({ statusCode: 503, message: 'Recent time unavailable' });
	const start = recent.getByRole('button', { name: 'Start the timer on ' + fixture.names.task, exact: true });
	await expect(start).toHaveCount(0);
	available = true;
	const [req] = await Promise.all([
		page.waitForRequest(
			(req) => req.frame() === page.mainFrame() && req.method() === 'GET' && match(new URL(req.url()))
		),
		recent.getByRole('button', { name: 'Try again', exact: true }).click()
	]);
	const query = new URL(req.url()).searchParams;
	expect(query.get('organizationId')).toBe(ids.organizationA);
	expect(query.get('tenantId')).toBe(ids.tenantA);
	expect(query.getAll('employeeIds[0]')).toEqual([ids.employee]);
	const recovered = await req.response();
	expect(recovered?.status()).toBe(200);
	expect(await recovered!.json()).toEqual([
		expect.objectContaining({ taskId: ids.task, employeeId: ids.employee, duration: 600 })
	]);
	await expect(recent.getByRole('alert')).toHaveCount(0);
	await expect(start).toBeVisible();
	const starts = async () =>
		(await mock.calls(startPath)).filter((req) => req.path === startPath && req.method === 'POST');
	expect(await starts()).toHaveLength(0);
	const [started] = await Promise.all([
		page.waitForResponse(
			(resp) =>
				resp.request().frame() === page.mainFrame() &&
				resp.request().method() === 'POST' &&
				resp.url() === MOCK_ORIGIN + startPath
		),
		start.click()
	]);
	expect(started.ok()).toBe(true);
	expect(started.request().postDataJSON()).toMatchObject({
		taskId: ids.task,
		tenantId: ids.tenantA,
		organizationId: ids.organizationA,
		organizationTeamId: ids.teamA
	});
	expect(await reloadAndReadTimerStatus(page)).toMatchObject({ running: true, lastLog: { taskId: ids.task } });
	await expect(
		page.locator('[data-timer-surface]:visible').getByRole('button', { name: 'Stop timer', exact: true })
	).toBeVisible();
	expect(await starts()).toHaveLength(1);
});
