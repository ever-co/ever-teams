import { expect, test, type Page } from '../../fixtures';
import { overrideRuntimeEnv, stubNextAuthSession } from '../../helpers';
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

test('a member can favorite a focused task from its keyboard context menu', async ({ app, fixture, page }) => {
	const employeeId = fixture.ids.employee;
	const organizationId = fixture.ids.organizationA;
	const tenantId = fixture.ids.tenantA;
	const taskId = fixture.ids.task;

	const favorites: Array<Record<string, string>> = [];
	const favoritePosts: Array<Record<string, string>> = [];
	const favoriteId = '00000000-0000-4000-8000-000000000238';
	const scope = {
		'where[employeeId]': employeeId,
		'where[organizationId]': organizationId,
		'where[tenantId]': tenantId
	};

	await page.route(
		(url) =>
			url.origin === MOCK_ORIGIN &&
			(url.pathname === '/api/favorite' || url.pathname === '/api/favorite/employee'),
		async (route) => {
			const request = route.request();
			const method = request.method();
			const url = new URL(request.url());
			const headers = {
				'Access-Control-Allow-Origin': APP_ORIGIN,
				'Access-Control-Allow-Credentials': 'true',
				'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
				'Access-Control-Allow-Headers': request.headers()['access-control-request-headers'] ?? 'Content-Type'
			};

			if (method === 'OPTIONS') {
				return route.fulfill({ status: 204, headers });
			}

			if (url.pathname === '/api/favorite' && method === 'POST') {
				const body = (request.postDataJSON() ?? {}) as Record<string, string>;
				favoritePosts.push(body);

				const created = {
					id: favoriteId,
					...body
				};
				favorites.push(created);

				return route.fulfill({ status: 201, headers, json: created });
			}

			if (url.pathname === '/api/favorite/employee' && method === 'GET') {
				const items = favorites.filter(
					(row) =>
						row.employeeId === url.searchParams.get('where[employeeId]') &&
						row.organizationId === url.searchParams.get('where[organizationId]') &&
						row.tenantId === url.searchParams.get('where[tenantId]')
				);
				return route.fulfill({ headers, json: { items, total: items.length } });
			}

			return route.fallback();
		}
	);

	await app('/team/tasks', { scenario: { manager: false } });
	const grid = page.getByRole('grid', { name: "Team's tasks", exact: true });
	const row = grid.locator(`[role="row"][data-task-id="${taskId}"]`);
	await expect(row).toContainText(fixture.names.task);

	await row.focus();
	await expect(row).toBeFocused();
	await row.press('Shift+F10');

	const addFavorite = page.getByRole('menuitem', { name: 'Add task to favorites', exact: true });
	await expect(addFavorite).toBeVisible();

	await page.keyboard.press('Home');
	const menuItems = page.getByRole('menu').getByRole('menuitem');
	const itemCount = await menuItems.count();
	for (let index = 0; index < itemCount; index++) {
		if (await addFavorite.evaluate((item) => item === document.activeElement)) break;
		await page.keyboard.press('ArrowDown');
	}
	await expect(addFavorite).toBeFocused();
	const accepted = page.waitForResponse(
		(resp) => resp.request().method() === 'POST' && resp.url() === MOCK_ORIGIN + '/api/favorite'
	);
	await page.keyboard.press('Enter');
	expect((await accepted).status()).toBe(201);

	await expect.poll(() => favoritePosts.length).toBe(1);
	expect(favoritePosts[0]).toEqual({
		entity: 'Task',
		entityId: taskId,
		employeeId,
		organizationId,
		tenantId
	});

	const fresh = page
		.waitForEvent('framenavigated', (frame) => frame === page.mainFrame())
		.then(() =>
			page.waitForRequest(
				(req) =>
					req.frame() === page.mainFrame() &&
					req.method() === 'GET' &&
					req.url().split('?')[0] === MOCK_ORIGIN + '/api/favorite/employee'
			)
		);
	await page.reload({ waitUntil: 'domcontentloaded' });
	const read = await fresh;
	expect(Object.fromEntries(new URL(read.url()).searchParams)).toEqual(scope);
	const response = await read.response();
	expect(response?.status()).toBe(200);
	expect((await response!.json()).items).toEqual([{ id: favoriteId, ...favoritePosts[0] }]);

	await expect(row).toContainText(fixture.names.task);
	await row.focus();
	await expect(row).toBeFocused();
	await row.press('Shift+F10');

	await expect(page.getByRole('menuitem', { name: 'Remove task from favorites', exact: true })).toBeVisible();
	expect(favoritePosts.length).toBe(1);
});

test('rebinding Next task extends the selection with the new key after reload', async ({ app, page, fixture }) => {
	await overrideRuntimeEnv(page, { NEXT_PUBLIC_TASK_VIEWS_ENABLED: 'true' });
	const writes = await serveShortcutPreferences(page);
	const taskIds = [fixture.ids.task, '3f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f', '6a2b3c4d-7e5f-4a1b-b8c9-d0e1f2a3b4c5'];
	const titles = [fixture.names.task, 'Prepare the release notes', 'Read the release notes'];
	await page.route(
		(url) => url.origin === MOCK_ORIGIN && url.pathname === '/api/tasks/team',
		async (route) => {
			if (route.request().method() !== 'GET') return route.fallback();
			const response = await route.fetch();
			const list = await response.json();
			const base = list.items.find((item: { id: string }) => item.id === fixture.ids.task);
			if (!base) throw new Error('Loopback team task missing');
			const items = taskIds.map((id, index) => ({ ...base, id, title: titles[index], number: index + 1 }));
			return route.fulfill({ response, json: { ...list, items, total: items.length } });
		}
	);
	await app('/team/tasks', { scenario: { manager: false } });
	const grid = page.getByRole('grid', { name: "Team's tasks", exact: true });
	const rows = grid.locator('[data-task-id]');
	await expect(rows).toHaveCount(3);
	await rows.first().focus();
	await page.keyboard.press('h');
	const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
	const binding = dialog.getByText('Next task', { exact: true }).locator('..');
	await binding.getByRole('button', { name: 'Change', exact: true }).click();
	await page.keyboard.press('b');
	await expect(binding.getByRole('button', { name: 'Reset', exact: true })).toBeVisible();
	await expect.poll(() => writes).toEqual([{ keyboard: { bindings: { listDown: 'b' } } }]);
	let reloaded = false;
	page.on('framenavigated', (frame) => {
		if (frame === page.mainFrame()) reloaded = true;
	});
	const fresh = page.waitForRequest(
		(req) =>
			reloaded &&
			req.frame() === page.mainFrame() &&
			req.method() === 'GET' &&
			req.url().split('?')[0] === MOCK_ORIGIN + '/api/user/me'
	);
	await page.reload({ waitUntil: 'domcontentloaded' });
	const response = await (await fresh).response();
	expect(response?.ok()).toBe(true);
	expect((await response!.json()).uiPreferences.keyboard.bindings).toEqual({ listDown: 'b' });
	await expect(rows).toHaveCount(3);
	const visibleIds = await rows.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-task-id')));
	expect([...visibleIds].sort()).toEqual([...taskIds].sort());
	const first = rows.nth(0),
		second = rows.nth(1),
		third = rows.nth(2);
	await first.focus();
	await page.keyboard.press('j');
	await expect(first).toBeFocused();
	await page.keyboard.press('Shift+KeyB');
	await expect(second).toBeFocused();
	await expect(first.getByRole('checkbox')).toBeChecked();
	await expect(second.getByRole('checkbox')).toBeChecked();
	await expect(third.getByRole('checkbox')).not.toBeChecked();
	expect(writes).toEqual([{ keyboard: { bindings: { listDown: 'b' } } }]);
});

test('a copied issue link opens the focused team task in a new tab', async ({ app, page, fixture, context }) => {
	const targetId = 'f2a0a000-0000-4000-8000-000000000338';
	const targetTitle = 'Prepare the supplier review';
	const expected = { id: targetId, title: targetTitle, number: 338 };
	const detail = MOCK_ORIGIN + '/api/tasks/' + targetId;
	const writes: string[] = [];
	context.on('request', (request) => {
		const url = new URL(request.url());
		if (
			url.origin === MOCK_ORIGIN &&
			/^\/api\/tasks(?:\/|$)/.test(url.pathname) &&
			['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method())
		) {
			writes.push(request.method() + ' ' + url.pathname);
		}
	});
	await context.route(
		(url) => url.origin === MOCK_ORIGIN && url.pathname === '/api/tasks/team',
		async (route) => {
			if (route.request().method() !== 'GET') return route.fallback();
			const response = await route.fetch();
			const list = await response.json();
			const original = list.items.find((item: { id: string }) => item.id === fixture.ids.task);
			if (!original) throw new Error('Loopback team task missing');
			const items = [...list.items, { ...original, ...expected }];
			return route.fulfill({ response, json: { ...list, items, total: items.length } });
		}
	);
	await context.route(
		(url) => url.origin + url.pathname === detail,
		async (route) => {
			if (route.request().method() !== 'GET') return route.fallback();
			const response = await route.fetch();
			return route.fulfill({ response, json: { ...(await response.json()), ...expected } });
		}
	);

	await overrideRuntimeEnv(page, { NEXT_PUBLIC_TASK_VIEWS_ENABLED: 'true' });
	await app('/team/tasks', { scenario: { manager: false } });
	const grid = page.getByRole('grid', { name: "Team's tasks", exact: true });
	await expect(grid.locator(`[data-task-id="${fixture.ids.task}"]`)).toContainText(fixture.names.task);
	const row = grid.locator(`[role=row][data-task-id="${targetId}"]`);
	await expect(row).toContainText(targetTitle);
	await context.grantPermissions(['clipboard-write', 'clipboard-read'], { origin: APP_ORIGIN });
	await page.evaluate(() => navigator.clipboard.writeText('Before copying the issue link'));
	await row.focus();
	await expect(row).toBeFocused();
	await row.press('Shift+F10');
	const menu = page.getByRole('menu');
	const copy = menu.getByRole('menuitem', { name: 'Copy issue link', exact: true });
	await expect(copy).toBeVisible();
	await page.keyboard.press('Home');
	const count = await menu.getByRole('menuitem').count();
	for (let i = 0; i < count; i++) {
		if (await copy.evaluate((item) => document.activeElement === item)) break;
		await page.keyboard.press('ArrowDown');
	}
	await expect(copy).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(menu).toBeHidden();
	const expectedLink = APP_ORIGIN + '/task/' + targetId;
	await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(expectedLink);
	const copied = await page.evaluate(() => navigator.clipboard.readText());
	const reader = await context.newPage();
	try {
		await stubNextAuthSession(reader);
		const read = reader.waitForResponse(
			(resp) =>
				resp.frame() === reader.mainFrame() &&
				resp.request().method() === 'GET' &&
				resp.url().split('?')[0] === detail
		);
		await reader.goto(copied, { waitUntil: 'domcontentloaded' });
		const response = await read;
		expect(response.status()).toBe(200);
		expect(await response.json()).toMatchObject(expected);
		await expect(reader.getByRole('heading', { name: targetTitle, level: 1, exact: true })).toBeVisible();
		await expect(reader).toHaveURL(expectedLink);
		await expect(page).toHaveURL(APP_ORIGIN + '/team/tasks');
		expect(writes).toEqual([]);
	} finally {
		await reader.close();
	}
});

test('typing the Team tasks shortcut in a task title saves the letters before the shortcut opens the grid', async ({
	app,
	page,
	fixture
}) => {
	const id = fixture.ids.task;
	const taskUrl = MOCK_ORIGIN + '/api/tasks/' + id;
	const listUrl = MOCK_ORIGIN + '/api/tasks/team';
	const title = 'Review cable length';
	let savedTitle: string | undefined;
	const writes: string[] = [];
	await overrideRuntimeEnv(page, { NEXT_PUBLIC_TASK_VIEWS_ENABLED: 'true' });
	await serveShortcutPreferences(page);
	page.on('request', (req) => {
		const url = new URL(req.url());
		if (
			url.origin === MOCK_ORIGIN &&
			/^\/api\/tasks(?:\/|$)/.test(url.pathname) &&
			['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method())
		)
			writes.push(req.method() + ' ' + url.pathname);
	});
	await page.route(
		(url) => [taskUrl, listUrl].includes(url.origin + url.pathname),
		async (route) => {
			const request = route.request();
			const url = new URL(request.url());
			const path = url.origin + url.pathname;
			if (request.method() === 'PUT' && path === taskUrl) {
				const response = await route.fetch();
				const result = await response.json();
				if (response.ok() && result.id === id) savedTitle = result.title;
				return route.fulfill({ response });
			}
			if (request.method() !== 'GET' || savedTitle === undefined) return route.fallback();
			const response = await route.fetch();
			const result = await response.json();
			if (path === taskUrl) return route.fulfill({ response, json: { ...result, title: savedTitle } });
			const items = result.items.map((row: { id: string; title: string }) =>
				row.id === id ? { ...row, title: savedTitle } : row
			);
			return route.fulfill({ response, json: { ...result, items } });
		}
	);
	await app('/task/' + id);
	const heading = page.getByRole('heading', { level: 1 });
	await heading.getByRole('button', { name: fixture.names.task, exact: true }).click();
	const editor = page.getByRole('textbox', { name: 'Edit task', exact: true });
	await editor.fill('Review cable len');
	await editor.pressSequentially('gth');
	await expect(editor).toHaveValue(title);
	await expect(editor).toBeFocused();
	await expect(page).toHaveURL(APP_ORIGIN + '/task/' + id);
	expect(writes).toEqual([]);

	const [saved] = await Promise.all([
		page.waitForResponse((resp) => {
			const url = new URL(resp.url());
			return resp.request().method() === 'PUT' && url.origin + url.pathname === taskUrl;
		}),
		editor.press('Enter')
	]);
	expect(saved.status()).toBe(200);
	expect(saved.request().postDataJSON()).toMatchObject({ title });
	expect(await saved.json()).toMatchObject({ id, title });
	await expect(heading.getByRole('button', { name: title, exact: true })).toBeVisible();
	await page.keyboard.press('g');
	await page.keyboard.press('t');
	const grid = page.getByRole('grid', { name: "Team's tasks", exact: true });
	await expect(page).toHaveURL(APP_ORIGIN + '/team/tasks');
	const row = grid.locator('[data-task-id="' + id + '"]');
	await expect(row).toContainText(title);
	const read = page
		.waitForEvent('framenavigated', (frame) => frame === page.mainFrame())
		.then(() =>
			page.waitForRequest((req) => {
				const url = new URL(req.url());
				return (
					req.frame() === page.mainFrame() && req.method() === 'GET' && url.origin + url.pathname === listUrl
				);
			})
		);
	await page.reload({ waitUntil: 'domcontentloaded' });
	const response = await (await read).response();
	expect(response?.status()).toBe(200);
	expect((await response?.json())?.items).toContainEqual(expect.objectContaining({ id, title }));
	await expect(row).toContainText(title);
	expect(writes).toEqual(['PUT /api/tasks/' + id]);
});
