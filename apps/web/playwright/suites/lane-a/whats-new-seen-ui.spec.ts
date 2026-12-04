import { expect, test } from '../../fixtures';
import { stubNextAuthSession } from '../../helpers';
import { APP_ORIGIN, MOCK_ORIGIN } from '../../test-servers';

test('reading a product update clears the other tab and flags only newer entries on reload', async ({
	app,
	page,
	context
}) => {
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
	const items = [first];
	await context.route(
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
