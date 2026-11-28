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

describe('the zone kept at sign-up (#5687)', () => {
	beforeEach(() => {
		mockProvision.mockReset();
		mockProvision.mockResolvedValue('ok');
	});

	it("keeps the zone's name from the label the form sends", () => {
		const response = NextResponse.json({});

		setSignupTimeZoneCookie(response, 'Europe/Berlin (UTC +01:00)', true);

		const cookie = response.cookies.get(SIGNUP_TIME_ZONE_COOKIE);
		expect(cookie?.value).toBe('Europe/Berlin');
		expect(response.headers.get('set-cookie')).toMatch(/HttpOnly/i);
	});

	it('keeps nothing for a value that names no zone', () => {
		const response = NextResponse.json({});

		setSignupTimeZoneCookie(response, 'Nowhere/Land', true);
		setSignupTimeZoneCookie(response, undefined, true);

		expect(response.cookies.get(SIGNUP_TIME_ZONE_COOKIE)).toBeUndefined();
	});

	it('reads the zone back, and nothing from a cookie that was changed to something else', () => {
		expect(readSignupTimeZone(requestWith(`${SIGNUP_TIME_ZONE_COOKIE}=Europe%2FBerlin`))).toBe('Europe/Berlin');
		expect(readSignupTimeZone(requestWith(`${SIGNUP_TIME_ZONE_COOKIE}=%3Cscript%3E`))).toBeUndefined();
		expect(readSignupTimeZone(requestWith(null))).toBeUndefined();
	});

	it('hands the kept zone to the workspace setup of the first sign-in, then forgets it', async () => {
		const response = NextResponse.json({});

		await finish(requestWith(`${SIGNUP_TIME_ZONE_COOKIE}=Europe%2FBerlin`), response);

		expect(mockProvision.mock.calls[0][0]).toMatchObject({ profileTimeZone: 'Europe/Berlin' });
		expect(response.headers.get('set-cookie')).toContain(`${SIGNUP_TIME_ZONE_COOKIE}=;`);
	});

	it('hands over no zone to a sign-up that kept none', async () => {
		await finish(requestWith(null));

		expect(mockProvision.mock.calls[0][0].profileTimeZone).toBeUndefined();
	});

	it('keeps the zone when the setup did not finish', async () => {
		mockProvision.mockResolvedValue('failed');
		const response = NextResponse.json({});

		await finish(requestWith(`${SIGNUP_TIME_ZONE_COOKIE}=Europe%2FBerlin`), response);

		expect(response.headers.get('set-cookie')).toBeNull();
	});
});
