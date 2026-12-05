import { expect, test } from '../../fixtures';
import { overrideRuntimeEnv } from '../../helpers';

test('typing the Team tasks sequence in Command opens the grid without choosing a result', async ({
	app,
	page,
	fixture
}) => {
	await overrideRuntimeEnv(page, { NEXT_PUBLIC_TASK_VIEWS_ENABLED: 'true' });
	await app('/work-diary', { scenario: { manager: false } });

	const trigger = page.getByRole('button', { name: 'Command', exact: true });
	const search = page.getByPlaceholder('Type a command or search');
	const grid = page.getByRole('grid', { name: "Team's tasks", exact: true });

	await trigger.click();
	await expect(search).toBeVisible();

	await search.pressSequentially('gt');
	await expect(search).toHaveValue('gt');
	await expect(search).toBeVisible();
	await expect(page).toHaveURL((url) => url.pathname === '/work-diary');

	await search.fill('');
	await expect(search).toHaveValue('');
	await expect(search).toBeFocused();

	await search.press('g');
	await search.press('Space');
	await search.press('t');

	await expect(search).toBeHidden();
	await expect(page).toHaveURL((url) => url.pathname === '/team/tasks');

	const task = grid.locator(`[data-task-id="${fixture.ids.task}"]`);
	await expect(task).toBeVisible();
	await expect(task).toContainText(fixture.names.task);

	await trigger.click();
	await expect(search).toBeVisible();
	await expect(search).toHaveValue('');
});

test('opening a teammate from Command keeps their profile in Recently opened', async ({ app, page, mock, fixture }) => {
	await overrideRuntimeEnv(page, { NEXT_PUBLIC_TASK_VIEWS_ENABLED: 'true' });
	await app('/work-diary', { scenario: { manager: false } });
	const trigger = page.getByRole('button', { name: 'Command', exact: true });
	const search = page.getByPlaceholder('Type a command or search');
	const name = fixture.names.teammate;
	const profile = (url: URL) =>
		url.pathname === '/profile/' + fixture.ids.teammateUser && url.searchParams.get('name') === name;
	const result = (group: string) =>
		page
			.getByRole('group', { name: group, exact: true })
			.getByRole('option')
			.filter({ has: page.getByText(name, { exact: true }) });
	await trigger.click();
	await search.fill(name);
	await result('People').click();
	await expect(page).toHaveURL(profile);
	await expect(search).toBeHidden();
	await expect(page.getByRole('tab', { name: /^Unassigned/ }).first()).toBeVisible();
	await page.goBack();
	await expect(page).toHaveURL((url) => url.pathname === '/work-diary');
	await page.reload({ waitUntil: 'domcontentloaded' });
	await trigger.click();
	await expect(search).toHaveValue('');
	await result('Recently opened').click();
	await expect(page).toHaveURL(profile);
	await expect(page.getByRole('tab', { name: /^Unassigned/ }).first()).toBeVisible();
	expect((await mock.calls('/api/chat/conversations')).filter((req) => req.method === 'POST')).toEqual([]);
});

test('opening a seventh item in Command drops only the oldest recent entry', async ({ app, fixture, page }) => {
	await overrideRuntimeEnv(page, { NEXT_PUBLIC_TASK_VIEWS_ENABLED: 'true' });
	await app('/work-diary', { scenario: { manager: false } });

	const trigger = page.getByRole('button', { name: 'Command', exact: true });
	const search = page.getByPlaceholder('Type a command or search');
	const group = (name: string) => page.getByRole('group', { name, exact: true });
	const seed = [
		{ kind: 'page', id: 'work-diary', title: 'Work diary', href: '/work-diary' },
		{ kind: 'page', id: 'projects', title: 'Projects', href: '/projects' },
		{ kind: 'page', id: 'calendar', title: 'Calendar', href: '/calendar' },
		{ kind: 'page', id: 'tasks', title: 'Tasks', href: '/team/tasks' },
		{ kind: 'page', id: 'task-views', title: 'Task views', href: '/views' },
		{ kind: 'page', id: 'settings', title: 'Settings', href: '/settings/personal/preferences' }
	] as const;

	await page.evaluate(({ key, items }) => localStorage.setItem(key, JSON.stringify(items)), {
		key: `palette:recent:${fixture.ids.user}`,
		items: seed
	});

	await page.reload({ waitUntil: 'domcontentloaded' });

	const expectRecentTitles = async (titles: readonly string[]) => {
		const options = group('Recently opened').getByRole('option');
		await expect(options).toHaveCount(titles.length);
		for (const [index, title] of titles.entries()) {
			await expect(options.nth(index).getByText(title, { exact: true })).toBeVisible();
		}
	};

	await trigger.click();
	await expect(search).toHaveValue('');
	await expectRecentTitles(seed.map((item) => item.title));

	const project = 'Fixture Project';
	const projectPath = `/projects/${fixture.ids.project}`;
	await search.fill(project);
	await group('Projects')
		.getByRole('option')
		.filter({ has: page.getByText(project, { exact: true }) })
		.click();
	await expect(search).toBeHidden();
	await expect(page).toHaveURL((url) => url.pathname === projectPath);
	await expect(page.getByText(project).first()).toBeVisible();

	await page.reload({ waitUntil: 'domcontentloaded' });
	await trigger.click();
	await expect(search).toHaveValue('');
	await expectRecentTitles([project, ...seed.slice(0, 5).map((item) => item.title)]);
	await group('Recently opened')
		.getByRole('option')
		.filter({ has: page.getByText(seed[0].title, { exact: true }) })
		.click();
	await expect(search).toBeHidden();
	await expect(page).toHaveURL((url) => url.pathname === seed[0].href);
});

test('recently opened in Command remembers the project and moves the reopened task to the top', async ({
	app,
	fixture,
	mock,
	page
}) => {
	await overrideRuntimeEnv(page, { NEXT_PUBLIC_TASK_VIEWS_ENABLED: 'true' });
	await app('/work-diary', { scenario: { manager: false } });
	const trigger = page.getByRole('button', { name: 'Command', exact: true });
	const search = page.getByPlaceholder('Type a command or search');
	const group = (name: string) => page.getByRole('group', { name, exact: true });
	const chooseResult = async (groupName: string, title: string) => {
		await trigger.click();
		await search.fill(title);
		await group(groupName)
			.getByRole('option')
			.filter({ has: page.getByText(title, { exact: true }) })
			.click();
		await expect(search).toBeHidden();
	};
	const task = fixture.names.task;
	const project = 'Fixture Project';
	const taskPath = '/task/' + fixture.ids.task;
	const projectPath = '/projects/' + fixture.ids.project;
	await chooseResult('Tasks', task);
	await expect(page).toHaveURL((url) => url.pathname === taskPath);
	await chooseResult('Projects', project);
	await expect(page).toHaveURL((url) => url.pathname === projectPath);

	await page.reload({ waitUntil: 'domcontentloaded' });
	await trigger.click();
	await expect(search).toHaveValue('');
	const recent = group('Recently opened').getByRole('option');
	await expect(recent).toHaveCount(2);
	await expect(recent.nth(0).getByText(project, { exact: true })).toBeVisible();
	await expect(recent.nth(1).getByText(task, { exact: true })).toBeVisible();
	await recent.nth(1).click();
	await expect(search).toBeHidden();
	await expect(page).toHaveURL((url) => url.pathname === taskPath);
	await page.reload({ waitUntil: 'domcontentloaded' });
	await trigger.click();
	await expect(search).toHaveValue('');
	await expect(recent).toHaveCount(2);
	await expect(recent.nth(0).getByText(task, { exact: true })).toBeVisible();
	await expect(recent.nth(1).getByText(project, { exact: true })).toBeVisible();
	expect((await mock.calls('/api/timesheet/timer/')).filter((request) => request.method === 'POST')).toEqual([]);
});

test('toggling the system theme in Command keeps the explicit choice after reload', async ({ app, page }) => {
	await page.emulateMedia({ colorScheme: 'dark' });
	await app('/settings/personal/preferences', { scenario: { manager: false } });
	const group = page.getByRole('group', { name: 'Theme', exact: true });
	const choice = group.locator('input:checked');
	const html = page.locator('html');
	const expectAppearance = async (preference: string, rendered: 'light' | 'dark') => {
		await expect(choice).toHaveValue(preference);
		await expect(html).toHaveClass(new RegExp('(^|\\s)' + rendered + '(\\s|$)'));
		await expect(html).toHaveCSS('color-scheme', rendered);
	};
	await expectAppearance('system', 'dark');
	await page.getByRole('button', { name: 'Command', exact: true }).click();
	const search = page.getByPlaceholder('Type a command or search');
	await search.fill('Toggle theme');
	await page
		.getByRole('option')
		.filter({ has: page.getByText('Toggle theme', { exact: true }) })
		.click();
	await expect(search).toBeHidden();
	await expectAppearance('light', 'light');
	await page.reload({ waitUntil: 'domcontentloaded' });
	await expectAppearance('light', 'light');
	await group
		.locator('label')
		.filter({ has: page.getByText('System', { exact: true }) })
		.click();
	await expectAppearance('system', 'dark');
});

test('Command keeps a recently opened task in this tab when its history cannot be saved', async ({
	app,
	fixture,
	page
}) => {
	await overrideRuntimeEnv(page, { NEXT_PUBLIC_TASK_VIEWS_ENABLED: 'true' });
	await app('/work-diary', { scenario: { manager: false } });
	const trigger = page.getByRole('button', { name: 'Command', exact: true });
	const search = page.getByPlaceholder('Type a command or search');
	const group = (name: string) => page.getByRole('group', { name, exact: true });
	const recent = group('Recently opened').getByRole('option');
	const open = async (groupName: string, title: string) => {
		await trigger.click();
		await search.fill(title);
		await group(groupName)
			.getByRole('option')
			.filter({ has: page.getByText(title, { exact: true }) })
			.click();
		await expect(search).toBeHidden();
	};
	const task = fixture.names.task;
	const project = 'Fixture Project';
	const recentKey = `palette:recent:${fixture.ids.user}`;
	const projectPath = '/projects/' + fixture.ids.project;
	await open('Projects', project);
	await expect(page).toHaveURL((url) => url.pathname === projectPath);
	await expect
		.poll(() => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '[]'), recentKey))
		.toEqual([expect.objectContaining({ title: project, href: projectPath })]);
	const documentStart = await page.evaluate((key) => {
		const original = Storage.prototype.setItem;
		Storage.prototype.setItem = function (this: Storage, name: string, value: string) {
			if (this === localStorage && name === key) {
				performance.mark('recent-storage-full');
				throw new DOMException('Storage is full', 'QuotaExceededError');
			}
			return original.call(this, name, value);
		};
		return performance.timeOrigin;
	}, recentKey);
	await open('Tasks', task);
	await expect(page).toHaveURL((url) => url.pathname === '/task/' + fixture.ids.task);
	expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentStart);
	expect(await page.evaluate(() => performance.getEntriesByName('recent-storage-full').length)).toBeGreaterThan(0);
	await trigger.click();
	await expect(recent).toHaveCount(2);
	await expect(recent.nth(0).getByText(task, { exact: true })).toBeVisible();
	await expect(recent.nth(1).getByText(project, { exact: true })).toBeVisible();
	await page.reload({ waitUntil: 'domcontentloaded' });
	await trigger.click();
	await expect(recent).toHaveCount(1);
	await expect(recent.nth(0).getByText(project, { exact: true })).toBeVisible();
	await recent.nth(0).click();
	await expect(page).toHaveURL((url) => url.pathname === projectPath);
	await expect(page.getByRole('heading', { name: project, exact: true })).toBeVisible();
});
