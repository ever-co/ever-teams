// cspell:ignore trashedges
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page, type Shield } from '../../fixtures';
import { APP_ORIGIN, mockReset, overrideRuntimeEnv, signInAndVisit, type BootstrapFixture } from '../../helpers';
import { MOCK_ORIGIN } from '../../test-servers';

/**
 * Getting to the task trash, and the drawer the Restore toast opens — driven in the browser on lane-a.
 *
 * The accepted `suites/lane-a/task-trash-ui.spec.ts` pins the trash page itself (its states, rows, search, pagination,
 * restore and delete-forever writes). This file drives the two things that spec names as left out
 * (`task-trash-ui.spec.ts:124-125`, `D:\Coding\.tmp\surveys\not-covered-pool-2026-11-28.md`): how a task gets into the
 * trash **from the task UI**, and the task drawer the Restore toast's `Open` action points at. It reuses that spec's
 * harness shape (a store-backed trash stub on the mock origin, its CORS answer, its console helpers) as a copy — it
 * neither imports from nor edits that file.
 *
 * ## The finding this brief turned out to be about
 *
 * **Nothing in the app moves a task into the trash.** The code that would do it has no caller:
 * - `taskTrashService.moveToTrash` (`core/services/client/api/tasks/task-trash.service.ts:82-84`) has **no caller at
 *   all** (grep `moveToTrash` over `apps/web`): only the service and its unit test name it.
 * - `taskService.deleteTask` (`core/services/client/api/tasks/task.service.ts:188-215`) is the only call site of the
 *   availability probe `taskTrashService.isAvailable` (`task-trash.service.ts:35-53`; `task.service.ts:194`): with
 *   `isTaskTrashEnabled() && (await taskTrashService.isAvailable())` it sends `DELETE /tasks/<id>/soft`, otherwise the
 *   permanent `DELETE /tasks/<id>`. Its only callers are `useDeleteTask` (`core/hooks/organizations/teams/use-delete-task.ts:37-45`,
 *   wrapper `:58-67`, returned `:91`) and `useTeamTasks` (`core/hooks/organizations/teams/use-team-tasks.ts:184-190`,
 *   `:297-306`, returned `:713`), and **no component calls either `deleteTask`** — the hooks that import `useDeleteTask`
 *   take only `unassignAuthActiveTask` (`use-team-member-mutations.ts:27`) and `deleteEmployeeFromTasks`
 *   (`use-team-member-role-actions.ts:28`, `use-team-members-settings.ts:205`), and `useTeamTasks` has no call site
 *   outside its own file (grep `useTeamTasks` over `apps/web` returns only the `useTeamTasksQuery` / `useTeamTasksView`
 *   / `useTeamTasksLoadState` / `useTeamTasksList` twins). `core/hooks/organizations/teams/use-team-tasks.ts:49,66`
 *   still documents `deleteTask` as a returned action; nothing returns to it.
 * - The task menus a person actually sees offer no such item, measured: the team tasks row/card menu
 *   (`core/components/tasks/task-card.tsx:677-940`, trigger `:830-839`) prints Task details, Open in a new tab, Change
 *   status…, Set priority to…, Set size to…, Change issue type…, Add labels…, Assign to…, Set due date…, Unassign task
 *   from me, Add task to favorites, Plan for today, Plan for tomorrow, Plan for selected day, Copy issue link, Copy task
 *   ID, Make a copy — and its own delete entry is a **commented-out block** at `task-card.tsx:920-935`
 *   (`<ConfirmDropdown … onConfirm={() => { console.log('remove task...', task); }}>` around `{t('common.REMOVE')}`).
 *   The task page's / the drawer's actions menu (`task-detail-actions.tsx:284-321`, its items
 *   `TaskDetailMenuItems` `:200-282`) prints
 *   Copy issue link, Copy #1, Copy title, Copy task ID, Plan for today, Plan for tomorrow, Plan for selected day,
 *   Unassign task from me, Make a copy (`probe-2.log` Q1, Q2).
 * - The tasks page's only destructive bulk action is Archive, and it is not the trash:
 *   `core/components/tasks/task-selection-bar.tsx:130` (`canBulk && … t('taskViews.ARCHIVE')`, twin
 *   `…/team/tasks/list/team-tasks-states.tsx:201`) → `core/hooks/tasks/use-team-task-updates.ts:310`
 *   `bulkUpdate(taskIds, { isArchived: true })` with `canArchive: isBulkAvailable` `:331` — this lane's mock has no bulk
 *   update route, so the bar did not even offer Archive (`probe-4.log` R4).
 * - What the deployment flag turns on is **the way to the trash page, not the way into it**:
 *   `isTaskTrashEnabled()` (`core/lib/utils/comments-trash-flags.ts:23-25`) adds the sidebar item
 *   (`core/components/layouts/app-sidebar.tsx:404-406`) and the project page's Trash tab
 *   (`core/components/pages/projects/project-detail/project-detail-header.tsx:108`,
 *   `…/project-detail/page-component.tsx:46,221`); both list the trash, neither moves a task into it. The docs pages do
 *   offer `docs.MOVE_TO_TRASH` (`core/components/pages/docs/docs-tree.tsx:329`, `docs-page-view.tsx:977`) — a different
 *   service, out of this brief.
 *
 * So brief items 3-5 (move from a place, from a second place, a refused move 400/500) have **no UI to drive**, and this
 * file does not fake one: tests 1-2 drive every task surface a lane-a page reaches and measure that each of them sends
 * nothing to the trash, not the list, not the `?…&take=1` probe, not `/soft`. What is reachable gets pinned: the page's
 * own availability answer for a reader it refuses (test 3), the Restore toast's `Open` action and the drawer it opens
 * (tests 4-6), a held restore write (test 7) and a refused one (test 8).
 *
 * ## WHAT IS REAL AND WHAT IS SERVED
 * Real: the lane's Next app on 3031, its auth and shell against the lane's mock on 3992, the task list / task card /
 * task detail menus, the trash hook and services, the sonner toasts, **the task drawer including its own
 * `GET /api/tasks/<id>` read, which the mock answers itself** (`cypress/support/mock-gauzy-server.mjs:679`) — this file
 * stubs no task read or write.
 * Served: only the trash calls the mock has no handler for — `GET /api/tasks/trash`, `PUT /api/tasks/<id>/recover`,
 * `DELETE /api/tasks/<id>/trashed`, `DELETE /api/tasks/<id>/soft` — by `serveTaskTrash` on the **mock origin**, because
 * the mock's catch-all answers an unknown read with an empty page, which would look exactly like an empty trash. The
 * stub restates the mock's own CORS answer, replies 204 to `OPTIONS`, never calls `route.fetch()`, and answers
 * `/soft` with 599 so that any soft delete that ever happened would be visible in its shapes (none does — tests 1, 2, 4
 * assert the 599 answer is never produced).
 * Store-backed rule, as in the accepted spec: the list answer is always the store the stub holds, so a restored task is
 * gone from the re-read; a refused write changes nothing.
 *
 * ## THE DEPLOYMENT FLAG
 * `NEXT_PUBLIC_TASK_TRASH_ENABLED` is a runtime public value read in the browser
 * (`core/lib/utils/comments-trash-flags.ts:23-25` through `env-config.ts:104` `readRuntimeEnv`). This lane does not set
 * it, so every test here calls the shared `overrideRuntimeEnv(page, { NEXT_PUBLIC_TASK_TRASH_ENABLED: 'true' })`
 * (`playwright/helpers.ts:485-507`) before its first visit, the way `suites/lane-a/chat-conversation-ui.spec.ts:88,1056`
 * does, and the flag is never turned on for the lane: it is per page, per test.
 *
 * ## WHERE EVERY ASSERTED VALUE CAME FROM
 * Throwaway probes against this lane (`D:\Coding\.tmp\probe-trashedges\`, config with no `webServer`):
 * `s3-lane-a-trashedges-probe-1.log` (P1-P6), `-probe-2.log` (Q1-Q5), `-probe-3.log` (R1-R4), `-probe-4.log` (S1-S3),
 * `-probe-5.log` (T403, T401, T400). Every test below also prints its own `[lane-a task-trash-edges] MEASURE …` line.
 * Pinned there: the 17 menu items of the team tasks menu and the 9 of the task page menu (Q1, Q2), the selection bar's
 * buttons with no Archive and no trash action (R4), `GET /api/tasks/trash?<scope>&skip=0&take=50` and never `take=1`
 * (Q5, T403), the row `FIA-1 Fixture active task Deleted by Ann Lee · Nov 27, 2026, 12:00 PM Restore Delete forever`
 * (Q3), the drawer of a restored task (its `Task details` sr-only title, the platform's task title, the
 * `Open full page` link `href=/task/<id>`, its `Close` button, its own `GET /api/tasks/<id> 200` at the mock) (R1), the
 * drawer of a task the platform does not list (its title only, 0 buttons across 3 s, Escape closing it) (S1), the
 * `Open full page` navigation and the drawer closing on leaving the page (S2), the busy row while a restore is held
 * (`[[disabled,disabled],[enabled,enabled]]`, 0 toasts) (P5), the refused restore's console line (T400), the 403 line
 * and the 401's three `[JWT] …` lines (T403, T401). The whole-file runs repeat every one of them:
 * `s3-lane-a-trashedges-2.log` … `-5.log` (four consecutive runs, each `8 passed`) print the same `[lane-a
 * task-trash-edges] MEASURE …` payloads — including `tasks-page-no-way-in` (the 17 menu items, `barArchive:0`,
 * `browserTrashCalls:[]`) and `open-action-drawer` (`GET /api/tasks/<id> 200`).
 *
 * ## FINDINGS (measured; the code that explains each one; tagged only where the code's own words say otherwise)
 * 1. **No UI path into the trash**, as quoted above. `moveToTrash`, `deleteTask` and the availability probe are dead
 *   code from the browser's side; the probe's own read (`GET /tasks/trash?…&take=1`, `task-trash.service.ts:41`) was
 *   never seen on any page driven here (Q5 `anyTake1:false`, P2, T403), and the `/soft` answer this file arms (599) is
 *   never produced (tests 1, 2, 4).
 * 2. The trash page decides availability from **its own list read**, not from the probe: `trashStatusOf` maps 404 →
 *   `unavailable` and 403 **or 401** → `forbidden` (`core/hooks/tasks/use-task-trash.ts:28-33`), so both refusals draw
 *   the same `FORBIDDEN_TITLE` / `FORBIDDEN_TEXT` pair with no rows and no search box (T403, T401). The accepted spec
 *   pinned 404, 400 and 500; the two reader-refusals are new here.
 * 3. A 401 does not print the client's ordinary HTTP error line: `TaskTrashService.handleUnauthorized` runs the
 *   client's refresh flow first (`api.service.ts` → `decodeJWT`), and with this lane's synthetic token that logs three
 *   `[JWT] Failed to decode token: InvalidTokenError: Invalid token specified: missing part #2` lines and no
 *   `HTTP Error: GET /tasks/trash 401` at all (T401; the same line is named in `suites/lane-a/home-page-ui.spec.ts:420`).
 *   It is excused here by that exact line, and only in the test that arms the 401.
 * 4. The Restore toast's `Open` action opens the app's task drawer (`task-trash-list.tsx:61-62` →
 *   `use-task-drawer.ts:26-35` → `task-drawer-mount.tsx`), and the drawer's task is **the platform's own record, not the
 *   trash row**: `GlobalTaskDrawerContent` takes it from `tasksByTeamState` or from the detail the drawer itself loads
 *   (`global-task-drawer.tsx:12-28`), so the row's served `title`, `number` and `deletedAt` are not what the drawer
 *   prints — it prints the mock's task (`fixture.names.task`, `Synthetic browser fixture task`, `#1`) after its own
 *   `GET /api/tasks/<id>` (R1). Nothing in the drawer mentions the trash.
 * 5. `Open` for a trashed id the platform's lists do not hold leaves the drawer holding **no task at all**: the frame
 *   prints only its sr-only `Task details` title, and while `TaskDrawerLoading` is still waiting (`task-drawer.tsx:139-156`)
 *   the drawer has **no Close control** — the close button lives in `TaskDrawerBody`'s and `TaskDrawerFailure`'s headers
 *   (`task-drawer.tsx:76,110`), and the mount sets `showCloseButton={false}` (`task-drawer-mount.tsx:55`); only Escape
 *   or a click outside closes it (S1). The reason it waits forever on this lane is a gap in the lane's mock, not in the
 *   app: `mock-gauzy-server.mjs:679` answers *any* `/api/tasks/<id>` with the fixture task, so the detail never fails and
 *   `detailedTask.id !== taskId` keeps the frame waiting (`global-task-drawer.tsx:19-22`); a real platform 404s and the
 *   same frame becomes the not-found panel (`task-drawer.tsx:153-161`, and `suites/lane-c/task-detail-view-ui.spec.ts`
 *   finding 3 measured the same mock behaviour).
 * 6. The drawer belongs to the page it was opened on: the `Open full page` link navigates to `/task/<id>` and
 *   `useCloseOnLeavingPage` closes the drawer as the page changes (`task-drawer-mount.tsx:22-42`), so no drawer is left
 *   over the task page (S2).
 * 7. While a restore runs, only **that row** is busy: its own Restore and Delete forever buttons are `disabled` and the
 *   other rows stay usable (`task-trash-list.tsx:40-46` `busyIds`, `:187,198` `disabled={isBusy}`), and no toast exists
 *   yet (P5). The busy question is the row's buttons, not a dialog: restore has no confirmation.
 * 8. A refused restore prints `RESTORE_FAILED` **with no action on it** — only the success toast carries `Open`
 *   (`task-trash-list.tsx:57-59` vs `:61-62`); the refusal toast's only button is sonner's own `Close toast`, and nothing
 *   is re-read (S3, T400, `s3-lane-a-trashedges-2.log` `refused-restore-400`; the accepted spec's test 8 pinned the
 *   sentence and the kept row).
 * 9. The client's own log lines are what a test has to excuse: `api.service.ts:439-474` hands a failure to
 *   `core/services/logs/logger-adapter.service.ts:189-199` — a 403 as
 *   `🚨 CRITICAL: HTTP 403 Forbidden - <verb> <path+query> - Permission Denied`, anything else as
 *   `HTTP Error: <verb> <path+query> <status>`, both **without** the `/api` prefix (the axios
 *   base already carries it, `api.service.ts:516`) and keeping the query string. The excuses below are exact substrings
 *   of those printed lines.
 * 10. A failed list read raises no app toast here either — only the dev-mode `Copy details` toast beside the state
 *   (`core/components/common/dev-error-toaster.tsx`), so the toast locators here filter that dev toast out rather than
 *   ignoring it (as the accepted spec's finding 7 measured).
 *
 * ## NOT COVERED (and why)
 * - Moving a task into the trash from the UI, and the availability probe **as a driven flow**: no UI reaches them
 *   (finding 1). What this file can pin is the absence — the menus, the selection bar, the reads a page sends.
 * - A refused *move* to trash (brief item 5): there is no move to refuse. `RESTORE_FAILED` / `DELETE_FAILED` refusals are
 *   the closest reachable refusal and are in test 8 and the accepted spec.
 * - `openTaskDrawer` on a task page navigating instead of opening (`use-task-drawer.ts:10-15`): the `Open` action exists
 *   only on the trash page, which is not a task page, so the branch is unreachable from here; the lane-c drawer spec
 *   reaches the task page from the list instead.
 * - The project page's trash tab (`project-detail-header.tsx:108`, `page-component.tsx:221`), the drawer's pager
 *   (`sequence` is only set by a list page), the docs trash, other locales, and what a real Gauzy platform answers.
 */

const MOCK_API_ORIGIN = new URL(MOCK_ORIGIN).origin;

const TRASH_PAGE = '/team/tasks/trash';
const TASKS_PAGE = '/team/tasks';
const TRASH_ROUTE = '/api/tasks/trash';
/** The same call as the client's own log line names it: the axios base already carries `/api` (`logger-adapter.service.ts:189-199`). */
const LOGGED_ROUTE = '/tasks/trash';
/** Every trash path the mock has no handler for: the list, the recover, the delete forever, the soft delete. */
const trashPathOf = (pathname: string) =>
	pathname === TRASH_ROUTE || /^\/api\/tasks\/[^/]+\/(recover|trashed|soft)$/.test(pathname);

/** Copy is read from `locales/en.json` by key, never typed. */
const EN = JSON.parse(readFileSync(join(__dirname, '../../../locales/en.json'), 'utf8')) as {
	taskTrash: Record<string, string>;
	taskDrawer: { TASK_DETAILS: string; OPEN_FULL_PAGE: string };
	common: {
		CLOSE: string;
		MORE_OPTIONS: string;
		REMOVE: string;
		COPY_ISSUE_LINK: string;
		MAKE_A_COPY: string;
		TASK_DETAILS: string;
		ADD_FAVORITE_TASK: string;
		ARCHIVE: string;
	};
	taskViews: { ARCHIVE: string };
	pages: { about: { COPY_DETAILS: string } };
};
const T = EN.taskTrash;
/** `RESTORED` = “{title}” is back, `DELETED_BY` = "Deleted by {name} · {date}", `DELETED_AT` = "Deleted {date}". */
const filled = (key: string, values: Record<string, string | number>) =>
	Object.entries(values).reduce((text, [name, value]) => text.replaceAll(`{${name}}`, String(value)), T[key]);

const report = (label: string, value: Record<string, unknown>) =>
	console.log(`[lane-a task-trash-edges] MEASURE ${label} ${JSON.stringify(value)}`);

/** The mock's own CORS answer restated for every reply this file writes; `OPTIONS` → 204 as the mock does. */
const CORS_HEADERS = {
	'access-control-allow-credentials': 'true',
	'access-control-allow-headers': 'authorization, content-type, tenant-id, organization-id, organization-team-id',
	'access-control-allow-methods': 'DELETE, GET, OPTIONS, PATCH, POST, PUT',
	'access-control-expose-headers': '*',
	'cache-control': 'no-store',
	'access-control-allow-origin': APP_ORIGIN
};

const flat = (value: string) => value.replace(/\s+/g, ' ').trim();

/** React's dev-mode store warning, not this page's (`suites/lane-a/api-tokens-settings-ui.spec.ts:421`). */
const SHELL_STORE_NOISE = 'The result of getSnapshot should be cached to avoid an infinite loop';
/**
 * The dev line `mutation-error-toaster.tsx` prints for every failed mutation, `Mutation failed: ApiError: <the message
 * the stub answered>` — excused only for a refusal this file armed (a lead narrowed the earlier blanket
 * `Mutation failed:` excuse, 2026-11-28).
 */
const armedMutationError = (message: string) => `Mutation failed: ApiError: ${message}`;
/** The dev-mode error toast's own action (`dev-error-toaster.tsx`), read by key: what tells it apart from the app's toasts. */
const COPY_DETAILS = EN.pages.about.COPY_DETAILS;
/** The trash's own name (`taskTrash.TITLE`), case-insensitive: a menu or bar item offering the trash would carry it. */
const TRASH_WORD = new RegExp(T.TITLE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
/** The shell's own health read timing out on a loaded lane dev server (`core/services/client/api/default.ts:42`): lane noise. */
const HEALTH_CHECK_NOISE = 'Local API Health Check Error: AxiosError: timeout of 30000ms exceeded';
/**
 * What the client logs when a 401 sends it through its refresh flow (`api.service.ts` handleUnauthorized →
 * `decodeJWT`) and the token is this lane's unsigned one. Measured for a 401 trash read in `probe-5.log` T401; the same
 * line is named in `suites/lane-a/home-page-ui.spec.ts:420`. Excused only in the test that arms the 401.
 */
const JWT_REFRESH_NOISE = '[JWT] Failed to decode token: InvalidTokenError: Invalid token specified: missing part #2';
/**
 * The line the client writes for a refusal this file armed (`api.service.ts:439-474` → `logger-adapter.service.ts:189-199`):
 * a 403 as the CRITICAL sentence, every other status as the plain one, both keeping the path and query the service
 * passed. Exact substrings of the printed lines, so nothing unnamed can slip past.
 */
const armedHttpError = (verb: string, url: string, status: number) =>
	status === 403
		? `🚨 CRITICAL: HTTP 403 Forbidden - ${verb} ${url} - Permission Denied`
		: `HTTP Error: ${verb} ${url} ${status}`;

const consoleFindings = (shield: Shield, expected: string[] = []) =>
	shield
		.consoleErrors()
		.filter((line) => !line.includes(SHELL_STORE_NOISE))
		.filter((line) => !line.includes(HEALTH_CHECK_NOISE))
		.filter((line) => !expected.some((text) => line.includes(text)));

/** A served `deletedAt` at local noon, so a rendered date cannot straddle a day boundary mid-test. */
const dayIso = (offsetDays: number) => {
	const day = new Date();
	day.setHours(12, 0, 0, 0);
	day.setDate(day.getDate() + offsetDays);
	return day.toISOString();
};
/** `task-trash-list.tsx:48-51` `new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' })`; this page's locale is `en`. */
const shownDateTime = (iso: string) =>
	new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));

/** `ITrashedTask` (`core/types/interfaces/task/task-trash.ts:16-31`) as this file serves it. */
type ServedTask = {
	id: string;
	title: string;
	number?: number | null;
	prefix?: string | null;
	taskNumber?: string | null;
	project?: { id: string; name?: string | null } | null;
	deletedAt: string;
	deletedByUser?: { firstName?: string; lastName?: string; name?: string } | null;
};

/** A refusal this file arms on its stand-in platform. */
type Refusal = { status: number; message?: string };

type ServedScript = {
	items: ServedTask[];
	listRefusal?: Refusal;
	restoreRefusal?: Refusal;
	/** The restore answer is held until the test calls `release()` — nothing but the test's own `finally` ends it. */
	holdRestore?: boolean;
};

type ServedCall = { method: string; path: string; search: string; body: string | null; url: string };

type TrashHarness = {
	calls: ServedCall[];
	/** The trashed tasks the stand-in platform holds: a write it accepts removes one, a refusal changes nothing. */
	items: ServedTask[];
	shapes: () => string[];
	countOf: (method: string, path: string) => number;
	/** The write this file is still holding: recorded, unanswered. `null` when nothing is held. */
	heldWrite: () => ServedCall | null;
	/** Ends the hold; only the test's `finally` calls it (a 120 s safety timer backs it). */
	release: () => void;
	reset: (next: ServedScript) => void;
};

/**
 * This file's stand-in for the platform's trash, on the mock origin, for the paths the mock does not answer (the shape
 * of the accepted `task-trash-ui.spec.ts` harness, copied — never imported). The list answer is always the current
 * store, so a restore can be followed by a re-read that no longer lists the task.
 */
async function serveTaskTrash(page: Page, initial: ServedScript): Promise<TrashHarness> {
	const state: {
		script: ServedScript;
		items: ServedTask[];
		held: ServedCall | null;
		holdTimer: ReturnType<typeof setTimeout> | null;
	} = { script: { ...initial }, items: [...initial.items], held: null, holdTimer: null };
	const calls: ServedCall[] = [];
	let releaseHold: (() => void) | null = null;

	await page.route(
		(url) => url.origin === MOCK_API_ORIGIN && trashPathOf(url.pathname),
		async (route) => {
			const request = route.request();
			const method = request.method();
			const url = new URL(request.url());
			if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS_HEADERS });

			const call: ServedCall = {
				method,
				path: url.pathname,
				search: url.search,
				body: request.postData(),
				url: request.url()
			};
			calls.push(call);
			const script = state.script;
			const answer = (status: number, body?: unknown) =>
				route.fulfill({
					status,
					headers: { ...CORS_HEADERS, 'content-type': 'application/json' },
					body: body === undefined ? '' : JSON.stringify(body)
				});
			const refuse = (item: Refusal) =>
				answer(item.status, { statusCode: item.status, message: item.message ?? 'this file refused the call' });
			// the list is `/api/tasks/trash`; a write is `/api/tasks/<id>/<recover|trashed|soft>`
			const [, id, sub] = /^\/api\/tasks\/([^/]+)\/([^/]+)$/.exec(url.pathname) ?? [];
			const dropFromStore = () => {
				state.items = state.items.filter((task) => task.id !== id);
			};

			if (url.pathname === TRASH_ROUTE && method === 'GET') {
				if (script.listRefusal) return refuse(script.listRefusal);
				const skip = Number(url.searchParams.get('skip') ?? '0');
				const take = Number(url.searchParams.get('take') ?? '50');
				return answer(200, { items: state.items.slice(skip, skip + take), total: state.items.length });
			}
			if (sub === 'recover' && method === 'PUT') {
				if (script.restoreRefusal) return refuse(script.restoreRefusal);
				if (script.holdRestore) {
					state.held = call;
					// nothing releases this but the test's own `release()`; the 120 s timer is a safety net, not a hold
					await new Promise<void>((resolve) => {
						releaseHold = resolve;
						state.holdTimer = setTimeout(resolve, 120_000);
					});
					if (state.holdTimer) clearTimeout(state.holdTimer);
					state.holdTimer = null;
					releaseHold = null;
					state.held = null;
				}
				dropFromStore();
				return answer(204);
			}
			if (sub === 'trashed' && method === 'DELETE') {
				dropFromStore();
				return answer(204);
			}
			if (sub === 'soft' && method === 'DELETE') {
				return answer(599, { message: 'this file scripted no answer for a soft task delete' });
			}
			return answer(599, { message: `this file scripted no answer for ${method} ${url.pathname}` });
		}
	);

	return {
		calls,
		get items() {
			return state.items;
		},
		shapes: () => calls.map((call) => `${call.method} ${call.path}${call.search}`),
		countOf: (method, path) => calls.filter((call) => call.method === method && call.path === path).length,
		heldWrite: () => state.held,
		release: () => {
			const release = releaseHold;
			releaseHold = null;
			release?.();
		},
		reset: (next) => {
			state.script = { ...next };
			if (next.items) state.items = [...next.items];
		}
	};
}

/** Records only, never answers: what the browser really sent to the trash, split by origin. */
function recordBrowserCalls(page: Page) {
	const mockCalls: ServedCall[] = [];
	const appCalls: Array<{ method: string; path: string }> = [];
	page.on('request', (request) => {
		const url = new URL(request.url());
		if (url.origin === MOCK_API_ORIGIN && trashPathOf(url.pathname)) {
			mockCalls.push({
				method: request.method(),
				path: url.pathname,
				search: url.search,
				body: request.postData(),
				url: request.url()
			});
		}
		if (url.origin === APP_ORIGIN && url.pathname.startsWith('/api/')) {
			appCalls.push({ method: request.method(), path: url.pathname });
		}
	});
	return {
		mockCalls,
		appCalls,
		trashShapes: () => mockCalls.map((call) => `${call.method} ${call.path}${call.search}`)
	};
}

const taskOf = (sequence: number, overrides: Partial<ServedTask> = {}): ServedTask => ({
	id: `77777777-7777-4777-8777-0000000000${String(sequence).padStart(2, '0')}`,
	title: `Probe trash ${sequence}`,
	deletedAt: dayIso(-sequence),
	...overrides
});

/** The row text for a task with no key, no person and no project — the shape the accepted spec pinned (Q3 of probe-2). */
const plainRow = (title: string, deletedAt: string) =>
	`${title} ${filled('DELETED_AT', { date: shownDateTime(deletedAt) })} ${T.RESTORE} ${T.DELETE_FOREVER}`;

/** `team-task-trash-page.tsx:36` — the page's own `<h1>`, and the column holding the list under it (the shell draws two `<main>` elements). */
const pageHeading = (page: Page) => page.getByRole('heading', { level: 1, name: T.TITLE, exact: true });
const trashArea = (page: Page) => pageHeading(page).locator('xpath=..');
const rows = (page: Page) => trashArea(page).locator('ul > li');
const rowTexts = async (page: Page) =>
	rows(page)
		.allInnerTexts()
		.then((all) => all.map(flat));
const copy = (scope: Page, value: string) => scope.getByText(value, { exact: true });
const trashLinks = (page: Page) => page.getByRole('link', { name: T.TITLE, exact: true });
const restoreButtons = (page: Page) => rows(page).getByRole('button', { name: T.RESTORE, exact: true });
const deleteButtons = (page: Page) => rows(page).getByRole('button', { name: T.DELETE_FOREVER, exact: true });
const searchInput = (page: Page) => page.locator('input[type=search]');
/** Sonner toasts: the app's own copy, and the dev-mode error toast, told apart by its `COPY_DETAILS` action. */
const appToasts = (page: Page) => page.locator('[data-sonner-toast]').filter({ hasNotText: COPY_DETAILS });
const devToasts = (page: Page) => page.locator('[data-sonner-toast]').filter({ hasText: COPY_DETAILS });
const toastWith = (page: Page, value: string) => appToasts(page).filter({ hasText: value });
const toastTexts = (page: Page) =>
	page.evaluate(
		(devAction) =>
			Array.from(document.querySelectorAll('[data-sonner-toast]'))
				.map((node) => (node.textContent ?? '').replace(/\s+/g, ' ').trim())
				.filter((value) => !value.includes(devAction)),
		COPY_DETAILS
	);
/** Every task menu this file opens is triggered by the same icon button (`task-card.tsx:830-839`, `task-detail-actions.tsx:295-297`). */
const moreOptionsButton = (page: Page) => page.getByRole('button', { name: EN.common.MORE_OPTIONS, exact: true });
const menuItems = (page: Page) => page.getByRole('menuitem');
/** The app's one task drawer, a `Sheet` panel (`task-drawer-mount.tsx:51-61`). */
const drawerOf = (page: Page) => page.getByRole('dialog');
const turnTrashOn = (page: Page) => overrideRuntimeEnv(page, { NEXT_PUBLIC_TASK_TRASH_ENABLED: 'true' });

/** The scope the app sends, as its own scope cookies carry it (`helpers.ts:171-186`, probe-2 Q5). */
const listQuery = (fixture: BootstrapFixture) =>
	`?tenantId=${fixture.ids.tenantA}&organizationId=${fixture.ids.organizationA}&organizationTeamId=${fixture.ids.teamA}&skip=0&take=50`;
/** The services send only tenant and organization on a write (`task-trash.service.ts:87-102`). */
const writeQuery = (fixture: BootstrapFixture) =>
	`?tenantId=${fixture.ids.tenantA}&organizationId=${fixture.ids.organizationA}`;
const writePath = (id: string, sub: 'recover' | 'trashed' | 'soft') => `/api/tasks/${id}/${sub}`;
/** The same write as the client's own log line names it: no `/api` prefix (`api.service.ts:516`, `logger-adapter.service.ts:189-199`). */
const loggedWritePath = (id: string, sub: 'recover' | 'trashed' | 'soft') => `/tasks/${id}/${sub}`;

test.describe('lane-a · the way to the task trash, and the drawer the Restore toast opens', () => {
	test.afterEach(async () => {
		await mockReset();
	});

	// ------------------------------------------------ 1. the team tasks page: the trash is a page it links to, never an action it offers

	test('1 · the team tasks page offers the trash as a page and as nothing else: no menu item, no bar button, no trash call', async ({
		page,
		fixture,
		mock,
		shield
	}) => {
		await turnTrashOn(page);
		const calls = recordBrowserCalls(page);
		await signInAndVisit(page, fixture, TASKS_PAGE);
		await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 25_000 });

		// the flag's whole gift on this page: the sidebar's own link to the trash page (app-sidebar.tsx:404-406)
		await expect(trashLinks(page), 'the flag did not put the trash item in the sidebar').toHaveCount(1);
		await expect(trashLinks(page).first(), 'the sidebar item did not lead to the trash page').toHaveAttribute(
			'href',
			TRASH_PAGE
		);

		// nothing was asked of the trash before anyone touched a menu (no list read, no `?…&take=1` probe, no `/soft`)
		await expect.poll(() => calls.trashShapes(), { timeout: 10_000 }).toEqual([]);

		// the row menu really renders — then none of its items moves a task to the trash, and the delete entry the code
		// still carries in a comment (`task-card.tsx:920-935`, `{t('common.REMOVE')}`) is not offered either
		await expect(moreOptionsButton(page).first()).toBeVisible({ timeout: 20_000 });
		await moreOptionsButton(page).first().click({ timeout: 15_000 });
		await expect(menuItems(page).filter({ hasText: EN.common.COPY_ISSUE_LINK }).first()).toBeVisible({
			timeout: 15_000
		});
		await expect(menuItems(page).filter({ hasText: EN.common.MAKE_A_COPY }).first()).toBeVisible();
		await expect(
			menuItems(page).filter({ hasText: TRASH_WORD }),
			'a menu item moved the task to the trash'
		).toHaveCount(0);
		await expect(menuItems(page).filter({ hasText: EN.common.REMOVE }), 'a menu item removed the task').toHaveCount(
			0
		);
		const cardMenu = await menuItems(page)
			.allInnerTexts()
			.then((all) => all.map(flat));
		// a Base UI menu is a document portal that blocks the page while it is open: close it before clicking elsewhere
		await page.keyboard.press('Escape');
		await expect(menuItems(page)).toHaveCount(0, { timeout: 10_000 });

		// the selection bar likewise: it renders its own buttons, and none of them is a trash action
		await page.getByRole('checkbox').first().click({ timeout: 15_000 });
		const bar = page.getByRole('toolbar').first();
		await expect(bar).toBeVisible({ timeout: 15_000 });
		await expect(
			bar.getByRole('button', { name: TRASH_WORD }),
			'a selection-bar button moved the selection to the trash'
		).toHaveCount(0);
		await expect(
			bar.getByRole('button', { name: EN.common.REMOVE, exact: true }),
			'a selection-bar button removed the selection'
		).toHaveCount(0);

		await expect.poll(() => calls.trashShapes(), { timeout: 10_000 }).toEqual([]);
		expect((await mock.calls(TRASH_ROUTE)).length, 'the mock heard a trash call from this page').toBe(0);
		expect(
			calls.appCalls.map((call) => call.path),
			'a trash call went to a Next route instead of the mock origin'
		).not.toContain(TRASH_ROUTE);

		report('tasks-page-no-way-in', {
			url: page.url(),
			trashLinkHref: await trashLinks(page).first().getAttribute('href'),
			cardMenu,
			barButtons: await bar
				.locator('button')
				.allInnerTexts()
				.then((all) => all.map(flat)),
			/** 0 here: `canBulk` is the platform's own bulk-update capability (`use-team-task-updates.ts:68,331`), which this mock has no route for. */
			barArchive: await bar.getByRole('button', { name: EN.taskViews.ARCHIVE, exact: true }).count(),
			browserTrashCalls: calls.trashShapes(),
			softAnswersSeen: calls.trashShapes().filter((shape) => shape.includes('/soft')),
			mockTrashCalls: (await mock.calls(TRASH_ROUTE)).length
		});
		expect(consoleFindings(shield), 'the page logged a console error').toEqual([]);
		expect(shield.pageErrors()).toEqual([]);
	});

	// ------------------------------------------------ 2. the task page's own actions menu

	test('2 · the task page offers the same absence: its actions menu has no delete and no move to trash, and it asks nothing of the trash', async ({
		page,
		fixture,
		mock,
		shield
	}) => {
		await turnTrashOn(page);
		const calls = recordBrowserCalls(page);
		await signInAndVisit(page, fixture, `/task/${fixture.ids.task}`);
		await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 25_000 });

		await expect(moreOptionsButton(page).first()).toBeVisible({ timeout: 20_000 });
		await moreOptionsButton(page).first().click({ timeout: 15_000 });
		// the menu rendered (probe-2 Q2: Copy issue link, Copy #1, Copy title, Copy task ID, the three plan rows,
		// Unassign task from me, Make a copy) — and none of it deletes or trashes
		await expect(menuItems(page).filter({ hasText: EN.common.COPY_ISSUE_LINK }).first()).toBeVisible({
			timeout: 15_000
		});
		await expect(menuItems(page).filter({ hasText: EN.common.MAKE_A_COPY }).first()).toBeVisible();
		await expect(
			menuItems(page).filter({ hasText: TRASH_WORD }),
			'the task menu moved the task to the trash'
		).toHaveCount(0);
		await expect(
			menuItems(page).filter({ hasText: EN.common.REMOVE }),
			'the task menu removed the task'
		).toHaveCount(0);
		const detailMenu = await menuItems(page)
			.allInnerTexts()
			.then((all) => all.map(flat));
		await page.keyboard.press('Escape');
		await expect(menuItems(page)).toHaveCount(0, { timeout: 10_000 });

		await expect.poll(() => calls.trashShapes(), { timeout: 10_000 }).toEqual([]);
		expect((await mock.calls(TRASH_ROUTE)).length, 'the mock heard a trash call from the task page').toBe(0);

		report('task-page-no-way-in', {
			url: page.url(),
			detailMenu,
			browserTrashCalls: calls.trashShapes(),
			anyProbe: calls.trashShapes().some((shape) => shape.includes('take=1'))
		});
		expect(consoleFindings(shield), 'the task page logged a console error').toEqual([]);
	});

	// ------------------------------------------------ 3. the page's own availability answer for a reader it refuses

	test('3 · a list read refused for the reader (403, then 401): the page says only managers can see this trash, and never asks the probe', async ({
		page,
		fixture,
		mock,
		shield
	}) => {
		await turnTrashOn(page);
		const armed: string[] = [];
		const served = await serveTaskTrash(page, {
			items: [taskOf(1)],
			listRefusal: { status: 403, message: 'this reader may not see the trash' }
		});
		await signInAndVisit(page, fixture, TRASH_PAGE);

		await expect(copy(page, T.FORBIDDEN_TITLE)).toBeVisible({ timeout: 25_000 });
		await expect(copy(page, T.FORBIDDEN_TEXT)).toBeVisible();
		// absence of the other states, after the forbidden one proved the read answered
		await expect(copy(page, T.UNAVAILABLE_TITLE), 'a 403 was called a platform without a trash').toHaveCount(0);
		await expect(copy(page, T.LOAD_FAILED), 'a 403 was called a load failure').toHaveCount(0);
		await expect(copy(page, T.EMPTY_TITLE), 'a 403 drew the empty state').toHaveCount(0);
		await expect(rows(page), 'a refused read drew rows').toHaveCount(0);
		await expect(searchInput(page), 'the search box was drawn on a trash this reader may not see').toHaveCount(0);
		// `retry: false` (`use-task-trash.ts:82`): the 403 is asked once, and it is the list read, never the probe
		await expect
			.poll(() => served.shapes(), { timeout: 15_000 })
			.toEqual([`GET ${TRASH_ROUTE}${listQuery(fixture)}`]);
		armed.push(armedHttpError('GET', `${LOGGED_ROUTE}${listQuery(fixture)}`, 403));
		const afterForbidden = served.countOf('GET', TRASH_ROUTE);

		report('forbidden-403', {
			shapes: served.shapes(),
			anyProbe: served.shapes().some((shape) => shape.includes('take=1')),
			armed: armed.map((line) => line.slice(0, 70)),
			consoleErrors: shield.consoleErrors().map((line) => line.slice(0, 70))
		});

		// the same page on a 401: the same state (`use-task-trash.ts:28-33` maps 401 to `forbidden` too), and the
		// client's refresh flow instead of its ordinary HTTP error line (finding 3)
		served.reset({
			items: [taskOf(1)],
			listRefusal: { status: 401, message: 'this reader is not signed in for it' }
		});
		await signInAndVisit(page, fixture, TRASH_PAGE);
		await expect(copy(page, T.FORBIDDEN_TITLE)).toBeVisible({ timeout: 25_000 });
		await expect(copy(page, T.FORBIDDEN_TEXT)).toBeVisible();
		await expect(copy(page, T.UNAVAILABLE_TITLE), 'a 401 was called a platform without a trash').toHaveCount(0);
		await expect(copy(page, T.LOAD_FAILED), 'a 401 was called a load failure').toHaveCount(0);
		await expect(rows(page), 'a 401 drew rows').toHaveCount(0);
		// a 401 goes through the client's refresh flow, so how many reads it ends with is not pinned — only that it asked,
		// and that everything it asked was its own list read (`retry: false`, `use-task-trash.ts:82`)
		await expect
			.poll(() => served.countOf('GET', TRASH_ROUTE), { timeout: 20_000 })
			.toBeGreaterThan(afterForbidden);
		expect(
			served.shapes().filter((shape) => shape.includes('take=1')),
			'this page asks the availability probe'
		).toEqual([]);
		expect(
			served.shapes().filter((shape) => !shape.startsWith(`GET ${TRASH_ROUTE}`)),
			'the page sent something other than its own trash list read'
		).toEqual([]);
		armed.push(armedHttpError('GET', `${LOGGED_ROUTE}${listQuery(fixture)}`, 401), JWT_REFRESH_NOISE);

		expect((await mock.calls(TRASH_ROUTE)).length, 'the mock heard a trash call this file answered').toBe(0);
		report('forbidden-401', {
			shapes: served.shapes(),
			listReads: served.countOf('GET', TRASH_ROUTE),
			consoleErrors: shield.consoleErrors().map((line) => line.slice(0, 70))
		});
		expect(
			consoleFindings(shield, armed),
			'besides the lines this file armed (the 403 sentence and the refresh-flow JWT line) the page logged a console error'
		).toEqual([]);
	});

	// ------------------------------------------------ 4. the Restore toast's Open action, and the drawer it opens

	test("4 · restoring a task the platform still lists: the toast's Open action opens the drawer, which shows the platform's own task and reads it itself", async ({
		page,
		fixture,
		mock,
		shield
	}) => {
		await turnTrashOn(page);
		const trashed = taskOf(1, {
			id: fixture.ids.task,
			title: fixture.names.task,
			number: 1,
			prefix: 'FIA',
			deletedByUser: { firstName: 'Ann', lastName: 'Lee' }
		});
		const served = await serveTaskTrash(page, { items: [trashed] });
		await signInAndVisit(page, fixture, TRASH_PAGE);

		// the row this file serves: the key, the person and the date the row prints (`task-trash-list.tsx:169-204`)
		await expect
			.poll(() => rowTexts(page), { timeout: 20_000 })
			.toEqual([
				`FIA-1 ${fixture.names.task} ${filled('DELETED_BY', {
					name: `${trashed.deletedByUser?.firstName} ${trashed.deletedByUser?.lastName}`,
					date: shownDateTime(trashed.deletedAt)
				})} ${T.RESTORE} ${T.DELETE_FOREVER}`
			]);

		await restoreButtons(page).first().click();
		await expect(toastWith(page, filled('RESTORED', { title: fixture.names.task }))).toBeVisible({
			timeout: 15_000
		});
		// the action the accepted spec's header named but never drove: the toast's own `Open` button (task-trash-list.tsx:61-62)
		const openAction = toastWith(page, filled('RESTORED', { title: fixture.names.task }))
			.first()
			.getByRole('button', { name: T.OPEN, exact: true });
		await expect(openAction, 'the restored toast carried no Open action').toHaveCount(1);

		await openAction.click({ timeout: 15_000 });
		const drawer = drawerOf(page);
		await expect(drawer).toHaveCount(1, { timeout: 15_000 });
		await expect(drawer.getByRole('heading', { name: EN.taskDrawer.TASK_DETAILS, exact: true })).toHaveCount(1);
		// the drawer's task is the platform's record, not the trash row (finding 4): its title, and the Open full page link
		await expect(drawer.getByText(fixture.names.task, { exact: true }).first()).toBeVisible({ timeout: 30_000 });
		await expect(drawer.getByRole('link', { name: EN.taskDrawer.OPEN_FULL_PAGE, exact: true })).toHaveAttribute(
			'href',
			`/task/${fixture.ids.task}`
		);
		await expect(drawer.getByRole('button', { name: EN.common.CLOSE, exact: true })).toHaveCount(1);
		// the drawer reads the task itself, at the mock — this file stubs no task read
		await expect
			.poll(
				async () => (await mock.calls(`/api/tasks/${fixture.ids.task}`)).find((call) => call.method === 'GET'),
				{
					timeout: 30_000
				}
			)
			.toBeDefined();

		// the write and the re-read it caused, and never the probe nor the soft path
		await expect
			.poll(() => served.shapes(), { timeout: 20_000 })
			.toEqual([
				`GET ${TRASH_ROUTE}${listQuery(fixture)}`,
				`PUT ${writePath(fixture.ids.task, 'recover')}${writeQuery(fixture)}`,
				`GET ${TRASH_ROUTE}${listQuery(fixture)}`
			]);
		expect(
			served.shapes().filter((shape) => shape.includes('/soft')),
			'a restore went the soft path'
		).toEqual([]);

		const whileOpen = {
			drawerText: flat(await drawer.first().innerText()).slice(0, 300),
			trashCopyInDrawer: await drawer.first().getByText(T.RESTORE, { exact: true }).count()
		};
		await drawer.getByRole('button', { name: EN.common.CLOSE, exact: true }).click({ timeout: 15_000 });
		await expect(drawer).toHaveCount(0, { timeout: 15_000 });
		await expect(rows(page), 'the restored task was still on the trash list').toHaveCount(0);

		expect(
			served.items.map((task) => task.title),
			'the stand-in platform kept the task this file restored'
		).toEqual([]);
		expect((await mock.calls(TRASH_ROUTE)).length, 'the mock heard a trash call this file answered').toBe(0);
		report('open-action-drawer', {
			...whileOpen,
			drawerTaskReads: (await mock.calls(`/api/tasks/${fixture.ids.task}`)).map(
				(call) => `${call.method} ${call.path} ${call.status}`
			),
			teamReads: (await mock.calls('/api/tasks/team')).length,
			calls: served.shapes(),
			devToasts: await devToasts(page).count(),
			consoleErrors: shield.consoleErrors().map((line) => line.slice(0, 70)),
			pageErrors: shield.pageErrors()
		});
		expect(consoleFindings(shield), 'the page or the drawer logged a console error').toEqual([]);
	});

	// ------------------------------------------------ 5. Open for a task the platform's lists do not hold

	test('5 · Open for a trashed task the platform no longer lists: the drawer opens holding no task and offering no Close', async ({
		page,
		fixture,
		mock,
		shield
	}) => {
		await turnTrashOn(page);
		const foreign = taskOf(77);
		const served = await serveTaskTrash(page, { items: [foreign] });
		await signInAndVisit(page, fixture, TRASH_PAGE);
		await expect(rows(page)).toHaveCount(1, { timeout: 20_000 });

		await restoreButtons(page).first().click();
		const openAction = toastWith(page, filled('RESTORED', { title: foreign.title }))
			.first()
			.getByRole('button', { name: T.OPEN, exact: true });
		await expect(openAction).toHaveCount(1, { timeout: 15_000 });
		await openAction.click({ timeout: 15_000 });

		const drawer = drawerOf(page);
		await expect(drawer).toHaveCount(1, { timeout: 15_000 });
		await expect(drawer.getByRole('heading', { name: EN.taskDrawer.TASK_DETAILS, exact: true })).toHaveCount(1);
		// its own read did go out (mock-gauzy-server.mjs:679 answers it with a *different* task, finding 5)
		await expect
			.poll(async () => (await mock.calls(`/api/tasks/${foreign.id}`)).find((call) => call.method === 'GET'), {
				timeout: 30_000
			})
			.toBeDefined();

		// the frame is still waiting, so its header — and every button of it — is absent
		await expect(drawer.first().locator('button')).toHaveCount(0);
		await expect(drawer.getByRole('button', { name: EN.common.CLOSE, exact: true })).toHaveCount(0);
		// quiet window, 2 s: nothing further is expected to arrive — a task body would bring its header buttons with it
		await page.waitForTimeout(2_000);
		await expect(drawer.first().locator('button'), 'the waiting drawer grew a control').toHaveCount(0);
		await expect(
			drawer.getByText(foreign.title, { exact: true }),
			'the drawer showed the trash row copy'
		).toHaveCount(0);
		const waitingText = flat(await drawer.first().innerText());

		// with no button to press, Escape is the way out
		await page.keyboard.press('Escape');
		await expect(drawer).toHaveCount(0, { timeout: 15_000 });
		await expect
			.poll(() => served.shapes(), { timeout: 20_000 })
			.toEqual([
				`GET ${TRASH_ROUTE}${listQuery(fixture)}`,
				`PUT ${writePath(foreign.id, 'recover')}${writeQuery(fixture)}`,
				`GET ${TRASH_ROUTE}${listQuery(fixture)}`
			]);
		await expect(rows(page), 'the row this file restored stayed on the list').toHaveCount(0);

		report('open-foreign-task', {
			waitingText: waitingText.slice(0, 200),
			foreignReads: (await mock.calls(`/api/tasks/${foreign.id}`)).map((call) => `${call.method} ${call.status}`),
			calls: served.shapes(),
			consoleErrors: shield.consoleErrors().map((line) => line.slice(0, 70))
		});
		expect(consoleFindings(shield), 'the drawer waiting on a foreign task logged a console error').toEqual([]);
	});

	// ------------------------------------------------ 6. Open full page: the drawer follows the person to the task page

	test("6 · the drawer's Open full page link goes to the task page and the drawer closes on leaving", async ({
		page,
		fixture,
		mock,
		shield
	}) => {
		await turnTrashOn(page);
		const trashed = taskOf(1, {
			id: fixture.ids.task,
			title: fixture.names.task,
			deletedByUser: { name: 'probe-user' }
		});
		const served = await serveTaskTrash(page, { items: [trashed] });
		await signInAndVisit(page, fixture, TRASH_PAGE);
		await expect(rows(page)).toHaveCount(1, { timeout: 20_000 });

		await restoreButtons(page).first().click();
		await expect(
			toastWith(page, filled('RESTORED', { title: fixture.names.task })).getByRole('button', {
				name: T.OPEN,
				exact: true
			})
		).toHaveCount(1, { timeout: 15_000 });
		await toastWith(page, filled('RESTORED', { title: fixture.names.task }))
			.getByRole('button', { name: T.OPEN, exact: true })
			.first()
			.click({ timeout: 15_000 });
		const drawer = drawerOf(page);
		await expect(drawer.getByText(fixture.names.task, { exact: true }).first()).toBeVisible({ timeout: 30_000 });

		const fullPage = drawer.getByRole('link', { name: EN.taskDrawer.OPEN_FULL_PAGE, exact: true });
		await expect(fullPage).toHaveAttribute('href', `/task/${fixture.ids.task}`);
		await fullPage.click({ timeout: 15_000 });
		await expect(page).toHaveURL(new RegExp(`/task/${fixture.ids.task}$`), { timeout: 25_000 });
		// `useCloseOnLeavingPage` (`task-drawer-mount.tsx:22-42`): the drawer belongs to the page it was opened on
		await expect(drawer, 'the drawer stayed open over the task page').toHaveCount(0, { timeout: 15_000 });
		await expect(page.getByText(fixture.names.task, { exact: true }).first()).toBeVisible({ timeout: 25_000 });

		expect(
			served.shapes().filter((shape) => shape.includes('/soft')),
			'a restore went the soft path'
		).toEqual([]);
		report('open-full-page', {
			url: page.url(),
			taskReads: (await mock.calls(`/api/tasks/${fixture.ids.task}`)).map(
				(call) => `${call.method} ${call.status}`
			),
			calls: served.shapes(),
			consoleErrors: shield.consoleErrors().map((line) => line.slice(0, 70)),
			pageErrors: shield.pageErrors()
		});
		expect(consoleFindings(shield), 'the drawer or the task page logged a console error').toEqual([]);
	});

	// ------------------------------------------------ 7. a restore the platform is still deciding

	test('returning to trash after opening a restored task keeps only the untouched row', async ({ page, fixture }) => {
		await turnTrashOn(page);

		const restoredTask = taskOf(1, {
			id: fixture.ids.task,
			title: fixture.names.task,
			deletedByUser: { name: 'probe-user' }
		});
		const untouchedTask = taskOf(2);

		const served = await serveTaskTrash(page, { items: [restoredTask, untouchedTask] });
		await signInAndVisit(page, fixture, TRASH_PAGE);
		await expect(rows(page)).toHaveCount(2, { timeout: 20_000 });

		await rows(page)
			.filter({ hasText: fixture.names.task })
			.getByRole('button', { name: T.RESTORE, exact: true })
			.first()
			.click();

		const restoredToast = toastWith(page, filled('RESTORED', { title: fixture.names.task }));
		await expect(restoredToast.getByRole('button', { name: T.OPEN, exact: true })).toHaveCount(1, {
			timeout: 15_000
		});

		await restoredToast.getByRole('button', { name: T.OPEN, exact: true }).first().click();

		const drawer = drawerOf(page);
		await expect(drawer.getByText(fixture.names.task, { exact: true }).first()).toBeVisible({ timeout: 30_000 });

		const fullPage = drawer.getByRole('link', { name: EN.taskDrawer.OPEN_FULL_PAGE, exact: true });
		await expect(fullPage).toHaveAttribute('href', `/task/${fixture.ids.task}`);
		await fullPage.click({ timeout: 15_000 });
		await expect(page).toHaveURL(new RegExp(`/task/${fixture.ids.task}$`), { timeout: 25_000 });

		await expect(drawer, 'the drawer closed on leaving the trash page').toHaveCount(0, { timeout: 15_000 });

		await page.goBack();
		await expect(page).toHaveURL((url) => url.pathname === TRASH_PAGE);
		await expect(rows(page)).toHaveCount(1);
		await expect(rows(page)).toContainText(untouchedTask.title);
		let reloaded = false;
		page.on('framenavigated', (frame) => {
			if (frame === page.mainFrame()) reloaded = true;
		});
		const [read] = await Promise.all([
			page.waitForRequest((request) => {
				const url = new URL(request.url());
				return (
					reloaded &&
					request.frame() === page.mainFrame() &&
					request.method() === 'GET' &&
					url.origin === MOCK_API_ORIGIN &&
					url.pathname === TRASH_ROUTE
				);
			}),
			page.reload()
		]);
		const response = await read.response();
		if (!response) throw new Error('The reloaded trash list received no response');
		expect(response.status()).toBe(200);
		expect((await response.json()).items.map((item: ServedTask) => item.id)).toEqual([untouchedTask.id]);

		await expect(rows(page)).toHaveCount(1, { timeout: 20_000 });
		await expect
			.poll(() => rowTexts(page), { timeout: 20_000 })
			.toEqual([plainRow(untouchedTask.title, untouchedTask.deletedAt)]);

		expect(served.countOf('PUT', writePath(restoredTask.id, 'recover'))).toBe(1);
		expect(served.countOf('PUT', writePath(untouchedTask.id, 'recover'))).toBe(0);
	});

	test('7 · a restore held open: the row is busy while the write is recorded and unanswered, and only the row', async ({
		page,
		fixture,
		mock,
		shield
	}) => {
		await turnTrashOn(page);
		const served = await serveTaskTrash(page, {
			items: [taskOf(1), taskOf(2)],
			holdRestore: true
		});
		await signInAndVisit(page, fixture, TRASH_PAGE);
		await expect(rows(page)).toHaveCount(2, { timeout: 20_000 });

		await restoreButtons(page).first().click();
		try {
			// the write is on the wire and unanswered — that flag, not a sleep, is what the busy checks wait behind
			await expect
				.poll(() => served.heldWrite()?.path ?? null, { timeout: 30_000 })
				.toBe(writePath(taskOf(1).id, 'recover'));
			await expect(restoreButtons(page).first()).toBeDisabled();
			await expect(deleteButtons(page).first()).toBeDisabled();
			await expect(restoreButtons(page).nth(1)).toBeEnabled();
			await expect(deleteButtons(page).nth(1)).toBeEnabled();
			// no announcement of any kind yet: the answer has not been given
			await expect(appToasts(page)).toHaveCount(0);
			report('held-restore', {
				held: served.heldWrite()?.url ?? null,
				shapes: served.shapes(),
				toasts: await toastTexts(page),
				drawers: await drawerOf(page).count()
			});
		} finally {
			// the hold ends only here
			served.release();
		}

		await expect(toastWith(page, filled('RESTORED', { title: taskOf(1).title }))).toBeVisible({ timeout: 30_000 });
		await expect
			.poll(() => served.shapes(), { timeout: 30_000 })
			.toEqual([
				`GET ${TRASH_ROUTE}${listQuery(fixture)}`,
				`PUT ${writePath(taskOf(1).id, 'recover')}${writeQuery(fixture)}`,
				`GET ${TRASH_ROUTE}${listQuery(fixture)}`
			]);
		await expect
			.poll(() => rowTexts(page), { timeout: 20_000 })
			.toEqual([plainRow(taskOf(2).title, taskOf(2).deletedAt)]);
		await expect(restoreButtons(page).first()).toBeEnabled();
		expect(
			served.items.map((task) => task.title),
			'the stand-in platform kept the task whose restore finished'
		).toEqual([taskOf(2).title]);
		expect(
			served.countOf('PUT', writePath(taskOf(1).id, 'recover')),
			'the held restore was sent more than once'
		).toBe(1);

		expect((await mock.calls(TRASH_ROUTE)).length, 'the mock heard a trash call this file answered').toBe(0);
		report('held-restore-finished', {
			shapes: served.shapes(),
			toasts: await toastTexts(page),
			consoleErrors: shield.consoleErrors().map((line) => line.slice(0, 70))
		});
		expect(consoleFindings(shield), 'the page logged a console error').toEqual([]);
	});

	// ------------------------------------------------ 8. a refused restore

	test('8 · a refused restore (400, then 500): its own sentence with no Open action on it, the row kept, nothing re-read', async ({
		page,
		fixture,
		mock,
		shield
	}) => {
		await turnTrashOn(page);
		const served = await serveTaskTrash(page, { items: [taskOf(1)] });
		const armed: string[] = [];

		for (const status of [400, 500]) {
			served.reset({ items: [taskOf(1)], restoreRefusal: { status, message: `refused restore ${status}` } });
			await signInAndVisit(page, fixture, TRASH_PAGE);
			await expect(rows(page), `${status}: no row to refuse`).toHaveCount(1, { timeout: 20_000 });

			// the harness keeps its log across `reset`, so this round's calls are the ones after this mark
			const before = served.calls.length;
			await restoreButtons(page).first().click();
			await expect(toastWith(page, T.RESTORE_FAILED)).toBeVisible({ timeout: 15_000 });
			// a refusal carries no action at all: `Open` belongs to the success toast only (`task-trash-list.tsx:57,61-62`)
			await expect(
				appToasts(page).getByRole('button', { name: T.OPEN, exact: true }),
				`a refused restore (${status}) offered Open`
			).toHaveCount(0);
			await expect(toastWith(page, filled('RESTORED', { title: taskOf(1).title }))).toHaveCount(0);
			await expect(rows(page), `a refused restore (${status}) dropped the row`).toHaveCount(1);
			await expect(restoreButtons(page).first()).toBeEnabled();

			await expect
				.poll(() => served.calls.slice(before).filter((call) => call.method === 'PUT').length, {
					timeout: 15_000
				})
				.toBe(1);
			// the re-read a refusal would cause can only follow this write's own place in the log
			const refused = served.calls.slice(before).find((call) => call.method === 'PUT');
			const afterWrite = refused ? served.calls.slice(served.calls.indexOf(refused) + 1) : [];
			expect(
				afterWrite.filter((call) => call.method === 'GET'),
				`a refused restore (${status}) still re-read the trash`
			).toEqual([]);
			expect(
				served.items.map((task) => task.title),
				`a refused restore (${status}) changed the platform`
			).toEqual([taskOf(1).title]);
			armed.push(
				armedHttpError('PUT', `${loggedWritePath(taskOf(1).id, 'recover')}${writeQuery(fixture)}`, status),
				armedMutationError(`refused restore ${status}`)
			);

			report(`refused-restore-${status}`, {
				shapes: served.shapes().slice(before),
				toast: (await toastWith(page, T.RESTORE_FAILED).first().innerText()).trim(),
				toastButtons: await appToasts(page)
					.first()
					.locator('button')
					.evaluateAll((nodes) =>
						nodes.map(
							(node) =>
								(node.textContent ?? '').trim() || node.getAttribute('aria-label') || node.className
						)
					),
				rows: await rowTexts(page),
				store: served.items.map((task) => task.title),
				consoleErrors: shield.consoleErrors().map((line) => line.slice(0, 70))
			});
			await page.mouse.move(2, 2);
			await expect(appToasts(page), 'the refusal toast never left').toHaveCount(0, { timeout: 30_000 });
		}

		expect((await mock.calls(TRASH_ROUTE)).length, 'the mock heard a trash call this file answered').toBe(0);
		expect(
			consoleFindings(shield, armed),
			'besides its own HTTP error lines the page logged a console error'
		).toEqual([]);
	});
});
