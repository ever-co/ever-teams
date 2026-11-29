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

function requestWith(cookie: string | null): Request {
	const headers: Record<string, string> = {};
	if (cookie !== null) {
		headers.cookie = cookie;
	}
	return new Request('https://app.ever.team/api/auth/finish-setup', { headers });
}

function finish(req: Request, response: NextResponse = NextResponse.json({})) {
	return finishSignupWorkspace({ req, response, email: 'ada@ever.co', workspaceToken: 'token' });
}

function keptCookieOf(email: string, zone: string) {
	const value = encodeURIComponent(JSON.stringify({ email, zone }));
	return `${SIGNUP_TIME_ZONE_COOKIE}=${value}`;
}

describe('the zone kept at sign-up (#5687)', () => {
	beforeEach(() => {
		mockProvision.mockReset();
		mockProvision.mockResolvedValue('ok');
	});

	it("keeps the zone's name from the label the form sends", () => {
		const response = NextResponse.json({});

		setSignupTimeZoneCookie(response, 'ada@ever.co', 'Europe/Berlin (UTC +01:00)', true);

		const cookie = response.cookies.get(SIGNUP_TIME_ZONE_COOKIE);
		expect(JSON.parse(cookie?.value ?? '{}')).toEqual({ email: 'ada@ever.co', zone: 'Europe/Berlin' });
		expect(response.headers.get('set-cookie')).toMatch(/HttpOnly/i);
	});

	it('keeps nothing for a value that names no zone', () => {
		const response = NextResponse.json({});

		setSignupTimeZoneCookie(response, 'ada@ever.co', 'Nowhere/Land', true);
		setSignupTimeZoneCookie(response, 'ada@ever.co', undefined, true);

		expect(response.cookies.get(SIGNUP_TIME_ZONE_COOKIE)).toBeUndefined();
	});

	it('reads the zone back, and nothing from a cookie that was changed to something else', () => {
		const kept = requestWith(keptCookieOf('ada@ever.co', 'Europe/Berlin'));
		expect(readSignupTimeZone(kept, 'ada@ever.co')).toBe('Europe/Berlin');
		expect(
			readSignupTimeZone(requestWith(`${SIGNUP_TIME_ZONE_COOKIE}=%3Cscript%3E`), 'ada@ever.co')
		).toBeUndefined();
		expect(
			readSignupTimeZone(requestWith(keptCookieOf('ada@ever.co', 'Nowhere/Land')), 'ada@ever.co')
		).toBeUndefined();
		expect(readSignupTimeZone(requestWith(null), 'ada@ever.co')).toBeUndefined();
	});

	it('reads the zone of the e-mail it was kept for, whatever its case', () => {
		const kept = requestWith(keptCookieOf('ada@ever.co', 'Europe/Berlin'));

		expect(readSignupTimeZone(kept, ' Ada@Ever.co ')).toBe('Europe/Berlin');
	});

	it('gives the zone of another sign-up in the same browser to nobody else', () => {
		const keptForTokyo = requestWith(keptCookieOf('bob@ever.co', 'Asia/Tokyo'));

		expect(readSignupTimeZone(keptForTokyo, 'ada@ever.co')).toBeUndefined();
	});

	it('hands the kept zone to the workspace setup of the first sign-in, then forgets it', async () => {
		const response = NextResponse.json({});

		await finish(requestWith(keptCookieOf('ada@ever.co', 'Europe/Berlin')), response);

		expect(mockProvision.mock.calls[0][0]).toMatchObject({ profileTimeZone: 'Europe/Berlin' });
		expect(response.headers.get('set-cookie')).toContain(`${SIGNUP_TIME_ZONE_COOKIE}=;`);
	});

	it('hands over no zone, and keeps the cookie, when the kept zone belongs to another sign-up', async () => {
		const response = NextResponse.json({});

		await finish(requestWith(keptCookieOf('bob@ever.co', 'Asia/Tokyo')), response);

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

		await finish(requestWith(keptCookieOf('ada@ever.co', 'Europe/Berlin')), response);

		expect(response.headers.get('set-cookie')).toBeNull();
	});
});
