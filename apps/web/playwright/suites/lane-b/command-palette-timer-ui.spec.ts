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
