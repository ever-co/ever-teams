import { expect, test } from '../../fixtures';
import { MOCK_ORIGIN } from '../../test-servers';
import { reloadAndReadTimerStatus } from '../../timer-status';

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
	const dayMs = 86_400_000;
	const reads: URL[] = [];
	await page.route(
		(url) => url.origin === MOCK_ORIGIN && url.pathname === '/api/timesheet/time-log',
		async (route) => {
			const req = route.request();
			const url = new URL(req.url()),
				query = url.searchParams;
			const from = Date.parse(query.get('startDate') ?? ''),
				to = Date.parse(query.get('endDate') ?? '');
			if (
				req.method() !== 'GET' ||
				query.get('employeeIds[0]') !== ids.employee ||
				Math.round((to - from) / dayMs) !== 14
			)
				return route.fallback();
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
