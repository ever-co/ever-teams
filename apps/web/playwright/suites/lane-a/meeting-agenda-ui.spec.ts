import { text as readText } from 'node:stream/consumers';
import { expect, test, type Page } from '../../fixtures';
import { signInAndVisit } from '../../helpers';
import { APP_ORIGIN, MOCK_ORIGIN } from '../../test-servers';

const OWN_TITLE = 'Own Agenda Meeting';
const GUEST_TITLE = 'Guest Agenda Meeting';
const GUEST_HOST = 'Mira Cole';

const ownMeeting = {
	id: 'own-meeting',
	agenda: OWN_TITLE,
	startDateTime: '2027-01-15T14:00:00.000Z',
	endDateTime: '2027-01-15T15:00:00.000Z',
	location: `${APP_ORIGIN}/meet/jitsi?${new URLSearchParams({ room: Buffer.from('own-room').toString('base64') })}`
};

const guestMeeting = {
	id: 'guest-meeting',
	agenda: GUEST_TITLE,
	startDateTime: '2027-01-15T16:00:00.000Z',
	endDateTime: '2027-01-15T17:00:00.000Z',
	location: `${APP_ORIGIN}/meet/jitsi?${new URLSearchParams({ room: Buffer.from('guest-room').toString('base64') })}`,
	host: { name: GUEST_HOST }
};

async function serveAgenda(page: Page, hosted = [ownMeeting]) {
	await page.clock.setFixedTime(new Date('2027-01-15T10:00:00Z'));
	const root = '/api/employee-appointment';
	const invited = root + '/invited';
	const writes: string[] = [];
	page.on('request', (request) => {
		const url = new URL(request.url());
		if (
			url.origin === MOCK_ORIGIN &&
			(url.pathname === root || url.pathname.startsWith(root + '/')) &&
			!['GET', 'OPTIONS'].includes(request.method())
		)
			writes.push(request.method());
	});
	const headers = {
		'access-control-allow-origin': APP_ORIGIN,
		'access-control-allow-credentials': 'true',
		'access-control-allow-methods': 'GET, OPTIONS',
		'access-control-allow-headers': 'authorization,content-type,tenant-id,organization-id,organization-team-id'
	};
	await page.route(
		(url) => url.origin === MOCK_ORIGIN && [root, invited].includes(url.pathname),
		async (route) => {
			const req = route.request();
			if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
			if (req.method() !== 'GET') return route.fallback();
			const json =
				new URL(req.url()).pathname === invited
					? [...hosted, guestMeeting]
					: { items: hosted, total: hosted.length };
			return route.fulfill({ headers, json });
		}
	);
	return writes;
}

test('deleting a hosted meeting leaves the other invitation on the agenda', async ({ page, fixture }) => {
	const root = '/api/employee-appointment';
	const ownList = [ownMeeting];
	const deletedIds: string[] = [];
	const headers = {
		'access-control-allow-origin': APP_ORIGIN,
		'access-control-allow-credentials': 'true',
		'access-control-allow-methods': 'GET, DELETE, OPTIONS',
		'access-control-allow-headers': 'authorization,content-type,tenant-id,organization-id,organization-team-id'
	};

	const writes = await serveAgenda(page, ownList);

	await page.route(
		(url) => url.origin === MOCK_ORIGIN && url.pathname.startsWith(root),
		async (route) => {
			const request = route.request();
			if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
			if (request.method() !== 'DELETE') return route.fallback();

			const id = new URL(request.url()).pathname.split('/').pop() ?? '';
			deletedIds.push(id);

			if (id === ownMeeting.id) {
				ownList.length = 0;
			}

			return route.fulfill({ headers, json: { success: true } });
		}
	);

	await signInAndVisit(page, fixture, '/meet', { requireShell: false });

	const ownCard = page.getByTestId('scheduled-meeting').filter({ hasText: OWN_TITLE });
	const guestCard = page.getByTestId('scheduled-meeting').filter({ hasText: GUEST_TITLE });

	await expect(ownCard).toHaveCount(1);
	await expect(guestCard).toHaveCount(1);

	await ownCard.getByRole('button', { name: `Actions for ${OWN_TITLE}`, exact: true }).click();
	await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
	await page.getByRole('button', { name: 'Cancel meeting', exact: true }).click();

	await expect.poll(() => deletedIds).toEqual([ownMeeting.id]);
	await expect(ownCard).toHaveCount(0);
	await expect(guestCard).toBeVisible();

	await page.reload();

	await expect(page.getByTestId('scheduled-meeting')).toHaveCount(1);
	await expect(ownCard).toHaveCount(0);
	await expect(guestCard.getByText('Invited', { exact: true })).toBeVisible();
	expect(writes).toEqual(['DELETE']);
});

test('distinguishes hosted meetings from invitations on the same agenda', async ({ page, fixture }) => {
	const writes = await serveAgenda(page);
	await signInAndVisit(page, fixture, '/meet', { requireShell: false });
	const ownCard = page.getByTestId('scheduled-meeting').filter({ hasText: OWN_TITLE });
	const guestCard = page.getByTestId('scheduled-meeting').filter({ hasText: GUEST_TITLE });

	await expect(ownCard).toHaveCount(1);
	await expect(guestCard).toHaveCount(1);

	await expect(ownCard.getByText(`Host: ${fixture.names.user}`, { exact: true })).toBeVisible();
	await expect(ownCard.getByText('Invited', { exact: true })).toHaveCount(0);
	await expect(guestCard.getByText(`Host: ${GUEST_HOST}`, { exact: true })).toBeVisible();
	await expect(guestCard.getByText('Invited', { exact: true })).toBeVisible();

	await ownCard.getByRole('button', { name: `Actions for ${OWN_TITLE}`, exact: true }).click();

	await expect(page.getByRole('menuitem', { name: 'Start' })).toBeVisible();
	await expect(page.getByRole('menuitem', { name: 'Edit' })).toBeVisible();
	await expect(page.getByRole('menuitem', { name: 'Delete' })).toBeVisible();

	await page.keyboard.press('Escape');

	await guestCard.getByRole('button', { name: `Actions for ${GUEST_TITLE}`, exact: true }).click();

	await expect(page.getByRole('menuitem', { name: 'Join' })).toBeVisible();
	await expect(page.getByRole('menuitem', { name: 'Edit' })).toHaveCount(0);
	await expect(page.getByRole('menuitem', { name: 'Delete' })).toHaveCount(0);

	await page.keyboard.press('Escape');

	await page.getByRole('button', { name: /next day/i }).click();

	await expect(ownCard).toHaveCount(0);
	await expect(guestCard).toHaveCount(0);

	await page.getByRole('button', { name: /previous day/i }).click();

	await expect(ownCard).toHaveCount(1);
	await expect(guestCard).toHaveCount(1);
	expect(writes).toEqual([]);
});

// cspell:ignore DTEND DTSTART VCALENDAR VEVENT
test('an invited attendee downloads the meeting from their agenda', async ({ page, fixture }) => {
	const writes = await serveAgenda(page);
	await signInAndVisit(page, fixture, '/meet', { requireShell: false });
	const guestCard = page.getByTestId('scheduled-meeting').filter({ hasText: GUEST_TITLE });
	await expect(guestCard.getByText('Invited', { exact: true })).toBeVisible();
	await expect(guestCard.getByText('Host: ' + GUEST_HOST, { exact: true })).toBeVisible();
	await expect(page.getByTestId('scheduled-meeting').filter({ hasText: OWN_TITLE })).toBeVisible();
	const actions = guestCard.getByRole('button', { name: `Actions for ${GUEST_TITLE}`, exact: true });
	await actions.press('Enter');
	const exportItem = page.getByRole('menuitem', { name: 'Add to calendar', exact: true });
	const [download] = await Promise.all([page.waitForEvent('download'), exportItem.click()]);
	expect(download.suggestedFilename()).toBe('Guest-Agenda-Meeting.ics');
	const stream = await download.createReadStream();
	if (!stream) throw new Error('No calendar download');
	const lines = (await readText(stream))
		.replace(/\r\n[ \t]/g, '')
		.trimEnd()
		.split('\r\n');
	expect(lines.filter((line) => line === 'BEGIN:VEVENT')).toHaveLength(1);
	expect(lines).toEqual(
		expect.arrayContaining([
			'BEGIN:VCALENDAR',
			'BEGIN:VEVENT',
			`UID:${guestMeeting.id}@ever-teams`,
			`SUMMARY:${GUEST_TITLE}`,
			'DTSTART:20270115T160000Z',
			'DTEND:20270115T170000Z',
			`URL:${guestMeeting.location}`,
			'END:VEVENT',
			'END:VCALENDAR'
		])
	);
	expect(lines).not.toContain(`UID:${ownMeeting.id}@ever-teams`);
	await expect(guestCard).toBeVisible();
	expect(writes).toEqual([]);
});

test('copying a hosted meeting invitation and its room link keeps the agenda open', async ({
	page,
	fixture,
	context
}) => {
	const writes = await serveAgenda(page);
	await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: APP_ORIGIN });
	await signInAndVisit(page, fixture, '/meet', { requireShell: false });
	const agendaUrl = page.url();
	const card = page.getByTestId('scheduled-meeting').filter({ hasText: OWN_TITLE });
	const guest = page.getByTestId('scheduled-meeting').filter({ hasText: GUEST_TITLE });
	await expect(card.getByText('Host: ' + fixture.names.user, { exact: true })).toBeVisible();
	await expect(guest.getByText('Host: ' + GUEST_HOST, { exact: true })).toBeVisible();
	const actions = card.getByRole('button', { name: 'Actions for ' + OWN_TITLE, exact: true });
	const menu = page.getByRole('menu');
	const toasts = page.locator('[data-sonner-toast]');
	const when = await page.evaluate(
		({ startDateTime, endDateTime }) =>
			new Intl.DateTimeFormat('en', { dateStyle: 'full', timeStyle: 'short' }).formatRange(
				new Date(startDateTime),
				new Date(endDateTime)
			),
		ownMeeting
	);
	const invitation = OWN_TITLE + '\n' + when + '\nJoin: ' + ownMeeting.location;
	const clipboardMatches = (expected: string) =>
		page.evaluate(async (text) => (await navigator.clipboard.readText()).replace(/\r\n/g, '\n') === text, expected);
	await actions.click();
	await menu.getByRole('menuitem', { name: 'Copy invitation', exact: true }).click();
	await expect(toasts.filter({ hasText: 'Invitation copied' })).toBeVisible();
	expect(await clipboardMatches(invitation)).toBe(true);
	await actions.click();
	await menu.getByRole('menuitem', { name: 'Copy link', exact: true }).click();
	await expect(toasts.filter({ hasText: 'Link copied' })).toBeVisible();
	expect(await clipboardMatches(ownMeeting.location)).toBe(true);
	await expect(page).toHaveURL(agendaUrl);
	await expect(card).toBeVisible();
	expect(writes).toEqual([]);
});

test('picking a meeting day from the next month shows its meeting and Today returns to the current agenda', async ({
	page,
	fixture
}) => {
	const nextMeeting = {
		...ownMeeting,
		id: 'february-briefing',
		agenda: 'February planning',
		startDateTime: '2027-02-17T14:00:00.000Z',
		endDateTime: '2027-02-17T15:00:00.000Z'
	};
	const writes = await serveAgenda(page, [ownMeeting, nextMeeting]);
	await signInAndVisit(page, fixture, '/meet', { requireShell: false });
	const picker = page.getByTestId('meetings-agenda-day-picker');
	const cards = page.getByTestId('meetings-agenda-day').getByTestId('scheduled-meeting');
	await expect(cards.filter({ hasText: OWN_TITLE })).toBeVisible();
	await picker.click();
	await page.getByRole('button', { name: /next month/i }).click();
	await expect(page.getByLabel('Month', { exact: true })).toContainText('February');
	await page.getByRole('gridcell', { name: '17', exact: true }).click();
	await expect(picker).toHaveText('Wednesday, February 17, 2027');
	await expect(cards).toHaveCount(1);
	await expect(cards.getByText(nextMeeting.agenda, { exact: true })).toBeVisible();
	await page
		.getByRole('region', { name: 'Agenda', exact: true })
		.getByRole('button', { name: 'Today', exact: true })
		.click();
	await expect(picker).toHaveText('Today, January 15, 2027');
	await expect(cards.getByText(OWN_TITLE, { exact: true })).toBeVisible();
	await expect(cards.getByText(GUEST_TITLE, { exact: true })).toBeVisible();
	await expect(cards.getByText(nextMeeting.agenda, { exact: true })).toHaveCount(0);
	expect(writes).toEqual([]);
});

test('the open meeting agenda follows midnight until the member picks a day', async ({ page, fixture }) => {
	const titles = ['Friday review', 'Saturday planning', 'Sunday handover'];
	const clock = await page.evaluate(() => new Date(2027, 0, 15, 23, 50).getTime());
	const path = '/api/employee-appointment';
	for (const [index, title] of titles.entries()) {
		const times = await page.evaluate(
			(day) => ({
				startDateTime: new Date(2027, 0, day, 12).toISOString(),
				endDateTime: new Date(2027, 0, day, 13).toISOString()
			}),
			15 + index
		);
		const response = await page.request.post(MOCK_ORIGIN + path, {
			data: {
				...ownMeeting,
				...times,
				id: 'agenda-day-' + index,
				agenda: title,
				employeeId: fixture.ids.employee,
				organizationId: fixture.ids.organizationA,
				tenantId: fixture.ids.tenantA
			}
		});
		expect(response.ok()).toBe(true);
	}
	const writes: string[] = [];
	page.on('request', (request) => {
		const url = new URL(request.url());
		if (
			url.origin === MOCK_ORIGIN &&
			url.pathname.startsWith(path) &&
			!['GET', 'OPTIONS'].includes(request.method())
		) {
			writes.push(request.method() + ' ' + url.pathname);
		}
	});
	await page.clock.install({ time: new Date(clock) });
	await signInAndVisit(page, fixture, '/meet', { requireShell: false });
	const picker = page.getByTestId('meetings-agenda-day-picker');
	const cards = page.getByTestId('meetings-agenda-day').getByTestId('scheduled-meeting');
	const expectDay = async (label: string, title: string) => {
		await expect(picker).toHaveText(label);
		await expect(cards).toHaveCount(1);
		await expect(cards.getByText(title, { exact: true })).toBeVisible();
	};
	await expectDay('Today, January 15, 2027', titles[0]);
	await page.clock.fastForward(11 * 60_000);
	await expectDay('Today, January 16, 2027', titles[1]);
	await page.getByRole('button', { name: 'Previous day', exact: true }).click();
	await expectDay('Yesterday, January 15, 2027', titles[0]);
	await page.clock.fastForward(24 * 60 * 60_000);
	await expectDay('Friday, January 15, 2027', titles[0]);
	await page.getByRole('button', { name: 'Today', exact: true }).click();
	await expectDay('Today, January 17, 2027', titles[2]);
	expect(writes).toEqual([]);
});

test('an open invitee agenda follows a moved invitation after polling', async ({ page, fixture }) => {
	const root = '/api/employee-appointment';
	const invited = root + '/invited';
	const newTitle = 'Moved invitation';
	const seed = await page.request.post(MOCK_ORIGIN + root, {
		data: {
			...ownMeeting,
			employeeId: fixture.ids.employee,
			organizationId: fixture.ids.organizationA,
			tenantId: fixture.ids.tenantA
		}
	});
	expect(seed.ok()).toBe(true);

	await page.clock.install({ time: new Date('2027-01-15T12:00:00Z') });
	const calls: Array<{ method: string; path: string }> = [];
	page.on('request', (req) => {
		const url = new URL(req.url());
		if (
			url.origin === MOCK_ORIGIN &&
			(url.pathname === root || url.pathname.startsWith(root + '/')) &&
			req.method() !== 'OPTIONS'
		)
			calls.push({ method: req.method(), path: url.pathname });
	});

	let moved = false;
	const updatedGuest = {
		...guestMeeting,
		agenda: newTitle,
		startDateTime: '2027-01-16T16:00:00Z',
		endDateTime: '2027-01-16T17:00:00Z'
	};
	const invitedGets = () => calls.filter((call) => call.method === 'GET' && call.path === invited).length;

	await page.route(
		(url) => url.origin === MOCK_ORIGIN && url.pathname === invited,
		async (route) => {
			if (route.request().method() !== 'GET') return route.fallback();
			const response = await route.fetch();
			return route.fulfill({ response, status: 200, json: moved ? [updatedGuest] : [guestMeeting] });
		}
	);
	await signInAndVisit(page, fixture, '/meet', { requireShell: false });

	const agenda = page.getByTestId('meetings-agenda-day');
	const hostCard = agenda.getByTestId('scheduled-meeting').filter({ hasText: OWN_TITLE });
	const guestCard = agenda.getByTestId('scheduled-meeting').filter({ hasText: GUEST_TITLE });
	await expect(hostCard).toBeVisible();
	await expect(guestCard.getByText('Host: ' + GUEST_HOST, { exact: true })).toBeVisible();

	const beforeInvitedGets = invitedGets();
	moved = true;
	await page.clock.fastForward(60_000);
	await expect(guestCard).toHaveCount(0);
	await expect(hostCard).toBeVisible();
	expect(invitedGets()).toBeGreaterThan(beforeInvitedGets);
	expect(calls.filter((call) => call.method !== 'GET')).toEqual([]);

	const movedCard = agenda.getByTestId('scheduled-meeting').filter({ hasText: newTitle });
	await expect(movedCard).toHaveCount(0);
	await page.getByRole('button', { name: /next day/i }).click();
	await expect(guestCard).toHaveCount(0);
	await expect(hostCard).toHaveCount(0);
	await expect(movedCard).toHaveCount(1);
	await expect(movedCard.getByText('Invited', { exact: true })).toBeVisible();
	await expect(movedCard.getByText('Host: ' + GUEST_HOST, { exact: true })).toBeVisible();
	expect(calls.filter((call) => call.method !== 'GET')).toEqual([]);
});

test('retrying failed invitations keeps the hosted meeting on the agenda', async ({ page, fixture }) => {
	await page.clock.setFixedTime(new Date('2027-01-15T10:00:00Z'));
	const root = '/api/employee-appointment';
	const invited = root + '/invited';
	const host = await page.request.post(MOCK_ORIGIN + root, {
		data: {
			...ownMeeting,
			employeeId: fixture.ids.employee,
			organizationId: fixture.ids.organizationA,
			tenantId: fixture.ids.tenantA
		}
	});
	expect(host.ok()).toBe(true);
	const calls: Array<{ method: string; path: string }> = [];
	page.on('request', (req) => {
		const url = new URL(req.url());
		if (url.origin === MOCK_ORIGIN && [root, invited].includes(url.pathname) && req.method() !== 'OPTIONS')
			calls.push({ method: req.method(), path: url.pathname });
	});
	let available = false;
	await page.route(
		(url) => url.origin === MOCK_ORIGIN && url.pathname === invited,
		async (route) => {
			if (route.request().method() !== 'GET') return route.fallback();
			const response = await route.fetch();
			return route.fulfill({
				response,
				status: available ? 200 : 500,
				json: available ? [guestMeeting] : { statusCode: 500, message: 'Invitations unavailable' }
			});
		}
	);
	await signInAndVisit(page, fixture, '/meet', { requireShell: false });
	const agenda = page.getByTestId('meetings-agenda-day');
	const hostCard = agenda.getByTestId('scheduled-meeting').filter({ hasText: OWN_TITLE });
	const guestCard = agenda.getByTestId('scheduled-meeting').filter({ hasText: GUEST_TITLE });
	const error = page.getByText('This part of the report could not load', { exact: true });
	await expect(error).toBeVisible({ timeout: 30_000 });
	await expect(hostCard).toBeVisible();
	await expect(guestCard).toHaveCount(0);
	const beforeRetry = calls.length;
	available = true;
	await page.getByRole('button', { name: 'Try again', exact: true }).click();
	await expect(error).toBeHidden();
	await expect(hostCard).toBeVisible();
	await expect(guestCard.getByText('Invited', { exact: true })).toBeVisible();
	await expect(guestCard.getByText('Host: ' + GUEST_HOST, { exact: true })).toBeVisible();
	expect(calls.slice(beforeRetry)).toEqual([{ method: 'GET', path: invited }]);
	expect(calls.filter((call) => call.method !== 'GET')).toEqual([]);
});
