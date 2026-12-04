// cspell:ignore chooseredges Signins
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { encode } from 'next-auth/jwt';

import { expect, test, waitForShellReady, type Page, type Shield } from '../../fixtures';
import type { BrowserContext } from '@playwright/test';

import { APP_ORIGIN } from '../../helpers';
import { MOCK_ORIGIN } from '../../test-servers';

/**
 * The workspace chooser's leftovers and the password sign-in's not-ready leg, on lane-a (app `http://localhost:3031`,
 * mock `http://127.0.0.1:3992`, control 3994 — `playwright/test-servers.ts:38`, run with `E2E_EVER_ID=1 E2E_MEET=1`).
 * Two pages are driven: `/auth/workspace` (the chooser a social sign-in hands its workspace list to) and `/auth/password`
 * (the workspace step a password sign-in hands its list to), which share `WorkspacePicker`.
 *
 * Every value asserted below is one a `MEASURE` line printed in a completed run, or one the three measuring probes
 * `D:\Coding\.tmp\probe-chooseredges\probe{1,2,3}.mjs` printed in `D:\Coding\.tmp\s3-lane-a-chooseredges-probe-{1,2,3}.log`.
 * Nothing here is typed from memory.
 *
 * ## Which components this drives
 *
 * - `core/components/auth/workspace-picker.tsx` (rendered on both pages by
 *   `core/components/pages/auth/passcode/page-component.tsx:13`): `SEARCH_FROM` :51 and `DIGIT_KEY` :53,
 *   `focusNeighbourRow` :135-144, `handleListKeyDown` :205-225, `selectWorkspace` :174-196, the rows
 *   `[data-picker-row]` :309-359 (`aria-pressed`, `aria-expanded`, `disabled={isSubmitting}`, the dimmed wrapper :307
 *   with `isDimmed` :298), the teams group :361-399, the "Signed in as" block with "Not you?" :240-260,
 *   `#continue-to-workspace` :414-423, "Create a new workspace" :424-432, the `kbd` keycap :342-349.
 * - the chooser page: `app/[locale]/auth/workspace/page.tsx` →
 *   `core/components/pages/auth/workspace/page-component.tsx` (`WorkSpaceScreen` :63, the session read :86-98, the
 *   preselect effect :125-159, `signInToWorkspace` :171-183, `onWorkspaceSigninError` :185,
 *   `onBackButtonClick={() => router.back()}` :201-203) → `core/hooks/auth/use-authentication-social-login.ts:30-112`
 *   (`POST /auth/signin.workspace` :41-49, `GET /user-organization` :55, no organization →
 *   `Promise.reject({errors:{email: …}})` :60-66, `.catch` :107-111 `console.error('Workspace signin error:', err)` +
 *   `onError`).
 * - the password page: `core/components/pages/auth/password/page-component.tsx` →
 *   `core/components/pages/auth/sign-in/workspace-steps.tsx` `PasswordWorkspaceStep` :201-263 (its `onError` is
 *   `rememberedTeam.onContinueFailed` :207-217, its `goBack` :248-251) with
 *   `core/hooks/auth/use-authentication-password.ts:96-162`.
 * - the workspace sign-in's own legs: `core/services/client/api/auth/signin.service.ts` `signInWorkspaceGauzy` :162-209,
 *   `startWorkspaceSession` :236-286 (:248-256: the organization list is asked **only** when the answer carries a
 *   `tenantId`), `finishSignupSetup` :301-309, `notReadyError` :289-295; the failure face
 *   `core/hooks/auth/use-remembered-team-continue.ts:69-78` (`pages.auth.WORKSPACE_OPEN_FAILED` +
 *   `t(errorReasonKeyOf(error))`) with `core/lib/utils/error-feedback.ts:58-71,20-32` (an error naming no status →
 *   `unknown` → `toasts.REASONS.UNKNOWN`).
 * - the page set for a sign-in: `core/lib/auth/navigate-after-sign-in.ts` `PATH_AFTER_SIGN_IN_KEY` :51,
 *   `setPathAfterSignIn` :71-82, `clearPathAfterSignInIf` :109-122, `takePathAfterSignIn` :144-164, `navigateAfterSignIn`
 *   :18-48 (`window.location.assign(path)`); `CREATE_WORKSPACE_PATH` `core/hooks/auth/use-create-workspace.ts:15`.
 * - this app's own real route `app/api/auth/finish-setup/route.ts` (the app origin): 400 when the body lacks an e-mail
 *   or a token (:24-29), 429 throttled, 409, 410, **502 `{reason:'unavailable'}`** when `finishSignupWorkspace`
 *   (`core/services/server/finish-signup.ts:38-57` → `core/services/server/ever-id/provision.ts:107-118`) fails, 200
 *   and the session cookies when it returns `ok`. **This route is left real** — no `page.route` in this file touches the
 *   app origin.
 *
 * ## Which layer is real and which is served
 *
 * - `/auth/workspace` reads its list from the NextAuth session, not from an API. This file mints that session the way
 *   `suites/lane-c/auth-error-workspace-ui.spec.ts:707-735` does: `encode` from `next-auth/jwt` with the lane app's own
 *   `AUTH_SECRET` (`playwright/test-servers.ts:129`) and the cookie name as the salt, cookie `authjs.session-token`
 *   (no `__Secure-` prefix on plain http), carrying `{authCookie:{…workspaces…}}`; `readSocialSession`
 *   (`core/lib/auth/social-session.ts:12-17`) accepts it because its `provider` is not `ever-id`. The lane's NextAuth,
 *   its `GET /api/auth/session` and its `app/api/auth/*` routes stay real.
 * - The lane runs in direct mode (`playwright/test-servers.ts:122-125`), so the client's axios base is
 *   `<mock origin>/api` and every served path below is a mock-origin path. `page.route` is a predicate
 *   `url.origin === MOCK_API_ORIGIN && <exact path list>` — never a glob, never a prefix, nothing on the app origin.
 *   Every stub answers `OPTIONS` with 204 and restates the mock's own CORS headers
 *   (`cypress/support/mock-gauzy-server.mjs:1084-1096`) before it records a call; `route.fetch()` is never called, so
 *   the lane mock's own log staying free of these paths is the proof that this file answered them.
 * - Served here: `POST /api/auth/signin.workspace`, `GET /api/user-organization`, `POST /api/auth/signin.email.password`
 *   and `POST /api/auth/refresh-token`. The last one is served because the lane mock answers a refresh with
 *   `{token:'synthetic-refreshed-token'}` (`mock-gauzy-server.mjs:612-613`), which is not a JWT the client can decode;
 *   without this stub every landing in the signed-in shell logs `[JWT] Failed to decode token` lines that say nothing
 *   about the page under test. The sign-in answers carry the **mock's own** user, tenant and organization ids
 *   (`fixture.ids`, read from the lane control API), which is what keeps the two landings below clear of the mock's own
 *   401 on `POST /api/auth/switch-organization` (`mock-gauzy-server.mjs:617-628`: it grants only its fixture tenant's
 *   own organization).
 * - `/auth/password`: the password sign-in's answer is served (the mock echoes any POST it does not know and can
 *   neither refuse a credential nor hand back a workspace list). `POST /api/auth/finish-setup` is **not** served: it is
 *   the lane app's real route, and what it answered is read from the response the browser got. Its own server-side call
 *   to the mock (`provision.ts:110` → `everIdApiFetch`, `core/services/server/requests/ever-id.ts:195-201`) is **not**
 *   intercepted either — a `page.route` only covers browser requests — and it is what the mock's request log shows
 *   behind the 502 (test 6 asserts it).
 *
 * ## Findings — all measured, none tagged (no comment, type or unit test at a `file:line` states a different intent)
 *
 * 1. **"Create a new workspace" is a submit button: it signs in, then opens the creation page.** Its `onClick` (:428)
 *    stores the path and the click also submits the form, so a workspace sign-in **is** sent (`…probe-1.log` A mid-call:
 *    `POST /api/auth/signin.workspace` carrying the selected workspace's token; `…probe-2.log` F: after the answer the
 *    address is `/workspace/new` and the stored entry is gone). The picker's own comment :424 says exactly this ("Signs
 *    in to the chosen workspace, then opens the creation of another one (#5025)"), so "no sign-in write was sent" is not
 *    what the code does; the write is pinned in tests 1 and 2.
 * 2. **The keyboard picker handles ArrowDown, ArrowUp and the digits 1-9, and nothing else.** No Home, no End, no Enter
 *    (`handleListKeyDown` :205-225): Home / End / `a` / `0` / `9` / PageDown changed nothing (`…probe-1.log` B,
 *    `…probe-3.log` K1). A digit selects `shown[key-1]` — an entry of the **workspace** list, never a team row — and the
 *    `kbd` keycap on a workspace row is exactly the digit that selects it (:296-301,342-349; `…probe-3.log` K1). Enter on
 *    a row is the browser clicking that `type="button"` row, i.e. the same as pressing it: it selects or collapses, and
 *    sends nothing (`…probe-3.log` K1 `calls []`).
 * 3. **The picker's keys only reach it from inside the list, and the arrow walk does not wrap.** With focus outside (on
 *    `body`) ArrowDown and a digit do nothing — a keydown on `body` never enters the list `div` that holds `onKeyDown`
 *    :283-284 (`…probe-2.log` G). `focusNeighbourRow` :139-141 stops at both ends instead of wrapping (`…probe-1.log` B
 *    "ArrowDown at the end" / "ArrowUp at the start"), and the walk covers every `[data-picker-row]` — the open team
 *    rows too, not only the workspaces.
 * 4. **The digit of the already selected workspace collapses it.** `selectWorkspace` :175-183 returns after clearing the
 *    expansion when the workspace is already selected: 4 rows → 2 (`…probe-3.log` K1 "digit 1 (already selected)"), and
 *    the same digit again opens it.
 * 5. **An answer with no organization never paints its own sentence.** `notReadyError` (`signin.service.ts:289-295`) and
 *    the chooser's twin (`use-authentication-social-login.ts:60-66`) both build "Your account is not yet ready to be used
 *    on the … Platform"; on neither page is it shown — the only face is the `onContinueFailed` toast
 *    (`WORKSPACE_OPEN_FAILED` + `toasts.REASONS.UNKNOWN`, because `errorStatusOf` finds no status in a plain
 *    `{errors:{…}}`), and the page text did not contain the sentence at all (`…probe-2.log` H and I: `notReadyInDom
 *    false`). Tests 7 and 9 pin it as an absence.
 * 6. **The `finishSignupSetup` leg skips the organization read and asks this app's own route.** With an answer whose
 *    user carries no `tenantId`, `startWorkspaceSession` never asks `GET /api/user-organization` (:248-256,
 *    `…probe-2.log` H: the served log is `POST …/signin.email.password | POST …/signin.workspace` only), and
 *    `finishSignupSetup` posts `{email, token}` to `<app origin>/api/auth/finish-setup` (:304; `API_BASE_URL` is `/api`,
 *    `core/constants/config/constants.tsx:96`). On this lane that route answered **502 `{reason:'unavailable'}`**: its
 *    provisioning first asks the mock `POST /auth/signin.workspace` (`provision.ts:110`), which the mock refuses for any
 *    token but its own `NEW_WORKSPACE.signinToken` (`mock-gauzy-server.mjs:552-555`), so provisioning returns `failed`
 *    (`provision.ts:112`/`:115`). Any non-200 — or any throw — makes
 *    `finishSignupSetup` false (:305-308) → `throw notReadyError()` (:208). A token that is an empty string is refused
 *    earlier by the route's own body check: 400 `{reason:'invalid'}` (`…probe-2.log` H no-token: the body carried no
 *    token and the answer was `400 {"reason":"invalid"}`).
 * 7. **A refused setup leg leaves the person on the workspace step, not on the credentials form.** The address stayed
 *    `/auth/password`, the rows and an enabled Continue stayed, no auth cookie was written (`…probe-2.log` H), and
 *    `PasswordWorkspaceStep` renders no notice of its own errors (:201-263 has none) — the toast is the whole message.
 *    What was typed is not lost: it lives in the hook (`use-authentication-password.ts:32`), and leaving the step shows
 *    it again (test 8).
 * 8. **The chooser's busy state during its own sign-in:** `#continue-to-workspace` is `aria-busy="true"`, disabled and
 *    spinning, "Create a new workspace" is disabled too, every row is `disabled`, and the workspace that is *not* the
 *    selected one is dimmed (`isDimmed` :298 → `opacity-50` :307). Measured mid-call in `…probe-3.log` K2 and repeated by
 *    test 10's MEASURE line.
 * 9. **The chooser signs in without being pressed when its list is one workspace with one team** —
 *    `use-workspace-analysis.ts:112-114` `shouldAutoSubmit` → `use-remembered-team-continue.ts:63-68` presses
 *    `#continue-to-workspace` 100 ms after mount. Seen while probing (`…probe-2.log` H no-token: two
 *    `signin.workspace` and two `finish-setup` calls, one from the click and one from the automatic continue). Every
 *    test here therefore serves two workspaces (or a workspace with two teams), so the presses this file counts are its
 *    own. The automatic press itself is not pinned here; `suites/lane-a/password-signin-ui.spec.ts` covers its face.
 *
 * ## Console rule
 *
 * `SHELL_STORE_NOISE` (React's dev-mode `The result of getSnapshot should be cached…`, as
 * `suites/lane-a/chat-conversation-ui.spec.ts:1074-1083`) and `LOCAL_API_HEALTH_CHECK_TIMEOUT` (the shell's own
 * `GET /api/health` timing out: `console.error('Local API Health Check Error:', error)`,
 * `core/services/client/api/default.ts:42`) are filtered for those whole lines everywhere. Beyond them only lines this
 * file armed are excused, each named in full: `Workspace signin error: ApiError: <the message this file's stub
 * answered>` (`use-authentication-social-login.ts:108`, measured `…probe-3.log` K3 — a 401 prints this line and no
 * `[HttpClient]` line, which the client logs as a warning); `Workspace signin error: {errors: Object}` (the same
 * `console.error` handed the plain object of finding 5, measured `…probe-2.log` I); and
 * `[ERROR] [HttpClient] HTTP Error: POST /auth/finish-setup 400 {…}` and `… 502 {…}` (the message is
 * `core/services/logs/logger-adapter.service.ts:199` and it names `error.config.url` — the axios-relative
 * `/auth/finish-setup`, not the `/api/auth/finish-setup` the request really went to; logged at `:208`), measured
 * `…probe-2.log` H and `…s3-lane-a-chooseredges-1.log` 1-3). Chrome's
 * `Failed to load resource: … <status>` is already in `helpers.ts:30-44` `CONSOLE_NOISE`. Both landings asserted no
 * console error at all: with the mock's own ids and the refresh stub above, `…probe-2.log` F and `…probe-3.log` K2
 * printed `errorCount 0`.
 *
 * ## What this file does not cover
 *
 * - The **successful** `finishSignupSetup` leg (a 200 `{ok:true}` and the session cookies the route writes): reaching it
 *   needs the lane mock's own creation fixture (`NEW_WORKSPACE.signinToken`, `mock-gauzy-server.mjs:421-430`), i.e. the
 *   workspace-creation flow `suites/lane-b/workspace-welcome-ui.spec.ts` drives; the Ever ID variant
 *   `POST /api/auth/ever-id/finish-setup` is pinned in `suites/lane-c/social-welcome-ui.spec.ts:86,1106-1117`.
 * - The 409 / 410 / 429 answers of the same route (`route.ts:31-40,55-60`): each needs a mock scenario or a token used
 *   three times in a minute (`core/lib/auth/ever-id/attempts.ts`), and a shared lane must not spend another worker's
 *   budget on throttling.
 * - The chooser's **Ever ID** shape (`teamsUnavailable` / `notSetUpIndices` / `preselectIndex` of
 *   `page-component.tsx:209-210`): it needs an Ever ID session, which no helper here can write without changing shared
 *   code (`suites/lane-c/auth-error-workspace-ui.spec.ts:145-148`).
 * - `useRememberedTeamContinue`'s remembered-team pick and `forgetRememberedTeam`, the search field (7+ workspaces,
 *   pinned by `suites/lane-c/auth-error-workspace-ui.spec.ts`), and `PATH_AFTER_SIGN_IN_TTL_MS`
 *   (`navigate-after-sign-in.ts:57`): a refused "Create a new workspace" leaves its entry stored (test 2), and the TTL is
 *   what stops a much later sign-in from using it — waiting five minutes for that is not what a spec should do.
 * - Tab order outside the list and screen-reader announcements: this file reads DOM state, not an accessibility tree.
 */

const LOG = '[lane-a chooser edges]';

/** Prints what one case saw, so the run log carries the values its assertions are pinned on. */
function report(label: string, seen: Record<string, unknown>): void {
	const parts = Object.entries(seen)
		.map(([key, value]) => `${key} ${typeof value === 'object' ? JSON.stringify(value) : value}`)
		.join(' · ');
	console.log(`${LOG} MEASURE ${label} · ${parts}`);
}

/** Every key this file copies is named here, so a key in another namespace is a compile error, not `undefined`. */
const EN = JSON.parse(readFileSync(join(__dirname, '../../../locales/en.json'), 'utf8')) as {
	auth: {
		workspace: {
			TITLE: string;
			DESCRIPTION: string;
			NOT_YOU: string;
			CREATE_NEW: string;
			SIGNED_IN_AS: string;
			TEAMS_OF: string;
			TEAM_COUNT: string;
		};
		scene: { MEMBER_COUNT: string };
		signIn: { SUBMIT_PASSWORD: string };
	};
	pages: { auth: { WORKSPACE_OPEN_FAILED: string } };
	toasts: { REASONS: Record<string, string> };
	common: { CONTINUE: string };
};

const AUTH = EN.auth.workspace;
const SCENE = EN.auth.scene;

/** `auth.workspace.TEAMS_OF` = "Teams of {workspace}". */
const filled = (template: string, values: Record<string, string | number>) =>
	Object.entries(values).reduce((text, [name, value]) => text.replaceAll(`{${name}}`, String(value)), template);

/** `{count, plural, one {# team} other {# teams}}`, rendered the way next-intl renders it. */
const pluralOf = (template: string, count: number) => {
	const branches = template.match(/(one|other) \{[^{}]*\}/g) ?? [];
	const chosen = branches.find((branch) => branch.startsWith(count === 1 ? 'one ' : 'other ')) ?? template;
	return chosen
		.replace(/^(one|other) \{/, '')
		.replace(/\}$/, '')
		.replaceAll('#', String(count));
};

/* Copy the code types itself: no locale key carries any of these. */
/** `core/hooks/auth/use-create-workspace.ts:15` — the page `setPathAfterSignIn` stores and `navigateAfterSignIn` opens. */
const CREATE_WORKSPACE_PATH = '/workspace/new';
/** `core/lib/auth/navigate-after-sign-in.ts:51`, the sessionStorage key of that page. */
const PATH_AFTER_SIGN_IN_KEY = 'ever-teams:path-after-sign-in';
/** `signin.service.ts:292`, built with `APP_NAME` (`constants.tsx:326`; the lane starts no `APP_NAME` → `'Ever Teams'`). */
const NOT_READY_COPY = 'Your account is not yet ready to be used on the Ever Teams Platform';
/** The part of that sentence no deployment's `APP_NAME` can change (`signin.service.ts:292`). */
const NOT_READY_FRAGMENT = 'not yet ready to be used on the';
/** `core/components/pages/auth/sign-in/credentials-step.tsx:185,204`. */
const EMAIL_FIELD_ID = 'passcode-email';
const PASSWORD_FIELD_ID = 'pw-password';

const MOCK_API_ORIGIN = new URL(MOCK_ORIGIN).origin;
/** The mock's own CORS answer (`mock-gauzy-server.mjs:1084-1096`), restated on every answer written below. */
const CORS_HEADERS = {
	'access-control-allow-credentials': 'true',
	'access-control-allow-headers': 'authorization, content-type, tenant-id, organization-id, organization-team-id',
	'access-control-allow-methods': 'DELETE, GET, OPTIONS, PATCH, POST, PUT',
	'access-control-expose-headers': '*',
	'cache-control': 'no-store',
	'access-control-allow-origin': APP_ORIGIN
};

const SIGNIN_WORKSPACE_ROUTE = '/api/auth/signin.workspace';
const SIGNIN_PASSWORD_ROUTE = '/api/auth/signin.email.password';
const USER_ORGANIZATION_ROUTE = '/api/user-organization';
const REFRESH_TOKEN_ROUTE = '/api/auth/refresh-token';
/** The lane app's own real route (`app/api/auth/finish-setup/route.ts`), on the app origin, never stubbed here. */
const FINISH_SETUP_APP_PATH = '/api/auth/finish-setup';

/** The lane app's own Auth.js secret (`playwright/test-servers.ts:129`) and the cookie its session lives in. */
const AUTH_SECRET = 'playwright-deterministic-secret';
const SESSION_COOKIE = 'authjs.session-token';

/** Everything below is this file's own invention: no real credential, and no token value is ever printed. */
const SIGN_IN_EMAIL = 'lane-a-chooser-edges@ever.example';
const TYPED_PASSWORD = 'LaneAChooserEdges!7';
const WORKSPACE_A = 'Chooser Edge Workspace A';
const WORKSPACE_B = 'Chooser Edge Workspace B';
const WORKSPACE_A_EMAIL = 'chooser-edge-a@ever.example';
const WORKSPACE_B_EMAIL = 'chooser-edge-b@ever.example';
const TEAM_A1_NAME = 'Chooser Edge Team A1';
const TEAM_A2_NAME = 'Chooser Edge Team A2';
const TEAM_B1_NAME = 'Chooser Edge Team B1';
const TEAM_A1_MEMBERS = 4;
const TEAM_A2_MEMBERS = 1;
const TEAM_B1_MEMBERS = 2;
const TOKEN_A = 'lane-a-chooser-token-A';
const TOKEN_B = 'lane-a-chooser-token-B';
const EMPTY_TOKEN = '';
const SESSION_REFRESH = 'lane-a-chooser-session-refresh';
const WORKSPACE_REFRESH = 'lane-a-chooser-workspace-refresh';

const b64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** A three-part unsigned token of this file, claiming the mock's own user and organization (`jwt-utils.ts:40-60`). */
const syntheticAccessToken = (userId: string, organizationId: string, rotation: string) => {
	const now = Math.floor(Date.now() / 1000);
	return `${b64url({ alg: 'none', typ: 'JWT' })}.${b64url({
		sub: userId,
		organizationId,
		iat: now,
		exp: now + 86_400,
		jti: rotation
	})}.lane-a-chooser-signature`;
};

const teamRow = (id: string, name: string, members: number) => ({
	team_id: id,
	team_name: name,
	team_logo: '',
	team_member_count: String(members),
	profile_link: 'lane-a-chooser',
	prefix: null
});

/** One entry of a workspace list (`ISigninEmailConfirmWorkspaces`, `core/types/interfaces/auth/auth.ts:67-84`). */
const workspaceEntry = (name: string, email: string, token: string, teams: ReturnType<typeof teamRow>[]) => ({
	token,
	user: { email, imageUrl: '', name: `Chooser Edge ${name}`, tenant: { name, logo: '' } },
	current_teams: teams
});

/** The two workspaces every case is served with: never one workspace with one team (finding 9). */
const servedWorkspaces = (ids: Record<string, string>, tokenA = TOKEN_A) => [
	workspaceEntry(WORKSPACE_A, WORKSPACE_A_EMAIL, tokenA, [
		teamRow(ids.teamA, TEAM_A1_NAME, TEAM_A1_MEMBERS),
		teamRow(ids.teamB, TEAM_A2_NAME, TEAM_A2_MEMBERS)
	]),
	workspaceEntry(WORKSPACE_B, WORKSPACE_B_EMAIL, TOKEN_B, [teamRow(ids.teamB, TEAM_B1_NAME, TEAM_B1_MEMBERS)])
];

/* -------------------------------- the served layer -------------------------------- */

type ServedAnswer = { status: number; message: string };

type ServedPlan = {
	/** Outstanding until this file's `finally` resolves it: the page waits on the answer. */
	workspaceHold?: Promise<void>;
	/** A refusal instead of the workspace sign-in's 200. */
	workspace?: ServedAnswer;
	/** Served for `GET /api/user-organization` (`signin.service.ts:248-256`). */
	organizations?: unknown;
	/** The password sign-in's answer: its workspace list and its `defaultTeamId`. */
	passwordWorkspaces?: unknown[];
	/** `user.tenantId: null` in the workspace sign-in's answer: what makes `startWorkspaceSession` return null. */
	noTenant?: boolean;
};

type ServedCall = { method: string; path: string; search: string; body: string | null; at: number };

type ServedHarness = {
	calls: ServedCall[];
	/** False while an armed answer is held: the witness that a busy-state check ran mid-call. */
	readonly workspaceAnswered: boolean;
	/** The access token this file's workspace answer served, kept so a cookie can be compared to it (never printed). */
	readonly servedAccessToken: string;
	countOf: (method: string, path: string) => number;
	indexOf: (method: string, path: string) => number;
	describe: () => string;
};

/** This file's stand-in for the chooser's and the password sign-in's mock-origin calls (see the header). */
async function serveChoices(page: Page, ids: Record<string, string>, plan: ServedPlan): Promise<ServedHarness> {
	const calls: ServedCall[] = [];
	const servedAccessToken = syntheticAccessToken(ids.user, ids.organizationA, 'lane-a-chooser-workspace-signin');
	const refreshedToken = syntheticAccessToken(ids.user, ids.organizationA, 'lane-a-chooser-refreshed');
	const state = { workspaceAnswered: true };
	const paths = [SIGNIN_WORKSPACE_ROUTE, SIGNIN_PASSWORD_ROUTE, USER_ORGANIZATION_ROUTE, REFRESH_TOKEN_ROUTE];
	const matcher = (url: URL) => url.origin === MOCK_API_ORIGIN && paths.includes(url.pathname);

	await page.route(matcher, async (route) => {
		const request = route.request();
		const method = request.method();
		const url = new URL(request.url());
		if (method === 'OPTIONS') {
			return route.fulfill({ status: 204, headers: CORS_HEADERS });
		}
		calls.push({ method, path: url.pathname, search: url.search, body: request.postData(), at: Date.now() });
		const answer = (status: number, body?: unknown) =>
			route.fulfill({
				status,
				headers: { ...CORS_HEADERS, 'content-type': 'application/json' },
				body: body === undefined ? '' : JSON.stringify(body)
			});

		if (url.pathname === SIGNIN_PASSWORD_ROUTE) {
			return answer(200, { workspaces: plan.passwordWorkspaces ?? servedWorkspaces(ids) });
		}
		if (url.pathname === USER_ORGANIZATION_ROUTE) {
			return answer(
				200,
				plan.organizations ?? {
					items: [
						{
							id: 'lane-a-chooser-user-org',
							userId: ids.user,
							tenantId: ids.tenantA,
							organizationId: ids.organizationA
						}
					],
					total: 1
				}
			);
		}
		if (url.pathname === REFRESH_TOKEN_ROUTE) {
			return answer(200, { token: refreshedToken, refresh_token: WORKSPACE_REFRESH });
		}
		if (url.pathname === SIGNIN_WORKSPACE_ROUTE) {
			if (plan.workspaceHold) {
				state.workspaceAnswered = false;
				await plan.workspaceHold;
				state.workspaceAnswered = true;
			}
			if (plan.workspace) {
				return answer(plan.workspace.status, {
					statusCode: plan.workspace.status,
					message: plan.workspace.message
				});
			}
			return answer(200, {
				user: {
					id: ids.user,
					email: SIGN_IN_EMAIL,
					tenantId: plan.noTenant ? null : ids.tenantA,
					firstName: 'Chooser',
					lastName: 'Edges'
				},
				token: servedAccessToken,
				refresh_token: WORKSPACE_REFRESH
			});
		}
		return answer(599, { statusCode: 599, message: `this file scripted no answer for ${method} ${url.pathname}` });
	});

	return {
		calls,
		get workspaceAnswered() {
			return state.workspaceAnswered;
		},
		servedAccessToken,
		countOf: (method, path) => calls.filter((call) => call.method === method && call.path === path).length,
		indexOf: (method, path) => calls.findIndex((call) => call.method === method && call.path === path),
		describe: () =>
			calls
				.map((call) => `${call.method} ${call.path}${call.search ? `?${call.search.slice(1)}` : ''}`)
				.join(' | ')
	};
}

/* -------------------------------- the chooser's session -------------------------------- */

/** The session cookie Auth.js would have written for this workspace list (`social-session.ts:12-17` accepts it). */
async function mintWorkspaceSession(
	context: BrowserContext,
	ids: Record<string, string>,
	workspaces: unknown[]
): Promise<void> {
	await context.clearCookies();
	await context.addCookies([
		{
			name: SESSION_COOKIE,
			value: await encode({
				token: {
					authCookie: {
						provider: 'google',
						access_token: syntheticAccessToken(ids.user, ids.organizationA, 'lane-a-chooser-session'),
						refresh_token: { token: SESSION_REFRESH },
						confirmed_mail: SIGN_IN_EMAIL,
						organizationId: ids.organizationA,
						tenantId: ids.tenantA,
						userId: ids.user,
						workspaces
					}
				},
				secret: AUTH_SECRET,
				salt: SESSION_COOKIE
			}),
			domain: new URL(APP_ORIGIN).hostname,
			path: '/',
			httpOnly: true,
			secure: false,
			sameSite: 'Lax' as const
		}
	]);
}

/* -------------------------------- reads and helpers -------------------------------- */

const rowsOf = (page: Page) => page.locator('main [data-picker-row]');
const rowOf = (page: Page, text: string) => rowsOf(page).filter({ hasText: text });
const continueButton = (page: Page) => page.locator('#continue-to-workspace');
const createButton = (page: Page) => page.getByRole('button', { name: AUTH.CREATE_NEW, exact: true });
const notYouButton = (page: Page) => page.getByRole('button', { name: AUTH.NOT_YOU, exact: true });
const emailField = (page: Page) => page.locator(`#${EMAIL_FIELD_ID}`);
const passwordField = (page: Page) => page.locator(`#${PASSWORD_FIELD_ID}`);
const submitButton = (page: Page) => page.getByRole('button', { name: EN.auth.signIn.SUBMIT_PASSWORD });
const toasts = (page: Page) => page.locator('[data-sonner-toast]');

/** The page this file set for the next sign-in of the tab, read where the code stores it (`:75`). */
const pathAfterSignIn = (page: Page) =>
	page.evaluate((key) => window.sessionStorage.getItem(key), PATH_AFTER_SIGN_IN_KEY);
const storedPath = async (page: Page): Promise<string | null> => {
	const stored = await pathAfterSignIn(page);
	if (!stored) {
		return null;
	}
	return ((JSON.parse(stored) as { path?: unknown }).path as string | undefined) ?? null;
};

/** Which `[data-picker-row]` holds focus, or -1 when the focus is outside the list. */
const activeRowIndex = (page: Page) =>
	page.evaluate(() =>
		Array.from(document.querySelectorAll('[data-picker-row]')).indexOf(document.activeElement as Element)
	);

/** This file's parked pointer, awaited: sonner pauses its countdowns while the pointer is over the toaster. */
const parkPointer = (page: Page) => page.mouse.move(2, 2);

const openChooser = async (
	page: Page,
	context: BrowserContext,
	ids: Record<string, string>,
	fromPath: string | null
) => {
	if (fromPath) {
		// `router.back()` needs a previous page: "Not you?" is only meaningful when this file arrived from one.
		await page.goto(`${APP_ORIGIN}${fromPath}`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
		await expect(emailField(page), `${fromPath}: the page Back is meant to return to`).toBeVisible({
			timeout: 30_000
		});
	}
	await mintWorkspaceSession(context, ids, servedWorkspaces(ids));
	await page.goto(`${APP_ORIGIN}/auth/workspace`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
	await expect(
		page.locator('main').getByRole('heading', { level: 1 }),
		`auth.workspace.TITLE (${AUTH.TITLE})`
	).toHaveText(AUTH.TITLE);
	await expect(page.getByText(AUTH.DESCRIPTION, { exact: true })).toHaveCount(1);
	await expect(rowsOf(page).first(), 'the chooser listed the served workspaces').toBeVisible({ timeout: 30_000 });
};

/** Polls this file's own stub log for a recorded call and hands it back typed. */
const waitForCall = async (
	harness: ServedHarness,
	method: string,
	path: string,
	message: string,
	afterIndex = -1
): Promise<ServedCall> => {
	const later = () =>
		harness.calls.slice(afterIndex + 1).find((call) => call.method === method && call.path === path);
	await expect.poll(later, { timeout: 30_000, message }).not.toBeUndefined();
	return later() as ServedCall;
};

/** What this file's real `POST /api/auth/finish-setup` sent and got back; the answer is read once, when it arrives. */
type SetupAnswer = {
	method: string;
	path: string;
	status: number;
	answer: string;
	body: string | null;
	requestAt: number;
};

const watchFinishSetup = (page: Page): SetupAnswer[] => {
	const answers: SetupAnswer[] = [];
	page.on('response', (response) => {
		const url = new URL(response.url());
		if (url.origin !== APP_ORIGIN || url.pathname !== FINISH_SETUP_APP_PATH) {
			return;
		}
		const request = response.request();
		// `Request.timing().startTime` is the browser's own epoch time of the request.
		const requestAt = request.timing().startTime;
		void response
			.text()
			.then((answer) =>
				answers.push({
					method: request.method(),
					path: url.pathname,
					status: response.status(),
					answer,
					body: request.postData(),
					requestAt
				})
			)
			.catch(() =>
				answers.push({
					method: request.method(),
					path: url.pathname,
					status: response.status(),
					answer: '<no answer readable>',
					body: request.postData(),
					requestAt
				})
			);
	});
	return answers;
};

/** 90 s, not 30 s: this leg is a browser call into the app's own route, which itself calls the mock several times
 *  (`app/api/auth/finish-setup/route.ts` → `finish-signup.ts:38-57` → `provision.ts:110`), and a loaded lane is slow
 *  (`brief-common` 2026-11-28). */
const waitForFinishSetup = async (answers: SetupAnswer[], message: string): Promise<SetupAnswer> => {
	await expect.poll(() => answers.length, { timeout: 90_000, message }).toBeGreaterThan(0);
	return answers[0];
};

/* -------------------------------- console -------------------------------- */

/** React's dev-mode shell-store warning, excluded for this exact text only (header: "Console rule"). */
const SHELL_STORE_NOISE = 'The result of getSnapshot should be cached to avoid an infinite loop';
/** The lane flake: the shell's own `GET /api/health` timing out (`core/services/client/api/default.ts:42`), excused for
 *  this whole line only, never for a shorter prefix. */
const LOCAL_API_HEALTH_CHECK_TIMEOUT = 'Local API Health Check Error: AxiosError: timeout of 30000ms exceeded';
const LANE_NOISE = [SHELL_STORE_NOISE, LOCAL_API_HEALTH_CHECK_TIMEOUT];

/** The chooser hook's own line for a refused workspace sign-in (`use-authentication-social-login.ts:108`). */
const armedWorkspaceSigninError = (stubMessage: string) => `Workspace signin error: ApiError: ${stubMessage}`;
/** The same `console.error` handed the plain `{errors:{…}}` object of finding 5. */
const NOT_READY_ERROR_LINE = 'Workspace signin error: {errors: Object}';
/** The path that line names: the logger prints `error.config.url` (`logger-adapter.service.ts:192`), and axios' base is
 *  `/api` (`constants.tsx:96`), so the line says `/auth/finish-setup` although the request went to
 *  `${FINISH_SETUP_APP_PATH}` (measured `…s3-lane-a-chooseredges-1.log` failure 1). */
const SETUP_LOG_PATH = '/auth/finish-setup';
/** The client's own line for a refused `finishSignupSetup` (`logger-adapter.service.ts:199`, logged at `:208`). */
const armedSetupRefusal = (status: number) => `[ERROR] [HttpClient] HTTP Error: POST ${SETUP_LOG_PATH} ${status}`;

const consoleFindings = (shield: Shield, armed: string[] = []) =>
	shield
		.consoleErrors()
		.filter((line) => !LANE_NOISE.some((noise) => line.includes(noise)))
		.filter((line) => !armed.some((text) => line.includes(text)));

/** The cookies of the auth family that carry a value; values are never printed. */
const writtenAuthCookies = async (context: BrowserContext): Promise<string[]> =>
	(await context.cookies())
		.filter((cookie) => cookie.name.startsWith('auth-') && cookie.value !== '')
		.map((cookie) => cookie.name);

/* -------------------------------- the chooser: Create a new workspace -------------------------------- */

test.describe('lane-a · the workspace chooser: Create a new workspace, its keys, and Not you?', () => {
	test('1 · "Create a new workspace": the page it stores, the sign-in it sends, and where the person lands', async ({
		page,
		context,
		fixture,
		mock,
		shield
	}) => {
		const ids = fixture.ids;
		let releaseWorkspace: () => void = () => undefined;
		const workspaceHold = new Promise<void>((resolve) => {
			releaseWorkspace = resolve;
		});
		try {
			const harness = await serveChoices(page, ids, { workspaceHold });
			await openChooser(page, context, ids, null);

			await createButton(page).click({ timeout: 15_000 });
			const signin = await waitForCall(
				harness,
				'POST',
				SIGNIN_WORKSPACE_ROUTE,
				`the creation leg never sent a workspace sign-in; this file's stub saw: ${harness.describe()}`
			);
			// finding 1: the click is a submit, so the answer is still outstanding while this file reads the page.
			expect(
				harness.workspaceAnswered,
				'the held workspace sign-in answered before this file could look at it'
			).toBe(false);

			const body = JSON.parse(signin.body ?? '{}') as Record<string, unknown>;
			expect(Object.keys(body).sort(), 'the body of signInWorkspace (signin.service.ts:125-128)').toEqual([
				'defaultTeamId',
				'email',
				'lastTeamId',
				'token'
			]);
			expect(body.email, 'the session address (use-authentication-social-login.ts:42)').toBe(SIGN_IN_EMAIL);
			expect(body.token, 'the token of the workspace the chooser had selected').toBe(TOKEN_A);
			expect(body.defaultTeamId, 'the selected team').toBe(ids.teamA);
			expect(body.lastTeamId, 'the selected team, never an empty lastTeamId (:46-48)').toBe(ids.teamA);

			// `setPathAfterSignIn` (`workspace-picker.tsx:428` → `navigate-after-sign-in.ts:71-82`).
			await expect
				.poll(() => pathAfterSignIn(page), { timeout: 30_000, message: 'nothing was stored for this sign-in' })
				.not.toBeNull();
			const stored = JSON.parse((await pathAfterSignIn(page)) ?? '{}') as { path?: unknown; setAt?: unknown };
			expect(stored.path, 'the page stored for this sign-in is CREATE_WORKSPACE_PATH').toBe(
				CREATE_WORKSPACE_PATH
			);
			expect(typeof stored.setAt, 'the entry carries the time it was set (`:74`)').toBe('number');

			report('1 creation leg', {
				calls: harness.describe(),
				bodyKeys: Object.keys(body).sort(),
				storedPath: stored.path,
				storedHasSetAt: typeof stored.setAt === 'number',
				continueDisabled: await continueButton(page).isDisabled(),
				createDisabled: await createButton(page).isDisabled()
			});

			releaseWorkspace();
			// The answer is 200, so `navigateAfterSignIn` (`:105` → `:26-32`) takes the stored page: a full page load.
			await expect
				.poll(() => new URL(page.url()).pathname, {
					timeout: 60_000,
					message: `the person was not taken to ${CREATE_WORKSPACE_PATH}; the address is ${page.url()}`
				})
				.toBe(CREATE_WORKSPACE_PATH);
			await waitForShellReady(page);
			// `takePathAfterSignIn` (:144-164) removes what was stored, so a later sign-in does not reopen it.
			expect(
				await storedPath(page),
				'the page set for this sign-in was taken, not left for the next one'
			).toBeNull();

			const cookies = await writtenAuthCookies(context);
			const jar = await context.cookies();
			const written = (name: string) => jar.find((cookie) => cookie.name === name)?.value;
			report('1 landed', {
				url: new URL(page.url()).pathname,
				documents: shield.documents().map((d) => `${d.status} ${new URL(d.url).pathname}`),
				authCookies: cookies.sort(),
				tokenIsTheStubAnswer: written('auth-token') === harness.servedAccessToken,
				mockSignInCalls: (await mock.calls('signin.workspace')).length,
				consoleErrors: consoleFindings(shield)
			});
			expect(
				await mock.calls('signin.workspace'),
				'the lane mock never saw this call: this file answered it'
			).toHaveLength(0);
			expect(cookies.sort(), 'the sign-in wrote its session').toEqual(
				expect.arrayContaining([
					'auth-token',
					'auth-refresh-token',
					'auth-tenant-id',
					'auth-user-id',
					'auth-organization-id'
				])
			);
			expect(
				written('auth-token') === harness.servedAccessToken,
				'the token cookie holds the answer this file served'
			).toBe(true);
			// A quiet window, not a wait for something: the shell is ready above, and these 2.5 s prove that the landing
			// added no console error (measured `errorCount 0` in …probe-2.log F).
			await page.waitForTimeout(2_500);
			expect(consoleFindings(shield), `the creation leg logged: ${shield.consoleErrors().join(' || ')}`).toEqual(
				[]
			);
			expect(shield.pageErrors(), 'and threw nothing').toEqual([]);
		} finally {
			releaseWorkspace();
		}
	});

	test('2 · "Create a new workspace" refused 401: the sign-in was sent, its page is kept, no session written', async ({
		page,
		context,
		fixture,
		mock,
		shield
	}) => {
		const ids = fixture.ids;
		const stubMessage = 'lane-a chooser creation refused the workspace sign-in';
		const harness = await serveChoices(page, ids, { workspace: { status: 401, message: stubMessage } });
		await openChooser(page, context, ids, null);
		const rowsBefore = await rowsOf(page).count();

		await parkPointer(page);
		await createButton(page).click({ timeout: 15_000 });
		const signin = await waitForCall(
			harness,
			'POST',
			SIGNIN_WORKSPACE_ROUTE,
			'the creation leg never sent a sign-in'
		);

		// The refusal arrived; the toast is the positive signal after which every absence below is read.
		await expect(
			toasts(page).filter({ hasText: EN.pages.auth.WORKSPACE_OPEN_FAILED }),
			'the failure toast'
		).toHaveCount(1, {
			timeout: 30_000
		});
		await expect(
			toasts(page).filter({ hasText: EN.toasts.REASONS.SESSION }),
			'401 → toasts.REASONS.SESSION'
		).toHaveCount(1);

		await expect.poll(() => new URL(page.url()).pathname, { timeout: 10_000 }).toBe('/auth/workspace');
		expect(await storedPath(page), 'a refused sign-in leaves its page stored (takePathAfterSignIn never ran)').toBe(
			CREATE_WORKSPACE_PATH
		);
		await expect(rowsOf(page), 'the list is still there to choose from').toHaveCount(rowsBefore);
		await expect(continueButton(page)).toBeEnabled();
		await expect(continueButton(page)).not.toHaveAttribute('aria-busy', 'true');
		expect(await writtenAuthCookies(context), 'a refused sign-in wrote no cookie').toEqual([]);
		expect(await mock.calls('signin.workspace'), 'the lane mock never saw this call').toHaveLength(0);

		report('2 refused creation leg', {
			call: `${signin.method} ${signin.path}`,
			storedPath: await storedPath(page),
			toasts: (await toasts(page).allInnerTexts()).map((text) => text.replace(/\s+/g, ' ').trim()),
			rows: await rowsOf(page).count(),
			consoleErrors: consoleFindings(shield, [armedWorkspaceSigninError(stubMessage)])
		});
		await parkPointer(page);
		await expect(toasts(page), 'the toast is gone once its countdown was allowed to run').toHaveCount(0, {
			timeout: 30_000
		});
		expect(
			consoleFindings(shield, [armedWorkspaceSigninError(stubMessage)]),
			`the refusal logged more than the line this file armed: ${shield.consoleErrors().join(' || ')}`
		).toEqual([]);
		expect(shield.pageErrors(), 'the refusal threw nothing in the page').toEqual([]);
	});

	/* -------------------------------- the chooser: the keyboard picker -------------------------------- */

	test('3 · the arrow keys: the walk through every row, no wrap at either end, nothing outside the list', async ({
		page,
		context,
		fixture,
		shield
	}) => {
		const ids = fixture.ids;
		const harness = await serveChoices(page, ids, {});
		await openChooser(page, context, ids, null);

		// The served list: the selected workspace with its two teams open, the other collapsed (`page-component.tsx:140-158`).
		await expect(rowsOf(page)).toHaveCount(4);
		await expect(rowOf(page, WORKSPACE_A)).toHaveAttribute('aria-pressed', 'true');
		await expect(rowOf(page, WORKSPACE_A)).toHaveAttribute('aria-expanded', 'true');
		await expect(rowOf(page, WORKSPACE_B)).toHaveAttribute('aria-pressed', 'false');
		await expect(rowOf(page, WORKSPACE_B)).toHaveAttribute('aria-expanded', 'false');
		await expect(rowOf(page, WORKSPACE_A)).toContainText(pluralOf(AUTH.TEAM_COUNT, 2));
		await expect(rowOf(page, TEAM_A1_NAME)).toContainText(pluralOf(SCENE.MEMBER_COUNT, TEAM_A1_MEMBERS));
		await expect(page.getByRole('group', { name: filled(AUTH.TEAMS_OF, { workspace: WORKSPACE_A }) })).toHaveCount(
			1
		);
		// The keycap of the workspace this file has **not** selected is the digit that selects it (:296-301,342-349).
		await expect(page.locator('main kbd')).toHaveCount(1);
		await expect(page.locator('main kbd').first()).toHaveText('2');
		await expect(page.locator('main kbd').first()).toHaveAttribute('aria-hidden', 'true');

		// finding 3: with focus outside the list, the picker's own keys never reach it.
		await expect
			.poll(() => activeRowIndex(page), { timeout: 5_000, message: 'no row holds focus when the chooser opens' })
			.toBe(-1);
		await page.keyboard.press('ArrowDown');
		await expect
			.poll(() => activeRowIndex(page), {
				timeout: 5_000,
				message: 'ArrowDown with no row focused moved nothing'
			})
			.toBe(-1);

		await rowsOf(page).first().focus();
		await expect.poll(() => activeRowIndex(page), { timeout: 15_000 }).toBe(0);
		await page.keyboard.press('ArrowDown');
		await expect
			.poll(() => activeRowIndex(page), { timeout: 15_000, message: 'ArrowDown never moved the focus' })
			.toBe(1);
		await expect(rowOf(page, TEAM_A1_NAME), 'the second row is the selected workspace’s first team').toHaveCount(1);
		await page.keyboard.press('ArrowDown');
		await expect.poll(() => activeRowIndex(page), { timeout: 15_000 }).toBe(2);
		await page.keyboard.press('ArrowUp');
		await expect
			.poll(() => activeRowIndex(page), { timeout: 15_000, message: 'ArrowUp never moved the focus back' })
			.toBe(1);

		// Both ends: `focusNeighbourRow` (:139-141) returns when the neighbour does not exist.
		await rowsOf(page).last().focus();
		await expect.poll(() => activeRowIndex(page), { timeout: 15_000 }).toBe(3);
		await page.keyboard.press('ArrowDown');
		await expect
			.poll(() => activeRowIndex(page), { timeout: 5_000, message: 'ArrowDown at the last row does not wrap' })
			.toBe(3);
		await rowsOf(page).first().focus();
		await expect.poll(() => activeRowIndex(page), { timeout: 15_000 }).toBe(0);
		await page.keyboard.press('ArrowUp');
		await expect
			.poll(() => activeRowIndex(page), { timeout: 5_000, message: 'ArrowUp at the first row does not wrap' })
			.toBe(0);

		// None of that touched the list or the selection, and nothing was sent.
		await expect(rowsOf(page)).toHaveCount(4);
		await expect(rowOf(page, WORKSPACE_A)).toHaveAttribute('aria-pressed', 'true');
		await expect(rowOf(page, TEAM_A2_NAME)).toHaveAttribute('aria-pressed', 'false');
		report('3 arrows', {
			activeRowIndex: await activeRowIndex(page),
			rows: await rowsOf(page).count(),
			calls: harness.describe()
		});
		expect(harness.calls, `the arrow keys sent something: ${harness.describe()}`).toEqual([]);
		expect(consoleFindings(shield), `the arrow keys logged: ${shield.consoleErrors().join(' || ')}`).toEqual([]);
		expect(shield.pageErrors()).toEqual([]);
	});

	test('4 · the digits: what they select, what they collapse, and the keys handleListKeyDown ignores', async ({
		page,
		context,
		fixture,
		shield
	}) => {
		const ids = fixture.ids;
		const harness = await serveChoices(page, ids, {});
		await openChooser(page, context, ids, null);
		await expect(rowsOf(page)).toHaveCount(4);

		// finding 2: a digit names `shown[key-1]`, an entry of the workspace list; the keycap said which one.
		await rowsOf(page).first().focus();
		await page.keyboard.press('2');
		await expect(rowOf(page, WORKSPACE_B), 'the keycap 2 selected the second workspace').toHaveAttribute(
			'aria-pressed',
			'true'
		);
		await expect(rowOf(page, WORKSPACE_B)).toHaveAttribute('aria-expanded', 'true');
		await expect(rowOf(page, WORKSPACE_A)).toHaveAttribute('aria-pressed', 'false');
		await expect(rowOf(page, WORKSPACE_A)).toHaveAttribute('aria-expanded', 'false');
		await expect(rowOf(page, TEAM_B1_NAME), 'and opened its team').toHaveAttribute('aria-pressed', 'true');
		await expect(page.getByRole('group', { name: filled(AUTH.TEAMS_OF, { workspace: WORKSPACE_B }) })).toHaveCount(
			1
		);
		// The team rows are not part of `shown`, so no digit ever selects one, and the closed list is gone.
		await expect(rowsOf(page)).toHaveCount(3);
		await expect(rowOf(page, TEAM_A1_NAME), 'the collapsed workspace no longer lists its teams').toHaveCount(0);

		// finding 4: the digit of the workspace that is already selected collapses it, and again opens it.
		await page.keyboard.press('2');
		await expect(rowOf(page, WORKSPACE_B)).toHaveAttribute('aria-expanded', 'false');
		await expect(rowOf(page, TEAM_B1_NAME)).toHaveCount(0);
		await expect(rowOf(page, WORKSPACE_B)).toHaveAttribute('aria-pressed', 'true');
		await page.keyboard.press('2');
		await expect(rowOf(page, WORKSPACE_B)).toHaveAttribute('aria-expanded', 'true');
		await expect(rowOf(page, TEAM_B1_NAME)).toHaveCount(1);

		// finding 2: the keys `handleListKeyDown` does not handle, and the digits it refuses (`DIGIT_KEY` :53, `shown` :219).
		for (const key of ['Home', 'End', 'a', '0', '3', '9', 'PageDown']) {
			await page.keyboard.press(key);
		}
		await expect(rowsOf(page)).toHaveCount(3);
		await expect(rowOf(page, WORKSPACE_B)).toHaveAttribute('aria-pressed', 'true');
		await expect(rowOf(page, WORKSPACE_A)).toHaveAttribute('aria-pressed', 'false');

		// finding 2: Enter on a row is the browser clicking that `type="button"` row — a select, never a submit.
		await rowsOf(page).first().focus();
		await page.keyboard.press('Enter');
		await expect(rowOf(page, WORKSPACE_A), 'Enter selected the focused row').toHaveAttribute(
			'aria-pressed',
			'true'
		);
		await expect(rowOf(page, WORKSPACE_B)).toHaveAttribute('aria-pressed', 'false');
		await page.keyboard.press('Enter');
		await expect(rowOf(page, WORKSPACE_A)).toHaveAttribute('aria-expanded', 'false');
		await page.keyboard.press('Enter');
		await expect(rowOf(page, WORKSPACE_A)).toHaveAttribute('aria-expanded', 'true');

		report('4 digits', {
			calls: harness.describe(),
			rows: await rowsOf(page).count(),
			pressedA: await rowOf(page, WORKSPACE_A).getAttribute('aria-pressed'),
			pressedB: await rowOf(page, WORKSPACE_B).getAttribute('aria-pressed'),
			expandedA: await rowOf(page, WORKSPACE_A).getAttribute('aria-expanded')
		});
		expect(harness.calls, `the keys sent something: ${harness.describe()}`).toEqual([]);
		await expect(continueButton(page), 'no key started a sign-in').toBeEnabled();
		expect(consoleFindings(shield), `the digit keys logged: ${shield.consoleErrors().join(' || ')}`).toEqual([]);
		expect(shield.pageErrors()).toEqual([]);
	});

	test('choosing the second workspace by keyboard', async ({ page, context, fixture, shield }) => {
		const ids = fixture.ids;
		const harness = await serveChoices(page, ids, {});

		await openChooser(page, context, ids, null);
		await expect(rowsOf(page)).toHaveCount(4);

		await rowsOf(page).first().focus();
		await page.keyboard.press('2');

		await expect(rowOf(page, WORKSPACE_B), 'the keycap 2 selected the second workspace').toHaveAttribute(
			'aria-pressed',
			'true'
		);
		await expect(rowOf(page, WORKSPACE_B)).toHaveAttribute('aria-expanded', 'true');
		await expect(rowOf(page, WORKSPACE_A)).toHaveAttribute('aria-pressed', 'false');
		await expect(rowOf(page, WORKSPACE_A)).toHaveAttribute('aria-expanded', 'false');
		await expect(rowOf(page, TEAM_B1_NAME), 'and opened its team').toHaveAttribute('aria-pressed', 'true');
		await expect(page.getByRole('group', { name: filled(AUTH.TEAMS_OF, { workspace: WORKSPACE_B }) })).toHaveCount(
			1
		);

		const signinPromise = waitForCall(
			harness,
			'POST',
			SIGNIN_WORKSPACE_ROUTE,
			`the keyboard chooser never sent a workspace sign-in; this file's stub saw: ${harness.describe()}`
		);

		await continueButton(page).press('Enter');

		const signin = await signinPromise;

		const body = JSON.parse(signin.body ?? '{}');
		expect(body).toEqual({ email: SIGN_IN_EMAIL, token: TOKEN_B, defaultTeamId: ids.teamB, lastTeamId: ids.teamB });

		await expect
			.poll(() => new URL(page.url()).pathname, {
				timeout: 60_000,
				message: `the answered sign-in never opened the app; the address is ${page.url()}`
			})
			.toBe('/');

		await waitForShellReady(page);
		expect(harness.countOf('POST', SIGNIN_WORKSPACE_ROUTE)).toBe(1);
		expect(shield.pageErrors()).toEqual([]);
	});

	test('5 · "Not you?": what it clears, and where router.back() takes the person', async ({
		page,
		context,
		fixture,
		mock,
		shield
	}) => {
		const ids = fixture.ids;
		const stubMessage = 'lane-a chooser Not-you refused the workspace sign-in';
		const harness = await serveChoices(page, ids, { workspace: { status: 401, message: stubMessage } });
		// Arrive from a known page, so "back" is a defined trip rather than an empty history.
		await openChooser(page, context, ids, '/auth/passcode');
		await expect(page.getByText(AUTH.SIGNED_IN_AS, { exact: true })).toHaveCount(1);
		await expect(
			page.getByText(WORKSPACE_A_EMAIL, { exact: true }),
			'the address the chooser prints is the first entry’s own (workspace-picker.tsx:169)'
		).toHaveCount(1);

		// Put a page in storage for this sign-in first, so the clearing below clears something.
		await parkPointer(page);
		await createButton(page).click({ timeout: 15_000 });
		await waitForCall(harness, 'POST', SIGNIN_WORKSPACE_ROUTE, 'the creation leg never sent a sign-in');
		await expect
			.poll(() => storedPath(page), { timeout: 30_000, message: 'the creation leg stored nothing' })
			.toBe(CREATE_WORKSPACE_PATH);
		await expect(
			toasts(page).filter({ hasText: EN.pages.auth.WORKSPACE_OPEN_FAILED }),
			'the refused sign-in is the positive signal that the chooser is still here'
		).toHaveCount(1, { timeout: 30_000 });

		await notYouButton(page).click({ timeout: 15_000 });
		// `workspace-picker.tsx:249-252` clears only the page it set, then `page-component.tsx:201-203` `router.back()`.
		await expect
			.poll(() => storedPath(page), {
				timeout: 30_000,
				message: 'clearPathAfterSignInIf did not drop what "Create a new workspace" set'
			})
			.toBeNull();
		await expect
			.poll(() => new URL(page.url()).pathname, {
				timeout: 30_000,
				message: `Not you? did not go back to the page this file arrived from; the address is ${page.url()}`
			})
			.toBe('/auth/passcode');

		await expect(emailField(page), 'the sign-in page Back returned to').toBeVisible({ timeout: 30_000 });
		await expect(rowsOf(page), 'the chooser is gone from the document').toHaveCount(0);
		expect(await writtenAuthCookies(context), 'no session was written on the way').toEqual([]);

		report('5 Not you?', {
			fromPath: '/auth/passcode',
			url: new URL(page.url()).pathname,
			printedEmail: WORKSPACE_A_EMAIL,
			calls: harness.describe(),
			mockSignInCalls: (await mock.requests()).filter((r) => r.path.includes('signin.workspace')).length,
			consoleErrors: consoleFindings(shield, [armedWorkspaceSigninError(stubMessage)])
		});
		await parkPointer(page);
		await expect(toasts(page)).toHaveCount(0, { timeout: 30_000 });
		expect(
			consoleFindings(shield, [armedWorkspaceSigninError(stubMessage)]),
			`Not you? logged more than the line this file armed: ${shield.consoleErrors().join(' || ')}`
		).toEqual([]);
		expect(shield.pageErrors()).toEqual([]);
	});

	test('10 · a held chooser sign-in: the busy state while it is recorded and unanswered, then the landing', async ({
		page,
		context,
		fixture,
		mock,
		shield
	}) => {
		const ids = fixture.ids;
		let releaseWorkspace: () => void = () => undefined;
		const workspaceHold = new Promise<void>((resolve) => {
			releaseWorkspace = resolve;
		});
		try {
			const harness = await serveChoices(page, ids, { workspaceHold });
			await openChooser(page, context, ids, null);
			await expect(continueButton(page)).toHaveText(EN.common.CONTINUE);
			await parkPointer(page);
			await continueButton(page).click({ timeout: 15_000 });

			await waitForCall(
				harness,
				'POST',
				SIGNIN_WORKSPACE_ROUTE,
				`Continue never sent the workspace sign-in; this file's stub saw: ${harness.describe()}`
			);
			expect(harness.workspaceAnswered, 'the held sign-in answered before this file could look at it').toBe(
				false
			);

			// `Button loading={signInWorkspaceLoading}` and the picker's `isSubmitting` (:170-172,298,314,378,427).
			await expect(continueButton(page)).toHaveAttribute('aria-busy', 'true');
			await expect(continueButton(page)).toBeDisabled();
			await expect(
				continueButton(page).locator('.animate-spin'),
				'the busy Continue showed no spinner'
			).toHaveCount(1);
			await expect(createButton(page)).toBeDisabled();
			await expect(rowsOf(page)).toHaveCount(4);
			await expect(rowOf(page, WORKSPACE_B)).toBeDisabled();
			await expect(rowOf(page, TEAM_A1_NAME)).toBeDisabled();
			// finding 8: the workspace that is not the selected one is dimmed (`isDimmed` :298 → `opacity-50` :307).
			await expect(
				page.locator('main [data-picker-row] >> xpath=..').filter({ hasText: WORKSPACE_B }).first()
			).toHaveClass(/opacity-50/);
			await expect.poll(() => new URL(page.url()).pathname, { timeout: 10_000 }).toBe('/auth/workspace');

			report('10 held sign-in', {
				calls: harness.describe(),
				ariaBusy: await continueButton(page).getAttribute('aria-busy'),
				continueDisabled: await continueButton(page).isDisabled(),
				createDisabled: await createButton(page).isDisabled(),
				rowsDisabled: await rowsOf(page).evaluateAll(
					(els) => els.filter((el) => el.hasAttribute('disabled')).length
				)
			});

			releaseWorkspace();
			await expect
				.poll(() => new URL(page.url()).pathname, {
					timeout: 60_000,
					message: `the answered sign-in never opened the app; the address is ${page.url()}`
				})
				.toBe('/');
			await waitForShellReady(page);
			const jar = await context.cookies();
			const written = (name: string) => jar.find((cookie) => cookie.name === name)?.value;
			report('10 landed', {
				url: new URL(page.url()).pathname,
				authCookies: (await writtenAuthCookies(context)).sort(),
				tokenIsTheStubAnswer: written('auth-token') === harness.servedAccessToken,
				mockSignInCalls: (await mock.calls('signin.workspace')).length,
				consoleErrors: consoleFindings(shield)
			});
			expect(
				await mock.calls('signin.workspace'),
				'the lane mock never saw this call: this file answered it'
			).toHaveLength(0);
			expect(
				written('auth-token') === harness.servedAccessToken,
				'the cookie holds the answer this file served'
			).toBe(true);
			// A quiet window, not a wait for something: the shell is ready above, and these 2.5 s prove the landing added no
			// console error (measured `errorCount 0` in …probe-3.log K2).
			await page.waitForTimeout(2_500);
			expect(
				consoleFindings(shield),
				`the held sign-in and its shell logged: ${shield.consoleErrors().join(' || ')}`
			).toEqual([]);
			expect(shield.pageErrors()).toEqual([]);
		} finally {
			releaseWorkspace();
		}
	});
});

/* --------------------------- the password sign-in with no organization --------------------------- */

test.describe('lane-a · the password sign-in with no organization: the finishSignupSetup leg and notReadyError', () => {
	const openPasswordStep = async (page: Page, harness: ServedHarness) => {
		await expect(emailField(page), 'the credentials form').toBeVisible({ timeout: 30_000 });
		await emailField(page).fill(SIGN_IN_EMAIL, { timeout: 15_000 });
		await passwordField(page).fill(TYPED_PASSWORD, { timeout: 15_000 });
		await submitButton(page).click({ timeout: 15_000 });
		await waitForCall(harness, 'POST', SIGNIN_PASSWORD_ROUTE, 'the password sign-in was never sent');
		await expect(continueButton(page), 'the workspace step the answer painted').toBeVisible({ timeout: 30_000 });
	};

	test('6 · an answer with no organization: the calls of the setup leg, in order, and its 502', async ({
		page,
		fixture,
		mock,
		shield
	}) => {
		const ids = fixture.ids;
		const harness = await serveChoices(page, ids, { noTenant: true });
		const setupAnswers = watchFinishSetup(page);
		await page.goto(`${APP_ORIGIN}/auth/password`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
		await openPasswordStep(page, harness);

		await parkPointer(page);
		await continueButton(page).click({ timeout: 15_000 });
		const signin = await waitForCall(
			harness,
			'POST',
			SIGNIN_WORKSPACE_ROUTE,
			`Continue never sent the workspace sign-in; this file's stub saw: ${harness.describe()}`
		);
		const signinBody = JSON.parse(signin.body ?? '{}') as Record<string, unknown>;
		expect(signinBody.email, 'the address that was typed').toBe(SIGN_IN_EMAIL);
		expect(signinBody.token, 'the token of the workspace the step had selected').toBe(TOKEN_A);
		expect(signinBody.lastTeamId, 'the selected team (`use-authentication-password.ts:158`)').toBe(ids.teamA);

		// `startWorkspaceSession` asks for the organization list only when the answer carries a tenant (:248-256).
		expect(
			harness.countOf('GET', USER_ORGANIZATION_ROUTE),
			'the organization read ran without a tenant to ask for'
		).toBe(0);

		const setup = await waitForFinishSetup(
			setupAnswers,
			`the setup leg never asked ${FINISH_SETUP_APP_PATH}; this file's stub saw: ${harness.describe()}`
		);
		const setupBody = JSON.parse(setup.body ?? '{}') as Record<string, unknown>;
		report('6 setup leg', {
			calls: harness.describe(),
			setup: `${setup.method} ${setup.path} → ${setup.status} ${setup.answer}`,
			setupKeys: Object.keys(setupBody).sort(),
			serverSideMockSignins: (await mock.calls('signin.workspace')).length,
			url: new URL(page.url()).pathname
		});
		expect(setup.method, 'the leg is a POST to this app’s own route').toBe('POST');
		expect(
			setup.path,
			'finishSignupSetup’s target (`signin.service.ts:304`; `API_BASE_URL` is `/api`, `constants.tsx:96`)'
		).toBe(FINISH_SETUP_APP_PATH);
		expect(Object.keys(setupBody).sort(), 'the body of finishSignupSetup (:304)').toEqual(['email', 'token']);
		expect(setupBody.email, 'the typed address, read from this file').toBe(SIGN_IN_EMAIL);
		expect(setupBody.token, 'the workspace token of the served entry').toBe(TOKEN_A);
		// The leg follows the sign-in it was asked after (`:191-198`), proved on one clock.
		expect(
			setup.requestAt >= signin.at,
			`the setup request (${setup.requestAt}) did not follow the sign-in (${signin.at})`
		).toBe(true);
		// Measured in …probe-2.log H: the real route started its own server-side call to the mock, which refused it.
		expect(
			(await mock.calls('signin.workspace')).length,
			'the real route never asked the backend for the provisioning that the 502 reports'
		).toBeGreaterThanOrEqual(1);
		// `provision.ts:115` → `failed` → `route.ts:58-59`.
		expect(setup.status, `what the real route answered: ${setup.answer}`).toBe(502);
		expect(setup.answer, 'the reason the route names').toBe('{"reason":"unavailable"}');

		expect(
			consoleFindings(shield, [armedSetupRefusal(502)]),
			`the leg logged more than the line this file armed: ${shield.consoleErrors().join(' || ')}`
		).toEqual([]);
		expect(shield.pageErrors()).toEqual([]);
	});

	test('7 · notReadyError: the only face is the WORKSPACE_OPEN_FAILED toast, and the step is kept', async ({
		page,
		context,
		fixture,
		shield
	}) => {
		const ids = fixture.ids;
		const harness = await serveChoices(page, ids, { noTenant: true });
		const setupAnswers = watchFinishSetup(page);
		await page.goto(`${APP_ORIGIN}/auth/password`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
		await openPasswordStep(page, harness);

		await parkPointer(page);
		await continueButton(page).click({ timeout: 15_000 });
		await waitForCall(harness, 'POST', SIGNIN_WORKSPACE_ROUTE, 'Continue never sent the workspace sign-in');
		const setup = await waitForFinishSetup(setupAnswers, 'the setup leg never asked its route');

		// The failure face: `onContinueFailed` (`use-remembered-team-continue.ts:69-78`); the reason `errorReasonKeyOf`
		// picks for an error that names no status (`error-feedback.ts:58-71,20-32`) → `toasts.REASONS.UNKNOWN`.
		const toast = toasts(page).filter({ hasText: EN.pages.auth.WORKSPACE_OPEN_FAILED });
		await expect(toast, 'the toast named by onContinueFailed').toHaveCount(1, { timeout: 30_000 });
		await expect(toast.first(), 'a plain {errors:{…}} carries no status → toasts.REASONS.UNKNOWN').toContainText(
			EN.toasts.REASONS.UNKNOWN
		);

		// finding 5: the sentence `notReadyError` built (`signin.service.ts:289-295`) is never painted. Both reads come
		// after the toast above, i.e. after the leg that would have painted it had it painted anything.
		await expect(page.getByText(NOT_READY_COPY, { exact: true }), 'the not-ready sentence on screen').toHaveCount(
			0
		);
		await expect(page.getByText(NOT_READY_FRAGMENT), 'any part of the not-ready sentence on screen').toHaveCount(0);

		// finding 7: the person stays on the workspace step, able to choose again.
		await expect.poll(() => new URL(page.url()).pathname, { timeout: 10_000 }).toBe('/auth/password');
		await expect(rowsOf(page)).toHaveCount(4);
		await expect(continueButton(page)).toBeEnabled();
		await expect(continueButton(page)).not.toHaveAttribute('aria-busy', 'true');
		expect(await writtenAuthCookies(context), 'the leg wrote no session').toEqual([]);

		report('7 notReadyError face', {
			setup: `${setup.status} ${setup.answer}`,
			toasts: (await toast.allInnerTexts()).map((text) => text.replace(/\s+/g, ' ').trim()),
			notReadyShown: await page.getByText(NOT_READY_FRAGMENT).count(),
			rows: await rowsOf(page).count(),
			consoleErrors: consoleFindings(shield, [armedSetupRefusal(setup.status)])
		});
		await parkPointer(page);
		await expect(toasts(page), 'the toast is gone once its countdown ran').toHaveCount(0, { timeout: 30_000 });
		expect(
			consoleFindings(shield, [armedSetupRefusal(setup.status)]),
			`the leg logged more than the line this file armed: ${shield.consoleErrors().join(' || ')}`
		).toEqual([]);
		expect(shield.pageErrors()).toEqual([]);
	});

	test('8 · a refused setup step answered 400: the same face, and what was typed is kept', async ({
		page,
		fixture,
		mock,
		shield
	}) => {
		const ids = fixture.ids;
		// An entry whose token is an empty string: `route.ts:24-29` trims it and answers 400 for the body, so
		// `finishSignupSetup` gets `false` (:305) and `signInWorkspaceGauzy` throws `notReadyError()` (:208).
		const harness = await serveChoices(page, ids, {
			noTenant: true,
			passwordWorkspaces: servedWorkspaces(ids, EMPTY_TOKEN)
		});
		const setupAnswers = watchFinishSetup(page);
		await page.goto(`${APP_ORIGIN}/auth/password`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
		await openPasswordStep(page, harness);

		await parkPointer(page);
		await continueButton(page).click({ timeout: 15_000 });
		const signin = await waitForCall(
			harness,
			'POST',
			SIGNIN_WORKSPACE_ROUTE,
			'Continue never sent the workspace sign-in'
		);
		expect(JSON.parse(signin.body ?? '{}').token, 'the empty token of the selected entry').toBe(EMPTY_TOKEN);
		const setup = await waitForFinishSetup(setupAnswers, 'the refused setup leg never asked its route');
		expect(setup.status, `the route's own body check (route.ts:24-29): ${setup.answer}`).toBe(400);
		expect(setup.answer, 'the reason the route names').toBe('{"reason":"invalid"}');
		expect(JSON.parse(setup.body ?? '{}').token, 'the leg sent the empty token it was handed').toBe(EMPTY_TOKEN);

		await expect(
			toasts(page).filter({ hasText: EN.pages.auth.WORKSPACE_OPEN_FAILED }),
			'the 400 ends the same way the 502 does'
		).toHaveCount(1, { timeout: 30_000 });
		await expect(toasts(page).filter({ hasText: EN.toasts.REASONS.UNKNOWN })).toHaveCount(1);
		await expect(page.getByText(NOT_READY_FRAGMENT), 'the not-ready sentence on screen').toHaveCount(0);
		await expect(rowsOf(page)).toHaveCount(4);
		await expect(continueButton(page)).toBeEnabled();

		// finding 7: leaving the step shows the form with what was typed (`workspace-steps.tsx:248-251` only sets the
		// screen back; the values live in the hook, `use-authentication-password.ts:32`).
		await notYouButton(page).click({ timeout: 15_000 });
		await expect(emailField(page), 'the credentials form after leaving the step').toBeVisible({ timeout: 30_000 });
		await expect(emailField(page)).toHaveValue(SIGN_IN_EMAIL);
		await expect(passwordField(page)).toHaveValue(TYPED_PASSWORD);
		await expect(continueButton(page)).toHaveCount(0);

		report('8 refused 400', {
			setup: `${setup.status} ${setup.answer}`,
			calls: harness.describe(),
			mockFinishSetup: (await mock.calls('finish-setup')).length,
			consoleErrors: consoleFindings(shield, [armedSetupRefusal(400)])
		});
		await parkPointer(page);
		await expect(toasts(page)).toHaveCount(0, { timeout: 30_000 });
		expect(
			consoleFindings(shield, [armedSetupRefusal(400)]),
			`the refused leg logged more than the line this file armed: ${shield.consoleErrors().join(' || ')}`
		).toEqual([]);
		expect(shield.pageErrors()).toEqual([]);
	});

	test('9 · the chooser with no organization in its list: the same sentence, the same toast, never the copy', async ({
		page,
		context,
		fixture,
		shield
	}) => {
		const ids = fixture.ids;
		const harness = await serveChoices(page, ids, { organizations: { items: [], total: 0 } });
		await openChooser(page, context, ids, null);
		await parkPointer(page);
		await continueButton(page).click({ timeout: 15_000 });

		await waitForCall(harness, 'POST', SIGNIN_WORKSPACE_ROUTE, 'Continue never sent the workspace sign-in');
		// The organization read is looked for **after** the sign-in's index, so an earlier read cannot answer for it.
		const organizationRead = await waitForCall(
			harness,
			'GET',
			USER_ORGANIZATION_ROUTE,
			'the organization read never followed the workspace sign-in',
			harness.indexOf('POST', SIGNIN_WORKSPACE_ROUTE)
		);
		report('9 no organization', {
			calls: harness.describe(),
			organizationSearch: organizationRead.search,
			url: new URL(page.url()).pathname
		});

		// `use-authentication-social-login.ts:56-66`: with no organization in the answer the chooser rejects the same
		// sentence `notReadyError` builds, and `.catch` (:107-111) hands it to `onContinueFailed`.
		await expect(
			toasts(page).filter({ hasText: EN.pages.auth.WORKSPACE_OPEN_FAILED }),
			'the chooser failure toast'
		).toHaveCount(1, { timeout: 30_000 });
		await expect(toasts(page).filter({ hasText: EN.toasts.REASONS.UNKNOWN })).toHaveCount(1);
		await expect(page.getByText(NOT_READY_COPY, { exact: true }), 'the not-ready sentence on screen').toHaveCount(
			0
		);
		await expect(page.getByText(NOT_READY_FRAGMENT), 'any part of it on screen').toHaveCount(0);
		await expect.poll(() => new URL(page.url()).pathname, { timeout: 10_000 }).toBe('/auth/workspace');
		await expect(rowsOf(page)).toHaveCount(4);
		await expect(continueButton(page)).toBeEnabled();
		expect(await writtenAuthCookies(context), 'no session was written').toEqual([]);
		expect(await storedPath(page), 'the chooser stored no page for a sign-in that never happened').toBeNull();

		await parkPointer(page);
		await expect(toasts(page)).toHaveCount(0, { timeout: 30_000 });
		expect(
			consoleFindings(shield, [NOT_READY_ERROR_LINE]),
			`the refused chooser logged more than the line its hook prints: ${shield.consoleErrors().join(' || ')}`
		).toEqual([]);
		expect(shield.pageErrors()).toEqual([]);
	});
});
