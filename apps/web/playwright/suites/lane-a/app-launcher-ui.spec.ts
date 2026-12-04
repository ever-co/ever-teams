import { expect, test } from '../../fixtures';
import { overrideRuntimeEnv } from '../../helpers';
import { APP_ORIGIN, MOCK_ORIGIN } from '../../test-servers';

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
