import { expect, test } from '../../fixtures';
import { MOCK_ORIGIN } from '../../test-servers';

test('warns when stopping a run keeps the original notes', async ({ app, fixture, mock, page }) => {
	const runId = 'c0d0a700-b133-4000-8000-000000000004';
	const original = 'Reviewed the client brief';
	const revised = 'Reviewed the client brief and answered questions';
	const base = MOCK_ORIGIN + '/api/timesheet/timer/';
	await mock.scenario({
		manager: false,
		timerRunning: true,
		timerLogId: runId,
		timerStartedAt: new Date(Date.now() - 120_000).toISOString()
	});
	const statuses: Array<{ running: boolean; lastLog: { id: string; description: string } }> = [];
	// Model an API that accepts the stop but retains the entry's original notes.
	await page.route(
		(url) => url.origin + url.pathname === base + 'status',
		async (route) => {
			if (route.request().method() !== 'GET') return route.fallback();
			const response = await route.fetch();
			const status = await response.json();
			const entry = { ...status, lastLog: { ...status.lastLog, description: original } };
			statuses.push(entry);
			return route.fulfill({ response, json: entry });
		}
	);
	await app('/');
	const timer = page.locator('[data-timer-surface]:visible');
	await timer.getByRole('button', { name: 'Edit timer notes', exact: true }).click();
	const notes = page.getByRole('textbox', { name: 'Notes', exact: true });
	await expect(notes).toHaveValue(original);
	await notes.fill(revised);
	await notes.press('Escape');
	await expect(notes).toBeHidden();
	const beforeStop = statuses.length;
	const [stop] = await Promise.all([
		page.waitForResponse((r) => r.request().method() === 'POST' && r.url() === base + 'stop'),
		timer.getByRole('button', { name: 'Stop timer', exact: true }).click()
	]);
	expect(stop.ok()).toBe(true);
	expect(stop.request().postDataJSON()).toMatchObject({
		description: revised,
		taskId: fixture.ids.task,
		tenantId: fixture.ids.tenantA,
		organizationId: fixture.ids.organizationA
	});
	await expect(page.getByText('The notes changed while the timer ran were not saved', { exact: true })).toBeVisible();
	await expect(
		page.getByText('The entry kept the notes it started with. Edit the entry in Timesheets to change them.', {
			exact: true
		})
	).toBeVisible();
	expect(statuses.slice(beforeStop)).toContainEqual(
		expect.objectContaining({
			running: false,
			lastLog: expect.objectContaining({ id: runId, description: original })
		})
	);
	await expect(timer.getByRole('button', { name: 'Start timer', exact: true })).toHaveAttribute(
		'aria-disabled',
		'false'
	);
	await timer.getByRole('button', { name: 'Add timer notes', exact: true }).click();
	await expect(notes).toHaveValue('');
	await expect(page.getByText('Optional. Saved on the entry when the timer starts.', { exact: true })).toBeVisible();
	expect((await mock.calls('/api/timesheet/timer/stop')).filter((req) => req.method === 'POST')).toHaveLength(1);
});
