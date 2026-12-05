// cspell:ignore filechooser menuitemcheckbox Okonkwo Sørensen teamedges Wolde
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Locator, Page } from '@playwright/test';

import { expect, test, type BootstrapFixture, type Shield } from '../../fixtures';
import { APP_ORIGIN } from '../../helpers';
import { MOCK_ORIGIN } from '../../test-servers';

/**
 * Settings › Team **edges** on lane-c — the guards, the refusals and the busy states around a team's own settings:
 * the avatar row's file guard (`/settings/team`), the share link a browser refused to copy, the members'
 * "Reset two-factor authentication" (`/settings/team/members`), a failed inactive read, and the invite dialog's
 * pending list (Resend, Revoke, a refused one, a held one). Lane-c is the app on `http://localhost:3033` with its
 * mock on `http://127.0.0.1:4002` (`E2E_LANE=lane-c E2E_EVER_ID=1 E2E_DOCS=1 E2E_LIVEKIT=1`), started by the lead.
 * Nothing real is changed: every write goes to a store this file serves, on the mock origin.
 *
 * **What the accepted specs already cover, and what this file adds.** `suites/lane-a/team-general-settings-ui.spec.ts`
 * uploads an accepted avatar (test 18, `:1812-1854`) but its not-covered lines `:163-165` name the **file guard** and
 * `SHARE_LINK_NOT_COPIED`; `suites/lane-c/team-members-settings-ui.spec.ts:108-109` name the two-factor reset (recorded
 * unreachable there) and the failed inactive read; `suites/lane-a/team-invitations-settings-ui.spec.ts:121` names the
 * pending list's Resend/Revoke (`invite-pending-list.tsx:147-162`). Those are the seams here. The brief named 9 of
 * them; this file runs 13 tests, because most seams have a refusal half and a success half that the code reaches
 * through different paths (a guard that returns early, a mutation that fails, a hook that rethrows), and a held write
 * needs a page of its own.
 *
 * **Components driven** (every one opened)
 * - `/settings/team`: the avatar row sits in `SettingsSection id="team"` (`team-identity-section.tsx:141`) and the
 *   share field in `SettingsSection id="visibility"` (`team-visibility-section.tsx:143,163`);
 *   `core/components/settings/pages/team-general/team-avatar-row.tsx` — the guard
 *   `handleFileChange` `:77-97` (`avatarFileProblemOf` `:83`, `setError(t(FILE_PROBLEM_KEYS[problem], …))` `:85`,
 *   `return` `:86` **before** `setStatus('uploading')` `:89`; the keys map `:25-28`), the hint
 *   `<span id={hintId} aria-live="polite">` `:122-130`, the hidden `input[type=file]` `:135-145`
 *   (`accept={AVATAR_ACCEPT_ATTRIBUTE}`, `disabled={isBusy}`, `className="sr-only"`, `tabIndex={-1}`), the Upload /
 *   Replace button `:146-156`, Remove `:157-162`, `isBusy = status !== 'idle'` `:55`, `showsRemove` `:57`, the
 *   `finally { setStatus('idle') }` `:94-96` and `:106-108`; the limits `core/lib/utils/settings-profile.ts:6`
 *   (`AVATAR_ACCEPTED_TYPES`), `:8` (`AVATAR_ACCEPT_ATTRIBUTE`), `:10` (`AVATAR_MAX_MEGABYTES = 5`), `:14`
 *   (`AVATAR_MAX_BYTES`, `BYTES_PER_MEGABYTE` `:12`), `:20-30` (`avatarFileProblemOf`: type first, then
 *   `file.size > AVATAR_MAX_BYTES`); the upload chain `core/hooks/settings/use-team-general-settings.ts:131-142`
 *   (`createImageAssets(file, TEAM_AVATAR_FOLDER)` `:131-137` → `editOrganizationTeam({ id, imageId, image })`
 *   `:138-142`) with `TEAM_AVATAR_FOLDER` `:22`, the removal `:144-150` (`imageId: null, image: null`), the upload
 *   mutation `core/hooks/common/use-image-assets.ts:11-17`, the asset shape
 *   `core/types/schemas/common/image-asset.schema.ts:12-35` (`.strict()`);
 * - `core/components/settings/pages/team-general/team-visibility-section.tsx` — `COPIED_MS` `:19`, `copy()` `:64-71`
 *   (`await navigator.clipboard.writeText(link)` then `setIsCopied(true)`, `catch` →
 *   `toast.error(t('settings.teamGeneral.SHARE_LINK_NOT_COPIED'))`), the Copy → Copied label `:73-78`, the field
 *   rendered only for a public team with a `profile_link` `:35-40`, `:131-139`; the address itself
 *   `core/lib/utils/settings-team.ts:278-291`;
 * - `/settings/team/members`: `core/components/settings/pages/members/members-settings-page.tsx:77-80` (the Invite
 *   button) and `:86` (the page's own pending section) and `:88-90` (the dialog);
 *   `core/components/settings/pages/members/member-row.tsx:235` (`showsTwoFactorReset = row.canResetTwoFactor &&
 *   Boolean(onRequestResetTwoFactor)`), the item `:300-303`; `members-section.tsx` — `ResetTwoFactorDialog` `:97-128`
 *   (title, exactly 2 consequences `:111-122`, confirm label `:123-127`), the offer gate `:338`
 *   (`onRequestResetTwoFactor: twoFactorReset.isOffered ? … : undefined`), the handler `:360-367` (nothing is sent
 *   when `!row?.canResetTwoFactor`), the inactive wiring `:405-420` and its deactivated date `:320-321`
 *   (`dateStyle:'medium'`), the active `<ul aria-label>` `:238`;
 *   `core/hooks/settings/use-member-two-factor-reset.ts:16-17` (`isOffered = availability === 'ready'`), `:22-24`
 *   (no user id → nothing), `:26-37` (`reset:true` → `toast.success(RESET_TWO_FACTOR_DONE)`, `reset:false` →
 *   `toast.info(RESET_TWO_FACTOR_NOTHING)`, a failure → `toast.error(RESET_TWO_FACTOR_FAILED, { description })` **and
 *   a rethrow**); the availability read `core/hooks/auth/use-two-factor-settings.ts:18-40` (`GET
 *   /auth/two-factor?organizationId=…`, `staleTime` 5 min) with `core/lib/auth/two-factor.ts:137-142` (404 →
 *   'unsupported', anything else 'error'); the per-row gate `core/hooks/settings/use-team-members-settings.ts:317-328`
 *   → `core/lib/utils/member-access.ts:381-405` (`ORG_USERS_EDIT`, never one's own row, a user id is needed, a null
 *   workspace role offers nothing `:399-401`, a SUPER_ADMIN member only with `SUPER_ADMIN_EDIT` `:402-405`) and
 *   `core/lib/utils/settings-team.ts:70-81` (the role name comes from `member.employee.user.role.name`); the write
 *   `core/services/client/api/auth/two-factor.service.ts:73-76` (`DELETE /auth/two-factor/users/<userId>`, no body)
 *   and the inline error `core/components/settings/pages/members/confirm-member-dialog.tsx:39-46`, `:48-63` (the
 *   rethrow is caught → `setError(t(reasonKey))`, the dialog stays open);
 *   the inactive read `core/hooks/settings/use-inactive-members.ts:42-53` (`GET /api/employee/pagination`, `enabled:
 *   isShown && canList`, `isLoading` while waiting) with `core/lib/utils/member-access.ts:14-17,35-41`; its error UI
 *   `core/components/settings/pages/members/inactive-members-list.tsx:90-105` (the skeleton `:90-92`, a
 *   `Notice tone="error"` `:93-105` = the title + a `notifications.RETRY` button), the empty `:106-112`, the list
 *   `:115`, the row `:36-66` and its Restore `:55-63`; the query defaults `core/query/config/index.ts:26-33`
 *   (`retry: 1` at `:31`);
 * - the invite dialog `core/components/features/teams/invite-form-modal.tsx` — `canManageTeam` `:116-118`, the pending
 *   filter `:127-130`, `resendInvitation` `:159-165` (then `toastMoment('toasts.invites.SENT', { email })`),
 *   `revokeInvitation` `:167-172`, `<InvitePendingList canRevoke={canManageTeam}>` `:233-238`;
 *   `core/components/features/teams/invite/invite-pending-list.tsx` — `SHOWN_INVITATIONS = 4` `:20`,
 *   `REVOKE_ARMED_MS = 4000` `:21`, `STATE_LOOK` `:23-30`, `detailLineOf` `:35-52`, `RevokeButton` `:67-109` (the
 *   trash button → an armed `REVOKE_CONFIRM` button with `autoFocus`, `onBlur` disarms `:87`, the 4 s timer
 *   `:71-78`), `InvitationRow` `:111-165` (`displayName = fullName || email` `:127`, the Resend button `:149-160`
 *   with `aria-label = modals.invite.RESEND {email}` and `disabled={isBusy}`, the Revoke only `canRevoke` `:162`),
 *   `now` read once `:188`, renders null when empty `:191-193`, `busyId` `:202-214`, `PENDING_TITLE` +
 *   `<kbd>{invitations.length}</kbd>` `:219-220`, Show more / Show less `:236-249`;
 *   `core/lib/utils/invitation-state.ts:26-40` (`invitationStateOf`) and `:41-43` (`isOpenInvitation` = status ≠
 *   ACCEPTED); the hooks `core/hooks/invitations/use-send-team-invitation.ts:62-68` (the resend mutation invalidates
 *   **only** `onSuccess`, and has no `onError`, so `core/components/common/mutation-error-toaster.tsx` speaks) and
 *   `use-remove-team-invitation.ts:33-47` (`onError` → `toast.error('toasts.invites.REMOVE_FAILED', { description:
 *   reasonKey })` `:41-44`, `onSettled` invalidates `:45-47`); the reads and writes
 *   `core/services/client/api/organizations/teams/invites/invite.service.ts:94-156` (`GET /invite?where[tenantId]…`),
 *   `:157-190` (`DELETE /invite/<id>`, then a `getTeamInvitations` re-read **only when the DELETE resolved**
 *   `:169-173`), `:201-249` (`POST /invite/resend` with `callbackUrl: inviteCallbackUrl(window.location.origin)`
 *   `:246` → `core/lib/utils/invite-callback-url.ts:7-12` + `INVITE_CALLBACK_PATH`), the resend failure log
 *   `invite.service.ts:218-224`.
 *
 * **Real here, served here.** The app, its copy (`locales/en.json`, read by key) and its state are real; so is the
 * browser's own clipboard (test 3 replaces `navigator.clipboard.writeText` **in the page** — `page.addInitScript`
 * never reaches a lane page) and the browser's own multipart body (tests 1-2). The team and its avatar, the member
 * roster with the roles and the viewer's permissions, the inactive employees, the two-factor status and the member
 * reset's answer, the invitations and the uploaded asset come from `serveEdges` in this file: the mock answers the
 * team reads from its fixture only (`cypress/support/mock-gauzy-server.mjs:655-656`), answers every write by echoing
 * the request body and stores nothing (`:893-894`), and answers any GET it does not know — the inactive read and the
 * two-factor status read among them — with an empty pagination 200 (`:895`), so "the row is back as it was" could not
 * be told from "the server still says the same". The stubs live on the **mock origin only**
 * (`url.origin === MOCK_API_ORIGIN && servedPath(…)`), answer `OPTIONS` with 204 restating the mock's CORS headers
 * (`:1087-1095`, `:1097-1100`), and never call `route.fetch()` — so a call in `calls` is proof the app made it. Left
 * to the mock: `user/me`, `organization/:id`, `GET /api/organization-team-join` (`:891`), the roles read of test 4
 * (see below), the presence heartbeat and every other read.
 *
 * **Why the two-factor reset is reachable on this lane** (lane-a recorded it unreachable,
 * `lane-a/security-two-factor-ui.spec.ts:205-209`: no member row in that mock's fixtures carries a workspace role,
 * and `member-access.ts:399-401` offers nothing without one). Two things have to hold, and this lane has both: the
 * status read must come back 'ready', and here the mock answers `GET /api/auth/two-factor?organizationId=…` with its
 * catch-all **200** (`mock-gauzy-server.mjs:895`, measured as `GET …/api/auth/two-factor 200` in
 * `/d/Coding/.tmp/probe-teamedges-5.log` and printed again by test 4); and the served members here do carry
 * `employee.user.role.name`, which is what `canResetTwoFactor` reads (`settings-team.ts:70-81`).
 *
 * **Where every number came from.** Each is printed by this file's own `report(…)` MEASURE lines on a real run: the
 * throwaway probes `/d/Coding/.tmp/probe-teamedges-{1,4,5,6,7,8,9}.log`, the first whole-file run
 * `/d/Coding/.tmp/s3-lane-c-teamedges-fix1.log`, and the two clean whole-file runs
 * `/d/Coding/.tmp/s3-lane-c-teamedges-1.log` and `-2.log`. Pinned: 1 hidden `input[type=file]` and
 * `accept="image/png,image/jpeg,image/webp,image/gif"`; 0 writes after a refused type and after a refused size, with
 * the Upload button still enabled; the upload + the team PUT with 5 keys; `4` pending rows of `5` served,
 * `<kbd>5</kbd>`, `1` "Show 1 more"; `2` consequence `<li>` in the reset dialog; `1` `DELETE
 * /auth/two-factor/users/<userId>` with `query:""` and `body:null` and no read after it; `1` inactive row, and `2`
 * reads of the identical query from one Retry click (`core/query/config/index.ts:31` `retry: 1`); `1`
 * `POST /api/invite/resend` then `1` re-read; `1` `DELETE /api/invite/<id>` then `2` re-reads when it settled and `1`
 * when it was refused. Deliberately **not** pinned: how many times one page load asks the two-factor status (2 in
 * `fix1.log`, 1 in `-2.log`) and whether the settings shell's own status read lands in a given window (test 3 reports
 * it) — both depend on which component mounted first.
 *
 * **Findings (untagged — every one is what the code says it does).**
 * 1. The avatar guard answers **in the hint only**: `team-avatar-row.tsx:83-87` sets the error and returns before
 *   `setStatus('uploading')` `:89`, so no request is made and the row is never busy — measured 0 writes, and the
 *   Upload button still enabled (tests 1). The limit is `file.size > AVATAR_MAX_BYTES` (`settings-profile.ts:26`), so
 *   a file of **exactly** 5 MB is accepted (test 2).
 * 2. A refused clipboard leaves **no trace but the toast**: `team-visibility-section.tsx:64-71` sets `isCopied` only
 *   after `writeText` resolved, so the button keeps its Copy label and the field keeps the link, and the refusal
 *   causes no request of its own — no team read or write, no upload, no asset fetch (test 3 names exactly those
 *   paths). The settings shell's own two-factor status read can land in the same window; it is reported, not counted
 *   (`fix1.log` had 1 such read, `-2.log` had none).
 * 3. A member's two-factor reset is **not a TanStack mutation** — `use-member-two-factor-reset.ts` awaits the service
 *   directly and rethrows `:36`, which `confirm-member-dialog.tsx:48-63` catches to print the reason inline while the
 *   dialog stays open; the console therefore holds the client's HTTP error line and **no** `Mutation failed:` line
 *   (test 7), unlike the refused invitations (test 12). And nothing is re-read after a reset (`readsAfter: []`,
 *   test 6): the hook invalidates no query.
 * 4. A SUPER_ADMIN member is offered nothing to a viewer without `SUPER_ADMIN_EDIT` (`member-access.ts:402-405`),
 *   while an ADMIN member is (test 4) — and one's own row never offers it (`:396-398`).
 * 5. While a Retry of the inactive read is in flight the error Notice is **replaced by the list's skeleton**
 *   (`inactive-members-list.tsx:90-92`), so the Notice is gone for a moment and then returns (test 8).
 * 6. `isOpenInvitation` (`invitation-state.ts:41-43`) only drops ACCEPTED, so an **EXPIRED and a DECLINED invitation
 *   stay in the pending list** and can both be resent or revoked (test 9).
 * 7. A settled revoke re-reads the invitations twice — the service's own re-read (`invite.service.ts:169-173`) plus
 *   the `onSettled` invalidation (`use-remove-team-invitation.ts:45-47`) — while a **refused** revoke re-reads once,
 *   because the service's re-read is behind the throw (test 12). A refused resend re-reads **not at all**: its
 *   invalidation is `onSuccess` only (`use-send-team-invitation.ts:66-68`).
 * 8. The busy state of a pending row is per row: `busyId` (`invite-pending-list.tsx:202-214`) disables only that
 *   row's Resend (`:157`), and while the POST is unanswered the other rows stay enabled (test 13).
 * 9. The share link's locale segment comes from the **route params**, not from the address the page sits at: the page
 *   was visited at `/settings/team` and stayed there (the app routes with `localePrefix: 'as-needed'`, the name
 *   `core/lib/auth/account-deletion.ts:37` gives), yet the field held
 *   `http://localhost:3033/en/team/<team id>/<profile link>` — `useTeamShareLink` passes `params.locale`
 *   (`team-visibility-section.tsx:42-48`) and `teamShareLinkOf` prepends it whenever one is set
 *   (`settings-team.ts:285-290`), where `accountDeletionConfirmUrl` (`core/lib/auth/account-deletion.ts:39-41`) and
 *   `sharedReportUrlOf` (`core/lib/utils/dashboards/saved-report.ts:231-234`) skip the default locale. Both halves of
 *   that are in `s3-lane-c-teamedges-fix1.log` (`MEASURE 3 share link`); the test therefore pins the link's shape
 *   around the fixture ids rather than typing a locale.
 *
 * **Not covered here.** The invitation *send* flow and the join requests (`lane-a/team-invitations-settings-ui.spec.ts`);
 * the team's name, prefix, visibility switch and deletion (`lane-a/team-general-settings-ui.spec.ts`); the members'
 * roles, rates, rename, deactivate, remove and tracking (`lane-c/team-members-settings-ui.spec.ts`); turning
 * two-factor authentication on/off for the signed-in person (`lane-a/security-two-factor-ui.spec.ts`);
 * the `reset` answer's server side (the mock has no such route, `mock-gauzy-server.mjs` — this file answers it);
 * restoring an inactive member; the 4 s revoke timer's exact length (test 11 only proves the armed button disarms on
 * its own); the other locales. No test here waits for a toast to vanish, so no pointer parking is needed except where
 * a toast is up and a click follows it.
 */

const MOCK_API_ORIGIN = new URL(MOCK_ORIGIN).origin;
const TEAM_PATH = '/settings/team';
const MEMBERS_PATH = '/settings/team/members';

/* ------------------------------------------------------------------ *
 * English, read from locales/en.json by key (brief-common: never typed)
 * ------------------------------------------------------------------ */

const EN = JSON.parse(readFileSync(join(__dirname, '../../../locales/en.json'), 'utf8')) as unknown;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const message = (key: string): string => {
	const found = key.split('.').reduce<unknown>((node, part) => (isRecord(node) ? node[part] : undefined), EN);
	if (typeof found !== 'string') {
		throw new Error(`locales/en.json holds no English string at ${key}`);
	}

	return found;
};

const PLURAL_BODY = /\{count, plural,(?:[^{}]|\{[^{}]*\})*\}/g;
const PLURAL_BRANCH = /(?:(\d+)|one|other)\s*\{([^{}]*)\}/g;

/** The `{count, plural, …}` bodies used here hold no nested braces inside a branch, so this flat scan renders them. */
const renderPlural = (body: string, count: number): string => {
	let chosen = '';
	let fallback = '';
	for (const found of body.matchAll(PLURAL_BRANCH)) {
		const [, exact, text] = found;
		if (exact !== undefined) {
			if (Number(exact) === count) chosen = text;
			continue;
		}
		if (!fallback) fallback = text;
		if (found[0].startsWith('one') && count === 1) chosen = text;
		if (found[0].startsWith('other') && count !== 1) chosen = text;
	}

	return (chosen || fallback).replaceAll('#', String(count));
};

/** One English sentence with its `{count, plural, …}` resolved and its `{name}` / `{email}` / `{size}` filled. */
const phrase = (key: string, values: Record<string, string | number> = {}): string => {
	const count = typeof values.count === 'number' ? values.count : 0;
	let text = message(key).replace(PLURAL_BODY, (body) => renderPlural(body, count));
	for (const [name, value] of Object.entries(values)) {
		if (name === 'count') continue;
		text = text.replaceAll(`{${name}}`, String(value));
	}

	return text;
};

/** `modals.invite.*_ON` print `{date, date, ::MMMd}`; `::MMMd` is exactly this `Intl` shape. */
const shortDate = (iso: string) =>
	new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' }).format(new Date(iso));
/** `members-section.tsx:216,321` format a joined / deactivated date with `dateStyle:'medium'`. */
const mediumDate = (iso: string) => new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(new Date(iso));
const dated = (key: string, iso: string) => message(key).replace(/\{date,[^}]*\}/g, shortDate(iso));

const flat = (value: string) => value.replace(/\s+/g, ' ').trim();
const report = (label: string, value: unknown) =>
	console.log(`[lane-c team-edges] MEASURE ${label} ${JSON.stringify(value)}`);

/* ------------------------------------------------------------------ *
 * Console: only exact armed lines are excused (brief-common)
 * ------------------------------------------------------------------ */

/** React's dev-mode store warning, not these pages' (`suites/lane-a/chat-conversation-ui.spec.ts:1074-1083`). */
const SHELL_STORE_NOISE = 'The result of getSnapshot should be cached to avoid an infinite loop';
/** `console.error('Local API Health Check Error:', error)` (`core/services/client/api/default.ts:42`), excused everywhere. */
const HEALTH_CHECK_NOISE = 'Local API Health Check Error: AxiosError: timeout of 30000ms exceeded';
const escapeForRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The client's own HTTP error line for a refusal this file armed (`core/services/client/api.service.ts:439-474`):
 * the verb, the path the service layer names (no origin, no `/api`) and the status armed. Matched as
 * `verb …path… status` because the line carries a timestamp before it and the request's query inside the path.
 */
const armedHttpError = (verb: string, pathFragment: string, status: number) =>
	new RegExp(`\\[ERROR\\] \\[HttpClient\\] HTTP Error: ${verb} \\S*${escapeForRegex(pathFragment)}\\S* ${status}`);

/** The dev-mode line `mutation-error-toaster.tsx:43-45` prints for a failed mutation, armed by its exact message. */
const armedMutationFailure = (messageText: string) =>
	new RegExp(`Mutation failed: ApiError: ${escapeForRegex(messageText)}`);

/** `invite.service.ts:218-224` logs a failed resend with the id and the error it was refused with. */
const armedInviteServiceLog = (inviteId: string, messageText: string) =>
	new RegExp(
		`\\[ERROR\\] \\[InviteService\\] Failed to resend team invitation \\{inviteId: ${escapeForRegex(
			inviteId
		)}, error: ${escapeForRegex(messageText)}\\}`
	);

/** A served path as the client's service layer names it in its own console line: no origin, no `/api` prefix. */
const loggedPathOf = (path: string) => path.replace(/^\/api/, '');

const consoleFindings = (shield: Shield, expected: RegExp[] = []) =>
	shield
		.consoleErrors()
		.filter((line) => !line.includes(SHELL_STORE_NOISE) && !line.includes(HEALTH_CHECK_NOISE))
		.filter((line) => !expected.some((excuse) => excuse.test(line)));

/* ------------------------------------------------------------------ *
 * The layer this file serves (store-backed, on the mock origin only)
 * ------------------------------------------------------------------ */

/** The mock's own CORS answer (`mock-gauzy-server.mjs:1087-1095`, `OPTIONS` → 204 at `:1097-1100`). */
const CORS_HEADERS = {
	'access-control-allow-credentials': 'true',
	'access-control-allow-headers': 'authorization, content-type, tenant-id, organization-id, organization-team-id',
	'access-control-allow-methods': 'DELETE, GET, OPTIONS, PATCH, POST, PUT',
	'access-control-expose-headers': '*',
	'cache-control': 'no-store',
	'access-control-allow-origin': APP_ORIGIN
};

/** `core/lib/utils/settings-profile.ts:6` — the four types the avatar guard takes. */
const AVATAR_ACCEPTED_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
/** `core/lib/utils/settings-profile.ts:8` — `AVATAR_ACCEPT_ATTRIBUTE = AVATAR_ACCEPTED_TYPES.join(',')`. */
const AVATAR_ACCEPT_ATTRIBUTE = AVATAR_ACCEPTED_TYPES.join(',');
/** `core/lib/utils/settings-profile.ts:10,12,14` — 5 MB, 1024 * 1024 bytes per MB. */
const AVATAR_MAX_MEGABYTES = 5;
const AVATAR_MAX_BYTES = AVATAR_MAX_MEGABYTES * 1024 * 1024;
/** `core/hooks/settings/use-team-general-settings.ts:22` — `TEAM_AVATAR_FOLDER`. */
const TEAM_AVATAR_FOLDER = 'organization_teams_avatars';
const UPLOAD_PATH = `/api/image-assets/upload/${TEAM_AVATAR_FOLDER}`;
/** `core/lib/utils/invite-callback-url.ts:7-12` with `INVITE_CALLBACK_PATH`: the page an invite links to. */
const INVITE_CALLBACK_PATH = '/auth/accept-invite';
/** The asset id this file's own upload answer hands back (the app reads it back out of that answer). */
const IMAGE_ID = '7f000000-0000-4000-8000-0000000000a1';
const IMAGE_PATH = '/probe-assets/team-avatar.png';
const IMAGE_URL = `${MOCK_API_ORIGIN}${IMAGE_PATH}`;
/** A real 8×8 PNG built here; nothing is read from disk. */
const IMAGE_BYTES = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAF0lEQVR4nGP8z8DwgIGBgZGJiYkJJhgJAAAPfwIB1eWvGQAAAABJRU5ErkJggg==',
	'base64'
);

type Refusal = { status: number; message: string };
type ServedRole = { id: string; name: string };
type ServedCall = {
	method: string;
	path: string;
	query: string;
	body: string | null;
	/** false while the stub is holding this call's answer open. */
	answered: boolean;
};

type ServedUser = {
	id: string;
	firstName: string;
	lastName: string;
	name: string;
	email: string;
	timeZone: string;
	isEmailVerified: boolean;
	tenantId: string;
	roleId: string;
	role: ServedRole;
	employeeId: string;
};

type ServedEmployee = {
	id: string;
	userId: string;
	user: ServedUser;
	fullName: string;
	isTrackingEnabled: boolean;
	isTrackingTime: boolean;
	isActive: boolean;
	organizationId: string;
	tenantId: string;
	createdAt: string;
	endWork?: string | null;
	teams?: Array<{ organizationTeamId: string }>;
};

type ServedMember = {
	id: string;
	employeeId: string;
	employee: ServedEmployee;
	user: ServedUser;
	isManager: boolean;
	isActive: boolean;
	isTrackingEnabled: boolean;
	organizationTeamId: string;
	organizationId: string;
	tenantId: string;
	roleId: string;
	role: ServedRole;
	createdAt: string;
	totalWorkedTasks: unknown[];
	totalTodayTasks: unknown[];
};

type ServedTeam = {
	id: string;
	name: string;
	organizationId: string;
	tenantId: string;
	public: boolean;
	profile_link: string;
	prefix: string;
	shareProfileView: boolean;
	requirePlanToTrack: boolean;
	imageId: string | null;
	image: unknown;
	members: ServedMember[];
	managers: ServedMember[];
	projects: unknown[];
	tasks: unknown[];
	statuses: unknown[];
};

type ServedInvitation = {
	id: string;
	email: string;
	fullName: string | null;
	status: string;
	createdAt: string;
	expireDate: string | null;
};

type ServedInactive = { name: string; email: string; deactivatedAt: string };

type PersonSeed = {
	first: string;
	last: string;
	email: string;
	role: string;
	joinedAt: string;
	isManager: boolean;
};

/** The roster every members test runs on, in this order: the viewer, two plain members, an ADMIN member, a
 *  SUPER_ADMIN member — the reset gate (`member-access.ts:381-405`) tells exactly these apart. */
const PEOPLE: PersonSeed[] = [
	{
		first: 'Fixture',
		last: 'Manager',
		email: 'manager@example.test',
		role: 'ADMIN',
		joinedAt: '2024-02-05T12:00:00.000Z',
		isManager: true
	},
	{
		first: 'Nadia',
		last: 'Optometrist',
		email: 'nadia@example.test',
		role: 'EMPLOYEE',
		joinedAt: '2025-01-14T12:00:00.000Z',
		isManager: false
	},
	{
		first: 'Dana',
		last: 'Okonkwo',
		email: 'dana@example.test',
		role: 'EMPLOYEE',
		joinedAt: '2025-07-22T12:00:00.000Z',
		isManager: false
	},
	{
		first: 'Fatima',
		last: 'Sørensen',
		email: 'fatima@example.test',
		role: 'ADMIN',
		joinedAt: '2025-11-01T12:00:00.000Z',
		isManager: false
	},
	{
		first: 'Sami',
		last: 'Wolde',
		email: 'sami@example.test',
		role: 'SUPER_ADMIN',
		joinedAt: '2025-12-15T12:00:00.000Z',
		isManager: false
	}
];

const EXTRA_IDS = (index: number) => ({
	user: `44444444-4444-4444-8444-0000000000${String(index + 1).padStart(2, '0')}`,
	employee: `55555555-5555-4555-8555-0000000000${String(index + 1).padStart(2, '0')}`,
	member: `66666666-6666-4666-8666-0000000000${String(index + 1).padStart(2, '0')}`
});

const ROLE_EXTRA_IDS: Record<string, string> = {
	SUPER_ADMIN: '99999999-9999-4999-8999-222222222222',
	MANAGER: '99999999-9999-4999-8999-333333333333',
	EMPLOYEE: '99999999-9999-4999-8999-444444444444',
	DATA_ENTRY: '99999999-9999-4999-8999-555555555555',
	VIEWER: '99999999-9999-4999-8999-666666666666'
};

/** A served day at local midday, moved with `setDate` so a calendar day stays a calendar day. */
const dayIso = (offsetDays: number): string => {
	const day = new Date();
	day.setHours(12, 0, 0, 0);
	day.setDate(day.getDate() + offsetDays);

	return day.toISOString();
};

/** Served ids are the fixture ids with only their last group replaced, so no id is typed here. */
const servedId = (ids: Record<string, string>, key: string, tail: number): string => {
	const base = ids[key];
	if (!base) {
		throw new Error(`the bootstrap fixture carries no id "${key}"`);
	}

	return `${base.slice(0, base.length - 12)}${String(tail).padStart(12, '0')}`;
};

/** Five served invitations: more than `SHOWN_INVITATIONS = 4` (`invite-pending-list.tsx:20`), one of every state the
 *  list tells apart, one without a name (so `displayName = fullName || email`, `:127`, shows). */
const servedInvitations = (ids: Record<string, string>): ServedInvitation[] => [
	{
		id: servedId(ids, 'invite', 1),
		email: 'pending.one@example.test',
		fullName: 'Pending One',
		status: 'INVITED',
		createdAt: dayIso(-8),
		expireDate: null
	},
	{
		id: servedId(ids, 'invite', 2),
		email: 'pending.two@example.test',
		fullName: null,
		status: 'INVITED',
		createdAt: dayIso(-7),
		expireDate: dayIso(30)
	},
	{
		id: servedId(ids, 'invite', 3),
		email: 'gone@example.test',
		fullName: 'Gone',
		status: 'EXPIRED',
		createdAt: dayIso(-29),
		expireDate: dayIso(-8)
	},
	{
		id: servedId(ids, 'invite', 4),
		email: 'declined@example.test',
		fullName: 'Declined Person',
		status: 'REJECTED',
		createdAt: dayIso(-28),
		expireDate: null
	},
	{
		id: servedId(ids, 'invite', 5),
		email: 'fifth@example.test',
		fullName: 'Fifth Person',
		status: 'INVITED',
		createdAt: dayIso(-3),
		expireDate: null
	}
];

type HoldKind = 'resend' | 'remove' | 'teamPut';

type Script = {
	invitations?: ServedInvitation[];
	/** Members this file moves to the inactive list up front. */
	inactiveEmails?: string[];
	teamPublic?: boolean;
	refuseInactiveRead?: Refusal;
	refuseResend?: Refusal;
	refuseRemove?: Refusal;
	refuseTwoFactorReset?: Refusal;
	/** A 404 here is the 'unsupported' kind (`two-factor.ts:137-142`) → nothing is offered at all. */
	refuseTwoFactorStatus?: Refusal;
	/** Leave the status read to the mock so its own answer shows up in `mock.calls(…)`. */
	passthroughTwoFactorStatus?: boolean;
	/** The answer of `DELETE /auth/two-factor/users/:id`; `reset:false` is the "nothing to reset" answer. */
	twoFactorResetAnswer?: { reset: boolean };
};

type Harness = {
	calls: ServedCall[];
	script: Script;
	team: () => ServedTeam;
	invitations: () => ServedInvitation[];
	inactive: () => ServedInactive[];
	/** The served active members, in `PEOPLE` order. */
	people: () => Array<{ name: string; email: string; userId: string; rowId: string }>;
	/** A recorded call whose answer the stub still holds (`answered === false`). */
	awaiting: (predicate: (call: ServedCall) => boolean) => boolean;
	/** Holds the answer of the next write of this kind until the returned function releases it. */
	holdNextWrite: (kind: HoldKind) => () => void;
	/** The first call of this method and path recorded at or after index `mark` (a write already in the log is not it). */
	callAfter: (mark: number, method: string, path: string) => Promise<ServedCall>;
	/** The id this file's upload answer served, so a test reads it back instead of typing it. */
	uploadedImageId: () => string;
};

const servedPath = (pathname: string) =>
	pathname === '/api/organization-team' ||
	/^\/api\/organization-team\/[^/]+$/.test(pathname) ||
	pathname === '/api/employee/pagination' ||
	pathname === '/api/roles' ||
	pathname === '/api/invite' ||
	(pathname.startsWith('/api/invite/') && pathname !== '/api/invite/me' && pathname !== '/api/invite/emails') ||
	pathname === '/api/auth/two-factor' ||
	pathname.startsWith('/api/auth/two-factor/users/') ||
	pathname === UPLOAD_PATH ||
	pathname === IMAGE_PATH;

async function serveEdges(page: Page, fixture: BootstrapFixture, script: Script): Promise<Harness> {
	const tenantId = fixture.ids.tenantA;
	const organizationId = fixture.ids.organizationA;
	const teamId = fixture.ids.teamA;
	const roles: ServedRole[] = [
		{ id: ROLE_EXTRA_IDS.SUPER_ADMIN, name: 'SUPER_ADMIN' },
		{ id: fixture.ids.role, name: 'ADMIN' },
		{ id: ROLE_EXTRA_IDS.MANAGER, name: 'MANAGER' },
		{ id: ROLE_EXTRA_IDS.EMPLOYEE, name: 'EMPLOYEE' },
		{ id: ROLE_EXTRA_IDS.DATA_ENTRY, name: 'DATA_ENTRY' },
		{ id: ROLE_EXTRA_IDS.VIEWER, name: 'VIEWER' }
	];
	const roleByName = (name: string): ServedRole => roles.find((role) => role.name === name) ?? roles[3];

	const fixtureIdsOf = (index: number) => {
		if (index === 0) {
			return { user: fixture.ids.user, employee: fixture.ids.employee, member: fixture.ids.member };
		}
		if (index === 1) {
			return {
				user: fixture.ids.teammateUser,
				employee: fixture.ids.teammateEmployee,
				member: fixture.ids.teammateMember
			};
		}

		return EXTRA_IDS(index);
	};

	const buildMember = (index: number): ServedMember => {
		const seed = PEOPLE[index] as PersonSeed;
		const ids = fixtureIdsOf(index);
		const role = roleByName(seed.role);
		const user: ServedUser = {
			id: ids.user,
			firstName: seed.first,
			lastName: seed.last,
			name: `${seed.first} ${seed.last}`,
			email: seed.email,
			timeZone: 'UTC',
			isEmailVerified: true,
			tenantId,
			roleId: role.id,
			role,
			employeeId: ids.employee
		};
		const employee: ServedEmployee = {
			id: ids.employee,
			userId: user.id,
			user,
			fullName: user.name,
			isTrackingEnabled: true,
			isTrackingTime: false,
			isActive: true,
			organizationId,
			tenantId,
			createdAt: seed.joinedAt,
			endWork: null
		};

		return {
			id: ids.member,
			employeeId: employee.id,
			employee,
			user,
			isManager: seed.isManager,
			isActive: true,
			isTrackingEnabled: true,
			organizationTeamId: teamId,
			organizationId,
			tenantId,
			roleId: role.id,
			role,
			createdAt: seed.joinedAt,
			totalWorkedTasks: [],
			totalTodayTasks: []
		};
	};

	const store = {
		members: PEOPLE.map((_, index) => buildMember(index)),
		former: [] as ServedMember[],
		invitations: [...(script.invitations ?? [])],
		imageId: null as string | null,
		image: null as unknown
	};
	for (const email of script.inactiveEmails ?? []) {
		const member = store.members.find((candidate) => candidate.user.email === email);
		if (!member) {
			continue;
		}
		store.members = store.members.filter((candidate) => candidate.user.email !== email);
		store.former.push(member);
	}

	const calls: ServedCall[] = [];
	type Gate = { promise: Promise<void>; release: () => void };
	const newGate = (): Gate => {
		let release: () => void = () => undefined;
		const promise = new Promise<void>((resolve) => {
			release = () => resolve();
		});

		return { promise, release };
	};
	let held: { kind: HoldKind; gate: Gate } | null = null;

	const team = (): ServedTeam => ({
		id: teamId,
		name: fixture.names.teamA,
		organizationId,
		tenantId,
		public: script.teamPublic ?? true,
		profile_link: fixture.profileLink,
		prefix: 'FIA',
		shareProfileView: false,
		requirePlanToTrack: false,
		imageId: store.imageId,
		image: store.image,
		members: store.members,
		managers: store.members.filter((member) => member.isManager),
		projects: [],
		tasks: [],
		statuses: []
	});

	/** Gauzy's own shape for an employee whose work ended (`member-access.ts:350-372` reads this). */
	const inactiveAnswerOf = (member: ServedMember) => ({
		id: member.employeeId,
		fullName: member.employee.fullName,
		endWork: member.employee.endWork ?? member.createdAt,
		user: {
			name: member.user.name,
			firstName: member.user.firstName,
			lastName: member.user.lastName,
			email: member.user.email,
			imageUrl: null
		},
		teams: [{ organizationTeamId: teamId }]
	});

	await page.route(
		(url) => url.origin === MOCK_API_ORIGIN && servedPath(url.pathname),
		async (route) => {
			const request = route.request();
			const method = request.method();
			const url = new URL(request.url());
			const pathname = url.pathname;
			if (method === 'OPTIONS') {
				return route.fulfill({ status: 204, headers: CORS_HEADERS });
			}

			const call: ServedCall = {
				method,
				path: pathname,
				query: url.search,
				body: request.postData(),
				answered: false
			};
			// a held call is recorded before its answer, so `answer` must not record it a second time
			let recorded = false;
			const record = () => {
				if (recorded) {
					return;
				}
				recorded = true;
				calls.push(call);
			};
			const awaitGate = async () => {
				const gate = held?.gate ?? null;
				held = null;
				record();
				if (gate) {
					await gate.promise;
				}
			};
			const answer = (status: number, body?: unknown) => {
				record();
				call.answered = true;

				return route.fulfill({
					status,
					headers: { ...CORS_HEADERS, 'content-type': 'application/json' },
					body: body === undefined ? '' : JSON.stringify(body)
				});
			};
			const refusal = (refuse: Refusal) =>
				answer(refuse.status, { statusCode: refuse.status, message: refuse.message });

			/* ---- the team read and the team write (the avatar lives on the team) ---- */
			if (pathname === '/api/organization-team' && method === 'GET') {
				return answer(200, { items: [team()], total: 1 });
			}
			if (/^\/api\/organization-team\/[^/]+$/.test(pathname)) {
				if (method === 'GET') {
					return answer(200, team());
				}
				if (method === 'PUT') {
					if (held?.kind === 'teamPut') {
						await awaitGate();
					}
					const body = JSON.parse(call.body ?? '{}') as Record<string, unknown>;
					if ('imageId' in body || 'image' in body) {
						store.imageId = (body.imageId as string | null) ?? null;
						store.image = body.image ?? null;
					}

					return answer(200, team());
				}
			}

			/* ---- the inactive members ---- */
			if (pathname === '/api/employee/pagination' && method === 'GET') {
				if (script.refuseInactiveRead) {
					return refusal(script.refuseInactiveRead);
				}
				const items = store.former.map(inactiveAnswerOf);

				return answer(200, { items, total: items.length });
			}

			/* ---- the workspace roles the invite dialog waits for ---- */
			if (pathname === '/api/roles' && method === 'GET') {
				const items = roles.map((role) => ({
					id: role.id,
					name: role.name,
					isSystem: true,
					rolePermissions: [],
					tenantId
				}));

				return answer(200, { items, total: items.length });
			}

			/* ---- the invitations: the read, the resend, the revoke ---- */
			if (pathname === '/api/invite' && method === 'GET') {
				return answer(200, { items: store.invitations, total: store.invitations.length });
			}
			if (pathname === '/api/invite/resend' && method === 'POST') {
				if (held?.kind === 'resend') {
					await awaitGate();
				}
				if (script.refuseResend) {
					return refusal(script.refuseResend);
				}

				return answer(200, { generatedMaps: [], raw: [], affected: 1 });
			}
			if (pathname.startsWith('/api/invite/') && method === 'DELETE') {
				if (held?.kind === 'remove') {
					await awaitGate();
				}
				if (script.refuseRemove) {
					return refusal(script.refuseRemove);
				}
				store.invitations = store.invitations.filter(
					(item) => item.id !== pathname.slice('/api/invite/'.length)
				);

				return answer(204);
			}

			/* ---- the two-factor status read and the member reset ---- */
			if (pathname === '/api/auth/two-factor' && method === 'GET') {
				// what the mock itself answers for this path, printed through `mock.calls(…)`
				if (script.passthroughTwoFactorStatus) {
					return route.fallback();
				}
				if (script.refuseTwoFactorStatus) {
					return refusal(script.refuseTwoFactorStatus);
				}

				return answer(200, {
					available: true,
					enabled: false,
					enabledAt: null,
					pendingEnrollment: false,
					recoveryCodesLeft: 0,
					requiredByOrganization: false
				});
			}
			if (pathname.startsWith('/api/auth/two-factor/users/') && method === 'DELETE') {
				if (script.refuseTwoFactorReset) {
					return refusal(script.refuseTwoFactorReset);
				}

				return answer(200, script.twoFactorResetAnswer ?? { reset: true });
			}

			/* ---- the avatar: the upload answer and the asset's own bytes ---- */
			if (pathname === IMAGE_PATH && method === 'GET') {
				record();
				call.answered = true;

				return route.fulfill({
					status: 200,
					headers: { ...CORS_HEADERS, 'content-type': 'image/png' },
					body: IMAGE_BYTES
				});
			}
			if (pathname === UPLOAD_PATH && method === 'POST') {
				return answer(200, {
					id: IMAGE_ID,
					name: 'served-team-avatar.png',
					url: IMAGE_PATH,
					fullUrl: IMAGE_URL,
					thumbUrl: IMAGE_URL,
					thumb: null,
					width: 8,
					height: 8,
					size: IMAGE_BYTES.length,
					tenantId,
					organizationId
				});
			}

			return answer(599, { statusCode: 599, message: `this spec scripted no answer for ${method} ${pathname}` });
		}
	);

	return {
		calls,
		script,
		team,
		invitations: () => store.invitations,
		inactive: () =>
			store.former.map((member) => ({
				name: member.employee.fullName,
				email: member.user.email,
				deactivatedAt: member.employee.endWork ?? member.createdAt
			})),
		people: () =>
			store.members.map((member) => ({
				name: member.employee.fullName,
				email: member.user.email,
				userId: member.user.id,
				rowId: member.id
			})),
		awaiting: (predicate) => calls.some((call) => !call.answered && predicate(call)),
		holdNextWrite: (kind) => {
			const gate = newGate();
			held = { kind, gate };

			return () => {
				held = null;
				gate.release();
			};
		},
		// `mark` is a length, so the first new call sits AT index `mark`, not after it
		callAfter: async (mark, method, path) => {
			const found = () =>
				calls.findIndex((call, index) => index >= mark && call.method === method && call.path === path);
			await expect.poll(() => found(), { timeout: 30_000 }).toBeGreaterThanOrEqual(mark);

			return calls[found()] as ServedCall;
		},
		uploadedImageId: () => IMAGE_ID
	};
}

/** Every non-GET call recorded at or after index `mark`. */
const writesSince = (h: Harness, mark: number) =>
	h.calls
		.slice(mark)
		.filter((call) => call.method !== 'GET')
		.map((call) => `${call.method} ${call.path}`);

const readsSince = (h: Harness, mark: number) =>
	h.calls
		.slice(mark)
		.filter((call) => call.method === 'GET')
		.map((call) => `${call.method} ${call.path.split('?')[0]}`);

/* ------------------------------------------------------------------ *
 * Page helpers
 * ------------------------------------------------------------------ */

const toastOf = (page: Page, text: string) => page.locator('[data-sonner-toast]').filter({ hasText: text });
/** Sonner pauses every countdown while the pointer is over the toaster (brief-common). */
const parkPointer = async (page: Page) => {
	await page.mouse.move(2, 2);
};

const section = (page: Page, id: string) => page.locator(`#${id}`);
const teamSection = (page: Page) => section(page, 'team');
const avatarHint = (page: Page) => teamSection(page).locator('[aria-live="polite"]');
const avatarInput = (page: Page) => teamSection(page).locator('input[type=file]');
const teamRowButton = (page: Page, name: string) => teamSection(page).getByRole('button', { name, exact: true });
/** `team-visibility-section.tsx:143,163` renders its own `SettingsSection id="visibility"`. */
const shareField = (page: Page) =>
	section(page, 'visibility').getByRole('textbox', { name: message('settings.teamGeneral.SHARE_LINK_LABEL') });
const shareCopyButton = (page: Page) =>
	section(page, 'visibility').getByRole('button', {
		name: message('settings.teamGeneral.SHARE_LINK_COPY'),
		exact: true
	});
const shareCopiedButton = (page: Page) =>
	section(page, 'visibility').getByRole('button', {
		name: message('settings.teamGeneral.SHARE_LINK_COPIED'),
		exact: true
	});

const membersSection = (page: Page) => section(page, 'members');
const memberRow = (page: Page, name: string) => membersSection(page).locator('li').filter({ hasText: name });
const rowMenuButton = (page: Page, name: string) =>
	page.getByRole('button', { name: phrase('settings.members.ROW_MENU', { name }), exact: true });
const menuItems = (page: Page) => page.getByRole('menuitem').or(page.getByRole('menuitemcheckbox'));
const menuTexts = async (page: Page) => (await menuItems(page).allInnerTexts()).map((text) => flat(text));
/** Opens one row menu and waits for it; the caller closes it with Escape and waits for 0 items. */
const openRowMenu = async (page: Page, name: string) => {
	await rowMenuButton(page, name).click({ timeout: 15_000 });
	await expect(page.getByRole('menu')).toBeVisible({ timeout: 10_000 });
};
const closeMenu = async (page: Page) => {
	await page.keyboard.press('Escape');
	await expect(menuItems(page)).toHaveCount(0, { timeout: 10_000 });
};
const menuitemByName = (page: Page, name: string) => page.getByRole('menuitem', { name, exact: true });
const memberFilterTab = (page: Page, name: string) =>
	page
		.getByRole('tablist', { name: message('settings.members.FILTER_LABEL') })
		.getByRole('tab', { name, exact: true });
const inactiveList = (page: Page) => page.getByRole('list', { name: message('settings.members.INACTIVE_LIST') });
const inactiveError = (page: Page) => membersSection(page).getByText(message('settings.members.INACTIVE_ERROR'));
const retryButton = (page: Page) =>
	membersSection(page).getByRole('button', { name: message('notifications.RETRY'), exact: true });
const confirmDialog = (page: Page, title: string) => page.getByRole('dialog').filter({ hasText: title });

const inviteDialog = (page: Page) => page.getByRole('dialog');
const openInviteDialog = async (page: Page) => {
	await page.getByRole('button', { name: message('common.INVITE'), exact: true }).click({ timeout: 15_000 });
	const dialog = inviteDialog(page);
	await expect(dialog).toBeVisible({ timeout: 10_000 });

	return dialog;
};
const pendingRows = (dialog: Locator) => dialog.getByRole('listitem');
/** `invite-pending-list.tsx:220` prints the whole served count in a `<kbd>`. */
const pendingCount = (dialog: Locator) => dialog.locator('kbd');
const resendButton = (dialog: Locator, email: string) =>
	dialog.getByRole('button', { name: phrase('modals.invite.RESEND', { email }), exact: true });
const revokeButton = (dialog: Locator, email: string) =>
	dialog.getByRole('button', { name: phrase('modals.invite.REVOKE', { email }), exact: true });
const revokeConfirm = (dialog: Locator) =>
	dialog.getByRole('button', { name: message('modals.invite.REVOKE_CONFIRM'), exact: true });
const showMoreButton = (dialog: Locator, hiddenCount: number) =>
	dialog.getByRole('button', { name: phrase('modals.invite.SHOW_MORE', { count: hiddenCount }), exact: true });

/** Every test that touches a member row runs as a team manager who may also read the employee records and the
 *  workspace roles (`lane-c/team-members-settings-ui.spec.ts:976`). */
const TEAM_MANAGER = { manager: true };
const MEMBERS_MANAGER = { manager: true, extraPermissions: ['ORG_EMPLOYEES_VIEW', 'ORG_USERS_EDIT'] };

/* ------------------------------------------------------------------ *
 * The tests
 * ------------------------------------------------------------------ */

test('1. the avatar row refuses a type it does not take and a file over the limit, asks for nothing, and still takes an accepted one', async ({
	page,
	app,
	fixture,
	shield
}) => {
	const h = await serveEdges(page, fixture, {});
	await app(TEAM_PATH, { scenario: TEAM_MANAGER });
	await expect(teamSection(page)).toBeVisible({ timeout: 45_000 });

	// the row as served with no avatar: one hidden input, the limit in the hint, Upload only
	await expect(avatarInput(page)).toHaveCount(1);
	await expect(avatarInput(page)).toHaveAttribute('accept', AVATAR_ACCEPT_ATTRIBUTE);
	await expect(avatarHint(page)).toHaveText(
		phrase('settings.teamGeneral.AVATAR_RULES', { size: AVATAR_MAX_MEGABYTES })
	);
	await expect(teamRowButton(page, message('settings.teamGeneral.AVATAR_UPLOAD'))).toBeEnabled();
	await expect(teamRowButton(page, message('settings.teamGeneral.AVATAR_REMOVE'))).toHaveCount(0);

	const mark = h.calls.length;

	// a type the guard does not take
	await avatarInput(page).setInputFiles({
		name: 'notes.txt',
		mimeType: 'text/plain',
		buffer: Buffer.from('hello world')
	});
	await expect(avatarHint(page)).toHaveText(message('settings.teamGeneral.AVATAR_TYPE_ERROR'), { timeout: 15_000 });
	report('1 refused type', {
		hint: flat(await avatarHint(page).innerText()),
		writes: writesSince(h, mark),
		uploadEnabled: await teamRowButton(page, message('settings.teamGeneral.AVATAR_UPLOAD')).isEnabled()
	});
	expect(writesSince(h, mark)).toEqual([]);
	await expect(teamRowButton(page, message('settings.teamGeneral.AVATAR_UPLOAD'))).toBeEnabled();

	// one byte over the limit
	await avatarInput(page).setInputFiles({
		name: 'over.png',
		mimeType: 'image/png',
		buffer: Buffer.alloc(AVATAR_MAX_BYTES + 1, 7)
	});
	await expect(avatarHint(page)).toHaveText(
		phrase('settings.teamGeneral.AVATAR_SIZE_ERROR', { size: AVATAR_MAX_MEGABYTES }),
		{ timeout: 15_000 }
	);
	report('1 refused size', { hint: flat(await avatarHint(page).innerText()), writes: writesSince(h, mark) });
	expect(writesSince(h, mark)).toEqual([]);
	await expect(teamSection(page).locator('img')).toHaveCount(0);

	// an accepted file afterwards still goes through
	await avatarInput(page).setInputFiles({
		name: 'served-team-avatar.png',
		mimeType: 'image/png',
		buffer: IMAGE_BYTES
	});
	const upload = await h.callAfter(mark, 'POST', UPLOAD_PATH);
	report('1 accepted upload', { path: upload.path, bodyHead: flat(upload.body ?? '').slice(0, 150) });
	expect(flat(upload.body ?? '')).toContain('name="file"; filename="served-team-avatar.png"');
	expect(flat(upload.body ?? '')).toContain('Content-Type: image/png');

	const put = await h.callAfter(h.calls.indexOf(upload), 'PUT', `/api/organization-team/${fixture.ids.teamA}`);
	const putBody = JSON.parse(put.body ?? '{}') as Record<string, unknown>;
	report('1 team PUT after the upload', { keys: Object.keys(putBody).sort(), imageId: putBody.imageId });
	expect(putBody.imageId).toBe(h.uploadedImageId());
	expect((putBody.image as Record<string, unknown>).id).toBe(h.uploadedImageId());
	await expect(teamSection(page).locator('img')).toHaveAttribute('src', IMAGE_URL, { timeout: 15_000 });

	expect(consoleFindings(shield), `console: ${JSON.stringify(shield.consoleErrors())}`).toEqual([]);
	expect(shield.pageErrors()).toEqual([]);
});

test('2. a file exactly at the limit is accepted, and removing the avatar writes both keys as null', async ({
	page,
	app,
	fixture,
	shield
}) => {
	const h = await serveEdges(page, fixture, {});
	await app(TEAM_PATH, { scenario: TEAM_MANAGER });
	await expect(avatarInput(page)).toHaveCount(1);

	// `avatarFileProblemOf` compares `>`, so exactly AVATAR_MAX_BYTES is not a problem (`settings-profile.ts:26`)
	const mark = h.calls.length;
	await avatarInput(page).setInputFiles({
		name: 'exact.png',
		mimeType: 'image/png',
		buffer: Buffer.alloc(AVATAR_MAX_BYTES, 7)
	});
	const upload = await h.callAfter(mark, 'POST', UPLOAD_PATH);
	report('2 exactly-at-limit upload', { bytes: AVATAR_MAX_BYTES, path: upload.path });

	await expect(teamSection(page).locator('img')).toHaveAttribute('src', IMAGE_URL, { timeout: 15_000 });
	await expect(teamRowButton(page, message('settings.teamGeneral.AVATAR_REPLACE'))).toBeVisible();
	await expect(teamRowButton(page, message('settings.teamGeneral.AVATAR_REMOVE'))).toBeVisible();

	// the removal sends both keys as null (`use-team-general-settings.ts:144-150`)
	const removeMark = h.calls.length;
	await teamRowButton(page, message('settings.teamGeneral.AVATAR_REMOVE')).click({ timeout: 15_000 });
	const removed = await h.callAfter(removeMark, 'PUT', `/api/organization-team/${fixture.ids.teamA}`);
	const removedBody = JSON.parse(removed.body ?? '{}') as Record<string, unknown>;
	report('2 remove PUT', {
		keys: Object.keys(removedBody).sort(),
		imageId: removedBody.imageId,
		image: removedBody.image
	});
	expect(removedBody.imageId).toBeNull();
	expect(removedBody.image).toBeNull();

	// the row is back to what it was, and the row released its busy state (`team-avatar-row.tsx:106-108`)
	await expect(teamSection(page).locator('img')).toHaveCount(0, { timeout: 15_000 });
	await expect(teamRowButton(page, message('settings.teamGeneral.AVATAR_REMOVE'))).toHaveCount(0);
	await expect(teamRowButton(page, message('settings.teamGeneral.AVATAR_UPLOAD'))).toBeVisible();
	await expect(avatarHint(page)).toHaveText(
		phrase('settings.teamGeneral.AVATAR_RULES', { size: AVATAR_MAX_MEGABYTES })
	);
	report('2 avatar writes', writesSince(h, mark));

	expect(consoleFindings(shield), `console: ${JSON.stringify(shield.consoleErrors())}`).toEqual([]);
});

test('3. the share link the browser refused to copy: the toast by key, and the link nowhere near "copied"', async ({
	page,
	app,
	fixture,
	shield
}) => {
	const h = await serveEdges(page, fixture, { teamPublic: true });
	await app(TEAM_PATH, { scenario: TEAM_MANAGER });
	await expect(shareField(page)).toBeVisible({ timeout: 45_000 });

	/* The address the app built from the served team (`settings-team.ts:278-291`): the origin, one locale segment,
	   `/team/<team id>/<profile link>`. The page was visited at `/settings/team` and stayed there (the app routes with
	   `localePrefix: 'as-needed'` — the name `account-deletion.ts:37` gives it), yet the link carries a locale segment:
	   `useTeamShareLink` takes it from the route params (`team-visibility-section.tsx:42-48`) and `teamShareLinkOf`
	   prepends it whenever one is set (`settings-team.ts:285-290`) — where `accountDeletionConfirmUrl`
	   (`core/lib/auth/account-deletion.ts:39-41`) and `sharedReportUrlOf` (`core/lib/utils/dashboards/saved-report.ts:231-234`)
	   skip the default locale. So the locale is the app's own and is not typed here. */
	const linkPattern = new RegExp(
		`^${escapeForRegex(APP_ORIGIN)}/[^/]+/team/${escapeForRegex(fixture.ids.teamA)}/${escapeForRegex(fixture.profileLink)}$`
	);
	await expect(shareField(page)).toHaveValue(linkPattern);
	const link = await shareField(page).inputValue();
	report('3 share link', { link, pageUrl: page.url(), public: h.team().public });

	// the refusal: the page's own `writeText` replaced in the page (`brief-common`: an init script never reached a lane page)
	await page.evaluate(() => {
		Object.defineProperty(navigator, 'clipboard', {
			configurable: true,
			value: { writeText: () => Promise.reject(new Error('synthetic clipboard refusal')) }
		});
	});
	const mark = h.calls.length;
	// the paths this field could have asked for: the team read/write and the avatar asset
	const shareLinkPaths = (call: ServedCall) =>
		call.path === '/api/organization-team' ||
		/^\/api\/organization-team\/[^/]+$/.test(call.path) ||
		call.path === UPLOAD_PATH ||
		call.path === IMAGE_PATH;
	await shareCopyButton(page).click({ timeout: 15_000 });
	await expect(toastOf(page, message('settings.teamGeneral.SHARE_LINK_NOT_COPIED'))).toBeVisible({ timeout: 15_000 });
	await parkPointer(page);
	report('3 refused copy', {
		toasts: await page.locator('[data-sonner-toast]').allInnerTexts(),
		copyLabel: await shareCopyButton(page).count(),
		copiedLabel: await shareCopiedButton(page).count(),
		requests: h.calls.slice(mark).map((call) => `${call.method} ${call.path}`)
	});
	// not reported as copied: the button keeps its Copy label, and the field still holds the link
	await expect(shareCopyButton(page)).toBeVisible();
	await expect(shareCopiedButton(page)).toHaveCount(0);
	await expect(shareField(page)).toHaveValue(link);
	// the refusal asked for nothing — no team read or write, no upload, no asset fetch
	// (`team-visibility-section.tsx:64-71`: the catch only shows a toast). The settings shell's own two-factor status
	// read landed in the same window (`use-two-factor-settings.ts`, mounted by the shell, not by this field); it is
	// reported, and it is not this field's request.
	report('3 requests this field caused', {
		shareLinkRequests: h.calls
			.slice(mark)
			.filter(shareLinkPaths)
			.map((call) => `${call.method} ${call.path}`),
		otherRequestsInWindow: h.calls
			.slice(mark)
			.filter((call) => !shareLinkPaths(call))
			.map((call) => `${call.method} ${call.path}`)
	});
	expect(h.calls.slice(mark).filter(shareLinkPaths)).toEqual([]);

	// the same button and handler do report it when the browser lets the write through (`team-visibility-section.tsx:64-71`)
	await page.evaluate(() => {
		Object.defineProperty(navigator, 'clipboard', {
			configurable: true,
			value: { writeText: () => Promise.resolve() }
		});
	});
	await shareCopyButton(page).click({ timeout: 15_000 });
	await expect(shareCopiedButton(page)).toHaveCount(1, { timeout: 15_000 });
	report('3 working copy', { copiedLabel: await shareCopiedButton(page).innerText() });

	expect(consoleFindings(shield), `console: ${JSON.stringify(shield.consoleErrors())}`).toEqual([]);
});

test('4. who is offered "Reset two-factor authentication": every served member, and the two that are not', async ({
	page,
	app,
	fixture,
	shield,
	mock
}) => {
	// the status read is left to the mock here, so this run shows what makes the item reachable on this lane
	const h = await serveEdges(page, fixture, { passthroughTwoFactorStatus: true });
	await app(MEMBERS_PATH, { scenario: MEMBERS_MANAGER });
	await expect(membersSection(page).locator('li')).toHaveCount(PEOPLE.length, { timeout: 45_000 });
	report('4 the mock answers the status read', await mock.calls('two-factor'));

	const [viewer, plainMember, secondPlainMember, adminMember, superAdminMember] = h.people();
	if (!viewer || !plainMember || !secondPlainMember || !adminMember || !superAdminMember) {
		throw new Error('the served roster this file built is missing');
	}

	/** Opens one row menu, asserts whether the reset item is in it, closes it (Escape, then 0 items), and hands the
	 *  item list back for the report. */
	const menuOf = async (name: string, offered: 0 | 1) => {
		await openRowMenu(page, name);
		await expect(menuitemByName(page, message('settings.members.RESET_TWO_FACTOR'))).toHaveCount(offered);
		const items = await menuTexts(page);
		await closeMenu(page);

		return { name, offered, items };
	};

	// a plain member and a workspace ADMIN member both get it …
	report('4 plain member', await menuOf(plainMember.name, 1));
	report('4 second plain member', await menuOf(secondPlainMember.name, 1));
	report('4 ADMIN member', await menuOf(adminMember.name, 1));
	// … while one's own row never offers it (`member-access.ts:396-398`) …
	report('4 own row', await menuOf(viewer.name, 0));
	// … and a SUPER_ADMIN member is offered nothing to a viewer without SUPER_ADMIN_EDIT (`member-access.ts:402-405`)
	report('4 SUPER_ADMIN member', await menuOf(superAdminMember.name, 0));

	expect(consoleFindings(shield), `console: ${JSON.stringify(shield.consoleErrors())}`).toEqual([]);
	expect(shield.pageErrors()).toEqual([]);
});

test('5. a 404 on the two-factor status read offers the reset to nobody', async ({ page, app, fixture, shield }) => {
	const h = await serveEdges(page, fixture, {
		refuseTwoFactorStatus: { status: 404, message: 'Not Found' }
	});
	await app(MEMBERS_PATH, { scenario: MEMBERS_MANAGER });
	await expect(membersSection(page).locator('li')).toHaveCount(PEOPLE.length, { timeout: 45_000 });

	const statusReads = () => h.calls.filter((call) => call.path === '/api/auth/two-factor').length;
	// the read is what decides (`use-two-factor-settings.ts:23-40` → `two-factor.ts:137-142`); how many times it was
	// asked depends on which component mounted first, so the count is reported, not pinned
	await expect.poll(statusReads, { timeout: 30_000 }).toBeGreaterThan(0);
	report('5 status reads', { count: statusReads(), calls: h.calls.filter((c) => c.path === '/api/auth/two-factor') });

	for (const person of h.people()) {
		await openRowMenu(page, person.name);
		await expect(menuitemByName(page, message('settings.members.RESET_TWO_FACTOR'))).toHaveCount(0);
		report('5 row menu without the offer', { name: person.name, items: await menuTexts(page) });
		await closeMenu(page);
	}

	expect(
		consoleFindings(shield, [armedHttpError('GET', '/auth/two-factor', 404)]),
		`console: ${JSON.stringify(shield.consoleErrors())}`
	).toEqual([]);
});

test('6. the two-factor reset: its confirmation, a Cancel that sends nothing, the write, and what the toast says', async ({
	page,
	app,
	fixture,
	shield
}) => {
	const h = await serveEdges(page, fixture, {});
	await app(MEMBERS_PATH, { scenario: MEMBERS_MANAGER });
	await expect(membersSection(page).locator('li')).toHaveCount(PEOPLE.length, { timeout: 45_000 });
	// the served roster in `PEOPLE` order: index 0 is the signed-in person's own row (it offers nothing,
	// `member-access.ts:396-398`), so the reset targets are the members after it
	const [ownRow, plainMember, secondPlainMember] = h.people();
	if (!ownRow || !plainMember || !secondPlainMember) {
		throw new Error('the served roster this file built is missing');
	}
	report('6 served rows', {
		ownRow: ownRow.name,
		firstTarget: plainMember.name,
		secondTarget: secondPlainMember.name
	});
	const titleOf = (name: string) => phrase('settings.members.RESET_TWO_FACTOR_TITLE', { name });

	await openRowMenu(page, plainMember.name);
	await menuitemByName(page, message('settings.members.RESET_TWO_FACTOR')).click({ timeout: 15_000 });
	const dialog = confirmDialog(page, titleOf(plainMember.name));
	await expect(dialog).toBeVisible({ timeout: 10_000 });
	// the confirmation names the member the served row is for, and promises exactly the two consequences
	// the dialog lists (`members-section.tsx:111-122`)
	await expect(dialog).toContainText(plainMember.name);
	await expect(dialog).toContainText(plainMember.email);
	await expect(dialog).toContainText(
		phrase('settings.members.RESET_TWO_FACTOR_CONSEQUENCE_OFF', { name: plainMember.name })
	);
	await expect(dialog).toContainText(
		phrase('settings.members.RESET_TWO_FACTOR_CONSEQUENCE_AGAIN', { name: plainMember.name })
	);
	await expect(dialog.locator('li')).toHaveCount(2);
	await expect(dialog.getByRole('button', { name: message('common.CANCEL'), exact: true })).toBeVisible();
	await expect(
		dialog.getByRole('button', { name: message('settings.members.RESET_TWO_FACTOR_CONFIRM'), exact: true })
	).toBeVisible();
	report('6 the confirmation', {
		text: flat(await dialog.innerText()),
		consequences: await dialog.locator('li').count(),
		buttons: await dialog.getByRole('button').allInnerTexts()
	});

	// Cancel sends nothing
	const cancelMark = h.calls.length;
	await dialog.getByRole('button', { name: message('common.CANCEL'), exact: true }).click({ timeout: 15_000 });
	await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 10_000 });
	report('6 after Cancel', { writes: writesSince(h, cancelMark) });
	expect(writesSince(h, cancelMark)).toEqual([]);

	// the confirmed write: `DELETE /auth/two-factor/users/<userId>` of the served member, no body (`two-factor.service.ts:73-76`)
	await openRowMenu(page, plainMember.name);
	await menuitemByName(page, message('settings.members.RESET_TWO_FACTOR')).click({ timeout: 15_000 });
	const mark = h.calls.length;
	await confirmDialog(page, titleOf(plainMember.name))
		.getByRole('button', { name: message('settings.members.RESET_TWO_FACTOR_CONFIRM'), exact: true })
		.click({ timeout: 15_000 });
	const write = await h.callAfter(mark, 'DELETE', `/api/auth/two-factor/users/${plainMember.userId}`);
	report('6 the reset write', { path: write.path, query: write.query, body: write.body });
	expect(write.query).toBe('');
	expect(write.body).toBeNull();

	await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15_000 });
	await expect(
		toastOf(page, phrase('settings.members.RESET_TWO_FACTOR_DONE', { name: plainMember.name }))
	).toBeVisible({ timeout: 20_000 });
	await parkPointer(page);
	// the row stays as it was, and nothing is read back: this hook invalidates no query
	// (`use-member-two-factor-reset.ts:26-37`); a quiet window longer than any invalidation would take
	await page.waitForTimeout(1500);
	await expect(memberRow(page, plainMember.name)).toHaveCount(1);
	report('6 after the reset', { writes: writesSince(h, mark), reads: readsSince(h, mark) });
	expect(readsSince(h, mark)).toEqual([]);

	// the answer that says there was nothing to reset (`reset:false` → toast.info, `:29-32`)
	h.script.twoFactorResetAnswer = { reset: false };
	await openRowMenu(page, secondPlainMember.name);
	await menuitemByName(page, message('settings.members.RESET_TWO_FACTOR')).click({ timeout: 15_000 });
	const secondMark = h.calls.length;
	await confirmDialog(page, titleOf(secondPlainMember.name))
		.getByRole('button', { name: message('settings.members.RESET_TWO_FACTOR_CONFIRM'), exact: true })
		.click({ timeout: 15_000 });
	await h.callAfter(secondMark, 'DELETE', `/api/auth/two-factor/users/${secondPlainMember.userId}`);
	await expect(
		toastOf(page, phrase('settings.members.RESET_TWO_FACTOR_NOTHING', { name: secondPlainMember.name }))
	).toBeVisible({ timeout: 20_000 });
	report('6 reset:false', { toasts: await page.locator('[data-sonner-toast]').allInnerTexts() });

	expect(consoleFindings(shield), `console: ${JSON.stringify(shield.consoleErrors())}`).toEqual([]);
});

test('7. a refused two-factor reset (400, then 500): the message by key, and the row as it was', async ({
	page,
	app,
	fixture,
	shield
}) => {
	const h = await serveEdges(page, fixture, {});
	await app(MEMBERS_PATH, { scenario: MEMBERS_MANAGER });
	await expect(membersSection(page).locator('li')).toHaveCount(PEOPLE.length, { timeout: 45_000 });
	// index 0 of the served roster is the signed-in person's own row; the reset target is the member after it
	const [ownRow, plainMember] = h.people();
	if (!ownRow || !plainMember) {
		throw new Error('the served roster this file built is missing');
	}
	report('7 served rows', { ownRow: ownRow.name, target: plainMember.name });
	const title = phrase('settings.members.RESET_TWO_FACTOR_TITLE', { name: plainMember.name });
	const armed: RegExp[] = [];

	for (const [refusal, reasonKey] of [
		[{ status: 400, message: 'that user id is not acceptable' }, 'toasts.REASONS.INVALID'],
		[{ status: 500, message: 'the two-factor service is down' }, 'toasts.REASONS.SERVER']
	] as Array<[Refusal, string]>) {
		h.script.refuseTwoFactorReset = refusal;
		await openRowMenu(page, plainMember.name);
		await menuitemByName(page, message('settings.members.RESET_TWO_FACTOR')).click({ timeout: 15_000 });
		const dialog = confirmDialog(page, title);
		const mark = h.calls.length;
		await dialog
			.getByRole('button', { name: message('settings.members.RESET_TWO_FACTOR_CONFIRM'), exact: true })
			.click({ timeout: 15_000 });
		await h.callAfter(mark, 'DELETE', `/api/auth/two-factor/users/${plainMember.userId}`);
		armed.push(armedHttpError('DELETE', `/auth/two-factor/users/${plainMember.userId}`, refusal.status));

		// the rethrow lands inline (`confirm-member-dialog.tsx:48-63`) and the dialog stays open
		await expect(dialog.getByRole('alert')).toHaveText(message(reasonKey), { timeout: 15_000 });
		// and the hook's own toast names the same reason (`use-member-two-factor-reset.ts:33-36`). The two refusals
		// stack their toasts, so the reason is what tells this one apart: filtered, it is exactly 1 toast.
		await expect(
			toastOf(page, phrase('settings.members.RESET_TWO_FACTOR_FAILED', { name: plainMember.name })).filter({
				hasText: message(reasonKey)
			})
		).toHaveCount(1, { timeout: 20_000 });
		report(`7 refusal ${refusal.status}`, {
			alerts: await dialog.getByRole('alert').allInnerTexts(),
			toasts: await page.locator('[data-sonner-toast]').allInnerTexts(),
			dialogStillOpen: await page.getByRole('dialog').count(),
			writes: writesSince(h, mark),
			reads: readsSince(h, mark)
		});
		await parkPointer(page);
		await dialog.getByRole('button', { name: message('common.CANCEL'), exact: true }).click({ timeout: 15_000 });
		await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 10_000 });
		// the row is exactly as it was
		await expect(memberRow(page, plainMember.name)).toHaveCount(1);
	}
	h.script.refuseTwoFactorReset = undefined;

	// the console holds the armed HTTP error lines and NO `Mutation failed:` line: this is not a TanStack mutation
	report('7 console', shield.consoleErrors());
	expect(consoleFindings(shield, armed), `console: ${JSON.stringify(shield.consoleErrors())}`).toEqual([]);
});

test('8. a failed inactive read: what that part shows, what Retry re-sends, and the rows once answered', async ({
	page,
	app,
	fixture,
	shield
}) => {
	const h = await serveEdges(page, fixture, {
		inactiveEmails: ['dana@example.test'],
		refuseInactiveRead: { status: 500, message: 'the employees could not be read' }
	});
	await app(MEMBERS_PATH, { scenario: MEMBERS_MANAGER });
	const activeNames = h.people().map((person) => person.name);
	await expect(membersSection(page).locator('li')).toHaveCount(activeNames.length, { timeout: 45_000 });

	const readMark = h.calls.length;
	await memberFilterTab(page, message('settings.members.FILTER_INACTIVE')).click({ timeout: 15_000 });
	const refused = await h.callAfter(readMark, 'GET', '/api/employee/pagination');
	report('8 the refused read', { path: refused.path, query: decodeURIComponent(refused.query) });
	expect(refused.query).toContain('where%5BisActive%5D=false');
	expect(refused.query).toContain('where%5BisArchived%5D=true');

	// the error part: the Notice by key with one Retry, no list, no empty-state sentence
	await expect(inactiveError(page)).toBeVisible({ timeout: 20_000 });
	await expect(retryButton(page)).toHaveCount(1);
	await expect(inactiveList(page)).toHaveCount(0);
	await expect(membersSection(page).getByText(message('settings.members.INACTIVE_EMPTY'))).toHaveCount(0);
	report('8 the error state', {
		error: message('settings.members.INACTIVE_ERROR'),
		retry: await retryButton(page).innerText(),
		lists: await inactiveList(page).count()
	});

	// Retry, still refused: the same read again, and the Notice back once that answer lands (while it is in flight the
	// list shows its skeleton instead — `inactive-members-list.tsx:90-92`)
	const retryStatuses: number[] = [];
	const refusedUrl = MOCK_API_ORIGIN + refused.path + refused.query;
	page.on('response', (response) => {
		if (response.request().method() === 'GET' && response.url() === refusedUrl) {
			retryStatuses.push(response.status());
		}
	});
	const retryMark = h.calls.length;
	await retryButton(page).click({ timeout: 15_000 });
	// One user retry starts a read and one automatic retry. Keep both refused before allowing recovery.
	await expect.poll(() => retryStatuses, { timeout: 30_000 }).toEqual([500, 500]);
	await expect(inactiveError(page)).toBeVisible({ timeout: 30_000 });
	const resent = h.calls.slice(retryMark).filter((call) => call.path === '/api/employee/pagination');
	report('8 after Retry (still refused)', { reads: resent.map((call) => `${call.method} ${call.path}`) });
	// what Retry re-sends is the identical read — the same path and the same query the first refusal got; the query
	// client fires the refused read once more on its own (`core/query/config/index.ts:31` `retry: 1`)
	expect(resent.every((call) => call.path === refused.path && call.query === refused.query)).toBe(true);
	expect(writesSince(h, retryMark)).toEqual([]);

	// answered: the inactive row, and the active members untouched
	await expect(retryButton(page), 'the Retry button came back with the error Notice').toBeVisible({
		timeout: 30_000
	});
	const answeredMark = h.calls.length;
	h.script.refuseInactiveRead = undefined;
	await retryButton(page).click({ timeout: 15_000 });
	await expect.poll(() => retryStatuses, { timeout: 30_000 }).toEqual([500, 500, 200]);
	await expect(inactiveList(page)).toHaveCount(1, { timeout: 30_000 });
	const [served] = h.inactive();
	if (!served) {
		throw new Error('this file served no inactive member');
	}
	const row = inactiveList(page).locator('li');
	await expect(row).toHaveCount(1);
	await expect(row).toContainText(served.name);
	await expect(row).toContainText(served.email);
	await expect(row).toContainText(
		phrase('settings.members.DEACTIVATED_ON', { date: mediumDate(served.deactivatedAt) })
	);
	await expect(
		row.getByRole('button', { name: phrase('settings.members.RESTORE_MEMBER', { name: served.name }) })
	).toBeVisible();
	await expect(inactiveError(page)).toHaveCount(0);
	report('8 answered', {
		inactiveRows: await row.allInnerTexts(),
		reads: readsSince(h, answeredMark)
	});

	// the active list is not rendered in this view (`members-section.tsx:238` labels it "Members", and only one of the
	// two views is mounted, `:389-420`) — `exact` because the inactive list's own label "Inactive members" *contains*
	// the word. After switching back, every active member is there.
	await expect(
		page.getByRole('list', { name: message('settings.members.MEMBERS_SECTION'), exact: true })
	).toHaveCount(0);
	await memberFilterTab(page, message('settings.members.FILTER_ACTIVE')).click({ timeout: 15_000 });
	for (const name of activeNames) {
		await expect(memberRow(page, name)).toHaveCount(1);
	}
	report('8 active view after', { rows: await membersSection(page).locator('li').count() });

	report('8 console', shield.consoleErrors());
	expect(
		consoleFindings(shield, [armedHttpError('GET', '/employee/pagination', 500)]),
		`console: ${JSON.stringify(shield.consoleErrors())}`
	).toEqual([]);
});

test('9. the invite dialog pending list: the served invitations, the cap of 4 and the expansion', async ({
	page,
	app,
	fixture,
	shield
}) => {
	const h = await serveEdges(page, fixture, { invitations: servedInvitations(fixture.ids) });
	await app(MEMBERS_PATH, { scenario: TEAM_MANAGER });
	await expect(membersSection(page).locator('li')).toHaveCount(PEOPLE.length, { timeout: 45_000 });

	const dialog = await openInviteDialog(page);
	await expect(dialog).toContainText(message('modals.invite.PENDING_TITLE'));
	await expect
		.poll(() => h.calls.filter((call) => call.method === 'GET' && call.path === '/api/invite').length, {
			timeout: 30_000
		})
		.toBeGreaterThan(0);
	const read = h.calls.find((call) => call.path === '/api/invite') as ServedCall;
	report('9 the read', { path: read.path, query: decodeURIComponent(read.query) });
	expect(read.query).toContain('where%5Bstatus%5D=INVITED');

	// `SHOWN_INVITATIONS = 4` (`invite-pending-list.tsx:20`), while the `<kbd>` prints the whole served count (`:220`)
	await expect(pendingRows(dialog)).toHaveCount(4, { timeout: 30_000 });
	await expect(pendingCount(dialog)).toHaveText(String(h.invitations().length));

	const [first, second, third, fourth, fifth] = h.invitations();
	if (!first || !second || !third || !fourth || !fifth) {
		throw new Error('this file served fewer invitations than its rows expect');
	}
	const rowOf = (email: string) => pendingRows(dialog).filter({ hasText: email });
	// `detailLineOf` (`:35-52`): the e-mail only when a name exists, then the date the state asks for
	await expect(rowOf(first.email)).toContainText(
		`${first.email} · ${dated('modals.invite.SENT_ON', first.createdAt)}`
	);
	await expect(rowOf(first.email)).toContainText(message('modals.invite.PENDING_STATUS'));
	await expect(rowOf(second.email)).toContainText(dated('modals.invite.EXPIRES_ON', second.expireDate as string));
	await expect(rowOf(second.email)).toContainText(message('modals.invite.PENDING_STATUS'));
	await expect(rowOf(third.email)).toContainText(
		`${third.email} · ${dated('modals.invite.EXPIRED_ON', third.expireDate as string)}`
	);
	await expect(rowOf(third.email)).toContainText(message('modals.invite.EXPIRED_STATUS'));
	await expect(rowOf(fourth.email)).toContainText(
		`${fourth.email} · ${dated('modals.invite.SENT_ON', fourth.createdAt)}`
	);
	await expect(rowOf(fourth.email)).toContainText(message('modals.invite.DECLINED_STATUS'));
	report('9 the four rows shown', { texts: await pendingRows(dialog).allInnerTexts() });

	await expect(showMoreButton(dialog, 1)).toHaveCount(1);
	await showMoreButton(dialog, 1).click({ timeout: 15_000 });
	await expect(pendingRows(dialog)).toHaveCount(h.invitations().length);
	await expect(rowOf(fifth.email)).toBeVisible();
	await dialog
		.getByRole('button', { name: message('modals.invite.SHOW_LESS'), exact: true })
		.click({ timeout: 15_000 });
	await expect(pendingRows(dialog)).toHaveCount(4);
	report('9 expanded and collapsed', { shown: await pendingRows(dialog).count(), served: h.invitations().length });

	// the list also holds the EXPIRED and the DECLINED invitation (`isOpenInvitation` only drops ACCEPTED,
	// `invitation-state.ts:41-43`), and both carry the same two actions
	report('9 actions on a declined row', {
		resend: await resendButton(rowOf(fourth.email), fourth.email).count(),
		revoke: await revokeButton(rowOf(fourth.email), fourth.email).count()
	});
	await expect(resendButton(rowOf(fourth.email), fourth.email)).toBeEnabled();
	await expect(revokeButton(rowOf(fourth.email), fourth.email)).toBeVisible();

	expect(consoleFindings(shield), `console: ${JSON.stringify(shield.consoleErrors())}`).toEqual([]);
});

test('10. Resend: the write it sends, the re-read that follows it, and what it says after', async ({
	page,
	app,
	fixture,
	shield
}) => {
	const h = await serveEdges(page, fixture, { invitations: servedInvitations(fixture.ids) });
	await app(MEMBERS_PATH, { scenario: TEAM_MANAGER });
	const dialog = await openInviteDialog(page);
	await expect(pendingRows(dialog)).toHaveCount(4, { timeout: 30_000 });
	const [first] = h.invitations();
	if (!first) {
		throw new Error('this file served no invitation');
	}

	const mark = h.calls.length;
	await resendButton(dialog, first.email).click({ timeout: 15_000 });
	const write = await h.callAfter(mark, 'POST', '/api/invite/resend');
	const body = JSON.parse(write.body ?? '{}') as Record<string, unknown>;
	report('10 the resend write', { path: write.path, keys: Object.keys(body).sort(), body });
	// every value comes from the served invitation or the fixture (`invite.service.ts:201-249`, `buildResendRequestData`)
	expect(body).toMatchObject({
		tenantId: fixture.ids.tenantA,
		inviteId: first.id,
		inviteType: 'TEAM',
		organizationId: fixture.ids.organizationA,
		callbackUrl: `${APP_ORIGIN}${INVITE_CALLBACK_PATH}`
	});

	// the re-read comes after this write's index: `onSuccess` invalidates (`use-send-team-invitation.ts:66-68`)
	const reRead = await h.callAfter(h.calls.indexOf(write), 'GET', '/api/invite');
	report('10 the read after the resend', { path: reRead.path });
	await expect(toastOf(page, phrase('toasts.invites.SENT', { email: first.email }))).toBeVisible({ timeout: 20_000 });
	await parkPointer(page);

	// a resent invitation stays pending and keeps its place
	await expect(pendingRows(dialog).filter({ hasText: first.email })).toHaveCount(1);
	await expect(pendingCount(dialog)).toHaveText(String(h.invitations().length));
	report('10 after the resend', { writes: writesSince(h, mark), reads: readsSince(h, mark) });

	expect(consoleFindings(shield), `console: ${JSON.stringify(shield.consoleErrors())}`).toEqual([]);
});

test('revoking a visible invitation brings the next waiting member into the collapsed list', async ({
	page,
	app,
	fixture
}) => {
	const h = await serveEdges(page, fixture, { invitations: servedInvitations(fixture.ids) });
	await app(MEMBERS_PATH, { scenario: TEAM_MANAGER });
	await expect(membersSection(page).locator('li')).toHaveCount(PEOPLE.length, { timeout: 45_000 });

	const dialog = await openInviteDialog(page);
	await expect(pendingRows(dialog)).toHaveCount(4, { timeout: 30_000 });
	await expect(pendingCount(dialog)).toHaveText('5', { timeout: 30_000 });
	await expect(showMoreButton(dialog, 1)).toBeVisible({ timeout: 30_000 });

	const [first, second, third, fourth, fifth] = h.invitations();
	if (!first || !second || !third || !fourth || !fifth) {
		throw new Error('this test needs five served invitations');
	}

	await expect(pendingRows(dialog).nth(0)).toContainText(first.email, { timeout: 30_000 });
	await expect(pendingRows(dialog).filter({ hasText: fifth.email })).toHaveCount(0);
	await revokeButton(dialog, first.email).click({ timeout: 15_000 });
	await expect(revokeConfirm(dialog)).toBeVisible({ timeout: 10_000 });
	const mark = h.calls.length;
	await revokeConfirm(dialog).click({ timeout: 15_000 });
	await h.callAfter(mark, 'DELETE', `/api/invite/${first.id}`);
	await expect
		.poll(
			() => h.calls.filter((call) => call.method === 'DELETE' && call.path === `/api/invite/${first.id}`).length
		)
		.toBe(1);

	await expect(pendingRows(dialog)).toHaveCount(4, { timeout: 30_000 });
	await expect(pendingCount(dialog)).toHaveText('4', { timeout: 30_000 });
	await expect(showMoreButton(dialog, 1)).toHaveCount(0);
	await expect(pendingRows(dialog).filter({ hasText: first.email })).toHaveCount(0, { timeout: 30_000 });
	const remaining = [second.email, third.email, fourth.email, fifth.email];
	await expect(pendingRows(dialog)).toContainText(remaining);
	await page.reload({ waitUntil: 'commit' });
	const [read, reopened] = await Promise.all([
		page.waitForRequest((request) => {
			const url = new URL(request.url());
			return (
				request.frame() === page.mainFrame() &&
				request.method() === 'GET' &&
				url.origin === MOCK_API_ORIGIN &&
				url.pathname === '/api/invite' &&
				url.searchParams.get('where[status]') === 'INVITED'
			);
		}),
		openInviteDialog(page)
	]);
	const response = await read.response();
	if (!response) throw new Error('The invitations read finished without a response');
	expect(response.status()).toBe(200);
	const list = (await response.json()) as { items: { email: string }[] };
	expect(list.items.map((item) => item.email)).toEqual(remaining);
	await expect(pendingRows(reopened)).toHaveCount(4, { timeout: 30_000 });
	await expect(pendingCount(reopened)).toHaveText('4', { timeout: 30_000 });
	await expect(showMoreButton(reopened, 1)).toHaveCount(0);
	await expect(pendingRows(reopened)).toContainText(remaining);
	expect(h.calls.filter((c) => c.method === 'DELETE').map((c) => c.path)).toEqual([`/api/invite/${first.id}`]);
});

test('11. Revoke: its confirmation, the write, the invitation gone after the re-read; Cancel sends nothing', async ({
	page,
	app,
	fixture,
	shield
}) => {
	const h = await serveEdges(page, fixture, { invitations: servedInvitations(fixture.ids) });
	await app(MEMBERS_PATH, { scenario: TEAM_MANAGER });
	const dialog = await openInviteDialog(page);
	await expect(pendingRows(dialog)).toHaveCount(4, { timeout: 30_000 });
	const [, target] = h.invitations();
	if (!target) {
		throw new Error('this file served no invitation to revoke');
	}

	// the trash button arms a confirm button (`invite-pending-list.tsx:67-109`)
	const armMark = h.calls.length;
	await revokeButton(dialog, target.email).click({ timeout: 15_000 });
	await expect(revokeConfirm(dialog)).toBeVisible({ timeout: 10_000 });
	report('11 armed confirm', {
		text: await revokeConfirm(dialog).innerText(),
		// it takes the focus (`autoFocus`, `:96`), which is what a Cancel then has to take away
		isFocused: await revokeConfirm(dialog).evaluate((node) => document.activeElement === node)
	});

	// Cancel: moving the focus out disarms it (`onBlur`, `:87`) and nothing is sent
	await dialog.getByLabel(phrase('modals.invite.EMAILS_LABEL')).click({ timeout: 15_000 });
	await expect(revokeConfirm(dialog)).toHaveCount(0, { timeout: 10_000 });
	await expect(revokeButton(dialog, target.email)).toHaveCount(1);
	report('11 after the disarm', { writes: writesSince(h, armMark), rows: await pendingRows(dialog).count() });
	expect(writesSince(h, armMark)).toEqual([]);
	await expect(pendingCount(dialog)).toHaveText(String(h.invitations().length));

	// arming a second time, then leaving it alone: the armed button disarms on its own
	// (`REVOKE_ARMED_MS = 4000`, `invite-pending-list.tsx:21`) — a retrying assertion, not a sleep
	await revokeButton(dialog, target.email).click({ timeout: 15_000 });
	await expect(revokeConfirm(dialog)).toBeVisible({ timeout: 10_000 });
	await parkPointer(page);
	await expect(revokeConfirm(dialog)).toHaveCount(0, { timeout: 12_000 });
	await expect(revokeButton(dialog, target.email)).toHaveCount(1);
	report('11 after the timer disarmed it', { writes: writesSince(h, armMark) });
	expect(writesSince(h, armMark)).toEqual([]);

	// the real revoke
	await revokeButton(dialog, target.email).click({ timeout: 15_000 });
	await expect(revokeConfirm(dialog)).toBeVisible({ timeout: 10_000 });
	const mark = h.calls.length;
	await revokeConfirm(dialog).click({ timeout: 15_000 });
	const write = await h.callAfter(mark, 'DELETE', `/api/invite/${target.id}`);
	report('11 the revoke write', { path: write.path, query: write.query, body: write.body });

	// a re-read follows the write, and once it settles the invitation is gone
	const reRead = await h.callAfter(h.calls.indexOf(write), 'GET', '/api/invite');
	report('11 the read after the revoke', { path: reRead.path });
	await expect(pendingRows(dialog).filter({ hasText: target.email })).toHaveCount(0, { timeout: 30_000 });
	await expect(pendingCount(dialog)).toHaveText(String(h.invitations().length));
	await expect(pendingRows(dialog)).toHaveCount(h.invitations().length);
	// 4 of 4 left: no Show-more button any more
	await expect(showMoreButton(dialog, 1)).toHaveCount(0);
	report('11 after the revoke', {
		writes: writesSince(h, mark),
		reads: readsSince(h, mark),
		storeIds: h.invitations().map((invitation) => invitation.id),
		rows: await pendingRows(dialog).allInnerTexts()
	});

	expect(consoleFindings(shield), `console: ${JSON.stringify(shield.consoleErrors())}`).toEqual([]);
});

test('12. a refused Resend and a refused Revoke: the message by key, and the list as it was', async ({
	page,
	app,
	fixture,
	shield
}) => {
	const h = await serveEdges(page, fixture, { invitations: servedInvitations(fixture.ids) });
	await app(MEMBERS_PATH, { scenario: TEAM_MANAGER });
	const dialog = await openInviteDialog(page);
	await expect(pendingRows(dialog)).toHaveCount(4, { timeout: 30_000 });
	const [first, second] = h.invitations();
	if (!first || !second) {
		throw new Error('this file served fewer invitations than its rows expect');
	}
	const servedIds = h.invitations().map((invitation) => invitation.id);
	const armed: RegExp[] = [];

	// a refused Resend: the resend mutation has no `onError`, so `MutationErrorToaster` speaks for it
	const resendFailure = { status: 400, message: 'that invitation id is not acceptable' };
	h.script.refuseResend = resendFailure;
	const resendMark = h.calls.length;
	await resendButton(dialog, first.email).click({ timeout: 15_000 });
	await h.callAfter(resendMark, 'POST', '/api/invite/resend');
	armed.push(armedHttpError('POST', '/invite/resend', resendFailure.status));
	armed.push(armedMutationFailure(resendFailure.message));
	armed.push(armedInviteServiceLog(first.id, resendFailure.message));
	await expect(toastOf(page, message('toasts.MUTATION_FAILED'))).toContainText(message('toasts.REASONS.INVALID'), {
		timeout: 20_000
	});
	await parkPointer(page);
	// the list as it was, and no re-read: the invalidation is `onSuccess` only
	// (`use-send-team-invitation.ts:66-68`); a quiet window longer than any invalidation would take
	await page.waitForTimeout(1500);
	report('12 refused resend', {
		toasts: await page.locator('[data-sonner-toast]').allInnerTexts(),
		writes: writesSince(h, resendMark),
		reads: readsSince(h, resendMark),
		storeIds: h.invitations().map((invitation) => invitation.id)
	});
	expect(readsSince(h, resendMark)).toEqual([]);
	expect(h.invitations().map((invitation) => invitation.id)).toEqual(servedIds);
	await expect(pendingRows(dialog).filter({ hasText: first.email })).toHaveCount(1);
	await expect(pendingCount(dialog)).toHaveText(String(servedIds.length));
	h.script.refuseResend = undefined;

	// a refused Revoke: its hook has its own `onError` (`use-remove-team-invitation.ts:41-44`)
	const removeFailure = { status: 500, message: 'the invitation could not be removed' };
	h.script.refuseRemove = removeFailure;
	await revokeButton(dialog, second.email).click({ timeout: 15_000 });
	await expect(revokeConfirm(dialog)).toBeVisible({ timeout: 10_000 });
	const removeMark = h.calls.length;
	await revokeConfirm(dialog).click({ timeout: 15_000 });
	const write = await h.callAfter(removeMark, 'DELETE', `/api/invite/${second.id}`);
	armed.push(armedHttpError('DELETE', loggedPathOf(write.path), removeFailure.status));
	armed.push(armedMutationFailure(removeFailure.message));
	await expect(toastOf(page, message('toasts.invites.REMOVE_FAILED'))).toContainText(
		message('toasts.REASONS.SERVER'),
		{
			timeout: 20_000
		}
	);
	await parkPointer(page);
	// one re-read follows the refused DELETE — the `onSettled` invalidation
	// (`use-remove-team-invitation.ts:45-47`); the service's own re-read sits behind the throw
	// (`invite.service.ts:169-173`).
	const deleteIndex = h.calls.indexOf(write);
	expect(deleteIndex, 'the revoke action recorded its DELETE').toBeGreaterThanOrEqual(removeMark);
	const reRead = await h.callAfter(deleteIndex + 1, 'GET', '/api/invite');
	await expect.poll(() => reRead.answered).toBe(true);
	expect(Object.fromEntries(new URLSearchParams(reRead.query))).toMatchObject({
		'where[tenantId]': fixture.ids.tenantA,
		'where[organizationId]': fixture.ids.organizationA,
		'where[teams][id][0]': fixture.ids.teamA,
		'where[status]': 'INVITED'
	});
	report('12 refused revoke', {
		writes: writesSince(h, removeMark),
		reads: readsSince(h, removeMark),
		storeIds: h.invitations().map((invitation) => invitation.id),
		toasts: await page.locator('[data-sonner-toast]').allInnerTexts()
	});
	expect(h.invitations().map((invitation) => invitation.id)).toEqual(servedIds);
	await expect(pendingRows(dialog).filter({ hasText: second.email })).toHaveCount(1, { timeout: 30_000 });
	await expect(pendingCount(dialog)).toHaveText(String(servedIds.length));
	h.script.refuseRemove = undefined;

	report('12 console', shield.consoleErrors());
	expect(consoleFindings(shield, armed), `console: ${JSON.stringify(shield.consoleErrors())}`).toEqual([]);
});

test('13. a held Resend: the busy row while the call is recorded and unanswered, then the result', async ({
	page,
	app,
	fixture,
	shield
}) => {
	const h = await serveEdges(page, fixture, { invitations: servedInvitations(fixture.ids) });
	await app(MEMBERS_PATH, { scenario: TEAM_MANAGER });
	const dialog = await openInviteDialog(page);
	await expect(pendingRows(dialog)).toHaveCount(4, { timeout: 30_000 });
	const [first, second] = h.invitations();
	if (!first || !second) {
		throw new Error('this file served fewer invitations than its rows expect');
	}

	const target = resendButton(dialog, first.email);
	await expect(target).toBeEnabled();

	const release = h.holdNextWrite('resend');
	const mark = h.calls.length;
	try {
		await target.click({ timeout: 15_000 });
		// the flag first: the call was recorded and its answer is still held open
		await expect
			.poll(() => h.awaiting((call) => call.method === 'POST' && call.path === '/api/invite/resend'), {
				timeout: 30_000
			})
			.toBe(true);
		// the row whose write is in flight is disabled, its neighbours are not (`busyId`, `invite-pending-list.tsx:202-214`)
		await expect(resendButton(dialog, first.email)).toBeDisabled();
		report('13 while the write is unanswered', {
			recorded: h.calls.slice(mark).map((call) => `${call.method} ${call.path}`),
			answered: h.calls.slice(mark).map((call) => `${call.method} ${call.path} answered=${call.answered}`),
			otherRowResendEnabled: await resendButton(dialog, second.email).isEnabled()
		});
		await expect(resendButton(dialog, second.email)).toBeEnabled();
	} finally {
		// the answer is released only here
		release();
	}

	await expect(toastOf(page, phrase('toasts.invites.SENT', { email: first.email }))).toBeVisible({ timeout: 20_000 });
	await parkPointer(page);
	await expect(resendButton(dialog, first.email)).toBeEnabled();
	await expect(pendingRows(dialog).filter({ hasText: first.email })).toHaveCount(1);
	report('13 after the release', {
		writes: writesSince(h, mark),
		reads: readsSince(h, mark),
		toasts: await page.locator('[data-sonner-toast]').allInnerTexts()
	});
	// exactly one write, and the re-read that follows it (polled: the invalidation's read may land after the toast)
	expect(writesSince(h, mark)).toEqual(['POST /api/invite/resend']);
	await expect.poll(() => readsSince(h, mark), { timeout: 20_000 }).toEqual(['GET /api/invite']);

	expect(consoleFindings(shield), `console: ${JSON.stringify(shield.consoleErrors())}`).toEqual([]);
});

test('14. retrying a refused revoke removes only that invitation after reload', async ({
	page,
	app,
	fixture,
	shield
}) => {
	const removeFailure = { status: 500, message: 'the invitation could not be removed' };
	const h = await serveEdges(page, fixture, {
		invitations: servedInvitations(fixture.ids).slice(0, 2),
		refuseRemove: removeFailure
	});
	const [target, remaining] = h.invitations();
	if (!target || !remaining) {
		throw new Error('this case needs two pending invitations');
	}
	await app(MEMBERS_PATH, { scenario: TEAM_MANAGER });
	const dialog = await openInviteDialog(page);
	await expect(pendingRows(dialog)).toHaveCount(2, { timeout: 30_000 });

	const mark = h.calls.length;
	const path = `/api/invite/${target.id}`;
	await revokeButton(dialog, target.email).click();
	await revokeConfirm(dialog).click();
	const refused = await h.callAfter(mark, 'DELETE', path);
	await expect(toastOf(page, message('toasts.invites.REMOVE_FAILED'))).toContainText(
		message('toasts.REASONS.SERVER')
	);
	const refusedRead = await h.callAfter(h.calls.indexOf(refused) + 1, 'GET', '/api/invite');
	await expect.poll(() => refusedRead.answered).toBe(true);
	await expect(pendingRows(dialog).filter({ hasText: target.email })).toBeVisible();
	await expect(pendingCount(dialog)).toHaveText('2');
	// Moving focus to the email field disarms the previous confirmation before the user retries.
	await dialog.getByLabel(phrase('modals.invite.EMAILS_LABEL')).click();
	await expect(revokeConfirm(dialog)).toHaveCount(0);

	h.script.refuseRemove = undefined;
	const retryMark = h.calls.length;
	await revokeButton(dialog, target.email).click();
	await revokeConfirm(dialog).click();
	const retry = await h.callAfter(retryMark, 'DELETE', path);
	const retryRead = await h.callAfter(h.calls.indexOf(retry) + 1, 'GET', '/api/invite');
	await expect.poll(() => retryRead.answered).toBe(true);
	await expect(pendingCount(dialog)).toHaveText('1');
	await expect(pendingRows(dialog)).toHaveCount(1);
	await expect(pendingRows(dialog)).toContainText(remaining.email);

	// The members page and the dialog share the invitation query. Either can load the new document's list.
	const reloadMark = h.calls.length;
	await page.reload({ waitUntil: 'commit' });
	await expect(membersSection(page).locator('li')).toHaveCount(PEOPLE.length, { timeout: 45_000 });
	const reopened = await openInviteDialog(page);
	const freshRead = await h.callAfter(reloadMark, 'GET', '/api/invite');
	await expect.poll(() => freshRead.answered).toBe(true);
	for (const read of [refusedRead, retryRead, freshRead]) {
		expect(Object.fromEntries(new URLSearchParams(read.query))).toMatchObject({
			'where[tenantId]': fixture.ids.tenantA,
			'where[organizationId]': fixture.ids.organizationA,
			'where[teams][id][0]': fixture.ids.teamA,
			'where[status]': 'INVITED'
		});
	}
	await expect(pendingCount(reopened)).toHaveText('1');
	await expect(pendingRows(reopened)).toHaveCount(1);
	await expect(pendingRows(reopened)).toContainText(remaining.email);
	await expect(pendingRows(reopened).filter({ hasText: target.email })).toHaveCount(0);
	expect(writesSince(h, mark)).toEqual([`DELETE ${path}`, `DELETE ${path}`]);
	expect(
		consoleFindings(shield, [
			armedHttpError('DELETE', loggedPathOf(path), removeFailure.status),
			armedMutationFailure(removeFailure.message)
		])
	).toEqual([]);
});

test('a manager can retry the same team avatar after an upload fails', async ({ app, fixture, page }) => {
	const h = await serveEdges(page, fixture, {});
	const uploadUrl = MOCK_API_ORIGIN + UPLOAD_PATH;
	const teamPath = '/api/organization-team/' + fixture.ids.teamA;
	let uploads = 0;
	await page.route(
		(url) => url.origin + url.pathname === uploadUrl,
		(route) => {
			if (route.request().method() !== 'POST') return route.fallback();
			uploads++;
			if (uploads === 1)
				return route.fulfill({
					status: 503,
					headers: CORS_HEADERS,
					json: { statusCode: 503, message: 'Upload unavailable' }
				});
			return route.fallback();
		}
	);
	await app(TEAM_PATH, { scenario: TEAM_MANAGER });
	const upload = teamRowButton(page, message('settings.teamGeneral.AVATAR_UPLOAD'));
	await expect(upload).toBeEnabled();
	const file = { name: 'team-retry.png', mimeType: 'image/png', buffer: IMAGE_BYTES };
	const uploadSameFile = async () => {
		const chosen = page.waitForEvent('filechooser');
		await upload.click();
		const response = page.waitForResponse(
			(res) => res.request().method() === 'POST' && res.url().split('?')[0] === uploadUrl
		);
		await (await chosen).setFiles(file);
		const result = await response;
		const multipart = result.request().postDataBuffer();
		expect(multipart?.includes(Buffer.from('filename="team-retry.png"'))).toBe(true);
		expect(multipart?.includes(IMAGE_BYTES)).toBe(true);
		return result;
	};
	const teamWrites = () => h.calls.filter((call) => call.method === 'PUT' && call.path === teamPath);
	expect((await uploadSameFile()).status()).toBe(503);
	await expect(avatarHint(page)).toHaveText(
		phrase('settings.teamGeneral.AVATAR_FAILED', { reason: message('toasts.REASONS.SERVER') })
	);
	await expect(upload).toBeEnabled();
	await expect(teamSection(page).locator('img')).toHaveCount(0);
	expect(uploads).toBe(1);
	expect(teamWrites()).toEqual([]);
	const accepted = await uploadSameFile();
	expect(accepted.status()).toBe(200);
	const asset = await accepted.json();
	expect(asset.id).toBe(h.uploadedImageId());
	await expect(teamSection(page).locator('img')).toHaveAttribute('src', IMAGE_URL);
	expect(teamWrites()).toHaveLength(1);
	expect(JSON.parse(String(teamWrites()[0].body))).toMatchObject({ imageId: asset.id, image: { id: asset.id } });
	let reloaded = false;
	page.on('framenavigated', (frame) => {
		if (frame === page.mainFrame()) reloaded = true;
	});
	const fresh = page.waitForRequest((req) => {
		const url = new URL(req.url());
		return (
			reloaded &&
			req.frame() === page.mainFrame() &&
			req.method() === 'GET' &&
			url.origin === MOCK_API_ORIGIN &&
			(url.pathname === teamPath || url.pathname === '/api/organization-team')
		);
	});
	await page.reload({ waitUntil: 'domcontentloaded' });
	const response = await (await fresh).response();
	expect(response?.status()).toBe(200);
	const payload = await response!.json();
	const teams = Array.isArray(payload.items) ? payload.items : [payload];
	expect(teams).toContainEqual(expect.objectContaining({ id: fixture.ids.teamA, imageId: asset.id }));
	await expect(teamSection(page).locator('img')).toHaveAttribute('src', IMAGE_URL);
	await expect(teamRowButton(page, message('settings.teamGeneral.AVATAR_REPLACE'))).toBeVisible();
	expect(uploads).toBe(2);
	expect(teamWrites()).toHaveLength(1);
});
