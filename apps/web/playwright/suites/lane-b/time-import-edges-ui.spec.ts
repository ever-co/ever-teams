// cspell:ignore importedges
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Locator, Route } from '@playwright/test';
import { createTranslator } from 'next-intl';

import { expect, test, type Page, type Shield } from '../../fixtures';
import { APP_ORIGIN, mockReset, signInAndVisit, type BootstrapFixture } from '../../helpers';
import { MOCK_ORIGIN } from '../../test-servers';

/**
 * Three edges of **Settings › Team › Import** (`/settings/team/import`) that
 * `playwright/suites/lane-b/time-import-settings-ui.spec.ts` declared uncovered in its own header (its "What this file
 * does not cover"): members without an account (`time-import-placeholder-offer.tsx`), a file whose dates mix two
 * orders refused whole (`timeImport.mapping.MIXED_DATES`), and an import stopped by a recheck that found the file
 * changed (`timeImport.PREVIEW_CHANGED_TITLE`). On lane-b (app `http://localhost:3032`, mock `http://127.0.0.1:3996`,
 * control `3998`, `playwright/test-servers.ts` `LANE_PORTS`).
 *
 * ## Which layer is real and which is served
 *
 * **Real (the lane's mock, `cypress/support/mock-gauzy-server.mjs`):** everything that lets the page open at all —
 * `GET /api/role-permissions/me` (`:674`, five permissions at `:50`, `ALLOW_MANUAL_TIME` added per test through the
 * fixture's `scenario.extraPermissions`), `GET /api/organization/<id>` (`:777`), the team's tasks (`/api/tasks/team`,
 * `:677`) and the sign-in fixture. Test 1 runs on the mock's **own team reads** too (`/api/organization-team` `:655`,
 * `/api/organization-team/<id>` `:656`) and that is the point of it: `makeEmployee` (`:139-148`) sends no
 * `isPlaceholder`, so `apiKnowsPlaceholders` (`core/lib/utils/member-placeholder.ts:34-36`) is false and the offer
 * never appears, whatever the file names.
 *
 * **Served by this file:** a store-backed `page.route` on the **mock origin** (the pattern of
 * `suites/lane-a/api-tokens-settings-ui.spec.ts:275-360`) for four paths the mock cannot answer:
 * - `GET /api/timesheet/time-log/conflict` and `POST /api/timesheet/time-log` — the mock has no handler for either;
 *   a conflict read would fall into the catch-all `return pagination([])` (`mock-gauzy-server.mjs:895`) and a POST
 *   would be echoed its own body without an `id` (`:894`), which fails `timeLogSchema`. Same stubs as
 *   `time-import-settings-ui.spec.ts:410-520`, including the UUID `id` in the POST answer (`b0000000-…-<n>`).
 * - `POST /api/employee-placeholder/bulk` — the route `employeePlaceholderService.createBulk` posts to
 *   (`core/services/client/api/organizations/employee-placeholder.service.ts:12,32-37`); the mock has no handler.
 * - `GET /api/organization-team` and `GET /api/organization-team/<id>` — restated from a store **only for tests 2-10**,
 *   with `isPlaceholder` on each member employee, which is what `apiKnowsPlaceholders` needs. The restated shape is
 *   the mock's own (`:199-213` makeMember, `:139-148` makeEmployee, `:217-224` members, `:226-237` project,
 *   `:239-252` team) plus that one field; `suites/lane-c/team-members-settings-ui.spec.ts:422-650` is the accepted
 *   precedent for restating these two reads from a store. Test 1 does not stub them, so the mock's answer is on screen
 *   there. `route.fetch()` is never called anywhere in this file; every answer restates the mock's CORS answer
 *   (`mock-gauzy-server.mjs:1087-1101`, `OPTIONS` → 204 at `:1097-1101`) because the page sits on `localhost:3032` and
 *   the API on `127.0.0.1:3996`. Everything else falls through with `route.fallback()`.
 *
 * ## Where the numbers came from
 *
 * Every pinned value was printed by a run first: the throwaway probes `D:\Coding\.tmp\probe-importedges\probe1.spec.ts`
 * with `D:\Coding\.tmp\probe-importedges\harness.ts` — `s3-lane-b-importedges-probe-3.log` (test 1's mock paths and the
 * served team opening the import, the `created:false` answer, the mixed-date refusal and the same file written one
 * way, the preview that changed) and `s3-lane-b-importedges-probe-5.log` (the offer and the Add to the end, a refused
 * Add at 400 then 500, the held recheck, the row lines, the figures strip and the row filter's accessible names).
 * `-probe-1.log` and `-probe-2.log` (3 failed each: a `page.evaluate` callback closing over a Node helper) and
 * `-probe-3.log` (3 failed: regexes mangled by a `sed` edit, 4 passed) are kept as the runs that found those traps.
 * This file's own `[lane-b time-import edges] MEASURE` lines re-print the same values in every run. Its first runs are
 * kept too, as the runs that measured what it now pins: `-1.log` (3 failed: the row filter counts `All6` — the file
 * has 6 rows — and a ready row's details line carries `Billable` between the member and the note), `-fix-1.log`
 * (2 failed: a `Row 2` substring search also matched a row whose note said `ghost row 2`, and the read count after
 * Add + Import is 17, not 12), `-fix-2.log` (8 failed: `filter({ has: … })` with an inner locator that starts at
 * `#time-import` looks for `#time-import` **inside** each row and matched nothing) and `-fix-3.log` (10 passed). The
 * two consecutive whole-file acceptance runs are `D:\Coding\.tmp\s3-lane-b-importedges-4.log` and
 * `D:\Coding\.tmp\s3-lane-b-importedges-5.log`.
 *
 * Dates are **calendar steps** (`setDate`), never typed dates and never `Date.now() ± 24 h`: the import's own rows are
 * read for the whole day they land in, in the browser's zone, which on this PC is Europe/Madrid (UTC+01:00 in late
 * November): a row typed `09:00` is posted as `startedAt …T08:00:00.000Z` and looked up for
 * `2026-11-25T23:00:00.000Z → 2026-11-26T23:00:00.000Z` (`time-import-rows.ts:566-581` `timeImportLookupsOf`, one
 * whole-day read per member and day). The mixed-date file uses two fixed days of the **previous** month (the 14th and
 * the 13th) because it is the *day number* that tells the order apart: 13 cannot be a month, so a `13/10/…` cell can
 * only read day first, while `2026-10-14` reads year first — two orders in one file.
 *
 * ## The code this file drives
 *
 * - `core/hooks/settings/use-member-placeholders.ts:55-59` (`isOffered = apiKnowsPlaceholders(…) &&
 *   canManagePlaceholders(myPermissions)`, so `ORG_EMPLOYEES_EDIT` from `mock-gauzy-server.mjs:50` is what lets this
 *   viewer add members), `:92-107` `addPlaceholders` → `createBulk({tenantId, organizationId, teamIds:[teamId],
 *   members})` then `await reloadTeams()` (`:72-74`, an invalidation of `queryKeys.organizationTeams.all`), which is
 *   why the two team reads come back **after** the bulk write.
 * - `time-import-settings-page.tsx:55-60` (`offersPlaceholders = canImportForOthers && placeholders.isOffered`,
 *   `canImportForOthers` from `use-time-import-access.ts:75-76`) and `time-import-result.tsx:249` (`{isPreview &&
 *   offer}` — the offer exists on the preview only).
 * - `time-import-placeholder-offer.tsx:19` `NAMES_SHOWN = 3`, `:21-26` `nameOf` (email, else first + last name),
 *   `:56-63` candidates split by `outsideTeamKeys`, `:65-67` (no candidates and nobody outside → the offer renders
 *   nothing), `:69-82` `add()` (one `onAdd` for **all** candidates of the file, `catch → setFailure(
 *   placeholderFailureOf(error,'create'))`, `finally → setIsAdding(false)`), `:95` title, `:98-104` DESCRIPTION and
 *   NAMES, `:105-109` the failure `<span role="alert">` (`placeholders.FAILED` + the reason), `:113-116` the single
 *   Add button (`disabled={isAdding}`), `:120-129` the OUTSIDE_TEAM notice (no action).
 * - `core/lib/utils/member-placeholder.ts:34-36` `apiKnowsPlaceholders`, `:149-157` `placeholderFailureOf` (→
 *   `errorReasonKeyOf` of `core/lib/utils/error-feedback.ts`, whose `:4330` is `toasts.REASONS.INVALID` for a 400 and
 *   `:4332` `toasts.REASONS.SERVER` for a 500), `:172` `UNKNOWN_MEMBER_CODES`, `:184-206` `memberOfCell` (an email gives
 *   `{firstName: local part, email}`; a name splits at its first space and the rest is the last name), `:223-243`
 *   `importMembersAddedOf` (the answer read item by item against the candidates, in order; `created:false` →
 *   `notInTeamKeys`), `:246-269` `importPlaceholderCandidatesOf` (one candidate per person, `rowCount` counting its
 *   rows, in the order of the file).
 * - `core/hooks/timesheet/use-time-import.ts:438-460` `recheckWithMembers` (the added members join the run; the
 *   recheck is dropped when the preview it belonged to moved on), `:579-626` `confirm` (recheck →
 *   `haveSameReadyRows` → `{stage:'preview', hasPreviewChanged:true}` at `:608-611`, otherwise `importing`),
 *   `:261-281` `saveRowIfStillFree` (one more read per row just before its POST), `:69` `LOOKUPS_AT_ONCE = 4`.
 * - `time-import-result.tsx:174-183` the stage heading (`Preview` / `Importing` / `Report`), `:186-208` the figures
 *   (`MetricStrip` → `role="list"` with `aria-label` `timeImport.figures.LABEL`, cells `role="listitem"`,
 *   `core/components/dashboards/kit/metric-strip.tsx:173-182`), `:234-240` the PREVIEW_CHANGED notice, `:252-275` the
 *   preview footer (`CHOOSE_ANOTHER` + `IMPORT_ACTION` with `summary.readyCount`, and `NOTHING_READY` when no row is
 *   ready), `:276-281` the recheck line `<output aria-busy="true">`, `:283-293` the report footer, `:295-304` the row
 *   filter (a `role="tablist"` named `timeImport.filter.LABEL`; `:145-156` its items carry only the statuses present).
 *   `core/components/common/notice.tsx:38-52`: a `Notice` is an `<output>` whose title is a `<p>`.
 *   `time-import-row.tsx:110-142`: `Row {row}`, the when-`<p>` (a formatted range plus a `· {duration}` span, or the
 *   raw cells when the row never resolved to an entry, `:100-108`), the details `<p>` (`For {name} · … ` joined by
 *   `PART_SEPARATOR` `:18`), one `<p>` per reason, and the status `<div data-slot="badge">`
 *   (`core/components/common/badge.tsx:36`).
 * - `core/lib/utils/time-import-columns.ts:37-105` `FIELD_HEADERS` (`'day'` is a recognised date header at `:38`) and
 *   `:149-152` `TEMPLATE_HEADERS` (the template's own headers plus `labels` — `day` is not one, so such a file is not
 *   read as the template), `:384-413` `dateOrderReadingOf` (a cell that reads as a real day in exactly one order
 *   "tells" the order; two different orders give `mixed` with the first contradicting row), `:421-436`
 *   `resolvedDateOrderOf`, `:575-588` (`needsChoice` sends the file to the Columns step; a `mixed` file that is not
 *   template-headed is refused whole at `:585-587`), `time-import-copy.ts:144-152` `mixedDatesText` →
 *   `timeImport.mapping.MIXED_DATES`, and `time-import-upload.tsx:107-117` the refused-file `Notice` (no actions).
 * - `core/lib/utils/dashboard-figures.ts:19` `formatDurationShort` (`1h 0m`), the copy keys of `locales/en.json`:
 *   `timeImport.placeholders.*` `:8405-8413`, `timeImport.mapping.MIXED_DATES` `:8296` and `mapping.EDIT` `:8299`,
 *   `timeImport.PREVIEW_CHANGED_TITLE/DESCRIPTION` `:8196-8197`, `NOTHING_READY` `:8200`, `IMPORT_ACTION` `:8201`,
 *   `RECHECKING` `:8202`, `IMPORTING_TITLE` `:8203`, `REPORT_TITLE` `:8206`, `DONE_TITLE/DONE_DESCRIPTION`
 *   `:8207-8208`, `figures.*` `:8216-8223`, `filter.*` `:8225-8227`, `status.*` `:8229-8234`, `row.*` `:8236-8239`,
 *   `problems.MEMBER_UNKNOWN` `:8255` and `problems.OVERLAPS_RECORDED` `:8265` (both under `timeImport.problems`,
 *   mapped by `time-import-copy.ts:237-240`), `mapping.problems.MEMBER_NAME_UNKNOWN` `:8324`, `toasts.REASONS.*`
 *   `:4330,:4332`.
 *
 * ## Findings (measured, with the code that explains them)
 *
 * 1. **The offer never appears against the lane's mock.** `makeEmployee` (`mock-gauzy-server.mjs:139-148`) sends no
 *    `isPlaceholder`, and `apiKnowsPlaceholders` (`member-placeholder.ts:34-36`) needs that boolean on some member
 *    employee. Test 1 measures it: a file naming a person the team does not hold leaves that row out
 *    (`No member of this team has this email.`) with no offer and no bulk write. Not a defect — the app's own rule
 *    ("An API that has members without an account sends `isPlaceholder` on every member it reads; an older one never
 *    does", `member-placeholder.ts:31-32`), and the reason tests 2-10 restate the two team reads.
 * 2. **Add is one request for the whole file, and the file is then read twice more before anything is saved.** One
 *    `POST /api/employee-placeholder/bulk` carries every candidate in the order of the file (two rows naming the same
 *    person count once); `reloadTeams()` sends both team reads again; `recheckWithMembers` (`use-time-import.ts:438-460`)
 *    re-reads the day for the viewer and each new member. Measured for `people.csv` (6 rows): 1 preview read + 5 reads
 *    of that re-check + 5 more when `confirm` re-checks the file on its own (`:579-626`) + 1 read per ready row just
 *    before its POST (`saveRowIfStillFree`, `:261-281`) = **17** conflict reads and 6 POSTs. The reads of one batch of
 *    4 (`LOOKUPS_AT_ONCE = 4`) arrive in the batch's own order, so they are compared as a set. Untagged.
 * 3. **A person who already belongs to the organization is not created again.** With `created:false` for one email,
 *    that person moves from the Add notice to the neutral OUTSIDE_TEAM notice, their row stays left out with the same
 *    sentence, and no conflict read is made for them (`importMembersAddedOf:234-237` → `notInTeamKeys`,
 *    `offer.tsx:56-63` filters them out of the candidates, and their row keeps `memberUnknown`). Untagged.
 * 4. **A refused Add is shown inside the same notice and costs no re-read.** 400 → `toasts.REASONS.INVALID`, 500 →
 *    `toasts.REASONS.SERVER`, both in the notice's `<span role="alert">`; the offer and its Add button stay, the
 *    figures do not move, and the only conflict read is still the preview's one (`offer.tsx:77-81`). Untagged —
 *    `time-import-placeholder-offer.test.tsx:104-126` states this as the intent.
 * 5. **A mixed-date file with recognised headers is refused whole, before anything is read.** `day,…` is a
 *    recognised header set that is not the template's, so `:585-587` refuses it and the sentence names both ways and
 *    both rows; no conflict read and no POST happened, and the drop area is still there to choose a corrected file.
 *    Untagged.
 * 6. **`Nothing was saved: the preview changed` puts the screen back on the preview.** The recheck's answer differed
 *    (an overlap appeared), `haveSameReadyRows` said no, and the stage went back to `preview` with
 *    `hasPreviewChanged` (`use-time-import.ts:608-611`): the notice is a `<p>` title in an `<output>`, the row is now
 *    `Left out` with the overlap sentence, the Import button now counts 2, and **no POST was sent** — measured 2
 *    conflict reads and 0 POSTs. Untagged.
 * 7. **While the recheck waits, the screen shows one busy line and no action.** `time-import-result.tsx:276-281`: the
 *    `<h2>` is `Importing`, one `<output aria-busy="true">` with `timeImport.RECHECKING`, the footer buttons are gone,
 *    and 0 POSTs — measured with a conflict read that was recorded and left unanswered until the test released it.
 *    Untagged.
 *
 * ## What this file does not cover
 *
 * The workspace import and labels (no file here has a labels column, so no label request is made); the columns step
 * beyond what test 7 needs (a mixed file is refused before it reaches it); the placeholder flows of Settings ›
 * Members (claiming an account, merging two members, the 409 answers `placeholderFailureOf` reads); a stopped import
 * (a refused POST) and the report download — both already pinned in `time-import-settings-ui.spec.ts` tests 10-13;
 * and the app's own `app/api/**` route twins (proxy mode), which the browser never calls on this lane.
 */

const MOCK_API_ORIGIN = new URL(MOCK_ORIGIN).origin;

const PAGE = '/settings/team/import';
const TEAM_LIST = '/api/organization-team';
const teamReadPath = (teamId: string) => `/api/organization-team/${teamId}`;
const PLACEHOLDER_BULK = '/api/employee-placeholder/bulk';
const CONFLICT_ROUTE = '/api/timesheet/time-log/conflict';
const TIME_LOG_ROUTE = '/api/timesheet/time-log';

const msg = createTranslator({
	locale: 'en',
	messages: JSON.parse(readFileSync(join(__dirname, '../../../locales/en.json'), 'utf8')),
	onError(error) {
		throw error;
	}
});

/** `time-import-copy.ts:89-100` `rangeOf`: the same `Intl` formatter, this process in the browser's zone. */
const rangeOf = (start: string, end: string) =>
	new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).formatRange(
		new Date(start),
		new Date(end)
	);

/** `time-import-sheet.ts:26-39 TIME_IMPORT_HEADERS`, the template's own header line. */
const CSV_HEADERS = {
	date: 'date',
	startTime: 'start time',
	endTime: 'end time',
	duration: 'duration',
	project: 'project',
	task: 'task',
	notes: 'notes',
	billable: 'billable',
	memberEmail: 'member email'
};

const TEMPLATE_HEADER = Object.values(CSV_HEADERS).join(',');

/**
 * A header line the import can place (`'day'` is a recognised date header, `time-import-columns.ts:38`) that is **not**
 * the template's (`:149-152`), so a `mixed` file with it is refused whole instead of keeping the template's order.
 */
const OTHER_TOOL_HEADER = [
	'day',
	CSV_HEADERS.startTime,
	CSV_HEADERS.endTime,
	CSV_HEADERS.notes,
	CSV_HEADERS.billable,
	CSV_HEADERS.memberEmail
].join(',');

const flat = (value: string) => value.replace(/\s+/g, ' ').trim();

const report = (label: string, value: Record<string, unknown>) =>
	console.log(`[lane-b time-import edges] MEASURE ${label} ${JSON.stringify(value)}`);

/** The mock's own CORS answer (`mock-gauzy-server.mjs:1087-1101`), restated for every answer this file writes. */
const CORS_HEADERS = {
	'access-control-allow-credentials': 'true',
	'access-control-allow-headers': 'authorization, content-type, tenant-id, organization-id, organization-team-id',
	'access-control-allow-methods': 'DELETE, GET, OPTIONS, PATCH, POST, PUT',
	'access-control-expose-headers': '*',
	'cache-control': 'no-store',
	'access-control-allow-origin': APP_ORIGIN
};

const pad = (value: number) => String(value).padStart(2, '0');
const pad12 = (value: number) => String(value).padStart(12, '0');

/** Calendar steps (`setDate`), never typed dates and never `Date.now() ± 24 h`. */
const dayBack = (offset: number) => {
	const date = new Date();
	date.setDate(date.getDate() - offset);
	return date;
};

/** A fixed day of the previous month, so the day number is what tells two date orders apart. */
const previousMonthDay = (day: number) => {
	const now = new Date();
	return new Date(now.getFullYear(), now.getMonth() - 1, day);
};

const yearFirst = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const dayFirst = (date: Date) => `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;

/** The moment a row of that day holds, in the machine's zone (Europe/Madrid here, the zone the page prints). */
const momentOf = (date: Date, clock: string) => {
	const [hours, minutes] = clock.split(':').map(Number);
	return new Date(date.getFullYear(), date.getMonth(), date.getDate(), hours, minutes, 0);
};

/** `time-import-rows.ts:566-581`: the whole-day window a row of that day is read for. */
const dayWindowOf = (date: Date) => ({
	startDate: new Date(date.getFullYear(), date.getMonth(), date.getDate()).toISOString(),
	endDate: new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).toISOString()
});

const lineOf = (cells: ReadonlyArray<string>) => cells.join(',');

/** The cell one hour after a `09:00`-style start, on the same day. */
const clockAfter = (clock: string) => {
	const [hours, minutes] = clock.split(':').map(Number);
	const next = new Date(2000, 0, 1, hours + 1, minutes);
	return `${pad(next.getHours())}:${pad(next.getMinutes())}`;
};

/**
 * One row of the template: `date,start time,end time,duration,project,task,notes,billable,member email`. No project
 * and no task, so the row is not left out for a name the team has no record of (`time-import-rows.ts:433,465`).
 */
type FileRow = { clock: string; notes: string; billable: string; member: string };

const entryRow = (date: Date, row: FileRow) =>
	lineOf([yearFirst(date), row.clock, clockAfter(row.clock), '', '', '', row.notes, row.billable, row.member]);

const OWN_ROW: FileRow = { clock: '09:00', notes: 'own time', billable: 'yes', member: '' };
const GHOST_ROW_1: FileRow = {
	clock: '11:00',
	notes: 'ghost one',
	billable: 'no',
	member: 'ghost.person@example.test'
};
const GHOST_ROW_2: FileRow = {
	clock: '13:00',
	notes: 'ghost two',
	billable: 'yes',
	member: 'ghost.person@example.test'
};
const OTHER_ROW: FileRow = { clock: '15:00', notes: 'other note', billable: 'no', member: 'other.person@example.test' };
const NAMED_ROW: FileRow = { clock: '17:00', notes: 'named note', billable: 'yes', member: 'Lena Weber' };
const THIRD_ROW: FileRow = { clock: '19:00', notes: 'third note', billable: 'no', member: 'third.person@example.test' };

/** Rows 2..7; four people the team does not hold over five rows (rows 3 and 4 name the same one). */
const peopleFile = (date: Date) =>
	[
		TEMPLATE_HEADER,
		[OWN_ROW, GHOST_ROW_1, GHOST_ROW_2, OTHER_ROW, NAMED_ROW, THIRD_ROW]
			.map((row) => entryRow(date, row))
			.join('\n')
	].join('\n');

/** Rows 2..5: the viewer's own time, then one email, another email and a name. */
const offerFile = (date: Date) =>
	[TEMPLATE_HEADER, [OWN_ROW, GHOST_ROW_1, OTHER_ROW, NAMED_ROW].map((row) => entryRow(date, row)).join('\n')].join(
		'\n'
	);

const rowsFile = (date: Date, rows: Array<Omit<FileRow, 'member'>>) =>
	[TEMPLATE_HEADER, ...rows.map((row) => entryRow(date, { ...row, member: '' }))].join('\n');

/**
 * The details line of a row that became an entry: `time-import-row.ts:81-98` `detailsOf` joins the member, the project
 * and the task (none of these rows have one), `timeImport.row.BILLABLE` when the cell said yes, and the note — with
 * `PART_SEPARATOR` ` · ` of `:18`.
 */
const entryDetailsOf = (memberName: string | null, row: FileRow) =>
	[
		memberName === null ? null : msg('timeImport.row.FOR_MEMBER', { name: memberName }),
		row.billable === 'yes' ? msg('timeImport.row.BILLABLE') : null,
		row.notes
	]
		.filter((part): part is string => part !== null)
		.join(' · ');

/**
 * The details line of a row that never became an entry: `time-import-row.ts:51-54` `typedDetailsOf` joins the member
 * cell, the project, the task (none here) and the note — the file's own words, no `Billable`.
 */
const typedDetailsOf = (row: FileRow) => [row.member, row.notes].filter(Boolean).join(' · ');

/** `manualTimeRequestOf` (`time-import-rows.ts:759-783`): one ready row as it is posted, with no project and no task. */
const expectedPostOf = (fixture: BootstrapFixture, employeeId: string, date: Date, row: FileRow) => ({
	tenantId: fixture.ids.tenantA,
	organizationId: fixture.ids.organizationA,
	organizationTeamId: fixture.ids.teamA,
	employeeId,
	description: row.notes,
	isBillable: row.billable === 'yes',
	logType: 'MANUAL',
	source: 'BROWSER',
	startedAt: momentOf(date, row.clock).toISOString(),
	stoppedAt: momentOf(date, clockAfter(row.clock)).toISOString()
});

type Refusal = { status: number; message: string };

/** `timeLogConflictSchema` (`core/types/schemas/timer/time-log.schema.ts:49-…`): an `id` plus the recorded moment. */
type ServedConflict = {
	id: string;
	employeeId: string;
	startedAt: string;
	stoppedAt: string | null;
	isRunning: boolean;
	taskId: string | null;
};

type ServedMember = {
	id: string;
	employeeId: string;
	employee: Record<string, unknown> & { isPlaceholder: boolean; placeholderEmail: string | null };
	user: Record<string, unknown> | null;
	isManager: boolean;
	isActive: boolean;
	isTrackingEnabled: boolean;
	organizationTeamId: string;
	organizationId: string;
	tenantId: string;
	roleId: string;
	role: { id: string; name: string; isSystem: boolean };
	totalWorkedTasks: [];
	totalTodayTasks: [];
};

type Script = {
	/** Refuse the next bulk writes, in this order. */
	placeholderRefusals?: Refusal[];
	/** Answer `created:false` for these candidate emails: Gauzy created nobody, the person is already in the organization. */
	alreadyInOrganization?: string[];
	/** `false`: leave the two team reads to the mock, which sends no `isPlaceholder` (`mock-gauzy-server.mjs:139-148`). */
	serveTeamReads?: boolean;
};

type ServedCall = {
	method: string;
	path: string;
	query: string;
	body: string | null;
	/** `false` while the answer is being held back. */
	answered: boolean;
	status: number | null;
};

type TimeImportEdgesHarness = {
	calls: ServedCall[];
	posts: Array<{ body: Record<string, unknown>; status: number }>;
	shapes: () => string[];
	/** The parsed query of every conflict read, in the order the browser sent them. */
	lookups: (fromCall?: number) => Array<Record<string, string>>;
	conflictReads: () => number;
	/** The bodies of every `POST /api/employee-placeholder/bulk`, in order. */
	placeholderWrites: () => Record<string, unknown>[];
	/** Recorded and still unanswered calls of that path (a held read). */
	openCalls: (path: string) => ServedCall[];
	/** Holds the answer of the next conflict read until the returned function releases it. */
	holdNextConflictRead: () => () => void;
	/** Recorded intervals returned for their employee when they overlap the requested window. */
	setConflicts: (conflicts: ServedConflict[]) => void;
	queuePlaceholderRefusals: (refusals: Refusal[]) => void;
};

/** The fixture emails, which are the mock's own (`mock-gauzy-server.mjs:105,:122,:133`). */
const FIXTURE_EMAILS = {
	manager: 'manager@example.test',
	teammate: 'teammate@example.test',
	restricted: 'restricted@example.test'
};

/**
 * This file's stand-in for the import's API and for the team the import reads, on the mock origin. Every read and
 * write is recorded, so "no bulk write happened", "one POST per ready row" and "the recheck read the file again" are
 * answerable from the harness and not from the page.
 */
async function serveTimeImportEdges(
	page: Page,
	fixture: BootstrapFixture,
	script: Script
): Promise<TimeImportEdgesHarness> {
	const tenantId = fixture.ids.tenantA;
	const organizationId = fixture.ids.organizationA;
	const teamId = fixture.ids.teamA;
	const role = { id: fixture.ids.role, name: 'ADMIN', isSystem: true };

	/** The mock's three fixture members, restated with the field the mock never sends (`isPlaceholder`). */
	const memberOf = (
		memberId: string,
		employeeId: string,
		userId: string,
		name: string,
		email: string,
		isManager: boolean
	): ServedMember => {
		const user = {
			id: userId,
			name,
			firstName: name.split(' ')[0],
			lastName: name.split(' ').slice(1).join(' '),
			email,
			timeZone: 'UTC',
			isEmailVerified: true,
			tenantId,
			roleId: role.id,
			role,
			employeeId
		};
		const employee = {
			id: employeeId,
			userId,
			user,
			fullName: name,
			email,
			isTrackingEnabled: true,
			isTrackingTime: false,
			isActive: true,
			organizationId,
			tenantId,
			/** the only field the mock leaves out and `apiKnowsPlaceholders` needs (`member-placeholder.ts:34-36`) */
			isPlaceholder: false,
			placeholderEmail: null
		};
		return {
			id: memberId,
			employeeId,
			employee,
			user,
			isManager,
			isActive: true,
			isTrackingEnabled: true,
			organizationTeamId: teamId,
			organizationId,
			tenantId,
			roleId: role.id,
			role,
			totalWorkedTasks: [],
			totalTodayTasks: []
		};
	};

	const store = {
		members: [
			memberOf(
				fixture.ids.member,
				fixture.ids.employee,
				fixture.ids.user,
				'Fixture Manager',
				FIXTURE_EMAILS.manager,
				true
			),
			memberOf(
				fixture.ids.teammateMember,
				fixture.ids.teammateEmployee,
				fixture.ids.teammateUser,
				'Fixture Teammate',
				FIXTURE_EMAILS.teammate,
				false
			),
			memberOf(
				'66666666-6666-4666-8666-333333333333',
				fixture.ids.deniedEmployee,
				fixture.ids.deniedUser,
				'Fixture Restricted',
				FIXTURE_EMAILS.restricted,
				false
			)
		],
		conflicts: [] as ServedConflict[],
		placeholderRefusals: [...(script.placeholderRefusals ?? [])],
		alreadyInOrganization: new Set(script.alreadyInOrganization ?? []),
		created: 0
	};
	const calls: ServedCall[] = [];
	const posts: Array<{ body: Record<string, unknown>; status: number }> = [];

	type Gate = { promise: Promise<void>; release: () => void };
	/** Armed by a test; the next conflict read takes the first gate and waits on it until that same test releases it. */
	const gates: Gate[] = [];
	const newGate = (): Gate => {
		let release: () => void = () => undefined;
		const promise = new Promise<void>((resolve) => {
			release = () => resolve();
		});
		return { promise, release };
	};

	const teamOf = () => ({
		id: teamId,
		name: fixture.names.teamA,
		organizationId,
		tenantId,
		public: true,
		profile_link: fixture.profileLink,
		prefix: 'FIA',
		shareProfileView: false,
		requirePlanToTrack: false,
		members: store.members,
		managers: store.members.filter((member) => member.isManager),
		projects: [
			{
				id: fixture.ids.project,
				name: 'Fixture Project',
				public: true,
				owner: null,
				code: 'FIX',
				currency: 'USD',
				organizationId,
				tenantId,
				members: [],
				teams: [],
				tags: []
			}
		],
		tasks: [],
		statuses: []
	});

	await page.route(
		(url: URL) => url.origin === MOCK_API_ORIGIN,
		async (route: Route) => {
			const request = route.request();
			const method = request.method();
			const url = new URL(request.url());
			const pathname = url.pathname;
			if (method === 'OPTIONS') {
				return route.fulfill({ status: 204, headers: CORS_HEADERS });
			}
			const answer = (status: number, body?: unknown) =>
				route.fulfill({
					status,
					headers: { ...CORS_HEADERS, 'content-type': 'application/json' },
					body: body === undefined ? '' : JSON.stringify(body)
				});
			const record = () => {
				const call: ServedCall = {
					method,
					path: pathname,
					query: url.search,
					body: request.postData(),
					answered: false,
					status: null
				};
				calls.push(call);
				return call;
			};
			const respond = (call: ServedCall, status: number, body?: unknown) => {
				call.answered = true;
				call.status = status;
				return answer(status, body);
			};

			if (script.serveTeamReads !== false && pathname === TEAM_LIST && method === 'GET') {
				const call = record();
				return respond(call, 200, { items: [teamOf()], total: 1 });
			}
			if (script.serveTeamReads !== false && pathname === teamReadPath(teamId) && method === 'GET') {
				const call = record();
				return respond(call, 200, teamOf());
			}

			if (pathname === PLACEHOLDER_BULK && method === 'POST') {
				const call = record();
				const body = JSON.parse(String(call.body)) as Record<string, unknown>;
				const refusal = store.placeholderRefusals.shift();
				if (refusal) {
					return respond(call, refusal.status, { statusCode: refusal.status, message: refusal.message });
				}
				const members = (body.members ?? []) as Array<{
					firstName?: string;
					lastName?: string;
					email?: string;
				}>;
				const items = members.map((member, index) => {
					const email = member.email ?? '';
					if (store.alreadyInOrganization.has(email)) {
						// Gauzy found the person in the organization and created nobody (`importMembersAddedOf:234-237`)
						return { employee: { id: `d0000000-0000-4000-8000-${pad12(index + 1)}` }, created: false };
					}
					store.created += 1;
					const employeeId = `e0000000-0000-4000-8000-${pad12(store.created)}`;
					const fullName = [member.firstName, member.lastName].filter(Boolean).join(' ');
					store.members = [
						...store.members,
						{
							id: `f0000000-0000-4000-8000-${pad12(store.created)}`,
							employeeId,
							employee: {
								id: employeeId,
								userId: null,
								user: null,
								fullName,
								isTrackingEnabled: false,
								isTrackingTime: false,
								isActive: true,
								organizationId,
								tenantId,
								isPlaceholder: true,
								placeholderEmail: email || null
							},
							user: null,
							isManager: false,
							isActive: true,
							isTrackingEnabled: false,
							organizationTeamId: teamId,
							organizationId,
							tenantId,
							roleId: role.id,
							role,
							totalWorkedTasks: [],
							totalTodayTasks: []
						}
					];
					return { employee: { id: employeeId }, created: true };
				});
				return respond(call, 201, { items });
			}

			if (pathname === CONFLICT_ROUTE && method === 'GET') {
				const call = record();
				const held = gates.shift();
				if (held) {
					await held.promise;
				}
				if (url.searchParams.get('organizationId') !== organizationId) return respond(call, 200, []);
				const employeeId = url.searchParams.get('employeeId');
				const start = Date.parse(url.searchParams.get('startDate') ?? '');
				const end = Date.parse(url.searchParams.get('endDate') ?? '');
				const matches = store.conflicts.filter(
					(conflict) =>
						conflict.employeeId === employeeId &&
						Date.parse(conflict.startedAt) < end &&
						(conflict.stoppedAt === null ? Infinity : Date.parse(conflict.stoppedAt)) > start
				);
				return respond(call, 200, matches);
			}

			if (pathname === TIME_LOG_ROUTE && method === 'POST') {
				const call = record();
				const body = JSON.parse(String(call.body)) as Record<string, unknown>;
				const index = posts.length + 1;
				posts.push({ body, status: 201 });
				// `timeLogSchema` wants a UUID `id` next to `employeeId`, `startedAt`, `stoppedAt` and `duration`
				return respond(call, 201, {
					id: `b0000000-0000-4000-8000-00000000000${index}`,
					createdAt: new Date().toISOString(),
					updatedAt: new Date().toISOString(),
					tenantId: body.tenantId,
					organizationId: body.organizationId,
					organizationTeamId: body.organizationTeamId,
					employeeId: body.employeeId,
					projectId: body.projectId ?? null,
					taskId: body.taskId ?? null,
					description: body.description ?? null,
					startedAt: body.startedAt,
					stoppedAt: body.stoppedAt,
					duration: 3600,
					isBillable: body.isBillable ?? false,
					isRunning: false,
					logType: body.logType,
					source: body.source
				});
			}

			return route.fallback();
		}
	);

	return {
		calls,
		posts,
		shapes: () =>
			calls.map((call) =>
				`${call.method} ${call.path}${call.query}${call.body === null ? '' : ` ${call.body}`}`.trim()
			),
		lookups: (fromCall = 0) =>
			calls
				.slice(fromCall)
				.filter((call) => call.path === CONFLICT_ROUTE)
				.map((call) => {
					const params: Record<string, string> = {};
					new URLSearchParams(call.query).forEach((value, key) => {
						params[key] = value;
					});
					return params;
				}),
		conflictReads: () => calls.filter((call) => call.path === CONFLICT_ROUTE).length,
		placeholderWrites: () =>
			calls
				.filter((call) => call.path === PLACEHOLDER_BULK)
				.map((call) => JSON.parse(String(call.body)) as Record<string, unknown>),
		openCalls: (path: string) => calls.filter((call) => call.path === path && !call.answered),
		holdNextConflictRead: () => {
			const held = newGate();
			gates.push(held);
			return () => held.release();
		},
		setConflicts: (conflicts: ServedConflict[]) => {
			store.conflicts = conflicts;
		},
		queuePlaceholderRefusals: (refusals: Refusal[]) => {
			store.placeholderRefusals = [...refusals];
		}
	};
}

/** Every call the browser sent to the mock, whoever answered it. */
function recordMockRequests(page: Page) {
	const calls: string[] = [];
	page.on('request', (request) => {
		const url = new URL(request.url());
		if (url.origin === MOCK_API_ORIGIN) {
			calls.push(`${request.method()} ${url.pathname}`);
		}
	});
	return { paths: () => Array.from(new Set(calls)) };
}

/** React's dev-mode store warning, not this page's (`security-two-factor-ui.spec.ts:226-233`). */
const SHELL_STORE_NOISE = 'The result of getSnapshot should be cached to avoid an infinite loop';
/**
 * The client's own HTTP error line for a refusal this file armed: the service path **without** the client's `/api`
 * base (`logger-adapter.service.ts:189-199` reads `error.config.url`, and
 * `employee-placeholder.service.ts:32-37` passes `/employee-placeholder/bulk`).
 */
const armedHttpError = (verb: string, url: string, status: number) =>
	`[ERROR] [HttpClient] HTTP Error: ${verb} ${url.replace(/^\/api/, '')} ${status}`;

const consoleFindings = (shield: Shield, expected: string[] = []) =>
	shield
		.consoleErrors()
		.filter((line) => !line.includes(SHELL_STORE_NOISE))
		.filter((line) => !expected.some((text) => line.includes(text)));

const pickFile = async (page: Page, name: string, text: string) =>
	page.locator('input[type=file]').setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(text) });

/** A snapshot of the whole section, for a MEASURE line only. */
const sectionText = async (page: Page) => {
	const section = page.locator('#time-import');
	if ((await section.count()) === 0) {
		return '<no #time-import>';
	}
	return flat(await section.innerText());
};

/**
 * One row of the file's list, matched by the `Row {row}` span that is a direct child of its `li`
 * (`time-import-row.tsx:111-114`). A substring filter is not enough: these files' notes cells say things like
 * `ghost two`, and a case-insensitive `Row 2` search then matches another row too
 * (`s3-lane-b-importedges-fix-1.log`, test 2). `filter({ has: … })` is not enough either: an inner locator that itself
 * starts at `#time-import` is looked for **inside** the row, which matches nothing
 * (`s3-lane-b-importedges-fix-2.log`) — so this is one CSS selector with `:has()` and `:text-is()`.
 */
const rowItemOf = (section: Locator, row: number) =>
	section.locator(`ul > li:has(> span:text-is("${msg('timeImport.row.NUMBER', { row })}"))`);

const allowedOnly = { scenario: { extraPermissions: ['ALLOW_MANUAL_TIME'] } };

test.describe('time import edges ui', () => {
	test.afterEach(async () => {
		await mockReset();
	});

	test('the offer needs an API that has members without an account', async ({ page, fixture, shield }) => {
		const requests = recordMockRequests(page);
		// `serveTeamReads: false`: the mock answers both team reads, and `makeEmployee` sends no `isPlaceholder`
		const served = await serveTimeImportEdges(page, fixture, { serveTeamReads: false });
		await signInAndVisit(page, fixture, PAGE, allowedOnly);
		const section = page.locator('#time-import');
		await expect(section).toBeVisible();

		const day = dayBack(2);
		const dayWindow = dayWindowOf(day);
		await pickFile(page, 'nobody.csv', offerFile(day));
		await expect(
			section.getByRole('heading', { level: 2, name: msg('timeImport.PREVIEW_TITLE'), exact: true })
		).toBeVisible({ timeout: 45_000 });

		// the row that names a person the team does not hold is left out, and that is all that happens to it
		const ghostRow = rowItemOf(section, 3);
		await expect(ghostRow.getByText(msg('timeImport.problems.MEMBER_UNKNOWN'), { exact: true })).toBeVisible();
		await expect(ghostRow.locator('[data-slot="badge"]')).toHaveText(msg('timeImport.status.LEFT_OUT'));
		await expect(ghostRow.getByText(typedDetailsOf(GHOST_ROW_1), { exact: true })).toBeVisible();
		await expect(
			section.getByText(msg('timeImport.mapping.problems.MEMBER_NAME_UNKNOWN'), { exact: true })
		).toHaveCount(1);

		// no offer of any kind: neither the Add notice nor the notice for a person already in the organization
		await expect(
			section.locator('output').filter({ hasText: msg('timeImport.placeholders.DESCRIPTION') })
		).toHaveCount(0);
		await expect(
			section
				.locator('output')
				.filter({ hasText: msg('timeImport.placeholders.OUTSIDE_TEAM_TITLE', { count: 1 }) })
		).toHaveCount(0);
		await expect(
			section.getByRole('button', { name: msg('timeImport.placeholders.ADD', { count: 3 }), exact: true })
		).toHaveCount(0);

		report('mockBaseline', {
			paths: requests.paths(),
			section: await sectionText(page),
			conflictReads: served.conflictReads()
		});
		// the page opened on the mock's own answers, and the file was checked on the mock's team
		expect(requests.paths()).toContain('GET /api/organization-team');
		expect(requests.paths()).toContain(`GET /api/organization-team/${fixture.ids.teamA}`);
		expect(served.placeholderWrites()).toEqual([]);
		expect(served.posts).toEqual([]);
		expect(served.lookups()).toEqual([
			{
				organizationId: fixture.ids.organizationA,
				employeeId: fixture.ids.employee,
				startDate: dayWindow.startDate,
				endDate: dayWindow.endDate,
				'relations[0]': 'task',
				'relations[1]': 'project'
			}
		]);
		expect(consoleFindings(shield)).toEqual([]);
		expect(shield.pageErrors()).toEqual([]);
	});

	test('what the offer says, and what each of its two choices does', async ({ page, fixture, shield }) => {
		const served = await serveTimeImportEdges(page, fixture, {});
		await signInAndVisit(page, fixture, PAGE, allowedOnly);
		const section = page.locator('#time-import');
		await expect(section).toBeVisible();

		const day = dayBack(2);
		await pickFile(page, 'people.csv', peopleFile(day));
		await expect(
			section.getByRole('heading', { level: 2, name: msg('timeImport.PREVIEW_TITLE'), exact: true })
		).toBeVisible({ timeout: 45_000 });

		const offer = section.locator('output').filter({ hasText: msg('timeImport.placeholders.DESCRIPTION') });
		await expect(offer).toHaveCount(1);
		// `offer.tsx:95` — four people, over five rows; `:84` counts the rows the candidates hold
		await expect(
			offer.getByText(msg('timeImport.placeholders.TITLE', { count: 4, rows: 5 }), { exact: true })
		).toBeVisible();
		await expect(offer.getByText(msg('timeImport.placeholders.DESCRIPTION'), { exact: true })).toBeVisible();
		// `offer.tsx:19` NAMES_SHOWN = 3 and `:85-86`: the three names, then how many more there are
		const shownNames = [GHOST_ROW_1.member, OTHER_ROW.member, NAMED_ROW.member].join(', ');
		await expect(
			offer.getByText(msg('timeImport.placeholders.NAMES', { names: shownNames, more: 1 }), { exact: true })
		).toBeVisible();
		await expect(
			section.getByRole('button', { name: msg('timeImport.placeholders.ADD', { count: 4 }), exact: true })
		).toHaveCount(1);
		// nothing has been written yet: the offer is a question, not an action already taken
		report('offerBeforeAdd', {
			section: await sectionText(page),
			bulkWrites: served.placeholderWrites(),
			conflictReads: served.conflictReads(),
			posts: served.posts.length
		});
		expect(served.placeholderWrites()).toEqual([]);
		expect(served.posts).toEqual([]);

		// the figures and the row filter, as the page prints them
		const figures = section.getByRole('list', { name: msg('timeImport.figures.LABEL'), exact: true });
		await expect(figures.getByRole('listitem')).toHaveText([
			`${msg('timeImport.figures.READY')}${1}`,
			`${msg('timeImport.figures.LEFT_OUT')}${5}`,
			`${msg('timeImport.figures.TIME_TO_ADD')}1h 0m`
		]);
		const tabs = section.getByRole('tablist', { name: msg('timeImport.filter.LABEL'), exact: true });
		await expect(tabs.getByRole('tab')).toHaveText([
			`${msg('timeImport.filter.ALL')}${6}`,
			`${msg('timeImport.figures.READY')}${1}`,
			`${msg('timeImport.figures.LEFT_OUT')}${5}`
		]);

		// the own row is ready and shows its range and duration (`time-import-row.tsx:104-126`)
		const ownRow = rowItemOf(section, 2);
		const ownStart = momentOf(day, OWN_ROW.clock).toISOString();
		const ownEnd = momentOf(day, clockAfter(OWN_ROW.clock)).toISOString();
		await expect(ownRow.getByText(`${rangeOf(ownStart, ownEnd)} · 1h 0m`, { exact: true })).toBeVisible();
		await expect(ownRow.getByText(entryDetailsOf(null, OWN_ROW), { exact: true })).toBeVisible();
		await expect(ownRow.locator('[data-slot="badge"]')).toHaveText(msg('timeImport.status.READY'));

		// a left-out row shows the cells as the file wrote them, its member cell and its reason (`:100-102`)
		const ghostRow = rowItemOf(section, 3);
		await expect(
			ghostRow.getByText(`${yearFirst(day)} · ${GHOST_ROW_1.clock} · ${clockAfter(GHOST_ROW_1.clock)}`, {
				exact: true
			})
		).toBeVisible();
		await expect(ghostRow.getByText(typedDetailsOf(GHOST_ROW_1), { exact: true })).toBeVisible();
		await expect(ghostRow.getByText(msg('timeImport.problems.MEMBER_UNKNOWN'), { exact: true })).toBeVisible();
		await expect(ghostRow.locator('[data-slot="badge"]')).toHaveText(msg('timeImport.status.LEFT_OUT'));
		// the name column reads as a name, not an email (`memberByNameOf` → `memberNameUnknown`)
		const namedRow = rowItemOf(section, 6);
		await expect(
			namedRow.getByText(msg('timeImport.mapping.problems.MEMBER_NAME_UNKNOWN'), { exact: true })
		).toBeVisible();

		expect(consoleFindings(shield)).toEqual([]);
	});

	test('reviewing left out rows before importing', async ({ page, fixture }) => {
		const served = await serveTimeImportEdges(page, fixture, {});
		await signInAndVisit(page, fixture, PAGE, allowedOnly);
		const section = page.locator('#time-import');
		const day = dayBack(2);
		await pickFile(page, 'people.csv', offerFile(day));
		const tabs = section.getByRole('tablist', { name: msg('timeImport.filter.LABEL'), exact: true });
		await tabs.getByRole('tab', { name: /^Left out\s*3$/i }).click();
		await expect(rowItemOf(section, 2)).toBeHidden();
		const excluded = [
			[3, GHOST_ROW_1, msg('timeImport.problems.MEMBER_UNKNOWN')],
			[4, OTHER_ROW, msg('timeImport.problems.MEMBER_UNKNOWN')],
			[5, NAMED_ROW, msg('timeImport.mapping.problems.MEMBER_NAME_UNKNOWN')]
		] as const;
		for (const [row, cells, reason] of excluded) {
			const item = rowItemOf(section, row);
			await expect(item.getByText(typedDetailsOf(cells), { exact: true })).toBeVisible();
			await expect(item.getByText(reason, { exact: true })).toBeVisible();
		}
		const import1 = section.getByRole('button', {
			name: msg('timeImport.IMPORT_ACTION', { count: 1 }),
			exact: true
		});
		await expect(import1).toBeVisible({ timeout: 45_000 });
		await import1.click();
		await expect(
			section.getByRole('heading', { level: 2, name: msg('timeImport.REPORT_TITLE'), exact: true })
		).toBeVisible({ timeout: 60_000 });
		expect(served.placeholderWrites()).toEqual([]);
		expect(served.posts.map((post) => post.body)).toEqual([
			expectedPostOf(fixture, fixture.ids.employee, day, OWN_ROW)
		]);
		await tabs.getByRole('tab', { name: /^All\s*4$/i }).click();
		for (const [row, cells, reason] of excluded) {
			const item = rowItemOf(section, row);
			await expect(item.getByText(typedDetailsOf(cells), { exact: true })).toBeVisible();
			await expect(item.getByText(reason, { exact: true })).toBeVisible();
			await expect(item.locator('[data-slot="badge"]')).toHaveText(msg('timeImport.status.LEFT_OUT'));
		}
		await expect(rowItemOf(section, 2).locator('[data-slot="badge"]')).toHaveText(msg('timeImport.status.SAVED'));
	});

	test('declining the offer imports only the rows the team can hold', async ({ page, fixture, shield }) => {
		const served = await serveTimeImportEdges(page, fixture, {});
		await signInAndVisit(page, fixture, PAGE, allowedOnly);
		const section = page.locator('#time-import');
		await expect(section).toBeVisible();

		const day = dayBack(2);
		await pickFile(page, 'people.csv', offerFile(day));
		await expect(
			section.getByRole('button', { name: msg('timeImport.IMPORT_ACTION', { count: 1 }), exact: true })
		).toBeVisible({ timeout: 45_000 });

		await section.getByRole('button', { name: msg('timeImport.IMPORT_ACTION', { count: 1 }), exact: true }).click();
		await expect(
			section.getByRole('heading', { level: 2, name: msg('timeImport.REPORT_TITLE'), exact: true })
		).toBeVisible({ timeout: 60_000 });

		report('declined', {
			section: await sectionText(page),
			bulkWrites: served.placeholderWrites(),
			lookups: served.lookups(),
			posts: served.posts.map((post) => ({
				employeeId: post.body.employeeId,
				description: post.body.description
			}))
		});
		// nobody was added, and only the viewer's own row was sent
		expect(served.placeholderWrites()).toEqual([]);
		expect(served.posts.map((post) => post.body.employeeId)).toEqual([fixture.ids.employee]);

		await expect(section.getByText(msg('timeImport.DONE_TITLE', { count: 1 }), { exact: true })).toBeVisible();
		await expect(
			section.getByText(msg('timeImport.DONE_DESCRIPTION', { duration: '1h 0m' }), { exact: true })
		).toBeVisible();
		const figures = section.getByRole('list', { name: msg('timeImport.figures.LABEL'), exact: true });
		await expect(figures.getByRole('listitem')).toHaveText([
			`${msg('timeImport.figures.SAVED')}${1}`,
			`${msg('timeImport.figures.LEFT_OUT')}${3}`,
			`${msg('timeImport.figures.FAILED')}${0}`,
			`${msg('timeImport.figures.NOT_SENT')}${0}`,
			`${msg('timeImport.figures.TIME_ADDED')}1h 0m`
		]);

		// the saved row, and the three rows that stayed out with the reason they were left out
		const ownRow = rowItemOf(section, 2);
		await expect(ownRow.locator('[data-slot="badge"]')).toHaveText(msg('timeImport.status.SAVED'));
		for (const [row, cells] of [
			[3, GHOST_ROW_1],
			[4, OTHER_ROW],
			[5, NAMED_ROW]
		] as const) {
			const item = rowItemOf(section, row);
			await expect(item.getByText(typedDetailsOf(cells), { exact: true })).toBeVisible();
			await expect(item.locator('[data-slot="badge"]')).toHaveText(msg('timeImport.status.LEFT_OUT'));
		}
		await expect(section.getByText(msg('timeImport.problems.MEMBER_UNKNOWN'), { exact: true })).toHaveCount(2);
		await expect(
			section.getByText(msg('timeImport.mapping.problems.MEMBER_NAME_UNKNOWN'), { exact: true })
		).toHaveCount(1);

		// one read for the preview, one for the recheck, one before the row was saved
		expect(served.lookups().length).toBe(3);
		expect(consoleFindings(shield)).toEqual([]);
	});

	test('adding them is one bulk request, and the file is read again with them', async ({ page, fixture, shield }) => {
		const served = await serveTimeImportEdges(page, fixture, {});
		await signInAndVisit(page, fixture, PAGE, allowedOnly);
		const section = page.locator('#time-import');
		await expect(section).toBeVisible();

		const day = dayBack(2);
		const dayWindow = dayWindowOf(day);
		await pickFile(page, 'people.csv', peopleFile(day));
		const add = section.getByRole('button', {
			name: msg('timeImport.placeholders.ADD', { count: 4 }),
			exact: true
		});
		await expect(add).toBeVisible({ timeout: 45_000 });
		await add.click();

		// `offer.tsx:74` asks for every candidate of the file in one call, in the order of the file; an email gives no
		// name, so the part before the `@` stands for it (`memberOfCell`, `member-placeholder.ts:186-193`)
		const expectedBody = {
			tenantId: fixture.ids.tenantA,
			organizationId: fixture.ids.organizationA,
			teamIds: [fixture.ids.teamA],
			members: [
				{ firstName: 'ghost.person', email: GHOST_ROW_1.member },
				{ firstName: 'other.person', email: OTHER_ROW.member },
				{ firstName: 'Lena', lastName: 'Weber' },
				{ firstName: 'third.person', email: THIRD_ROW.member }
			]
		};
		await expect.poll(() => served.placeholderWrites().length, { timeout: 30_000 }).toBe(1);
		report('bulkBody', { writes: served.placeholderWrites(), shapes: served.shapes() });
		expect(served.placeholderWrites()).toEqual([expectedBody]);

		// `use-member-placeholders.ts:103` reloads the teams, so both team reads come back after the write
		await expect
			.poll(() => served.calls.filter((call) => call.path.startsWith(TEAM_LIST)).length, { timeout: 30_000 })
			.toBe(4);
		report('afterAdd', {
			section: await sectionText(page),
			lookups: served.lookups(),
			shapes: served.shapes().slice(-7)
		});

		// the same file, now with its people: 6 ready rows, 4 new employees among the day's reads
		await expect(
			section.getByRole('button', { name: msg('timeImport.IMPORT_ACTION', { count: 6 }), exact: true })
		).toBeVisible({ timeout: 45_000 });
		const figures = section.getByRole('list', { name: msg('timeImport.figures.LABEL'), exact: true });
		await expect(figures.getByRole('listitem')).toHaveText([
			`${msg('timeImport.figures.READY')}${6}`,
			`${msg('timeImport.figures.LEFT_OUT')}${0}`,
			`${msg('timeImport.figures.TIME_TO_ADD')}6h 0m`
		]);
		// each of the four people is now a member the row can name (`row.FOR_MEMBER`, `time-import-row.ts:83-85`)
		for (const [row, name, cells] of [
			[3, 'ghost.person', GHOST_ROW_1],
			[5, 'other.person', OTHER_ROW],
			[6, 'Lena Weber', NAMED_ROW],
			[7, 'third.person', THIRD_ROW]
		] as const) {
			const item = rowItemOf(section, row);
			await expect(item.getByText(entryDetailsOf(name, cells), { exact: true })).toBeVisible();
			await expect(item.locator('[data-slot="badge"]')).toHaveText(msg('timeImport.status.READY'));
		}
		// the re-check read the day for the viewer and for each of the four members Gauzy created (`LOOKUPS_AT_ONCE = 4`,
		// so the order inside the batch is the batch's own: compared as a set)
		const addCall = served.calls.findIndex((call) => call.path === PLACEHOLDER_BULK && call.method === 'POST');
		const addLookups = served.lookups(addCall + 1);
		expect(addLookups).toHaveLength(5);
		expect(new Set(addLookups.map((lookup) => lookup.employeeId))).toEqual(
			new Set([
				fixture.ids.employee,
				'e0000000-0000-4000-8000-000000000001',
				'e0000000-0000-4000-8000-000000000002',
				'e0000000-0000-4000-8000-000000000003',
				'e0000000-0000-4000-8000-000000000004'
			])
		);
		for (const lookup of addLookups) {
			expect(lookup).toMatchObject({ ...dayWindow, organizationId: fixture.ids.organizationA });
		}

		// and the import of the whole file completes
		await section.getByRole('button', { name: msg('timeImport.IMPORT_ACTION', { count: 6 }), exact: true }).click();
		await expect(
			section.getByRole('heading', { level: 2, name: msg('timeImport.REPORT_TITLE'), exact: true })
		).toBeVisible({ timeout: 60_000 });
		await expect(section.getByText(msg('timeImport.DONE_TITLE', { count: 6 }), { exact: true })).toBeVisible();

		report('addedPosts', { posts: served.posts.map((post) => post.body), lookups: served.lookups().length });
		expect(served.posts.map((post) => post.body)).toEqual([
			expectedPostOf(fixture, fixture.ids.employee, day, OWN_ROW),
			expectedPostOf(fixture, 'e0000000-0000-4000-8000-000000000001', day, GHOST_ROW_1),
			expectedPostOf(fixture, 'e0000000-0000-4000-8000-000000000001', day, GHOST_ROW_2),
			expectedPostOf(fixture, 'e0000000-0000-4000-8000-000000000002', day, OTHER_ROW),
			expectedPostOf(fixture, 'e0000000-0000-4000-8000-000000000003', day, NAMED_ROW),
			expectedPostOf(fixture, 'e0000000-0000-4000-8000-000000000004', day, THIRD_ROW)
		]);
		// 1 preview read, 5 reads of the re-check `Add` starts (`recheckWithMembers`, `use-time-import.ts:438-460`), then
		// 5 more when `confirm` re-checks on its own (`:579-626`), then 1 read per ready row before its POST
		// (`saveRowIfStillFree`, `:261-281`): 1 + 5 + 5 + 6 (`s3-lane-b-importedges-fix-1.log`, test 4)
		expect(served.lookups().length).toBe(17);
		expect(consoleFindings(shield)).toEqual([]);
	});

	test('a refused write says why, in the offer, and costs no re-read', async ({ page, fixture, shield }) => {
		const served = await serveTimeImportEdges(page, fixture, {
			placeholderRefusals: [
				{ status: 400, message: 'this file refused the create' },
				{ status: 500, message: 'this file broke the create' }
			]
		});
		await signInAndVisit(page, fixture, PAGE, allowedOnly);
		const section = page.locator('#time-import');
		await expect(section).toBeVisible();

		const day = dayBack(2);
		await pickFile(page, 'people.csv', offerFile(day));
		const offer = section.locator('output').filter({ hasText: msg('timeImport.placeholders.DESCRIPTION') });
		const alert = offer.locator('[role="alert"]');
		const add = section.getByRole('button', {
			name: msg('timeImport.placeholders.ADD', { count: 3 }),
			exact: true
		});
		await expect(add).toBeVisible({ timeout: 45_000 });

		const teamReads = () =>
			served.calls.filter(
				(call) =>
					call.method === 'GET' && (call.path === TEAM_LIST || call.path === teamReadPath(fixture.ids.teamA))
			).length;
		const readsBeforeRefusal = teamReads();
		await add.click();
		await expect(alert).toBeVisible({ timeout: 30_000 });
		// `offer.tsx:105-109` and `placeholderFailureOf:156` → `errorReasonKeyOf` → `toasts.REASONS.INVALID`
		await expect(
			alert.getByText(`${msg('timeImport.placeholders.FAILED')} ${msg('toasts.REASONS.INVALID')}`, {
				exact: true
			})
		).toHaveCount(1);
		report('refused400', {
			alert: flat(await alert.innerText()),
			section: await sectionText(page),
			bulkWrites: served.placeholderWrites().length,
			conflictReads: served.conflictReads()
		});
		expect(teamReads()).toBe(readsBeforeRefusal);

		await add.click();
		await expect(alert).toBeVisible({ timeout: 30_000 });
		await expect(
			alert.getByText(`${msg('timeImport.placeholders.FAILED')} ${msg('toasts.REASONS.SERVER')}`, { exact: true })
		).toHaveCount(1);
		report('refused500', {
			alert: flat(await alert.innerText()),
			section: await sectionText(page),
			bulkWrites: served.placeholderWrites().length,
			conflictReads: served.conflictReads(),
			posts: served.posts.length
		});

		// the offer is still there, its button is clickable again, and the figures never moved
		await expect(offer).toHaveCount(1);
		await expect(add).toBeEnabled();
		const figures = section.getByRole('list', { name: msg('timeImport.figures.LABEL'), exact: true });
		await expect(figures.getByRole('listitem')).toHaveText([
			`${msg('timeImport.figures.READY')}${1}`,
			`${msg('timeImport.figures.LEFT_OUT')}${3}`,
			`${msg('timeImport.figures.TIME_TO_ADD')}1h 0m`
		]);
		await expect(
			section.getByRole('button', { name: msg('timeImport.IMPORT_ACTION', { count: 1 }), exact: true })
		).toHaveCount(1);
		// two bulk writes and nothing else: no team reload and no re-check followed a refusal
		expect(served.placeholderWrites().length).toBe(2);
		expect(teamReads()).toBe(readsBeforeRefusal);
		expect(served.conflictReads()).toBe(1);
		expect(served.posts).toEqual([]);

		const expected = [armedHttpError('POST', PLACEHOLDER_BULK, 400), armedHttpError('POST', PLACEHOLDER_BULK, 500)];
		report('refusedConsole', { findings: consoleFindings(shield, expected), expected });
		expect(consoleFindings(shield, expected)).toEqual([]);
	});

	test('retrying Add member imports the same file for the viewer and the newly added member', async ({
		page,
		fixture,
		shield
	}) => {
		const served = await serveTimeImportEdges(page, fixture, {
			placeholderRefusals: [{ status: 400, message: 'one missing member' }]
		});
		await signInAndVisit(page, fixture, PAGE, allowedOnly);
		const section = page.locator('#time-import');
		const day = dayBack(2);
		await pickFile(
			page,
			'retry.csv',
			[TEMPLATE_HEADER, entryRow(day, OWN_ROW), entryRow(day, GHOST_ROW_1)].join('\n')
		);

		const offer = section.locator('output').filter({ hasText: msg('timeImport.placeholders.DESCRIPTION') });
		const add = offer.getByRole('button', { name: msg('timeImport.placeholders.ADD', { count: 1 }), exact: true });
		const expectedMemberWrite = {
			tenantId: fixture.ids.tenantA,
			organizationId: fixture.ids.organizationA,
			teamIds: [fixture.ids.teamA],
			members: [{ firstName: 'ghost.person', email: GHOST_ROW_1.member }]
		};
		await expect(add).toBeVisible({ timeout: 45_000 });
		await add.click();
		await expect(offer.getByRole('alert')).toHaveText(
			`${msg('timeImport.placeholders.FAILED')} ${msg('toasts.REASONS.INVALID')}`,
			{ timeout: 30_000 }
		);
		expect(served.placeholderWrites()).toEqual([expectedMemberWrite]);
		expect(served.posts).toEqual([]);

		await add.click();
		const importBoth = section.getByRole('button', {
			name: msg('timeImport.IMPORT_ACTION', { count: 2 }),
			exact: true
		});
		await expect(importBoth).toBeEnabled({ timeout: 45_000 });
		await expect(offer).toHaveCount(0);
		await expect(
			rowItemOf(section, 3).getByText(entryDetailsOf('ghost.person', GHOST_ROW_1), { exact: true })
		).toBeVisible();
		expect(served.posts).toEqual([]);

		await importBoth.click();
		await expect(section.getByText(msg('timeImport.DONE_TITLE', { count: 2 }), { exact: true })).toBeVisible({
			timeout: 60_000
		});
		expect(served.placeholderWrites()).toEqual([expectedMemberWrite, expectedMemberWrite]);
		expect(served.posts.map((post) => post.body)).toEqual([
			expectedPostOf(fixture, fixture.ids.employee, day, OWN_ROW),
			expectedPostOf(fixture, 'e0000000-0000-4000-8000-000000000001', day, GHOST_ROW_1)
		]);
		expect(consoleFindings(shield, [armedHttpError('POST', PLACEHOLDER_BULK, 400)])).toEqual([]);
	});

	test('one answer that a person is already in the organization leaves that row out', async ({
		page,
		fixture,
		shield
	}) => {
		const served = await serveTimeImportEdges(page, fixture, {
			alreadyInOrganization: [OTHER_ROW.member]
		});
		await signInAndVisit(page, fixture, PAGE, allowedOnly);
		const section = page.locator('#time-import');
		await expect(section).toBeVisible();

		const day = dayBack(2);
		await pickFile(page, 'people.csv', offerFile(day));
		await section
			.getByRole('button', { name: msg('timeImport.placeholders.ADD', { count: 3 }), exact: true })
			.click();

		// `importMembersAddedOf:234-237` keeps that email out of the added members, and `offer.tsx:61,120-129` says so
		const outsideTeam = section.locator('output').filter({
			hasText: msg('timeImport.placeholders.OUTSIDE_TEAM_TITLE', { count: 1 })
		});
		await expect(outsideTeam).toHaveCount(1);
		await expect(
			outsideTeam.getByText(
				msg('timeImport.placeholders.OUTSIDE_TEAM_DESCRIPTION', { names: OTHER_ROW.member }),
				{ exact: true }
			)
		).toBeVisible();
		// the Add notice is gone: the two people it offered were created, and their rows are ready now
		await expect(
			section.locator('output').filter({ hasText: msg('timeImport.placeholders.DESCRIPTION') })
		).toHaveCount(0);

		await expect(
			section.getByRole('button', { name: msg('timeImport.IMPORT_ACTION', { count: 3 }), exact: true })
		).toBeVisible({ timeout: 45_000 });
		const figures = section.getByRole('list', { name: msg('timeImport.figures.LABEL'), exact: true });
		await expect(figures.getByRole('listitem')).toHaveText([
			`${msg('timeImport.figures.READY')}${3}`,
			`${msg('timeImport.figures.LEFT_OUT')}${1}`,
			`${msg('timeImport.figures.TIME_TO_ADD')}3h 0m`
		]);
		const stillOut = rowItemOf(section, 4);
		await expect(stillOut.getByText(msg('timeImport.problems.MEMBER_UNKNOWN'), { exact: true })).toBeVisible();
		await expect(stillOut.locator('[data-slot="badge"]')).toHaveText(msg('timeImport.status.LEFT_OUT'));
		const readyRow = rowItemOf(section, 5);
		await expect(readyRow.getByText(entryDetailsOf('Lena Weber', NAMED_ROW), { exact: true })).toBeVisible();

		report('outsideTeam', {
			section: await sectionText(page),
			bulkBody: served.placeholderWrites(),
			lookups: served.lookups()
		});
		expect(served.placeholderWrites().length).toBe(1);
		// the preview's read plus a re-check read for the viewer and the two members Gauzy created — none for the row
		// that stayed left out
		expect(served.lookups().length).toBe(4);
		const addCall = served.calls.findIndex((call) => call.path === PLACEHOLDER_BULK && call.method === 'POST');
		const addLookups = served.lookups(addCall + 1);
		expect(addLookups).toHaveLength(3);
		const dayWindow = dayWindowOf(day);
		for (const lookup of addLookups) {
			expect(lookup).toMatchObject({ ...dayWindow, organizationId: fixture.ids.organizationA });
		}
		expect(new Set(addLookups.map((lookup) => lookup.employeeId))).toEqual(
			new Set([
				fixture.ids.employee,
				'e0000000-0000-4000-8000-000000000001',
				'e0000000-0000-4000-8000-000000000002'
			])
		);
		expect(consoleFindings(shield)).toEqual([]);
	});

	test('a file whose dates mix two orders is refused whole, and one way is read', async ({
		page,
		fixture,
		shield
	}) => {
		const served = await serveTimeImportEdges(page, fixture, {});
		await signInAndVisit(page, fixture, PAGE, allowedOnly);
		const section = page.locator('#time-import');
		await expect(section).toBeVisible();

		const first = previousMonthDay(14);
		const second = previousMonthDay(13);
		const mixed = [
			OTHER_TOOL_HEADER,
			lineOf([yearFirst(first), '09:00', '10:00', 'mixed row 1', 'yes', '']),
			lineOf([dayFirst(second), '11:00', '12:00', 'mixed row 2', 'no', ''])
		].join('\n');
		await pickFile(page, 'mixed.csv', mixed);

		const refusal = msg('timeImport.FILE_PROBLEM_TITLE', { fileName: 'mixed.csv' });
		await expect(section.getByText(refusal, { exact: true })).toBeVisible({ timeout: 45_000 });
		// `time-import-columns.ts:585-587` refused the whole file; the sentence names both ways and both rows
		await expect(
			section.getByText(
				msg('timeImport.mapping.MIXED_DATES', {
					firstRow: 2,
					firstValue: yearFirst(first),
					row: 3,
					value: dayFirst(second)
				}),
				{ exact: true }
			)
		).toBeVisible();
		// the way forward is the file itself: the notice offers no action, the drop area is still there
		await expect(section.locator('output').filter({ hasText: 'mixed.csv' })).toHaveCount(1);
		await expect(section.getByRole('button', { name: msg('timeImport.RETRY'), exact: true })).toHaveCount(0);
		await expect(section.getByRole('button', { name: msg('timeImport.DROP_TITLE'), exact: true })).toBeVisible();
		await expect(section.locator('input[type=file]')).toBeVisible();
		report('mixedRefusal', { section: await sectionText(page), shapes: served.shapes() });
		// nothing was read or sent for a refused file: the refusal happened while reading the file
		expect(served.lookups()).toEqual([]);
		expect(served.posts).toEqual([]);

		// the same two rows, both written the way the file's own day numbers allow
		const fixed = [
			OTHER_TOOL_HEADER,
			lineOf([dayFirst(first), '09:00', '10:00', 'fixed row 1', 'yes', '']),
			lineOf([dayFirst(second), '11:00', '12:00', 'fixed row 2', 'no', ''])
		].join('\n');
		await pickFile(page, 'fixed.csv', fixed);
		await expect(
			section.getByRole('heading', { level: 2, name: msg('timeImport.PREVIEW_TITLE'), exact: true })
		).toBeVisible({ timeout: 45_000 });
		report('fixedPreview', { section: await sectionText(page), lookups: served.lookups() });
		await expect(
			section.getByText(msg('timeImport.PREVIEW_DESCRIPTION', { fileName: 'fixed.csv', count: 2 }), {
				exact: true
			})
		).toBeVisible();
		// a header line that is not the template's: the preview offers to change the columns (`:8299`)
		await expect(section.getByRole('button', { name: msg('timeImport.mapping.EDIT'), exact: true })).toHaveCount(1);
		const figures = section.getByRole('list', { name: msg('timeImport.figures.LABEL'), exact: true });
		await expect(figures.getByRole('listitem')).toHaveText([
			`${msg('timeImport.figures.READY')}${2}`,
			`${msg('timeImport.figures.LEFT_OUT')}${0}`,
			`${msg('timeImport.figures.TIME_TO_ADD')}2h 0m`
		]);
		for (const [row, date, clock] of [
			[2, first, '09:00'],
			[3, second, '11:00']
		] as const) {
			const item = rowItemOf(section, row);
			const start = momentOf(date, clock).toISOString();
			const end = momentOf(date, clockAfter(clock)).toISOString();
			await expect(item.getByText(`${rangeOf(start, end)} · 1h 0m`, { exact: true })).toBeVisible();
		}
		// one whole-day read per day, in whichever order the batch of 4 sent them
		const windows = [dayWindowOf(first), dayWindowOf(second)].sort((a, b) =>
			a.startDate.localeCompare(b.startDate)
		);
		const readWindows = served
			.lookups()
			.map((lookup) => ({ startDate: lookup.startDate, endDate: lookup.endDate }))
			.sort((a, b) => a.startDate.localeCompare(b.startDate));
		expect(readWindows).toEqual(windows);
		expect(served.posts).toEqual([]);
		expect(consoleFindings(shield)).toEqual([]);
	});

	test('a recheck that found the file changed saves nothing and says what to do', async ({
		page,
		fixture,
		shield
	}) => {
		const served = await serveTimeImportEdges(page, fixture, {});
		await signInAndVisit(page, fixture, PAGE, allowedOnly);
		const section = page.locator('#time-import');
		await expect(section).toBeVisible();

		const day = dayBack(2);
		const rows = [
			{ clock: '09:00', notes: 'entry one', billable: 'yes' },
			{ clock: '11:00', notes: 'entry two', billable: 'no' },
			{ clock: '13:00', notes: 'entry three', billable: 'yes' }
		];
		await pickFile(page, 'three.csv', rowsFile(day, rows));
		const importButton = section.getByRole('button', {
			name: msg('timeImport.IMPORT_ACTION', { count: 3 }),
			exact: true
		});
		await expect(importButton).toBeVisible({ timeout: 45_000 });
		report('beforeChange', { section: await sectionText(page) });

		// time appeared on the third row's half hour between the preview and the confirm
		const rowStart = momentOf(day, rows[2].clock);
		const conflict: ServedConflict = {
			employeeId: fixture.ids.employee,
			id: 'c0000000-0000-4000-8000-000000000001',
			startedAt: new Date(rowStart.getTime() + 30 * 60_000).toISOString(),
			stoppedAt: new Date(rowStart.getTime() + 90 * 60_000).toISOString(),
			isRunning: false,
			taskId: null
		};
		served.setConflicts([conflict]);
		await importButton.click();

		await expect(section.getByText(msg('timeImport.PREVIEW_CHANGED_TITLE'), { exact: true })).toBeVisible({
			timeout: 60_000
		});
		await expect(section.getByText(msg('timeImport.PREVIEW_CHANGED_DESCRIPTION'), { exact: true })).toBeVisible();
		// a `Notice` title is a `<p>` in an `<output>`, and the stage heading is still `Preview`
		await expect(
			section.getByRole('heading', { level: 2, name: msg('timeImport.PREVIEW_TITLE'), exact: true })
		).toBeVisible();
		report('previewChanged', {
			outputs: await section.locator('output').allInnerTexts(),
			section: await sectionText(page),
			posts: served.posts.length,
			conflictReads: served.conflictReads()
		});

		// nothing was saved, and the row that changed is now left out with the overlap named
		expect(served.posts).toEqual([]);
		expect(served.conflictReads()).toBe(2);
		const overlapped = rowItemOf(section, 4);
		await expect(
			overlapped.getByText(
				msg('timeImport.problems.OVERLAPS_RECORDED', {
					count: 1,
					range: rangeOf(conflict.startedAt, String(conflict.stoppedAt))
				}),
				{ exact: true }
			)
		).toBeVisible();
		await expect(overlapped.locator('[data-slot="badge"]')).toHaveText(msg('timeImport.status.LEFT_OUT'));

		// the way forward the notice names: the same file, with the Import button counting what is left
		const figures = section.getByRole('list', { name: msg('timeImport.figures.LABEL'), exact: true });
		await expect(figures.getByRole('listitem')).toHaveText([
			`${msg('timeImport.figures.READY')}${2}`,
			`${msg('timeImport.figures.LEFT_OUT')}${1}`,
			`${msg('timeImport.figures.TIME_TO_ADD')}2h 0m`
		]);
		await expect(
			section.getByRole('button', { name: msg('timeImport.IMPORT_ACTION', { count: 2 }), exact: true })
		).toHaveCount(1);
		await expect(section.getByRole('button', { name: msg('timeImport.CHOOSE_ANOTHER'), exact: true })).toHaveCount(
			1
		);
		expect(consoleFindings(shield)).toEqual([]);
	});

	test('importing again after the preview changed saves the rows that are still free', async ({
		page,
		fixture,
		shield
	}) => {
		const served = await serveTimeImportEdges(page, fixture, {});
		await signInAndVisit(page, fixture, PAGE, allowedOnly);
		const section = page.locator('#time-import');
		await expect(section).toBeVisible();

		const day = dayBack(2);
		const rows = [
			{ clock: '09:00', notes: 'entry one', billable: 'yes' },
			{ clock: '11:00', notes: 'entry two', billable: 'no' },
			{ clock: '13:00', notes: 'entry three', billable: 'yes' }
		];
		await pickFile(page, 'three.csv', rowsFile(day, rows));
		await expect(
			section.getByRole('button', { name: msg('timeImport.IMPORT_ACTION', { count: 3 }), exact: true })
		).toBeVisible({ timeout: 45_000 });

		const rowStart = momentOf(day, rows[2].clock);
		const conflict: ServedConflict = {
			employeeId: fixture.ids.employee,
			id: 'c0000000-0000-4000-8000-000000000001',
			startedAt: new Date(rowStart.getTime() + 30 * 60_000).toISOString(),
			stoppedAt: new Date(rowStart.getTime() + 90 * 60_000).toISOString(),
			isRunning: false,
			taskId: null
		};
		served.setConflicts([conflict]);
		await section.getByRole('button', { name: msg('timeImport.IMPORT_ACTION', { count: 3 }), exact: true }).click();
		await expect(section.getByText(msg('timeImport.PREVIEW_CHANGED_TITLE'), { exact: true })).toBeVisible({
			timeout: 60_000
		});
		const importTwo = section.getByRole('button', {
			name: msg('timeImport.IMPORT_ACTION', { count: 2 }),
			exact: true
		});
		await expect(importTwo).toBeVisible();

		await importTwo.click();
		await expect(
			section.getByRole('heading', { level: 2, name: msg('timeImport.REPORT_TITLE'), exact: true })
		).toBeVisible({ timeout: 60_000 });
		await expect(section.getByText(msg('timeImport.DONE_TITLE', { count: 2 }), { exact: true })).toBeVisible();
		await expect(
			section.getByText(msg('timeImport.DONE_DESCRIPTION', { duration: '2h 0m' }), { exact: true })
		).toBeVisible();

		report('afterSecondImport', {
			section: await sectionText(page),
			posts: served.posts.map((post) => ({ description: post.body.description })),
			lookups: served.lookups().length
		});
		// only the two rows that were still free were sent, each after one more read of its own
		expect(served.posts.map((post) => post.body.description)).toEqual([rows[0].notes, rows[1].notes]);
		expect(served.lookups().length).toBe(5);

		const figures = section.getByRole('list', { name: msg('timeImport.figures.LABEL'), exact: true });
		await expect(figures.getByRole('listitem')).toHaveText([
			`${msg('timeImport.figures.SAVED')}${2}`,
			`${msg('timeImport.figures.LEFT_OUT')}${1}`,
			`${msg('timeImport.figures.FAILED')}${0}`,
			`${msg('timeImport.figures.NOT_SENT')}${0}`,
			`${msg('timeImport.figures.TIME_ADDED')}2h 0m`
		]);
		const savedRow = rowItemOf(section, 2);
		await expect(savedRow.locator('[data-slot="badge"]')).toHaveText(msg('timeImport.status.SAVED'));
		const leftOutRow = rowItemOf(section, 4);
		await expect(leftOutRow.locator('[data-slot="badge"]')).toHaveText(msg('timeImport.status.LEFT_OUT'));
		await expect(
			leftOutRow.getByText(
				msg('timeImport.problems.OVERLAPS_RECORDED', {
					count: 1,
					range: rangeOf(conflict.startedAt, String(conflict.stoppedAt))
				}),
				{ exact: true }
			)
		).toBeVisible();
		expect(consoleFindings(shield)).toEqual([]);
	});

	test('a recheck that keeps waiting holds the screen, and its release lets the import through', async ({
		page,
		fixture,
		shield
	}) => {
		const served = await serveTimeImportEdges(page, fixture, {});
		await signInAndVisit(page, fixture, PAGE, allowedOnly);
		const section = page.locator('#time-import');
		await expect(section).toBeVisible();

		const day = dayBack(2);
		const rows = [
			{ clock: '09:00', notes: 'entry one', billable: 'yes' },
			{ clock: '11:00', notes: 'entry two', billable: 'no' }
		];
		await pickFile(page, 'held.csv', rowsFile(day, rows));
		const importButton = section.getByRole('button', {
			name: msg('timeImport.IMPORT_ACTION', { count: 2 }),
			exact: true
		});
		await expect(importButton).toBeVisible({ timeout: 45_000 });

		const confirmStart = served.calls.length;
		const release = served.holdNextConflictRead();
		const rowChecks = rows.map(() => served.holdNextConflictRead());
		try {
			await importButton.click();
			// the re-check read was recorded and is still unanswered
			await expect.poll(() => served.openCalls(CONFLICT_ROUTE).length, { timeout: 30_000 }).toBe(1);
			const busy = section.locator('output[aria-busy="true"]');
			await expect(busy).toHaveCount(1);
			await expect(busy).toHaveText(msg('timeImport.RECHECKING'));
			await expect(
				section.getByRole('heading', { level: 2, name: msg('timeImport.IMPORTING_TITLE'), exact: true })
			).toBeVisible();
			await expect(
				section.getByRole('button', { name: msg('timeImport.CHOOSE_ANOTHER'), exact: true })
			).toHaveCount(0);
			await expect(
				section.getByRole('button', { name: msg('timeImport.IMPORT_ACTION', { count: 2 }), exact: true })
			).toHaveCount(0);
			report('heldRecheck', {
				openCall: served.openCalls(CONFLICT_ROUTE),
				section: await sectionText(page),
				posts: served.posts.length
			});
			expect(served.posts.length).toBe(0);
			release();
			for (const [index, releaseRow] of rowChecks.entries()) {
				// One preview, one confirmation, then a separate conflict read for each row.
				await expect.poll(() => served.conflictReads(), { timeout: 30_000 }).toBe(index + 3);
				expect(served.openCalls(CONFLICT_ROUTE)).toHaveLength(1);
				expect(served.posts.map((post) => post.body.description)).toEqual(
					rows.slice(0, index).map((row) => row.notes)
				);
				releaseRow();
			}
		} finally {
			release();
			for (const releaseRow of rowChecks) releaseRow();
		}

		await expect(
			section.getByRole('heading', { level: 2, name: msg('timeImport.REPORT_TITLE'), exact: true })
		).toBeVisible({ timeout: 60_000 });
		await expect(section.getByText(msg('timeImport.DONE_TITLE', { count: 2 }), { exact: true })).toBeVisible();
		report('afterRelease', {
			section: await sectionText(page),
			posts: served.posts.map((post) => post.body.description),
			conflictReads: served.conflictReads()
		});
		expect(served.posts.map((post) => post.body.description)).toEqual([rows[0].notes, rows[1].notes]);
		// the preview's read, the held re-check read, then one read per row before its POST
		expect(served.conflictReads()).toBe(4);
		const confirmCalls = served.calls
			.slice(confirmStart)
			.filter((call) => call.path === CONFLICT_ROUTE || call.path === TIME_LOG_ROUTE);
		expect(confirmCalls.map((call) => `${call.method} ${call.path}`)).toEqual([
			`GET ${CONFLICT_ROUTE}`,
			`GET ${CONFLICT_ROUTE}`,
			`POST ${TIME_LOG_ROUTE}`,
			`GET ${CONFLICT_ROUTE}`,
			`POST ${TIME_LOG_ROUTE}`
		]);
		expect(consoleFindings(shield)).toEqual([]);
	});

	test('leaving a time import while the next row is checked keeps only the saved entry', async ({
		page,
		fixture
	}) => {
		const served = await serveTimeImportEdges(page, fixture, {});
		await signInAndVisit(page, fixture, PAGE, allowedOnly);

		const section = page.locator('#time-import');
		await expect(section).toBeVisible();

		const day = dayBack(2);
		const rows = [
			{ clock: '09:00', notes: 'entry one', billable: 'yes' },
			{ clock: '11:00', notes: 'entry two', billable: 'no' }
		];

		await pickFile(page, 'held.csv', rowsFile(day, rows));

		const importButton = section.getByRole('button', {
			name: msg('timeImport.IMPORT_ACTION', { count: 2 }),
			exact: true
		});
		await expect(importButton).toBeVisible({ timeout: 45_000 });

		await expect.poll(() => served.conflictReads()).toBe(1);

		const gates = [
			served.holdNextConflictRead(), // confirmation
			served.holdNextConflictRead(), // first row check
			served.holdNextConflictRead() // second row check
		];
		const [releaseConfirm, releaseRow1] = gates;
		const releaseAll = () => gates.forEach((releaseGate) => releaseGate());

		try {
			await importButton.click();

			await expect.poll(() => served.conflictReads(), { timeout: 30_000 }).toBe(2);
			expect(served.openCalls(CONFLICT_ROUTE)).toHaveLength(1);
			releaseConfirm();

			await expect.poll(() => served.conflictReads(), { timeout: 30_000 }).toBe(3);
			expect(served.openCalls(CONFLICT_ROUTE)).toHaveLength(1);

			const firstResponsePromise = page.waitForResponse((response) => {
				return (
					response.request().method() === 'POST' &&
					response.url().split('?')[0] === MOCK_API_ORIGIN + TIME_LOG_ROUTE
				);
			});

			const secondRowRead = page.waitForRequest((req) => {
				const url = new URL(req.url());
				return (
					req.method() === 'GET' &&
					req.frame() === page.mainFrame() &&
					url.origin + url.pathname === MOCK_API_ORIGIN + CONFLICT_ROUTE &&
					url.searchParams.get('employeeId') === fixture.ids.employee
				);
			});
			releaseRow1();

			const firstResponse = await firstResponsePromise;
			expect(firstResponse.status()).toBe(201);
			expect(firstResponse.url()).toBe(`${MOCK_API_ORIGIN}${TIME_LOG_ROUTE}`);

			const first = (await firstResponse.json()) as ServedConflict;
			expect(first).toMatchObject({ employeeId: fixture.ids.employee, isRunning: false, id: expect.any(String) });
			expect(firstResponse.request().postDataJSON().description).toBe(rows[0].notes);
			served.setConflicts([first]);

			await expect.poll(() => served.conflictReads(), { timeout: 30_000 }).toBe(4);
			expect(served.openCalls(CONFLICT_ROUTE)).toHaveLength(1);

			const settingsNav = page.getByRole('navigation', { name: 'Settings' });
			const timeOrigin = await page.evaluate(() => performance.timeOrigin);

			await settingsNav.locator('a[href$="/settings/personal/preferences"]').click();

			await expect(page).toHaveURL(/\/settings\/personal\/preferences\/?$/);
			expect(await page.evaluate(() => performance.timeOrigin)).toBe(timeOrigin);
			await expect(section).toHaveCount(0);

			const heldRequest = await secondRowRead;
			releaseAll();
			expect((await heldRequest.response())?.status()).toBe(200);
			expect(served.posts.map((post) => post.body.description)).toEqual([rows[0].notes]);

			await settingsNav.locator('a[href$="/settings/team/import"]').click();
			await expect(section).toBeVisible({ timeout: 45_000 });
			expect(await page.evaluate(() => performance.timeOrigin)).toBe(timeOrigin);

			await pickFile(page, 'held.csv', rowsFile(day, rows));

			const importOneButton = section.getByRole('button', {
				name: msg('timeImport.IMPORT_ACTION', { count: 1 }),
				exact: true
			});
			await expect(importOneButton).toBeVisible({ timeout: 45_000 });
			await expect(importButton).toBeHidden();

			await expect(rowItemOf(section, 2).locator('[data-slot="badge"]')).toHaveText(
				msg('timeImport.status.LEFT_OUT')
			);
			await expect(rowItemOf(section, 3).locator('[data-slot="badge"]')).toHaveText(
				msg('timeImport.status.READY')
			);
			expect(served.posts.map((post) => post.body.description)).toEqual([rows[0].notes]);
		} finally {
			releaseAll();
		}
	});
});
