import { expect, test } from '../../fixtures';
import { APP_ORIGIN } from '../../test-servers';
import { reloadAndReadTimerStatus } from '../../timer-status';

test('opening the overdue reminder returns to the same running timer', async ({ app, page, fixture, mock }) => {
	const id = 'b5f8c39e-3f7c-4f6b-8c9d-6e5a3f2e1d4b';
	const startedAt = new Date(Date.now() - 20 * 60 * 60 * 1000).toISOString();
	await app('/work-diary', {
		scenario: { manager: false, timerRunning: true, timerLogId: id, timerStartedAt: startedAt }
	});
	await expect(page.getByRole('heading', { name: 'Work diary', level: 1 })).toBeVisible();
	const toasts = page.locator('[data-sonner-toast]');
	const reminder = toasts.filter({ hasText: 'Your timer is still running after 16 hours' });
	const open = reminder.getByRole('button', { name: 'Open timer', exact: true });
	await expect(open).toBeVisible({ timeout: 30_000 });
	await expect(toasts.filter({ hasText: 'Your timer has been running for 8 hours' })).toHaveCount(0);
	await open.click();
	await expect(page).toHaveURL(APP_ORIGIN + '/');
	const surface = page.locator('[data-timer-surface]:visible');
	await expect(surface.getByRole('button', { name: 'Stop timer', exact: true })).toBeVisible();
	await expect(page.getByRole('textbox', { name: 'What are you working on?' })).toHaveValue(fixture.names.task);
	expect(await reloadAndReadTimerStatus(page)).toMatchObject({
		running: true,
		lastLog: { id, taskId: fixture.ids.task, startedAt }
	});
	await expect(surface.getByRole('button', { name: 'Stop timer', exact: true })).toBeVisible();
	expect(
		(await mock.calls('/api/timesheet/timer/')).filter(
			(call) =>
				call.method === 'POST' &&
				['/api/timesheet/timer/start', '/api/timesheet/timer/stop'].includes(call.path)
		)
	).toEqual([]);
});
