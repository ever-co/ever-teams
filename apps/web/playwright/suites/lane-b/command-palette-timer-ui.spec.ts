import type { Response } from '@playwright/test';
import { expect, test } from '../../fixtures';
import { MOCK_ORIGIN } from '../../test-servers';
import { reloadAndReadTimerStatus } from '../../timer-status';

const timerPath = '/api/timesheet/timer/';
const timerPost = (action: 'start' | 'stop') => (response: Response) =>
	response.request().method() === 'POST' && response.url() === MOCK_ORIGIN + timerPath + action;

test('retrying Stop timer from Command ends the same run after a refusal', async ({ app, page, fixture, mock }) => {
	const logId = '4835ab65-587d-4c43-942d-c44f45003019';
	await app('/work-diary', {
		scenario: { manager: false, timerRunning: false, timerLogId: logId, requirePlanToTrack: false, hasPlan: false }
	});
	const openOption = async (query: string, label: string) => {
		await page.getByRole('button', { name: 'Command', exact: true }).click();
		await page.getByPlaceholder('Type a command or search').fill(query);
		return page.getByRole('option').filter({ has: page.getByText(label, { exact: true }) });
	};
	const start = await openOption(fixture.names.task, 'Start timer: ' + fixture.names.task);
	const [started] = await Promise.all([page.waitForResponse(timerPost('start')), start.click()]);
	expect(started.ok()).toBe(true);
	expect(started.request().postDataJSON()).toMatchObject({ taskId: fixture.ids.task });
	const lastLog = { id: logId, taskId: fixture.ids.task };
	expect(await reloadAndReadTimerStatus(page)).toMatchObject({ running: true, lastLog });
	await mock.scenario({ fails: { [timerPath + 'stop']: 403 } });
	const stop = await openOption('Stop timer', 'Stop timer');
	const [refused] = await Promise.all([page.waitForResponse(timerPost('stop')), stop.click()]);
	expect(refused.status()).toBe(403);
	expect(await reloadAndReadTimerStatus(page)).toMatchObject({ running: true, lastLog });
	await mock.scenario({ fails: {} });
	const retry = await openOption('Stop timer', 'Stop timer');
	const [stopped] = await Promise.all([page.waitForResponse(timerPost('stop')), retry.click()]);
	expect(stopped.ok()).toBe(true);
	const scope = { source: 'TEAMS', tenantId: fixture.ids.tenantA, organizationId: fixture.ids.organizationA };
	expect(refused.request().postDataJSON()).toMatchObject(scope);
	expect(stopped.request().postDataJSON()).toMatchObject(scope);
	expect(await reloadAndReadTimerStatus(page)).toMatchObject({ running: false, lastLog });
	await expect(page.getByRole('heading', { name: 'Work diary', level: 1 })).toBeVisible();
	expect(
		(await mock.calls(timerPath))
			.filter((call) => call.method === 'POST' && [timerPath + 'start', timerPath + 'stop'].includes(call.path))
			.map((call) => call.path)
	).toEqual([timerPath + 'start', timerPath + 'stop', timerPath + 'stop']);
});

test('a member starts and stops the task timer through Command from Work diary', async ({
	app,
	fixture,
	mock,
	page
}) => {
	await app('/work-diary', {
		scenario: { manager: false, timerRunning: false, requirePlanToTrack: false, hasPlan: false }
	});
	const diary = page.getByRole('heading', { name: 'Work diary', level: 1 });
	await expect(diary).toBeVisible();
	const command = page.getByRole('button', { name: 'Command', exact: true });
	const search = page.getByPlaceholder('Type a command or search');
	const startOption = page
		.getByRole('option')
		.filter({ has: page.getByText('Start timer: ' + fixture.names.task, { exact: true }) });
	const stopOption = page.getByRole('option').filter({ has: page.getByText('Stop timer', { exact: true }) });

	await command.click();
	await search.fill(fixture.names.task);
	await expect(startOption).toBeVisible();
	const [started] = await Promise.all([page.waitForResponse(timerPost('start')), startOption.click()]);
	expect(started.ok()).toBe(true);
	expect(started.request().postDataJSON()).toMatchObject({
		tenantId: fixture.ids.tenantA,
		organizationId: fixture.ids.organizationA,
		taskId: fixture.ids.task,
		organizationTeamId: fixture.ids.teamA,
		source: 'TEAMS'
	});
	await expect(search).toBeHidden();
	await command.click();
	await search.fill('Stop timer');
	await expect(stopOption).toBeVisible();
	const [stopped] = await Promise.all([page.waitForResponse(timerPost('stop')), stopOption.click()]);
	expect(stopped.ok()).toBe(true);
	expect(stopped.request().postDataJSON()).toMatchObject({
		source: 'TEAMS',
		logType: 'TRACKED',
		tenantId: fixture.ids.tenantA,
		organizationId: fixture.ids.organizationA
	});
	await expect(search).toBeHidden();
	expect(await reloadAndReadTimerStatus(page)).toMatchObject({
		running: false,
		lastLog: { taskId: fixture.ids.task }
	});
	await expect(diary).toBeVisible();
	await command.click();
	await search.fill(fixture.names.task);
	await expect(startOption).toBeVisible();
	await search.fill('Stop timer');
	await expect(search).toHaveValue('Stop timer');
	await expect(stopOption).toHaveCount(0);
	await page.keyboard.press('Escape');
	const writes = (await mock.calls(timerPath)).filter((request) => request.method === 'POST');
	expect(writes.map((request) => request.path)).toEqual([timerPath + 'start', timerPath + 'stop']);
});

test('starting a timer in Command tracks the chosen task while another task detail stays open', async ({
	app,
	page,
	fixture,
	mock
}) => {
	const viewedId = 'b2610000-0000-4000-8000-000000000019';
	const viewedTitle = 'Prepare the draft agenda';
	const detail = '/api/tasks/' + viewedId;
	const asViewed = (task: Record<string, unknown>) => ({ ...task, id: viewedId, title: viewedTitle, number: 19 });
	await page.route(
		(url) => url.origin === MOCK_ORIGIN && [detail, '/api/tasks', '/api/tasks/team'].includes(url.pathname),
		async (route) => {
			const req = route.request();
			if (req.method() !== 'GET') return route.fallback();
			const response = await route.fetch();
			const body = await response.json();
			if (new URL(req.url()).pathname === detail) return route.fulfill({ response, json: asViewed(body) });
			const original = body.items.find((item: { id: string }) => item.id === fixture.ids.task);
			if (!original) return route.fulfill({ response });
			return route.fulfill({
				response,
				json: { ...body, items: [...body.items, asViewed(original)], total: body.total + 1 }
			});
		}
	);
	await app('/task/' + viewedId, {
		scenario: { manager: false, timerRunning: false, requirePlanToTrack: false, hasPlan: false }
	});
	const heading = page.getByRole('heading', { name: viewedTitle, level: 1, exact: true });
	await expect(heading).toBeVisible();
	await page.getByRole('button', { name: 'Command', exact: true }).click();
	const search = page.getByPlaceholder('Type a command or search');
	await search.fill(fixture.names.task);
	const start = page
		.getByRole('option')
		.filter({ has: page.getByText('Start timer: ' + fixture.names.task, { exact: true }) });
	const [saved] = await Promise.all([page.waitForResponse(timerPost('start')), start.click()]);
	expect(saved.ok()).toBe(true);
	expect(saved.request().postDataJSON()).toMatchObject({
		taskId: fixture.ids.task,
		tenantId: fixture.ids.tenantA,
		organizationId: fixture.ids.organizationA,
		organizationTeamId: fixture.ids.teamA,
		source: 'TEAMS'
	});
	await expect(search).toBeHidden();
	await expect(heading).toBeVisible();
	expect(await reloadAndReadTimerStatus(page)).toMatchObject({
		running: true,
		lastLog: { taskId: fixture.ids.task }
	});
	await expect(heading).toBeVisible();
	await expect(page).toHaveURL(new RegExp('/task/' + viewedId + '$'));
	expect((await mock.calls(timerPath)).filter((req) => req.method === 'POST').map((req) => req.path)).toEqual([
		timerPath + 'start'
	]);
});
