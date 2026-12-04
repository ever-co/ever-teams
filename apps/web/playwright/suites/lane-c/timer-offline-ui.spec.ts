import { expect, test } from '../../fixtures';
import { MOCK_ORIGIN } from '../../test-servers';
import { reloadAndReadTimerStatus } from '../../timer-status';

test('a running task remains active through a network outage and stops once after reconnecting', async ({
	app,
	fixture,
	mock,
	page,
	context
}) => {
	const logId = 'c0d0a700-b133-4000-8000-000000000003';
	const base = MOCK_ORIGIN + '/api/timesheet/timer/';
	const writes: string[] = [];
	page.on('request', (request) => {
		const url = request.url();
		if (request.method() === 'POST' && (url === base + 'stop' || url === base + 'start')) writes.push(url);
	});
	const [initial] = await Promise.all([
		page
			.waitForResponse(
				(response) =>
					response.request().method() === 'GET' &&
					response.url().split('?')[0] === base + 'status' &&
					response.ok()
			)
			.then((response) => response.json()),
		app('/', {
			scenario: {
				manager: false,
				timerRunning: true,
				timerLogId: logId,
				timerStartedAt: new Date(Date.now() - 5 * 60_000).toISOString()
			}
		})
	]);
	const lastLog = { id: logId, taskId: fixture.ids.task };
	expect(initial).toMatchObject({ running: true, lastLog });
	const home = page.url();
	const task = page.getByRole('textbox', { name: 'What are you working on?' });
	const surface = page.locator('[data-timer-surface]:visible');
	const stop = surface.getByRole('button', { name: 'Stop timer', exact: true });
	await expect(task).toHaveValue(fixture.names.task);
	await expect(stop).toBeEnabled();
	const offline = page.getByText('You are offline', { exact: true });
	try {
		await context.setOffline(true);
		await expect(offline).toBeVisible();
		await expect(page.getByRole('button', { name: /^Started at .+\. Change the start$/ })).toBeVisible();
		await expect(page.getByRole('button', { name: 'Stop timer', exact: true })).toHaveCount(0);
		await expect(task).toHaveCount(0);
	} finally {
		await context.setOffline(false);
	}
	await expect(offline).toHaveCount(0);
	await expect(page).toHaveURL(home);
	await expect(task).toHaveValue(fixture.names.task);
	await expect(stop).toBeEnabled();
	expect(await mock.state()).toMatchObject({ scenario: { timerRunning: true, timerLogId: logId } });
	expect(writes).toEqual([]);
	const [stopped] = await Promise.all([
		page.waitForResponse((response) => response.request().method() === 'POST' && response.url() === base + 'stop'),
		stop.click()
	]);
	expect(stopped.ok()).toBe(true);
	expect(stopped.request().postDataJSON()).toMatchObject({
		organizationId: fixture.ids.organizationA,
		tenantId: fixture.ids.tenantA,
		source: 'TEAMS'
	});
	await expect(surface.getByRole('button', { name: 'Start timer', exact: true })).toBeEnabled();
	expect(await reloadAndReadTimerStatus(page)).toMatchObject({ running: false, lastLog });
	expect(writes).toEqual([base + 'stop']);
});
