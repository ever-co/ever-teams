import type { NextResponse } from 'next/server';
import { requestCookies } from './request-cookies';
import { provisionEverIdWorkspace } from './ever-id/provision';
import { signupZoneNameOf } from '@/core/lib/utils/signup-time-zone';

/**
 * The second half of an e-mail sign-up. Gauzy keeps a self-registered account inactive until the link in its
 * verification e-mail is opened (owner decision 4, ever-co/ever-gauzy#11341), so the register route can no longer sign
 * in and create the workspace at once. It answers "check your e-mail" and keeps the team name in this cookie; the
 * first sign-in after the confirmation finds an account without a workspace and sets it up here, with the steps the
 * Ever ID sign-up already uses (tenant, organization, employee, team, session cookies).
 */
export const SIGNUP_TEAM_COOKIE = 'ever-teams-signup-team';

const SIGNUP_TEAM_MAX_AGE_S = 7 * 24 * 60 * 60;

/** Keeps the team name the sign-up form asked for until the account is confirmed and signs in. */
export function setSignupTeamCookie(response: NextResponse, team: string, secure: boolean): void {
	const name = team.trim().slice(0, 100);
	if (name.length < 2) return;
	response.cookies.set(SIGNUP_TEAM_COOKIE, name, {
		httpOnly: true,
		sameSite: 'lax',
		secure,
		path: '/',
		maxAge: SIGNUP_TEAM_MAX_AGE_S
	});
}

export const SIGNUP_TIME_ZONE_COOKIE = 'ever-teams-signup-time-zone';

/** The sign-ups of one browser that wait for their confirmation with a zone kept; past this the oldest gives way. */
const MAX_KEPT_SIGNUP_ZONES = 5;

interface KeptSignupZone {
	email: string;
	zone: string;
}

function emailKeyOf(email: string): string {
	return email.trim().toLowerCase();
}

function isKeptZone(value: unknown): value is KeptSignupZone {
	const kept = value as Partial<KeptSignupZone> | null;
	return typeof kept?.email === 'string' && typeof kept?.zone === 'string';
}

/** The zones kept in this browser, one per pending sign-up; none from a cookie that was changed to something else. */
function keptZonesOf(req: Request): KeptSignupZone[] {
	const kept = requestCookies(req).get(SIGNUP_TIME_ZONE_COOKIE);
	if (!kept) return [];
	try {
		const parsed: unknown = JSON.parse(kept);
		if (!Array.isArray(parsed)) return [];
		return parsed.filter(isKeptZone);
	} catch {
		return [];
	}
}

function keepZones(response: NextResponse, zones: KeptSignupZone[], secure: boolean): void {
	if (zones.length === 0) {
		response.cookies.delete(SIGNUP_TIME_ZONE_COOKIE);
		return;
	}
	response.cookies.set(SIGNUP_TIME_ZONE_COOKIE, JSON.stringify(zones), {
		httpOnly: true,
		sameSite: 'lax',
		secure,
		path: '/',
		maxAge: SIGNUP_TEAM_MAX_AGE_S
	});
}

/**
 * The zone is kept with the e-mail of the sign-up it belongs to, beside the zones of the other sign-ups of this browser
 * that wait for their confirmation: each one gets its own zone back, and never another's.
 */
export function setSignupTimeZoneCookie(
	req: Request,
	response: NextResponse,
	email: string,
	sentTimeZone: unknown,
	secure: boolean
): void {
	const zone = signupZoneNameOf(sentTimeZone);
	if (!zone) return;
	const emailKey = emailKeyOf(email);
	const others = keptZonesOf(req).filter((kept) => kept.email !== emailKey);
	const zones = [...others, { email: emailKey, zone }].slice(-MAX_KEPT_SIGNUP_ZONES);
	keepZones(response, zones, secure);
}

export function readSignupTimeZone(req: Request, email: string): string | undefined {
	const emailKey = emailKeyOf(email);
	const kept = keptZonesOf(req).find((entry) => entry.email === emailKey);
	return signupZoneNameOf(kept?.zone) ?? undefined;
}

/** Forgets the zone of a sign-up whose workspace is set up, and keeps those of the other pending sign-ups. */
function forgetSignupTimeZone(req: Request, response: NextResponse, email: string): void {
	const emailKey = emailKeyOf(email);
	const others = keptZonesOf(req).filter((kept) => kept.email !== emailKey);
	keepZones(response, others, new URL(req.url).protocol === 'https:');
}

/** The team name kept at sign-up, if any. */
export function readSignupTeam(req: Request): string | undefined {
	const name = requestCookies(req).get(SIGNUP_TEAM_COOKIE)?.trim();
	return name && name.length >= 2 ? name.slice(0, 100) : undefined;
}

/**
 * Sets up the workspace of a confirmed account that has none, from a workspace token of Gauzy's sign-in (e-mail code
 * or password), and signs it in (cookies on `response`). See provisionEverIdWorkspace for the results.
 */
export async function finishSignupWorkspace(input: {
	req: Request;
	response: NextResponse;
	email: string;
	workspaceToken: string;
	userId?: string;
	timezone?: string;
}) {
	const keptZone = readSignupTimeZone(input.req, input.email);
	const result = await provisionEverIdWorkspace({
		req: input.req,
		response: input.response,
		email: input.email,
		workspaceToken: input.workspaceToken,
		fallbackUserId: input.userId,
		team: readSignupTeam(input.req),
		timezone: input.timezone,
		profileTimeZone: keptZone
	});
	if (result === 'ok') {
		input.response.cookies.delete(SIGNUP_TEAM_COOKIE);
		if (keptZone) {
			forgetSignupTimeZone(input.req, input.response, input.email);
		}
	}
	return result;
}
