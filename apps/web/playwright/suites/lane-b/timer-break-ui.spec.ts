import { expect, test } from '../../fixtures';
import { MOCK_ORIGIN } from '../../test-servers';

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
