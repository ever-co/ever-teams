import { expect, test } from '../../fixtures';
import { APP_ORIGIN, MOCK_ORIGIN } from '../../test-servers';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

test('copying a meeting link from the phone account menu includes the selected teammate', async ({
	app,
	page,
	context,
	fixture
}) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: APP_ORIGIN });
	const chosenName = 'Robin Vale';
	// The two fixture teammates share a first name. Give the selected person a distinct room-name component.
	await page.route(
		(url) =>
			url.origin === new URL(MOCK_ORIGIN).origin &&
			(url.pathname === '/api/organization-team' ||
				url.pathname === '/api/organization-team/' + fixture.ids.teamA),
		async (route) => {
			if (route.request().method() !== 'GET') return route.fallback();
			const response = await route.fetch();
			const payload = await response.json();
			type Team = { members?: Array<{ employee?: { user?: { id: string; name: string } } }> };
			const teams: Team[] = Array.isArray(payload.items) ? payload.items : [payload];
			for (const team of teams) {
				for (const member of team.members ?? []) {
					const user = member.employee?.user;
					if (user?.id === fixture.ids.teammateUser) user.name = chosenName;
				}
			}
			return route.fulfill({ response, json: payload });
		}
	);
	await app('/team/tasks', { scenario: { manager: false } });
	await page.getByRole('button', { name: 'Account menu', exact: true }).tap();
	await page.getByRole('button', { name: 'Collaborate', exact: true }).tap();
	const dialog = page
		.getByRole('dialog')
		.filter({ has: page.getByRole('heading', { name: 'Collaborate', exact: true }) });
	const roomLink = dialog
		.locator('section')
		.filter({ has: page.getByRole('heading', { name: 'Room link', exact: true }) })
		.locator('span[title]');
	await expect(dialog.getByText('Just you', { exact: true })).toBeVisible();
	await expect(roomLink).toHaveAttribute('title', /\/meet\/livekit\?roomName=/);
	const initialLink = new URL((await roomLink.getAttribute('title'))!);
	await dialog.getByRole('textbox', { name: 'Search teammates' }).fill(chosenName);
	const teammate = dialog.getByRole('checkbox').filter({ has: page.getByText(chosenName, { exact: true }) });
	await teammate.tap();
	await expect(teammate).toBeChecked();
	await expect(dialog.getByText('You and 1 teammate', { exact: true })).toBeVisible();
	await dialog.getByRole('button', { name: 'Copy link', exact: true }).tap();
	await expect(dialog.getByRole('button', { name: 'Copied', exact: true })).toBeVisible();
	const copied = new URL(await page.evaluate(() => navigator.clipboard.readText()));
	await expect(roomLink).toHaveAttribute('title', copied.href);
	expect(copied.origin).toBe(APP_ORIGIN);
	expect(copied.pathname).toBe('/meet/livekit');
	const roomName = (url: URL) => Buffer.from(url.searchParams.get('roomName') ?? '', 'base64').toString('utf8');
	const before = roomName(initialLink);
	const team = fixture.names.teamA
		.split(/\s+/)
		.map((word) => word[0].toUpperCase() + word.slice(1).toLowerCase())
		.join('');
	expect(before.slice(0, -10)).toBe(team + '-');
	expect(before.slice(-10)).toMatch(/^[\w-]{10}$/);
	const firstName = 'Robin';
	expect(roomName(copied)).toBe(team + '-' + firstName + '-' + before.slice(-10));
	await expect(page).toHaveURL((url) => url.pathname === '/team/tasks');
});

test('clearing the meeting participants opens a personal board in the same phone tab', async ({
	app,
	page,
	context,
	fixture
}) => {
	await app('/team/tasks', { scenario: { manager: false } });

	let popupCount = 0;
	let invitationWriteCount = 0;

	context.on('page', () => {
		popupCount += 1;
	});

	context.on('request', (request) => {
		if (
			request.method() === 'POST' &&
			new URL(request.url()).pathname.endsWith('/api/employee-notification/board-invitation')
		) {
			invitationWriteCount += 1;
		}
	});

	await page.getByRole('button', { name: 'Account menu', exact: true }).tap();
	await page.getByRole('button', { name: 'Collaborate', exact: true }).tap();

	const dialog = page.getByRole('dialog').filter({
		has: page.getByRole('heading', { name: 'Collaborate', exact: true })
	});

	const teammate = dialog
		.getByRole('checkbox')
		.filter({ has: page.getByText(fixture.names.teammate, { exact: true }) });
	await teammate.tap();
	await expect(teammate).toBeChecked();

	await expect(dialog.getByText('You and 1 teammate', { exact: true })).toBeVisible();

	await dialog
		.getByRole('tablist', { name: 'Session type', exact: true })
		.getByRole('tab', { name: 'Whiteboard', exact: true })
		.tap();

	await dialog.getByRole('button', { name: 'Clear', exact: true }).tap();
	await expect(teammate).not.toBeChecked();
	await expect(dialog.getByText('Just you', { exact: true })).toBeVisible();

	await dialog.getByRole('button', { name: 'Open whiteboard', exact: true }).tap();

	await page.waitForURL(APP_ORIGIN + '/board', { timeout: 60_000 });
	expect(context.pages()).toHaveLength(1);

	await expect(page.locator('.excalidraw__canvas.static')).toBeVisible({ timeout: 30_000 });

	await page.locator('.excalidraw .App-toolbar .ToolIcon[title*="Rectangle"]').tap();

	await expect(
		page.locator('.excalidraw .App-toolbar .ToolIcon[title*="Rectangle"] input[type="radio"]')
	).toBeChecked();

	expect(popupCount).toBe(0);
	expect(invitationWriteCount).toBe(0);
});

test('starting a meeting with clipboard access denied shows the teammate and room link', async ({
	app,
	page,
	fixture,
	context
}) => {
	await context.grantPermissions([], { origin: APP_ORIGIN });
	await page.route(
		(url) => url.origin === APP_ORIGIN && url.pathname === '/api/livekit',
		async (route) => {
			if (route.request().method() !== 'GET') return route.fallback();
			return route.fulfill({ json: { token: 'synthetic-livekit-token' } });
		}
	);
	await app('/team/tasks', { scenario: { manager: false } });
	expect(
		await page.evaluate(
			async () => (await navigator.permissions.query({ name: 'clipboard-write' as PermissionName })).state
		)
	).toBe('denied');
	await page.getByRole('button', { name: 'Account menu', exact: true }).tap();
	await page.getByRole('button', { name: 'Collaborate', exact: true }).tap();
	const dialog = page
		.getByRole('dialog')
		.filter({ has: page.getByRole('heading', { name: 'Collaborate', exact: true }) });
	const teammate = dialog
		.getByRole('checkbox')
		.filter({ has: page.getByText(fixture.names.teammate, { exact: true }) });
	await teammate.tap();
	await expect(teammate).toBeChecked();
	await expect(dialog.getByText('You and 1 teammate', { exact: true })).toBeVisible();
	const link = dialog
		.locator('section')
		.filter({ has: page.getByRole('heading', { name: 'Room link', exact: true }) })
		.locator('span[title]');
	await expect(link).toHaveAttribute('title', /\/meet\/livekit\?roomName=/);
	const expected = new URL((await link.getAttribute('title'))!);
	expect(expected.origin).toBe(APP_ORIGIN);
	const info = page.locator('[data-sonner-toast]').filter({
		has: page.getByText('Send it to ' + fixture.names.teammate + ' so they can join.', { exact: true })
	});
	const [answer] = await Promise.all([
		page.waitForResponse((r) => {
			const url = new URL(r.url());
			return (
				url.origin === APP_ORIGIN &&
				url.pathname === '/api/livekit' &&
				r.request().method() === 'GET' &&
				url.searchParams.get('roomName') === expected.searchParams.get('roomName')
			);
		}),
		Promise.all([
			expect(info.getByText(expected.href, { exact: true })).toBeVisible(),
			dialog.getByRole('button', { name: 'Start meeting', exact: true }).tap()
		])
	]);
	expect(answer.ok()).toBe(true);
	await expect(page).toHaveURL(expected.href);
	await expect(page.getByTestId('meet-join-now')).toBeVisible({ timeout: 30_000 });
	expect(context.pages()).toHaveLength(1);
});

test('opening a shared whiteboard on a phone invites only the chosen teammate', async ({
	app,
	page,
	context,
	fixture
}) => {
	const inviteUrl = MOCK_ORIGIN + '/api/employee-notification/board-invitation';
	const inviteBodies: unknown[] = [];
	await page.route(inviteUrl, async (route) => {
		const req = route.request();
		if (req.method() !== 'POST') return route.fallback();
		inviteBodies.push(req.postDataJSON());
		return route.fulfill({ status: 201, json: { invited: 1 } });
	});
	// The lane's board app address is loopback. Serve its landing document without starting another board service.
	await context.route(
		(url) => url.origin === APP_ORIGIN && url.pathname === '/' && url.searchParams.has('live'),
		async (route) => {
			if (!route.request().isNavigationRequest()) return route.fallback();
			return route.fulfill({
				contentType: 'text/html',
				body: '<!doctype html><title>Shared whiteboard fixture</title>'
			});
		}
	);
	await app('/team/tasks', { scenario: { manager: false } });
	await page.getByRole('button', { name: 'Account menu', exact: true }).tap();
	await page.getByRole('button', { name: 'Collaborate', exact: true }).tap();
	const dialog = page
		.getByRole('dialog')
		.filter({ has: page.getByRole('heading', { name: 'Collaborate', exact: true }) });
	const teammate = dialog
		.getByRole('checkbox')
		.filter({ has: page.getByText(fixture.names.teammate, { exact: true }) });
	await teammate.tap();
	await expect(teammate).toBeChecked();
	await dialog.getByRole('tab', { name: 'Whiteboard', exact: true }).tap();
	await expect(dialog.getByText('You and 1 teammate', { exact: true })).toBeVisible();
	expect(inviteBodies).toEqual([]);
	const [board, accepted] = await Promise.all([
		context.waitForEvent('page'),
		page.waitForResponse(
			(resp) =>
				resp.request().frame() === page.mainFrame() &&
				resp.request().method() === 'POST' &&
				resp.url() === inviteUrl
		),
		dialog.getByRole('button', { name: 'Open whiteboard', exact: true }).tap()
	]);
	expect(accepted.status()).toBe(201);
	expect(await accepted.json()).toEqual({ invited: 1 });
	await expect(board).toHaveTitle('Shared whiteboard fixture');
	const target = new URL(board.url());
	expect(target.origin).toBe(APP_ORIGIN);
	expect(target.searchParams.get('origin')).toBe(APP_ORIGIN);
	expect(target.searchParams.get('live')).toBe('true');
	expect(Buffer.from(target.searchParams.get('members') ?? '', 'base64').toString('utf8')).toBe(
		fixture.ids.teammateUser
	);
	await expect(page).toHaveURL((url) => url.pathname === '/team/tasks');
	await expect(dialog).toBeHidden();
	expect(context.pages()).toHaveLength(2);
	expect(inviteBodies).toEqual([
		{
			organizationId: fixture.ids.organizationA,
			tenantId: fixture.ids.tenantA,
			organizationTeamId: fixture.ids.teamA,
			receiverEmployeeIds: [fixture.ids.teammateEmployee]
		}
	]);
});
