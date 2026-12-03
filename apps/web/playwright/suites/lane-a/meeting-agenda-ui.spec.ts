import { expect, test } from '../../fixtures';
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

test('distinguishes hosted meetings from invitations on the same agenda', async ({ page, fixture }) => {
	await page.clock.setFixedTime(new Date('2027-01-15T10:00:00Z'));
	const root = '/api/employee-appointment';
	const invited = root + '/invited';
	const writes: string[] = [];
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
			if (req.method() !== 'GET') {
				writes.push(req.method());
				return route.fallback();
			}
			const json =
				new URL(req.url()).pathname === invited
					? [ownMeeting, guestMeeting]
					: { items: [ownMeeting], total: 1 };
			return route.fulfill({ headers, json });
		}
	);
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
