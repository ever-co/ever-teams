import { expect, test } from '../../fixtures';
import { MOCK_ORIGIN } from '../../test-servers';

test.use({ timezoneId: 'Europe/Madrid' });

test('moves the start of an overnight run to a time after midnight', async ({ app, fixture, page, mock }) => {
	const original = '2027-01-15T22:50:00.000Z';
	const moved = '2027-01-15T23:15:00.000Z';
	const base = MOCK_ORIGIN + '/api/timesheet/timer/';
	await page.clock.setFixedTime(new Date('2027-01-15T23:40:00Z'));
	await mock.scenario({
		manager: false,
		timerRunning: true,
		timerStartedAt: original,
		extraPermissions: ['ALLOW_MODIFY_TIME']
	});
	const scope = { tenantId: fixture.ids.tenantA, organizationId: fixture.ids.organizationA };
	const probes: Record<string, unknown>[] = [];
	const moves: Record<string, unknown>[] = [];
	await page.route(base + 'started-at', async (route) => {
		const request = route.request();
		if (request.method() !== 'PUT') return route.fallback();
		const body = request.postDataJSON() as Record<string, unknown>;
		if (!('startedAt' in body)) {
			probes.push(body);
			return route.fulfill({ status: 400, json: { message: 'A start time is required' } });
		}
		moves.push(body);
		if (typeof body.startedAt !== 'string')
			return route.fulfill({ status: 400, json: { message: 'Invalid start time' } });
		await mock.scenario({ timerStartedAt: body.startedAt });
		return route.fulfill({ json: { success: true } });
	});

	await app('/', { requireShell: false });
	const timer = page.locator('[data-timer-surface]:visible');
	const clock = timer.getByRole('button', { name: /Change the start/ });
	await expect(clock).toHaveAccessibleName(/Started at (?:11:50\s*PM|23:50)\. Change the start/i);
	await clock.click();
	const panel = page.getByRole('dialog').filter({ hasText: 'Start of the running timer' });
	await expect(panel.getByText('Adding time by hand is not allowed for you', { exact: false })).toBeVisible();
	await panel.getByRole('button', { name: 'Pick a time' }).click();
	const option = page.getByRole('option', { name: /^(?:12:15\s*AM|00:15)$/i });
	await expect(option).toBeEnabled();
	await option.click();
	await panel.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(panel).toBeHidden();
	expect(probes).toEqual([scope]);
	expect(moves).toEqual([{ ...scope, startedAt: moved }]);
	const corrected = /Started at (?:12:15\s*AM|00:15)\. Change the start/i;
	await expect(clock).toHaveAccessibleName(corrected);
	const reread = page.waitForResponse(
		(r) =>
			r.request().method() === 'GET' &&
			new URL(r.url()).origin + new URL(r.url()).pathname === base + 'status' &&
			r.ok()
	);
	await page.reload({ waitUntil: 'domcontentloaded' });
	expect(await (await reread).json()).toMatchObject({ running: true, lastLog: { startedAt: moved } });
	await expect(clock).toHaveAccessibleName(corrected);
	await expect(timer.getByRole('button', { name: 'Stop timer', exact: true })).toBeVisible();
	expect(moves).toHaveLength(1);
	expect(
		(await mock.requests()).filter(
			(req) =>
				req.method === 'POST' && ['/api/timesheet/timer/start', '/api/timesheet/timer/stop'].includes(req.path)
		)
	).toEqual([]);
});
