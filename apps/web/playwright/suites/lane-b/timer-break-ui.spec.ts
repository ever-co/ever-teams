import { expect, test } from '../../fixtures';
import { APP_ORIGIN, MOCK_ORIGIN } from '../../test-servers';
import { reloadAndReadTimerStatus } from '../../timer-status';

test('ending a break leaves work started on another device running after a refused stop', async ({
	app,
	fixture,
	mock,
	page
}) => {
	const base = MOCK_ORIGIN + '/api/timesheet/timer/';
	const workId = 'c0d0a700-b133-4000-8000-000000000003';
	const breakId = 'c0d0a700-b133-4000-8000-000000000004';
	const startedAt = new Date(Date.now() - 3 * 60_000).toISOString();
	await mock.scenario({
		manager: false,
		allowBreaks: true,
		timerRunning: true,
		timerLogId: workId,
		timerStartedAt: startedAt
	});
	const writes: string[] = [];
	page.on('request', (request) => {
		const url = new URL(request.url());
		if (request.method() === 'POST' && [base + 'start', base + 'stop'].includes(url.origin + url.pathname))
			writes.push(url.pathname);
	});
	let showingBreak = true;
	await page.route(
		(url) => url.origin + url.pathname === base + 'status',
		async (route) => {
			if (route.request().method() !== 'GET' || !showingBreak) return route.fallback();
			const response = await route.fetch();
			const status = await response.json();
			const lastLog = { ...status.lastLog, id: breakId, isRunning: true, logType: 'BREAK' };
			return route.fulfill({ response, json: { ...status, running: false, lastLog } });
		}
	);
	await page.route(
		(url) => url.origin + url.pathname === base + 'stop',
		async (route) => {
			if (route.request().method() !== 'POST') return route.fallback();
			showingBreak = false;
			return route.fulfill({
				status: 409,
				headers: { 'Access-Control-Allow-Origin': APP_ORIGIN, 'Access-Control-Allow-Credentials': 'true' },
				json: { statusCode: 409, message: 'This stop names a time log that is not the running one.' }
			});
		}
	);
	await app('/');
	const timer = page.locator('[data-timer-surface]:visible');
	const end = timer.getByRole('button', { name: 'End break', exact: true });
	const stop = timer.getByRole('button', { name: 'Stop timer', exact: true });
	await expect(end).toBeEnabled();

	const isStatus = (url: string) => {
		const target = new URL(url);
		return target.origin + target.pathname === base + 'status';
	};
	const guardedRead = page.waitForRequest((request) => request.method() === 'GET' && isStatus(request.url()));
	let stopAnswered = false;
	const conflict = page.waitForResponse((response) => {
		if (response.request().method() !== 'POST' || response.url() !== base + 'stop') return false;
		stopAnswered = true;
		return true;
	});
	const refreshedRead = page.waitForRequest(
		(request) => stopAnswered && request.method() === 'GET' && isStatus(request.url())
	);
	await end.click();
	const before = await (await guardedRead).response();
	expect(before?.ok()).toBe(true);
	expect(await before!.json()).toMatchObject({
		running: false,
		lastLog: { id: breakId, isRunning: true, logType: 'BREAK' }
	});
	const refused = await conflict;
	expect(refused.status()).toBe(409);
	expect(refused.request().postDataJSON()).toMatchObject({
		timeLogId: breakId,
		source: 'TEAMS',
		tenantId: fixture.ids.tenantA,
		organizationId: fixture.ids.organizationA
	});

	const work = { running: true, lastLog: { id: workId, taskId: fixture.ids.task, startedAt } };
	const after = await (await refreshedRead).response();
	expect(after?.ok()).toBe(true);
	expect(await after!.json()).toMatchObject(work);
	await expect(stop).toBeEnabled();
	await expect(end).toHaveCount(0);
	await expect(page.getByText('The break could not end', { exact: true })).toHaveCount(0);
	expect(await reloadAndReadTimerStatus(page)).toMatchObject(work);
	await expect(stop).toBeEnabled();
	await expect(page.getByRole('textbox', { name: 'What are you working on?' })).toHaveValue(fixture.names.task);
	expect(writes).toEqual(['/api/timesheet/timer/stop']);
});

test('ending a break leaves work stopped after reload', async ({ app, fixture, mock, page }) => {
	const base = MOCK_ORIGIN + '/api/timesheet/timer/';
	const workId = 'c0d0a700-b133-4000-8000-000000000001';
	const breakId = 'c0d0a700-b133-4000-8000-000000000002';
	const scope = { tenantId: fixture.ids.tenantA, organizationId: fixture.ids.organizationA };
	const writes: Array<{ action: string; body: Record<string, unknown> }> = [];
	const events: string[] = [];
	let breakLog: Record<string, unknown> | undefined;
	await mock.scenario({
		manager: false,
		allowBreaks: true,
		timerRunning: true,
		timerLogId: workId,
		timerStartedAt: new Date(Date.now() - 15 * 60_000).toISOString()
	});

	// The shared mock tracks running work. Supply its missing break log from the actual writes,
	// keeping the mock's task, employee and all other status fields.
	await page.route(
		(url) => ['status', 'start', 'stop'].some((action) => url.origin + url.pathname === base + action),
		async (route) => {
			const request = route.request();
			const action = new URL(request.url()).pathname.split('/').pop()!;
			if (request.method() === 'POST') {
				const body = request.postDataJSON() as Record<string, unknown>;
				writes.push({ action, body });
				events.push(action);
				const response = await route.fetch();
				if (response.ok() && action === 'start' && body.logType === 'BREAK') {
					breakLog = { ...body, id: breakId, startedAt: new Date().toISOString(), isRunning: true };
				}
				if (response.ok() && action === 'stop' && body.timeLogId === breakId && breakLog) {
					breakLog = { ...breakLog, isRunning: false };
				}
				return route.fulfill({ response });
			}
			if (request.method() === 'GET' && action === 'status') {
				const response = await route.fetch();
				const status = await response.json();
				if (breakLog) {
					if (breakLog.isRunning) status.running = false;
					status.lastLog = { ...status.lastLog, ...breakLog };
				}
				events.push(status.running ? 'working' : status.lastLog.isRunning ? 'on break' : 'stopped');
				return route.fulfill({ response, json: status });
			}
			return route.fallback();
		}
	);

	await app('/');
	const timer = page.locator('[data-timer-surface]:visible');
	const button = (name: string) => timer.getByRole('button', { name, exact: true });
	await expect(button('Stop timer')).toBeVisible();
	await button('Take a break').click();
	await expect(button('End break')).toBeEnabled();
	await expect(button('Back to work')).toBeVisible();
	expect(writes.map(({ action }) => action)).toEqual(['stop', 'start']);
	expect(writes[0].body).toMatchObject({ ...scope, source: 'TEAMS', logType: 'TRACKED' });
	expect(writes[1].body).toEqual({
		...scope,
		taskId: fixture.ids.task,
		organizationTeamId: fixture.ids.teamA,
		source: 'TEAMS',
		logType: 'BREAK',
		tags: [],
		isBillable: false
	});
	expect(events.slice(events.indexOf('stop') + 1, events.indexOf('start'))).toContain('stopped');

	await page.reload();
	await expect(button('End break')).toBeVisible();
	await expect(button('Back to work')).toBeEnabled();
	const beforeEnd = events.length;
	await button('End break').click();
	const start = button('Start timer');
	await expect(start).toBeVisible();
	await expect(start).toBeEnabled();
	await expect(start).toHaveAttribute('aria-disabled', 'false');
	await expect(button('End break')).toHaveCount(0);
	const afterEnd = events.slice(beforeEnd);
	const endStop = afterEnd.indexOf('stop');
	expect(endStop).toBeGreaterThan(0);
	expect(afterEnd.slice(0, endStop)).toContain('on break');
	expect(afterEnd.slice(endStop + 1)).toContain('stopped');
	expect(writes[2]?.body).toMatchObject({ ...scope, source: 'TEAMS', timeLogId: breakId });
	const beforeReload = events.length;
	await page.reload();
	await expect(start).toBeVisible();
	await expect(start).toHaveAttribute('aria-disabled', 'false');
	await expect(button('Back to work')).toHaveCount(0);
	expect(events.slice(beforeReload)).toContain('stopped');
	expect(writes.map(({ action }) => action)).toEqual(['stop', 'start', 'stop']);
});
