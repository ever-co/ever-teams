import { expect, test } from '../../fixtures';
import { overrideRuntimeEnv } from '../../helpers';
import { APP_ORIGIN, MOCK_ORIGIN } from '../../test-servers';

test('replacing the sixth launcher pin keeps the new app pinned after reload', async ({ app, page }) => {
	const ids = ['platform', 'works', 'teams', 'gauzy', 'rec', 'traduora', 'demand'];
	await overrideRuntimeEnv(page, {
		NEXT_PUBLIC_EVER_APP_LINKS: ids.map((id) => `${id}=${MOCK_ORIGIN}/${id}`).join(',')
	});
	await app('/', { scenario: { manager: false } });

	const launcher = page.getByRole('button', { name: 'App Launcher', exact: true });
	const menu = page.getByRole('menu', { name: 'App Launcher', exact: true });
	const manageLink = menu.getByRole('menuitem', { name: 'Manage apps', exact: true });
	const settings = page.locator('#manage-apps');
	const ever = settings.getByRole('list', { name: 'Ever apps', exact: true });
	const pinned = settings.getByRole('list', { name: 'Pinned', exact: true });
	const pin = (name: string) => ({ name: `Pin ${name}`, exact: true });

	const builtins = ['Ever Platform', 'Ever Works', 'Ever Teams', 'Ever Gauzy', 'Ever Rec', 'Ever Traduora'];
	const demand = 'Ever Demand';
	const swappedOut = 'Ever Traduora';

	await launcher.click();
	await manageLink.click();

	for (const name of builtins) {
		await ever.getByRole('checkbox', pin(name)).click();
		await expect(pinned.getByRole('checkbox', pin(name))).toBeChecked();
	}

	await expect(ever.getByRole('checkbox', pin(demand))).toBeDisabled();

	await pinned.getByRole('checkbox', pin(swappedOut)).click();
	await expect(pinned.getByRole('checkbox', pin(swappedOut))).toHaveCount(0);
	await expect(ever.getByRole('checkbox', pin(demand))).toBeEnabled();
	await ever.getByRole('checkbox', pin(demand)).click();
	await expect(pinned.getByRole('checkbox', pin(demand))).toBeChecked();

	await page.reload({ waitUntil: 'domcontentloaded' });
	await launcher.click();
	await expect(manageLink).toBeVisible();

	const pinnedMenu = menu.getByRole('group', { name: 'Pinned', exact: true });
	await expect(pinnedMenu.getByRole('menuitem')).toHaveCount(6);
	for (const name of [...builtins.slice(0, -1), demand]) {
		await expect(pinnedMenu.getByText(name, { exact: true })).toBeVisible();
	}
	await expect(pinnedMenu.getByText(swappedOut, { exact: true })).toHaveCount(0);

	await manageLink.click();
	await expect(pinned.getByRole('checkbox', pin(demand))).toBeChecked();
	await expect(pinned.getByRole('checkbox', pin(swappedOut))).toHaveCount(0);
	await expect(ever.getByRole('checkbox', pin(swappedOut))).not.toBeChecked();
});

test('moving a pinned launcher shortcut', async ({ app, page }) => {
	await overrideRuntimeEnv(page, { NEXT_PUBLIC_EVER_APP_LINKS: 'gauzy=' + MOCK_ORIGIN });
	await app('/', { scenario: { manager: false } });

	const name1 = 'First pinned shortcut';
	const name2 = 'Second pinned shortcut';
	const url1 = APP_ORIGIN + '/settings/personal/preferences';
	const url2 = APP_ORIGIN + '/work-diary';

	const launcher = page.getByRole('button', { name: 'App Launcher', exact: true });
	const menu = page.getByRole('menu', { name: 'App Launcher', exact: true });
	const manage = page.locator('#manage-apps');

	const openSettings = async () => {
		await launcher.click();
		await menu.getByRole('menuitem', { name: 'Manage apps', exact: true }).click();
		await expect(page).toHaveURL(
			(url) => url.pathname === '/settings/personal/preferences' && url.hash === '#manage-apps'
		);
	};

	const addCustomApp = async (name: string, address: string) => {
		await manage.getByRole('textbox', { name: 'Name', exact: true }).fill(name);
		await manage.getByRole('textbox', { name: 'Address', exact: true }).fill(address);
		await manage.getByRole('button', { name: 'Add app', exact: true }).click();

		const pin = { name: 'Pin ' + name, exact: true };
		await manage.getByRole('list', { name: 'Your apps', exact: true }).getByRole('checkbox', pin).click();
		await expect(
			manage.getByRole('list', { name: 'Pinned', exact: true }).getByRole('checkbox', pin)
		).toBeChecked();
	};

	await openSettings();
	await addCustomApp(name1, url1);
	await addCustomApp(name2, url2);

	const movedHandle = manage
		.getByRole('list', { name: 'Pinned', exact: true })
		.getByRole('button', { name: 'Drag to reorder ' + name2, exact: true });

	const handles = manage
		.getByRole('list', { name: 'Pinned', exact: true })
		.getByRole('button', { name: /^Drag to reorder/ });
	await expect(handles.nth(0)).toHaveAccessibleName('Drag to reorder ' + name1);
	await expect(handles.nth(1)).toHaveAccessibleName('Drag to reorder ' + name2);
	await movedHandle.press('Alt+ArrowUp');

	await expect(manage.getByRole('status')).toHaveText(name2 + ' moved to place 1');
	await expect(movedHandle).toBeFocused();

	await page.reload({ waitUntil: 'domcontentloaded' });
	await launcher.click();

	const pinnedMenu = menu.getByRole('group', { name: 'Pinned', exact: true });
	const movedMenuItem = pinnedMenu.getByRole('menuitem').filter({ has: page.getByText(name2, { exact: true }) });
	const firstMenuItem = pinnedMenu.getByRole('menuitem').filter({ has: page.getByText(name1, { exact: true }) });

	await expect(movedMenuItem).toHaveCount(1);
	await expect(firstMenuItem).toHaveCount(1);
	await expect(movedMenuItem).toHaveAttribute('href', url2);
	await expect(firstMenuItem).toHaveAttribute('href', url1);

	await expect(pinnedMenu.getByRole('menuitem').nth(0)).toHaveAttribute('href', url2);
	await expect(pinnedMenu.getByRole('menuitem').nth(1)).toHaveAttribute('href', url1);
	await movedMenuItem.click();
	await expect(page).toHaveURL(url2);
	await expect(page.getByRole('heading', { name: 'Work diary', level: 1 })).toBeVisible();
});

test('restoring a hidden app shows it in the launcher with its former pin cleared', async ({ app, page }) => {
	await overrideRuntimeEnv(page, { NEXT_PUBLIC_EVER_APP_LINKS: 'gauzy=' + MOCK_ORIGIN });
	await app('/', { scenario: { manager: false } });
	const launcher = page.getByRole('button', { name: 'App Launcher', exact: true });
	const menu = page.getByRole('menu', { name: 'App Launcher', exact: true });
	const manageLink = menu.getByRole('menuitem', { name: 'Manage apps', exact: true });
	const settings = page.locator('#manage-apps');
	const ever = settings.getByRole('list', { name: 'Ever apps', exact: true });
	const pinned = settings.getByRole('list', { name: 'Pinned', exact: true });
	const show = { name: 'Show Ever Gauzy', exact: true };
	const pin = { name: 'Pin Ever Gauzy', exact: true };
	await launcher.click();
	await manageLink.click();
	await ever.getByRole('checkbox', pin).click();
	await expect(pinned.getByRole('checkbox', pin)).toBeChecked();
	await pinned.getByRole('checkbox', show).click();
	await expect(pinned.getByRole('checkbox', pin)).toHaveCount(0);
	await expect(ever.getByRole('checkbox', show)).not.toBeChecked();

	await page.reload({ waitUntil: 'domcontentloaded' });
	await launcher.click();
	await expect(manageLink).toBeVisible();
	await expect(menu.getByText('Ever Gauzy', { exact: true })).toHaveCount(0);
	await manageLink.click();
	await expect(ever.getByRole('checkbox', show)).not.toBeChecked();
	await ever.getByRole('checkbox', show).click();
	await expect(ever.getByRole('checkbox', show)).toBeChecked();
	await expect(ever.getByRole('checkbox', pin)).not.toBeChecked();

	await page.reload({ waitUntil: 'domcontentloaded' });
	await launcher.click();
	const appItem = menu.getByRole('menuitem').filter({ has: page.getByText('Ever Gauzy', { exact: true }) });
	const everItems = menu.getByRole('group', { name: 'Ever apps', exact: true }).getByRole('menuitem');
	await expect(appItem.and(everItems)).toBeVisible();
	await expect(appItem).toHaveCount(1);
});

test('a pinned custom app opens Work diary and stays removed after reload', async ({ app, page }) => {
	await overrideRuntimeEnv(page, { NEXT_PUBLIC_EVER_APP_LINKS: 'gauzy=' + MOCK_ORIGIN });
	await app('/', { scenario: { manager: false } });
	const name = 'Diary shortcut';
	const diaryUrl = APP_ORIGIN + '/work-diary';
	const launcher = page.getByRole('button', { name: 'App Launcher', exact: true });
	const menu = page.getByRole('menu', { name: 'App Launcher', exact: true });
	const openSettings = async () => {
		await launcher.click();
		await menu.getByRole('menuitem', { name: 'Manage apps', exact: true }).click();
		await expect(page).toHaveURL(
			(url) => url.pathname === '/settings/personal/preferences' && url.hash === '#manage-apps'
		);
	};
	await openSettings();
	const manage = page.locator('#manage-apps');
	await manage.getByRole('textbox', { name: 'Name', exact: true }).fill(name);
	await manage.getByRole('textbox', { name: 'Address', exact: true }).fill(diaryUrl);
	await manage.getByRole('button', { name: 'Add app', exact: true }).click();
	const pin = { name: 'Pin ' + name, exact: true };
	await manage.getByRole('list', { name: 'Your apps', exact: true }).getByRole('checkbox', pin).click();
	await expect(manage.getByRole('list', { name: 'Pinned', exact: true }).getByRole('checkbox', pin)).toBeChecked();

	await page.reload({ waitUntil: 'domcontentloaded' });
	await launcher.click();
	const pinned = menu.getByRole('group', { name: 'Pinned', exact: true });
	const shortcut = pinned.getByRole('menuitem').filter({ has: page.getByText(name, { exact: true }) });
	await expect(shortcut).toHaveAttribute('href', diaryUrl);
	await shortcut.click();
	await expect(page).toHaveURL(diaryUrl);
	await expect(page.getByRole('heading', { name: 'Work diary', level: 1 })).toBeVisible();

	await openSettings();
	await manage.getByRole('button', { name: 'Remove ' + name, exact: true }).click();
	await expect(manage.getByText(name, { exact: true })).toHaveCount(0);
	await page.reload({ waitUntil: 'domcontentloaded' });
	await launcher.click();
	await expect(menu.getByText('Ever Gauzy', { exact: true })).toBeVisible();
	await expect(menu.getByText(name, { exact: true })).toHaveCount(0);
});

test('correcting a custom app address keeps its name and opens the saved destination after reload', async ({
	app,
	page
}) => {
	await overrideRuntimeEnv(page, { NEXT_PUBLIC_EVER_APP_LINKS: 'gauzy=' + MOCK_ORIGIN });
	await app('/', { scenario: { manager: false } });
	const launcher = page.getByRole('button', { name: 'App Launcher', exact: true });
	const menu = page.getByRole('menu', { name: 'App Launcher', exact: true });
	await launcher.click();
	await menu.getByRole('menuitem', { name: 'Manage apps', exact: true }).click();

	const settings = page.locator('#manage-apps');
	const name = settings.getByRole('textbox', { name: 'Name', exact: true });
	const address = settings.getByRole('textbox', { name: 'Address', exact: true });
	const add = settings.getByRole('button', { name: 'Add app', exact: true });
	const title = 'My diary';
	const url = APP_ORIGIN + '/work-diary';
	const saved = settings.getByRole('button', { name: 'Remove ' + title, exact: true });
	await name.fill(title);
	await address.fill('work diary');
	await add.click();
	const error = 'Enter a web address that starts with https:// or http://.';
	await expect(settings.getByRole('alert')).toHaveText(error);
	await expect(address).toHaveAttribute('aria-invalid', 'true');
	await expect(address).toHaveAccessibleDescription(error);
	await expect(name).toHaveValue(title);
	await expect(address).toHaveValue('work diary');
	await expect(saved).toHaveCount(0);

	await address.fill(url);
	await add.click();
	await expect(saved).toHaveCount(1);
	await expect(settings.getByRole('alert')).toHaveCount(0);
	await expect(address).not.toHaveAttribute('aria-invalid', 'true');
	await expect(address).toHaveValue('');
	await expect(name).toHaveValue('');
	await page.reload({ waitUntil: 'domcontentloaded' });
	await launcher.click();
	const shortcut = menu.getByRole('menuitem').filter({ has: page.getByText(title, { exact: true }) });
	await expect(shortcut).toHaveCount(1);
	await expect(shortcut).toHaveAttribute('href', url);
	await shortcut.click();
	await expect(page).toHaveURL(url);
	await expect(page.getByRole('heading', { name: 'Work diary', level: 1 })).toBeVisible();
});
