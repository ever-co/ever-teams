import { expect, test } from '../../fixtures';
import { MOCK_ORIGIN } from '../../test-servers';

test('cancel keeps an accidental run and confirm discards the selected run', async ({ app, fixture, mock, page }) => {
	const runId = 'c0d0a700-b133-4000-8000-000000000003';
	const scope = { tenantId: fixture.ids.tenantA, organizationId: fixture.ids.organizationA };
	const timerPath = '/api/timesheet/timer/';
	const organizationPath = '/api/organization/' + scope.organizationId;
	const discards: Record<string, unknown>[] = [];
	await mock.scenario({
		manager: false,
		timerRunning: true,
		timerLogId: runId,
		timerStartedAt: new Date(Date.now() - 120_000).toISOString()
	});
	await page.route(
		(url) => url.origin === MOCK_ORIGIN && url.pathname === organizationPath,
		async (route) => {
			if (route.request().method() !== 'GET') return route.fallback();
			const response = await route.fetch();
			return route.fulfill({ response, json: { ...(await response.json()), allowDiscardTimer: true } });
		}
	);
	await page.route(MOCK_ORIGIN + timerPath + 'discard', async (route) => {
		if (route.request().method() !== 'POST') return route.fallback();
		const body = route.request().postDataJSON() as Record<string, unknown>;
		discards.push(body);
		if (
			body.timeLogId !== runId ||
			body.tenantId !== scope.tenantId ||
			body.organizationId !== scope.organizationId
		)
			return route.fulfill({ status: 409, json: { message: 'Run changed' } });
		await mock.scenario({ timerRunning: false });
		return route.fulfill({ json: { success: true } });
	});
	const statusRead = () =>
		page.waitForResponse((r) => {
			const url = new URL(r.url());
			return (
				url.origin === MOCK_ORIGIN &&
				url.pathname === timerPath + 'status' &&
				r.request().method() === 'GET' &&
				r.ok()
			);
		});

	await app('/');
	const timer = page.locator('[data-timer-surface]:visible');
	const more = timer.getByRole('button', { name: 'More timer actions', exact: true });
	const dialog = page.getByRole('alertdialog', { name: 'Discard this run?' });
	const openConfirmation = async () => {
		await more.click();
		await page.getByRole('menuitem', { name: 'Discard this run', exact: true }).click();
		await expect(dialog.getByText('Nothing is saved.', { exact: true })).toBeVisible();
	};
	await openConfirmation();
	await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
	await expect(dialog).toBeHidden();
	const kept = statusRead();
	await page.reload({ waitUntil: 'domcontentloaded' });
	expect(await (await kept).json()).toMatchObject({ running: true, lastLog: { id: runId } });
	await expect(timer.getByRole('button', { name: 'Stop timer', exact: true })).toBeVisible();
	expect(discards).toEqual([]);

	await openConfirmation();
	await dialog.getByRole('button', { name: 'Discard', exact: true }).click();
	await expect(dialog).toBeHidden();
	await expect(page.getByText('Run discarded', { exact: true })).toBeVisible();
	const start = timer.getByRole('button', { name: 'Start timer', exact: true });
	await expect(start).toHaveAttribute('aria-disabled', 'false');
	const stopped = statusRead();
	await page.reload({ waitUntil: 'domcontentloaded' });
	expect(await (await stopped).json()).toMatchObject({ running: false });
	await expect(start).toBeVisible();
	await expect(start).toBeEnabled();
	await expect(more).toHaveCount(0);
	expect(discards).toEqual([{ ...scope, timeLogId: runId }]);
	expect(
		(await mock.requests()).filter(
			(req) => req.method === 'POST' && [timerPath + 'stop', timerPath + 'start'].includes(req.path)
		)
	).toEqual([]);
});
