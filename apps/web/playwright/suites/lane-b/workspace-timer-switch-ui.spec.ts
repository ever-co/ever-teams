import { expect, test } from '../../fixtures';
import { MOCK_ORIGIN } from '../../test-servers';
import { reloadAndReadTimerStatus } from '../../timer-status';

test('stopping the timer unlocks the workspace picker and cancel keeps the original workspace', async ({
	app,
	fixture,
	page
}) => {
	const id = 'cccccccc-0000-4000-8000-000000000033';
	const stopPath = '/api/timesheet/timer/stop';
	const writes: string[] = [];
	page.on('request', (request) => {
		const path = new URL(request.url()).pathname;
		if (
			request.method() === 'POST' &&
			[stopPath, '/api/timesheet/timer/start', '/api/auth/switch-workspace'].includes(path)
		)
			writes.push(path);
	});
	await app('/', {
		scenario: {
			manager: false,
			timerRunning: true,
			timerLogId: id,
			timerStartedAt: new Date(Date.now() - 120_000).toISOString()
		}
	});
	await expect(
		page.getByRole('button', { name: 'Please stop the Timer before changing the Workspace', exact: true })
	).toBeDisabled();
	const timer = page.locator('[data-timer-surface]:visible');
	const [stop] = await Promise.all([
		page.waitForResponse(
			(response) => response.url() === MOCK_ORIGIN + stopPath && response.request().method() === 'POST'
		),
		timer.getByRole('button', { name: 'Stop timer', exact: true }).click()
	]);
	expect(stop.ok()).toBe(true);
	expect(stop.request().postDataJSON()).toMatchObject({
		organizationId: fixture.ids.organizationA,
		tenantId: fixture.ids.tenantA,
		source: 'TEAMS'
	});

	const current = page.getByRole('button', {
		name: 'Current workspace: ' + fixture.names.workspaceA + '. Click to change the workspace',
		exact: true
	});
	await expect(current).toBeEnabled();
	await current.click();
	await page.getByRole('menu').getByRole('menuitem').filter({ hasText: fixture.names.workspaceB }).click();
	const dialog = page.getByRole('dialog', { name: 'Change workspace?', exact: true });
	await expect(
		dialog.getByRole('button', { name: 'Confirm the change to ' + fixture.names.workspaceB, exact: true })
	).toBeVisible();
	await dialog.getByRole('button', { name: 'Cancel the workspace change', exact: true }).click();
	await expect(dialog).toBeHidden();
	expect(await reloadAndReadTimerStatus(page)).toMatchObject({
		running: false,
		lastLog: { id, taskId: fixture.ids.task }
	});
	await expect(current).toBeEnabled();
	await expect(timer.getByRole('button', { name: 'Start timer', exact: true })).toBeVisible();
	expect(writes).toEqual([stopPath]);
});
