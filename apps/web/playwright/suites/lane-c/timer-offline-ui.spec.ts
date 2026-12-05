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

test('reconnecting shows a timer that stopped while the browser was offline', async ({
	app,
	context,
	fixture,
	mock,
	page
}) => {
	const base = MOCK_ORIGIN + '/api/timesheet/timer/';
	const logId = 'c0d0a700-b133-4000-8000-000000000004';
	const lastLog = { id: logId, taskId: fixture.ids.task };
	const writes: string[] = [];
	const reconnectReads = new WeakSet<object>();
	let reconnecting = false;
	page.on('request', (request) => {
		const url = request.url().split('?')[0];
		if (url.startsWith(base) && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method()))
			writes.push(request.method() + ' ' + url);
		if (
			reconnecting &&
			request.method() === 'GET' &&
			url === base + 'status' &&
			request.frame() === page.mainFrame()
		) {
			reconnectReads.add(request);
		}
	});

	const [initial] = await Promise.all([
		page
			.waitForResponse(
				(response) =>
					response.request().frame() === page.mainFrame() &&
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
	expect(initial).toMatchObject({ running: true, lastLog });
	const home = page.url();
	const openedAt = await page.evaluate(() => performance.timeOrigin);
	const surface = page.locator('[data-timer-surface]:visible');
	const stop = surface.getByRole('button', { name: 'Stop timer', exact: true });
	const start = surface.getByRole('button', { name: 'Start timer', exact: true });
	await expect(page.getByRole('textbox', { name: 'What are you working on?' })).toHaveValue(fixture.names.task);
	await expect(stop).toBeEnabled();

	const offline = page.getByText('You are offline', { exact: true });
	try {
		await context.setOffline(true);
		await expect(offline).toBeVisible();
		await expect(page.getByRole('button', { name: /^Started at .+\. Change the start$/ })).toBeVisible();
		await mock.scenario({ timerRunning: false });
		expect(await mock.state()).toMatchObject({ scenario: { timerRunning: false, timerLogId: logId } });
		await expect(offline).toBeVisible();
		reconnecting = true;
		const [read] = await Promise.all([
			page.waitForResponse((response) => response.ok() && reconnectReads.has(response.request())),
			context.setOffline(false)
		]);
		expect(await read.json()).toMatchObject({ running: false, lastLog });
	} finally {
		reconnecting = false;
		await context.setOffline(false);
	}
	await expect(offline).toHaveCount(0);
	await expect(page).toHaveURL(home);
	expect(await page.evaluate(() => performance.timeOrigin)).toBe(openedAt);
	await expect(start).toBeEnabled();
	await expect(stop).toHaveCount(0);
	expect(await reloadAndReadTimerStatus(page)).toMatchObject({ running: false, lastLog });
	await expect(start).toBeEnabled();
	expect(writes).toEqual([]);
});
