import { expect, test, type Page } from '../../fixtures';
import { overrideRuntimeEnv } from '../../helpers';
import { APP_ORIGIN, MOCK_ORIGIN } from '../../test-servers';

async function serveShortcutPreferences(page: Page, initial: Record<string, string> = {}) {
	const writes: unknown[] = [];
	let bindings = { ...initial };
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
			if (request.method() === 'GET' || request.method() === 'HEAD') return route.fallback();
			const body = request.postDataJSON();
			writes.push(body);
			if (request.method() !== 'PUT') return route.fallback();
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

	return writes;
}

function readPreferences(page: Page) {
	return page.waitForResponse((response) => {
		const url = new URL(response.url());
		return response.request().method() === 'GET' && url.origin === MOCK_ORIGIN && url.pathname === '/api/user/me';
	});
}

test('a focused task row distinguishes the overdue shortcut from opening its own drawer', async ({
	app,
	page,
	fixture
}) => {
	await overrideRuntimeEnv(page, { NEXT_PUBLIC_TASK_VIEWS_ENABLED: 'true' });
	await serveShortcutPreferences(page);
	await app('/team/tasks', { scenario: { manager: false } });
	const grid = page.getByRole('grid', { name: "Team's tasks", exact: true });
	const row = grid.locator('[role="row"][data-task-id="' + fixture.ids.task + '"]');
	await expect(row).toContainText(fixture.names.task);
	await row.focus();
	await expect(row).toBeFocused();
	await page.keyboard.press('g');
	await page.keyboard.press('o');

	await expect(page).toHaveURL(APP_ORIGIN + '/views/overdue');
	await expect(page.getByRole('heading', { name: 'Overdue', exact: true })).toBeVisible();
	await expect(page.getByText('Nothing of yours is overdue.', { exact: true })).toBeVisible();
	const fullPage = page.getByRole('link', { name: 'Open full page', exact: true });
	const drawer = page.getByRole('dialog').filter({ has: fullPage });
	await expect(drawer).toBeHidden();

	await page.goBack();
	await expect(page).toHaveURL(APP_ORIGIN + '/team/tasks');
	await expect(row).toContainText(fixture.names.task);
	await expect(drawer).toBeHidden();
	await row.focus();
	await expect(row).toBeFocused();
	await page.keyboard.press('o');

	await expect(drawer).toBeVisible();
	await expect(drawer.getByText(fixture.names.task, { exact: true })).toBeVisible();
	await expect(drawer.getByRole('link', { name: 'Open full page', exact: true })).toHaveAttribute(
		'href',
		'/task/' + fixture.ids.task
	);
});

test('canceling a shortcut recording keeps the previous keys working after reload', async ({ app, page }) => {
	await overrideRuntimeEnv(page, { NEXT_PUBLIC_TASK_VIEWS_ENABLED: 'true' });
	const saved = { goTasks: 'b t' };
	const writes = await serveShortcutPreferences(page, saved);
	await app('/work-diary', { scenario: { manager: false } });

	const diary = page.getByRole('heading', { level: 1, name: 'Work diary' });
	await diary.click();
	await page.keyboard.press('h');

	const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
	const teamCommand = "Go to the team's tasks";
	const teamRow = dialog.getByText(teamCommand, { exact: true }).locator('..');
	await expect(teamRow.locator('kbd')).toHaveText(['B', 'T']);

	await teamRow.getByRole('button', { name: 'Change', exact: true }).click();
	await expect(teamRow.getByRole('button', { name: 'Change', exact: true })).toBeDisabled();
	await page.keyboard.press('j');
	await page.keyboard.press('Escape');

	await expect(dialog).toBeVisible();
	await expect(teamRow.locator('kbd')).toHaveText(['B', 'T']);
	expect(writes).toEqual([]);

	const [response] = await Promise.all([readPreferences(page), page.reload()]);
	expect(response.ok()).toBe(true);
	expect((await response.json()).uiPreferences.keyboard.bindings).toEqual(saved);
	expect(writes).toEqual([]);

	await diary.click();
	await page.keyboard.press('b');
	await page.keyboard.press('t');
	await expect(page.getByRole('grid', { name: "Team's tasks", exact: true })).toBeVisible();
	await expect(page).toHaveURL(APP_ORIGIN + '/team/tasks');
	expect(writes).toEqual([]);
});

test('a shortcut already used by Team tasks keeps both navigation commands working', async ({ app, page }) => {
	await overrideRuntimeEnv(page, { NEXT_PUBLIC_TASK_VIEWS_ENABLED: 'true' });
	const saved = { goTasks: 'b t' };
	const writes = await serveShortcutPreferences(page, saved);
	await app('/work-diary', { scenario: { manager: false } });
	const diary = page.getByRole('heading', { level: 1, name: 'Work diary' });
	await diary.click();
	await page.keyboard.press('h');
	const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
	const teamCommand = "Go to the team's tasks";
	const teamRow = dialog.getByText(teamCommand, { exact: true }).locator('..');
	await expect(teamRow.locator('kbd')).toHaveText(['B', 'T']);
	const viewsRow = dialog.getByText('Go to the views', { exact: true }).locator('..');
	await expect(viewsRow.locator('kbd')).toHaveText(['G', 'V']);
	expect(writes).toEqual([]);

	await viewsRow.getByRole('button', { name: 'Change', exact: true }).click();
	await page.keyboard.press('b');
	await page.keyboard.press('t');
	await expect(page.getByText('Already used by ' + teamCommand + '.', { exact: true })).toBeVisible();
	await expect(viewsRow.locator('kbd')).toHaveText(['G', 'V']);
	expect(writes).toEqual([]);
	const [response] = await Promise.all([readPreferences(page), page.reload()]);
	expect(response.ok()).toBe(true);
	expect((await response.json()).uiPreferences.keyboard.bindings).toEqual(saved);
	await diary.click();
	await page.keyboard.press('b');
	await page.keyboard.press('t');
	await expect(page.getByRole('grid', { name: "Team's tasks", exact: true })).toBeVisible();
	await expect(page).toHaveURL(APP_ORIGIN + '/team/tasks');
	await page.keyboard.press('g');
	await page.keyboard.press('v');
	await expect(page.getByTestId('views-new')).toBeVisible();
	await expect(page).toHaveURL(APP_ORIGIN + '/views');
	expect(writes).toEqual([]);
});

test('a member can rebind the Team tasks shortcut and restore its default', async ({ app, page }) => {
	await overrideRuntimeEnv(page, { NEXT_PUBLIC_TASK_VIEWS_ENABLED: 'true' });
	const writes = await serveShortcutPreferences(page);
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

	const [rebound] = await Promise.all([readPreferences(page), page.reload()]);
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
	const [restored] = await Promise.all([readPreferences(page), page.goto(APP_ORIGIN + '/work-diary')]);
	expect((await restored.json()).uiPreferences.keyboard.bindings).toEqual({});
	await expect(diary).toBeVisible();
	await diary.click();
	await page.keyboard.press('g');
	await page.keyboard.press('t');
	await expect(grid).toBeVisible();
	await expect(page).toHaveURL(/\/team\/tasks$/);
	expect(writes).toEqual([{ keyboard: { bindings: { goTasks: 'b t' } } }, { keyboard: { bindings: {} } }]);
});

test('Escape cancels a task title edit before closing the drawer', async ({ app, page, fixture }) => {
	await overrideRuntimeEnv(page, { NEXT_PUBLIC_TASK_VIEWS_ENABLED: 'true' });
	await serveShortcutPreferences(page);
	await app('/team/tasks', { scenario: { manager: false } });

	const grid = page.getByRole('grid', { name: "Team's tasks", exact: true });
	const row = grid.locator('[role="row"][data-task-id="' + fixture.ids.task + '"]');
	const fullPage = page.getByRole('link', { name: 'Open full page', exact: true });
	const drawer = page.getByRole('dialog').filter({ has: fullPage });
	const editButton = drawer
		.getByRole('heading', { level: 1 })
		.getByRole('button', { name: fixture.names.task, exact: true });
	const editField = drawer.getByRole('textbox', { name: 'Edit task', exact: true });

	const taskWriteRequests: string[] = [];
	page.on('request', (request) => {
		const method = request.method();
		const { pathname, origin } = new URL(request.url());
		if (origin !== MOCK_ORIGIN) return;

		if (
			(method === 'POST' || method === 'PATCH' || method === 'PUT' || method === 'DELETE') &&
			/(^|\/)api\/tasks?(?:\/|$)/.test(pathname)
		) {
			taskWriteRequests.push(method + ' ' + pathname);
		}
	});

	await expect(row).toContainText(fixture.names.task);
	await row.focus();
	await expect(row).toBeFocused();
	await page.keyboard.press('o');

	await expect(drawer).toBeVisible();
	await expect(editButton).toBeVisible();
	await expect(fullPage).toHaveAttribute('href', '/task/' + fixture.ids.task);

	await editButton.click();
	await expect(editField).toBeVisible();
	await editField.fill(fixture.names.task + ' draft');
	await editField.press('Escape');

	await expect(drawer).toBeVisible();
	await expect(editButton).toBeVisible();
	await expect(editField).toBeHidden();
	await expect(fullPage).toHaveAttribute('href', '/task/' + fixture.ids.task);

	await page.keyboard.press('Escape');
	await expect(drawer).toBeHidden();
	await expect(row).toContainText(fixture.names.task);

	await page.reload();
	await expect(row).toBeVisible();
	await row.focus();
	await page.keyboard.press('o');

	await expect(drawer).toBeVisible();
	await expect(editButton).toBeVisible();
	await expect(fullPage).toHaveAttribute('href', '/task/' + fixture.ids.task);
	expect(taskWriteRequests).toEqual([]);
});
