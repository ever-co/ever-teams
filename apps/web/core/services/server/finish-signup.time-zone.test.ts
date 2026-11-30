/**
 * @jest-environment node
 */
/**
 * The time zone a sign-up asked for, kept in a cookie until the e-mail is confirmed and the first sign-in sets the
 * workspace up (#5687).
 */
const mockProvision = jest.fn();

jest.mock('./ever-id/provision', () => ({
	provisionEverIdWorkspace: (...args: unknown[]) => mockProvision(...args)
}));

import { NextResponse } from 'next/server';
import {
	SIGNUP_TIME_ZONE_COOKIE,
	finishSignupWorkspace,
	readSignupTimeZone,
	setSignupTimeZoneCookie
} from './finish-signup';

type KeptZone = { email: string; zone: string };

function requestWith(cookie: string | null): Request {
	const headers: Record<string, string> = {};
	if (cookie !== null) {
		headers.cookie = cookie;
	}
	return new Request('https://app.ever.team/api/auth/finish-setup', { headers });
}

function finish(req: Request, response: NextResponse = NextResponse.json({}), email = 'ada@ever.co') {
	return finishSignupWorkspace({ req, response, email, workspaceToken: 'token' });
}

function keptCookieOf(...zones: KeptZone[]) {
	const value = encodeURIComponent(JSON.stringify(zones));
	return `${SIGNUP_TIME_ZONE_COOKIE}=${value}`;
}

function keptZonesOf(response: NextResponse): KeptZone[] {
	const value = response.cookies.get(SIGNUP_TIME_ZONE_COOKIE)?.value;
	if (!value) {
		return [];
	}
	return JSON.parse(value);
}

/** The cookie the browser sends next, after a response that may have changed it. */
function browserCookieAfter(response: NextResponse, sentCookie: string | null): string | null {
	const cookie = response.cookies.get(SIGNUP_TIME_ZONE_COOKIE);
	if (cookie === undefined) {
		return sentCookie;
	}
	if (!cookie.value) {
		return null;
	}
	return `${SIGNUP_TIME_ZONE_COOKIE}=${encodeURIComponent(cookie.value)}`;
}

function signUp(browserCookie: string | null, email: string, sentTimeZone: string): string | null {
	const response = NextResponse.json({});
	setSignupTimeZoneCookie(requestWith(browserCookie), response, email, sentTimeZone, true);
	return browserCookieAfter(response, browserCookie);
}

async function confirm(browserCookie: string | null, email: string) {
	const response = NextResponse.json({});
	await finish(requestWith(browserCookie), response, email);
	const calls = mockProvision.mock.calls;
	const profileTimeZone: string | undefined = calls[calls.length - 1][0].profileTimeZone;
	return { profileTimeZone, browserCookie: browserCookieAfter(response, browserCookie) };
}

const ADA_BERLIN = { email: 'ada@ever.co', zone: 'Europe/Berlin' };
const BOB_TOKYO = { email: 'bob@ever.co', zone: 'Asia/Tokyo' };

describe('the zone kept at sign-up (#5687)', () => {
	beforeEach(() => {
		mockProvision.mockReset();
		mockProvision.mockResolvedValue('ok');
	});

	it("keeps the zone's name from the label the form sends", () => {
		const response = NextResponse.json({});

		setSignupTimeZoneCookie(requestWith(null), response, 'ada@ever.co', 'Europe/Berlin (UTC +01:00)', true);

		expect(keptZonesOf(response)).toEqual([ADA_BERLIN]);
		expect(response.headers.get('set-cookie')).toMatch(/HttpOnly/i);
	});

	it('keeps nothing for a value that names no zone', () => {
		const response = NextResponse.json({});

		setSignupTimeZoneCookie(requestWith(null), response, 'ada@ever.co', 'Nowhere/Land', true);
		setSignupTimeZoneCookie(requestWith(null), response, 'ada@ever.co', undefined, true);

		expect(response.cookies.get(SIGNUP_TIME_ZONE_COOKIE)).toBeUndefined();
	});

	it('keeps the zone of each sign-up of the browser that waits for its confirmation', () => {
		const response = NextResponse.json({});

		setSignupTimeZoneCookie(requestWith(keptCookieOf(ADA_BERLIN)), response, 'Bob@Ever.co', 'Asia/Tokyo', true);

		expect(keptZonesOf(response)).toEqual([ADA_BERLIN, BOB_TOKYO]);
	});

	it('keeps one zone per sign-up, the one asked for last', () => {
		const response = NextResponse.json({});

		setSignupTimeZoneCookie(requestWith(keptCookieOf(ADA_BERLIN)), response, 'ada@ever.co', 'Asia/Tokyo', true);

		expect(keptZonesOf(response)).toEqual([{ email: 'ada@ever.co', zone: 'Asia/Tokyo' }]);
	});

	it('keeps the zones of the five latest sign-ups only', () => {
		const earlier = ['a', 'b', 'c', 'd', 'e'].map((name) => ({ email: `${name}@ever.co`, zone: 'UTC' }));
		const response = NextResponse.json({});

		setSignupTimeZoneCookie(requestWith(keptCookieOf(...earlier)), response, 'ada@ever.co', 'Europe/Berlin', true);

		expect(keptZonesOf(response).map((kept) => kept.email)).toEqual([
			'b@ever.co',
			'c@ever.co',
			'd@ever.co',
			'e@ever.co',
			'ada@ever.co'
		]);
	});

	it('reads the zone back, and nothing from a cookie that was changed to something else', () => {
		const kept = requestWith(keptCookieOf(ADA_BERLIN));
		expect(readSignupTimeZone(kept, 'ada@ever.co')).toBe('Europe/Berlin');
		expect(
			readSignupTimeZone(requestWith(`${SIGNUP_TIME_ZONE_COOKIE}=%3Cscript%3E`), 'ada@ever.co')
		).toBeUndefined();
		expect(
			readSignupTimeZone(
				requestWith(`${SIGNUP_TIME_ZONE_COOKIE}=${encodeURIComponent('{"a":1}')}`),
				'ada@ever.co'
			)
		).toBeUndefined();
		expect(
			readSignupTimeZone(requestWith(keptCookieOf({ email: 'ada@ever.co', zone: 'Nowhere/Land' })), 'ada@ever.co')
		).toBeUndefined();
		expect(readSignupTimeZone(requestWith(null), 'ada@ever.co')).toBeUndefined();
	});

	it('reads the zone of the e-mail it was kept for, whatever its case', () => {
		const kept = requestWith(keptCookieOf(ADA_BERLIN));

		expect(readSignupTimeZone(kept, ' Ada@Ever.co ')).toBe('Europe/Berlin');
	});

	it('gives the zone of another sign-up in the same browser to nobody else', () => {
		const keptForTokyo = requestWith(keptCookieOf(BOB_TOKYO));

		expect(readSignupTimeZone(keptForTokyo, 'ada@ever.co')).toBeUndefined();
	});

	it('hands the kept zone to the workspace setup of the first sign-in, then forgets it', async () => {
		const response = NextResponse.json({});

		await finish(requestWith(keptCookieOf(ADA_BERLIN)), response);

		expect(mockProvision.mock.calls[0][0]).toMatchObject({ profileTimeZone: 'Europe/Berlin' });
		expect(response.headers.get('set-cookie')).toContain(`${SIGNUP_TIME_ZONE_COOKIE}=;`);
	});

	it('hands over no zone, and keeps the cookie, when the kept zone belongs to another sign-up', async () => {
		const response = NextResponse.json({});

		await finish(requestWith(keptCookieOf(BOB_TOKYO)), response);

		expect(mockProvision.mock.calls[0][0].profileTimeZone).toBeUndefined();
		expect(response.headers.get('set-cookie')).not.toContain(SIGNUP_TIME_ZONE_COOKIE);
	});

	it('hands over no zone to a sign-up that kept none', async () => {
		await finish(requestWith(null));

		expect(mockProvision.mock.calls[0][0].profileTimeZone).toBeUndefined();
	});

	it('keeps the zone when the setup did not finish', async () => {
		mockProvision.mockResolvedValue('failed');
		const response = NextResponse.json({});

		await finish(requestWith(keptCookieOf(ADA_BERLIN)), response);

		expect(response.headers.get('set-cookie')).toBeNull();
	});

	it('gives two sign-ups of one browser their own zones when the first one confirms first', async () => {
		const afterBoth = signUp(signUp(null, 'ada@ever.co', 'Europe/Berlin'), 'bob@ever.co', 'Asia/Tokyo');

		const ada = await confirm(afterBoth, 'ada@ever.co');
		const bob = await confirm(ada.browserCookie, 'bob@ever.co');

		expect(ada.profileTimeZone).toBe('Europe/Berlin');
		expect(bob.profileTimeZone).toBe('Asia/Tokyo');
		expect(bob.browserCookie).toBeNull();
	});

	it('gives two sign-ups of one browser their own zones when the second one confirms first', async () => {
		const afterBoth = signUp(signUp(null, 'ada@ever.co', 'Europe/Berlin'), 'bob@ever.co', 'Asia/Tokyo');

		const bob = await confirm(afterBoth, 'bob@ever.co');
		const ada = await confirm(bob.browserCookie, 'ada@ever.co');

		expect(bob.profileTimeZone).toBe('Asia/Tokyo');
		expect(ada.profileTimeZone).toBe('Europe/Berlin');
		expect(ada.browserCookie).toBeNull();
	});
});
