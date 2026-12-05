import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from '../../fixtures';
import { stubNextAuthSession } from '../../helpers';
import { APP_ORIGIN, MOCK_ORIGIN } from '../../test-servers';

const first = {
	id: 'first',
	title: 'First product update',
	content: 'A new dashboard.',
	date: '2026-10-01',
	platform: 'ever-teams',
	isFeature: false
};
const second = {
	...first,
	id: 'second',
	title: 'Second product update',
	content: 'New reporting options.',
	date: '2026-10-02'
};

async function serveUpdates(target: Page | BrowserContext, items: (typeof first)[]) {
	await target.route(
		(url) => url.origin === MOCK_ORIGIN && url.pathname === '/api/changelog',
		async (route) => {
			const request = route.request();
			const headers = {
				'Access-Control-Allow-Origin': APP_ORIGIN,
				'Access-Control-Allow-Credentials': 'true',
				'Access-Control-Allow-Methods': 'GET, OPTIONS',
				'Access-Control-Allow-Headers': request.headers()['access-control-request-headers'] ?? 'Content-Type'
			};
			if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
			const query = new URL(request.url()).searchParams;
			const matching = items.filter(
				(item) => item.platform === query.get('platform') && String(item.isFeature) === query.get('isFeature')
			);
			return route.fulfill({ headers, json: { items: matching } });
		}
	);
}

test('reading an older list of product updates keeps newer updates marked as seen', async ({ app, page, context }) => {
	await serveUpdates(page, [first]);
	await app('/');
	await expect(page.getByTestId('whats-new-unseen-dot')).toBeVisible();

	const newer = await context.newPage();
	await serveUpdates(newer, [first, second]);
	await stubNextAuthSession(newer);
	await newer.goto(APP_ORIGIN + '/');

	const unseenButton = newer.getByRole('button', {
		name: "What's new (new updates)",
		exact: true
	});
	await unseenButton.click();
	await expect(newer.getByRole('dialog').getByRole('heading', { name: second.title })).toBeVisible();
	await expect(newer.getByTestId('whats-new-unseen-dot')).toHaveCount(0);
	await newer.keyboard.press('Escape');

	const olderButton = page.getByRole('button', { name: "What's new", exact: true });
	await expect(olderButton).toBeVisible();
	await olderButton.click();

	const olderPanel = page.getByRole('dialog', { name: "What's new" });
	await expect(olderPanel.getByRole('heading', { name: first.title })).toBeVisible();
	await expect(olderPanel.getByRole('heading', { name: second.title })).toHaveCount(0);

	await newer.reload();

	const seenButton = newer.getByRole('button', { name: "What's new", exact: true });
	await expect(seenButton.getByTestId('whats-new-unseen-dot')).toHaveCount(0);
	await seenButton.click();

	const list = newer.getByRole('dialog', { name: "What's new" }).getByRole('list');
	await expect(
		list.getByRole('listitem').filter({ has: newer.getByRole('heading', { name: first.title }) })
	).toBeVisible();
	await expect(
		list.getByRole('listitem').filter({ has: newer.getByRole('heading', { name: second.title }) })
	).toBeVisible();
	await expect(list.getByText('New', { exact: true })).toHaveCount(0);
});

test('opening About from product updates returns to the task list with the sheet closed', async ({
	app,
	page,
	fixture
}) => {
	await app('/team/tasks');

	const task = page.locator(`[data-task-id="${fixture.ids.task}"]`);
	await expect(task).toContainText(fixture.names.task);

	const trigger = page.getByRole('button', { name: "What's new" });
	await trigger.focus();
	await page.keyboard.press('Enter');

	const drawer = page.getByRole('dialog', { name: "What's new" });
	await expect(drawer).toBeVisible();

	const about = drawer.getByRole('link', { name: /^About/ });
	await expect(about).toHaveAttribute('href', '/about');
	for (let i = 0; i < 6 && !(await about.evaluate((link) => link === document.activeElement)); i++) {
		await page.keyboard.press('Tab');
	}
	await expect(about).toBeFocused();
	await page.keyboard.press('Enter');

	await expect(page).toHaveURL((url) => url.pathname === '/about');
	await expect(drawer).toBeHidden();

	await expect(page.getByRole('heading', { name: 'Version details', level: 2 })).toBeVisible();

	await page.goBack();
	await expect(page).toHaveURL((url) => url.pathname === '/team/tasks');

	await expect(task).toBeVisible();
	await expect(drawer).toBeHidden();
});

test('retrying product updates in the open panel marks the recovered update as seen', async ({ app, page }) => {
	const entry = {
		id: 'diary-update',
		title: 'Work diary improvements',
		content: 'Open your recorded time from the calendar.',
		date: '2026-10-03',
		platform: 'ever-teams',
		isFeature: false
	};
	let available = false;
	const feed = (url: URL) =>
		url.origin === MOCK_ORIGIN &&
		url.pathname === '/api/changelog' &&
		url.searchParams.get('platform') === entry.platform &&
		url.searchParams.get('isFeature') === String(entry.isFeature);
	await page.route(feed, async (route) => {
		const request = route.request();
		const headers = {
			'Access-Control-Allow-Origin': APP_ORIGIN,
			'Access-Control-Allow-Credentials': 'true',
			'Access-Control-Allow-Methods': 'GET, OPTIONS',
			'Access-Control-Allow-Headers': request.headers()['access-control-request-headers'] ?? 'Content-Type'
		};
		if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
		if (request.method() !== 'GET') return route.fallback();
		if (!available) return route.fulfill({ status: 503, headers, json: { message: 'Updates unavailable' } });
		return route.fulfill({ headers, json: { items: [entry] } });
	});
	const read = (status: number) =>
		page.waitForResponse(
			(response) =>
				feed(new URL(response.url())) && response.request().method() === 'GET' && response.status() === status
		);
	await Promise.all([read(503), app('/')]);
	const trigger = page.getByRole('button', { name: "What's new", exact: true });
	await trigger.click();
	const panel = page.getByRole('dialog', { name: "What's new" });
	await expect(panel.getByText('The latest updates could not be loaded.', { exact: true })).toBeVisible();
	available = true;
	await Promise.all([read(200), panel.getByRole('button', { name: 'Try again', exact: true }).click()]);
	const item = panel
		.getByRole('listitem')
		.filter({ has: page.getByRole('heading', { name: entry.title, exact: true }) });
	await expect(item.getByText(entry.content, { exact: true })).toBeVisible();
	await expect(item.getByText('New', { exact: true })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(panel).toBeHidden();
	await Promise.all([read(200), page.reload({ waitUntil: 'domcontentloaded' })]);
	await expect(trigger).toBeVisible();
	await expect(trigger.getByTestId('whats-new-unseen-dot')).toHaveCount(0);
	await trigger.click();
	await expect(item.getByText(entry.content, { exact: true })).toBeVisible();
	await expect(item.getByText('New', { exact: true })).toHaveCount(0);
});

test('reading a product update clears the other tab and flags only newer entries on reload', async ({
	app,
	page,
	context
}) => {
	const items = [first];
	await serveUpdates(context, items);
	await app('/');
	const peer = await context.newPage();
	await stubNextAuthSession(peer);
	await peer.goto(APP_ORIGIN + '/');
	const unseen = { name: "What's new (new updates)", exact: true };
	const firstButton = page.getByRole('button', unseen);
	const peerButton = peer.getByRole('button', unseen);
	await expect(firstButton.getByTestId('whats-new-unseen-dot')).toBeVisible();
	await expect(peerButton.getByTestId('whats-new-unseen-dot')).toBeVisible();

	await firstButton.click();
	const firstPanel = page.getByRole('dialog', { name: "What's new" });
	const firstItem = firstPanel
		.getByRole('listitem')
		.filter({ has: page.getByRole('heading', { name: first.title }) });
	await expect(firstItem.getByText('New', { exact: true })).toBeVisible();
	const seenButton = peer.getByRole('button', { name: "What's new", exact: true });
	await expect(seenButton).toBeVisible();
	await expect(seenButton.getByTestId('whats-new-unseen-dot')).toHaveCount(0);
	await page.keyboard.press('Escape');
	await expect(firstPanel).toBeHidden();

	items.push(second);
	await peer.reload();
	await expect(peerButton.getByTestId('whats-new-unseen-dot')).toBeVisible();
	await peerButton.click();
	const list = peer.getByRole('dialog', { name: "What's new" }).getByRole('list');
	const older = list.getByRole('listitem').filter({ has: peer.getByRole('heading', { name: first.title }) });
	const newer = list.getByRole('listitem').filter({ has: peer.getByRole('heading', { name: second.title }) });
	await expect(older).toBeVisible();
	await expect(older.getByText('New', { exact: true })).toHaveCount(0);
	await expect(newer.getByText('New', { exact: true })).toBeVisible();
});

test('opening a product update link in a new tab keeps the update and the task list in place', async ({
	app,
	page,
	context,
	fixture
}) => {
	const older = { ...first, learnMoreUrl: APP_ORIGIN + '/release-notes/october-one' };
	const newer = { ...second, learnMoreUrl: APP_ORIGIN + '/release-notes/october-two' };
	await serveUpdates(page, [newer, older]);
	const destinations: string[] = [];
	await context.route(
		(url) => url.href === older.learnMoreUrl || url.href === newer.learnMoreUrl,
		(route) => {
			const url = route.request().url();
			destinations.push(url);
			const title = url === older.learnMoreUrl ? 'October dashboard notes' : 'October planning notes';
			return route.fulfill({
				contentType: 'text/html; charset=utf-8',
				body: '<!doctype html><html lang="en"><title>' + title + '</title><h1>' + title + '</h1></html>'
			});
		}
	);
	await app('/team/tasks');
	const task = page.locator(`[data-task-id="${fixture.ids.task}"]`);
	await expect(task).toContainText(fixture.names.task);
	await page.getByRole('button', { name: "What's new (new updates)", exact: true }).click();
	const panel = page.getByRole('dialog', { name: "What's new", exact: true });
	const linkOf = (title: string) =>
		panel
			.getByRole('listitem')
			.filter({ has: page.getByRole('heading', { name: title, exact: true }) })
			.getByRole('link', { name: 'Learn more', exact: true });
	const chosen = linkOf(older.title);
	const originalDocument = await page.evaluate(() => performance.timeOrigin);
	await expect(linkOf(newer.title)).toHaveAttribute('href', newer.learnMoreUrl);
	await expect(chosen).toHaveAttribute('href', older.learnMoreUrl);
	await chosen.focus();
	await expect(chosen).toBeFocused();
	const [details] = await Promise.all([page.waitForEvent('popup'), page.keyboard.press('Enter')]);
	await expect(details).toHaveURL(older.learnMoreUrl);
	await expect(details.getByRole('heading', { name: 'October dashboard notes', exact: true })).toBeVisible();
	expect(destinations).toEqual([older.learnMoreUrl]);
	await expect(page).toHaveURL(APP_ORIGIN + '/team/tasks');
	await expect(panel).toBeVisible();
	expect(await page.evaluate(() => performance.timeOrigin)).toBe(originalDocument);
	await details.close();
	await expect(chosen).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(panel).toBeHidden();
	await expect(task).toBeVisible();
});
