import { expect, test } from '../../fixtures';
import { overrideRuntimeEnv } from '../../helpers';
import { APP_ORIGIN, MOCK_ORIGIN } from '../../test-servers';

test('a member can rebind the Team tasks shortcut and restore its default', async ({ app, page }) => {
	await overrideRuntimeEnv(page, { NEXT_PUBLIC_TASK_VIEWS_ENABLED: 'true' });
	const writes: unknown[] = [];
	let bindings: Record<string, string> = {};
	await page.route(
		(url) => url.origin === MOCK_ORIGIN && url.pathname === '/api/user/ui-preferences',
		async (route) => {
			const request = route.request();
			const headers = {
				'Access-Control-Allow-Origin': APP_ORIGIN,
				'Access-Control-Allow-Credentials': 'true',
				'Access-Control-Allow-Methods': 'PUT, OPTIONS',
				'Access-Control-Allow-Headers': request.headers()['access-control-request-headers'] ?? 'Content-Type'
			};
			if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
			if (request.method() !== 'PUT') return route.fallback();
			const body = request.postDataJSON();
			writes.push(body);
			bindings = body.keyboard.bindings;
			return route.fulfill({ headers, json: { keyboard: { bindings } } });
		}
	);
	await page.route(
		(url) => url.origin === MOCK_ORIGIN && url.pathname === '/api/user/me',
		async (route) => {
			if (route.request().method() !== 'GET') return route.fallback();
			const response = await route.fetch();
			const user = await response.json();
			return route.fulfill({
				response,
				json: { ...user, uiPreferences: { ...user.uiPreferences, keyboard: { bindings } } }
			});
		}
	);

	await app('/work-diary', { scenario: { manager: false } });
	const diary = page.getByRole('heading', { level: 1, name: 'Work diary' });
	const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
	const row = dialog.getByText("Go to the team's tasks", { exact: true }).locator('..');
	const reset = row.getByRole('button', { name: 'Reset', exact: true });
	const grid = page.getByRole('grid', { name: "Team's tasks", exact: true });
	await expect(diary).toBeVisible();
	await diary.click();
	await page.keyboard.press('h');
	await row.getByRole('button', { name: 'Change', exact: true }).click();
	await page.keyboard.press('b');
	await page.keyboard.press('t');
	await expect(reset).toBeVisible();
	expect(writes).toEqual([{ keyboard: { bindings: { goTasks: 'b t' } } }]);

	const readPreferences = () =>
		page.waitForResponse((response) => {
			const url = new URL(response.url());
			return (
				response.request().method() === 'GET' && url.origin === MOCK_ORIGIN && url.pathname === '/api/user/me'
			);
		});
	const [rebound] = await Promise.all([readPreferences(), page.reload()]);
	expect((await rebound.json()).uiPreferences.keyboard.bindings).toEqual({ goTasks: 'b t' });
	await expect(diary).toBeVisible();
	await diary.click();
	await page.keyboard.press('b');
	await page.keyboard.press('t');
	await expect(grid).toBeVisible();
	await expect(page).toHaveURL(/\/team\/tasks$/);
	await page.keyboard.press('h');
	await reset.click();
	await expect(row.getByRole('button', { name: 'Change', exact: true })).toBeVisible();
	await expect(reset).toHaveCount(0);
	const [restored] = await Promise.all([readPreferences(), page.goto(APP_ORIGIN + '/work-diary')]);
	expect((await restored.json()).uiPreferences.keyboard.bindings).toEqual({});
	await expect(diary).toBeVisible();
	await diary.click();
	await page.keyboard.press('g');
	await page.keyboard.press('t');
	await expect(grid).toBeVisible();
	await expect(page).toHaveURL(/\/team\/tasks$/);
	expect(writes).toEqual([{ keyboard: { bindings: { goTasks: 'b t' } } }, { keyboard: { bindings: {} } }]);
});
