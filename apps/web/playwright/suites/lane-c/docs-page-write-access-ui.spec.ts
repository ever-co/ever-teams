import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '../../fixtures';
import type { APIRequestContext, Locator } from '@playwright/test';

import { APP_ORIGIN, signInAndVisit, type BootstrapFixture, type MockScenario } from '../../helpers';
import { MOCK_ORIGIN } from '../../test-servers';

/**
 * What a signed-in person sees on `/docs/<pageId>` when the platform says they may read the page and not change it —
 * the read-only page #5723 shipped — pinned in a real Chrome on lane-c (app `http://localhost:3033`, mock
 * `http://127.0.0.1:4002`, `playwright/test-servers.ts:40`) on 2026-11-23 in this file's own consecutive green runs
 * `E:\Coding\.tmp\s2-lane-c-docs-8.log` and `-9.log` (each `7 passed`), after `-1.log` (1 failed), `-2.log`, `-3.log`
 * and `-4.log` (each 7 passed) and `-5.log` (1 failed). Both failures were this file's own, not the app's: in `-1.log`,
 * an exact-text match on a paragraph the case had just typed into; in `-5.log`, the letters it typed — on a page with
 * nothing editable a keystroke is one of the app's shortcut keys, and that run's `h` opened the "Keyboard shortcuts"
 * dialog over the page. Both were corrected (in `-5.log`'s case by typing letters no component binds, measured in
 * `s2-lane-c-docs-probe-type-safe-false.log` against `s2-lane-c-docs-probe-type-false.log`) before the two green runs
 * were taken. Every number, string and attribute below is one the runs printed on their `MEASURE` line, and each of
 * those lines is repeated by the measurement probe `E:\Coding\.tmp\docs-probe.mjs`
 * (`s2-lane-c-docs-probe-{false,true,absent,locked,archived,save403,insert-false,type-safe-false,type-false,403-safe}.log`),
 * which is what the request list and the DOM facts were read off before a single assertion was written.
 *
 * ## The gate this file runs behind, and the switch that opens it
 *
 * - Docs ships behind `NEXT_PUBLIC_DOCS_ENABLED` (`core/lib/utils/docs-enabled.ts:7-9`, read from the public runtime
 *   env the server writes on `<html data-ever-teams-runtime-env>`). Off, `core/components/pages/docs/docs-page.tsx:87`
 *   `const enabled = isDocsEnabled()` and `:121` `if (!enabled) router.replace('/')` send `/docs/<anything>` to the app
 *   home: measured, the browser landed on `/docs/playwright-docs-probe`, the shell became ready, and a moment later the
 *   URL was `http://localhost:3033/` with the team home in the body and **no** `/api/plugins/docs/*` call in the mock's
 *   log at all (`E:\Coding\.tmp\s2-lane-c-docs-probe-off.log`, 2026-11-23 10:44).
 * - A lane gets that flag from `E2E_DOCS=1` (`playwright/test-servers.ts` `sharedEnv`, added in 3b95fef4f). Every run of
 *   this file therefore carries `E2E_LANE=lane-c E2E_REUSE_SERVERS=1 E2E_EVER_ID=1 E2E_DOCS=1 E2E_BROWSER_CHANNEL=chrome`,
 *   and the file reads the flag back off the served document (the way `suites/api/board-origin.spec.ts:118-142` reads the
 *   Board key) and **skips itself** when it is not `'true'` — a lane started without the switch cannot reach any case,
 *   and a red run there would read as a Docs bug rather than as a lane that was never configured for Docs.
 * - Live editing is a second switch this lane does not have (`NEXT_PUBLIC_DOCS_LIVE_ENABLED`,
 *   `core/lib/docs-live/config.ts:8-11`), so the live editor's own read-only text (`docs-page-view.tsx:1005-1009` with
 *   `useLiveReadOnlyText`) is **not pinned here**: measured, the page never asked `GET /api/plugins/docs/live/status`
 *   within 12 s after the shell was ready, because `useDocsLive` does not start a session at all without that flag.
 *   Pinning it needs the flag plus a realtime session the mock does not serve; that is a case for a lane that has both.
 *
 * ## What the page asks for, measured before any stub was written
 *
 * The browser calls the mock **directly** (`GAUZY_API_BASE_SERVER_URL` is the mock origin, and `api.service.ts:516`
 * appends `/api` to it), so these are the paths the stubs answer. In order, on `GET /docs/<id>` with a stubbed
 * single-page read (from `s2-lane-c-docs-probe-false.log`, identical in the other five probe runs):
 *
 * 1. `GET /api/plugins/docs/documents/count?kind[0]=PAGE&archived=exclude&where[organizationId]=…&where[tenantId]=…` —
 *    the availability probe (`core/hooks/docs/use-docs-availability.ts:38`).
 * 2. `GET /api/plugins/docs/documents/<id>?organizationId=…&tenantId=…` — the single page with its content
 *    (`core/hooks/docs/use-docs-page.ts:19`). **Stubbed**: it is the only read that carries `canWrite`.
 * 3. `GET /api/plugins/docs/exports/pdf` — the PDF export probe (`core/hooks/docs/use-docs-import.ts:51`,
 *    `core/services/client/api/docs/docs-import.service.ts:48`).
 * 4. `GET /api/plugins/docs/documents?kind[0]=FOLDER&kind[1]=PAGE&archived=exclude&sort=name&sortOrder=ASC&take=100&skip=1&…`
 *    — the tree (`core/hooks/docs/use-docs-tree.ts:40`, `listAll` → one page of 100).
 * 5. `GET /api/plugins/docs/documents/<id>/path?…` — the breadcrumb (`use-docs-page.ts:38`). **Stubbed with `[]`**: the
 *    mock's fallback answer for that read is `{items:[],total:0}` (curl-verified against `http://127.0.0.1:4002`), which
 *    is not the array `useDocsPath` hands to `path.filter(…)` at `docs-page-view.tsx:801-808`; the stub page has
 *    `parentId: null`, so `[]` is the honest answer for it.
 * 6. `GET /api/plugins/docs/documents/<id>/comment-anchors?…` (`core/hooks/docs/use-docs-comments.ts`).
 * 7. `GET /api/comment` — the page's comments, through `commentService`, outside the docs prefix; left to the mock.
 *
 * Not asked, measured over the same 12 s: `documents/spaces`, `documents/<id>/follow` and `/plugins/docs/live/status`.
 * Nothing is stubbed for them and nothing here asserts their absence — the stub predicate is `startsWith('/api/plugins/docs')`,
 * and every docs call that is not the single page or the path falls through to the mock (`route.fallback()`), so the
 * mock's own log still carries the reads the page really made.
 *
 * ## The stubs
 *
 * - The lane mock has **no docs handler**: every docs GET answers 200 `{"items":[],"total":0}` (verified by curl at
 *   `/api/plugins/docs/documents/count`, `…/documents/abc`, `…/abc/path`, `…/abc/comment-anchors`, `…/exports/pdf`,
 *   `…/abc/follow`). For the list reads that is a harmless empty tree; for the single-page read it describes **no page**
 *   (no `kind`, no `name`, no `canWrite`), which would silently turn every case into the empty-editor case. So the
 *   single page and its path are answered here, with the mock's own CORS set restated (`clients-access-ui.spec.ts:137-145`
 *   for the technique) — without it the browser discards the answer and the read becomes an outage.
 * - The page is synthetic: no mock id stands for it, it is a root page (`parentId: null`), `kind: PAGE`,
 *   `visibility: ORGANIZATION`, and it is **not** in the tree the mock answers, so the sub-pages section is never
 *   mounted (measured: the article ends at its last block).
 * - Its body is two blocks with the editor's own anchors — version 4 UUIDs, because
 *   `core/components/common/rich-editor/block-id-extension.ts:18-27` drops any `blockId` that is not one (measured with
 *   a non-UUID anchor: 0 anchors in the DOM; with UUIDs: 2). Its `contentHtml` carries **no** anchors on purpose, which
 *   is the state the anchored read-only rendering exists for (`docs-page-view.tsx:602-617`, `docs-editor-html.ts:14-24`).
 * - Case 7 arms the refusal with `scenario.fails` on the content-save path, so 403 comes from the mock and lands in its
 *   log; the mock's route handler is skipped for an armed path, so nothing is written to its state. No other case
 *   writes: nothing here opens a create, rename, trash or move control.
 *
 * ## What the runs measured, case by case
 *
 * - `canWrite: false` (A): no `[contenteditable="true"]` anywhere (0), the body is the `RichTextView` text, the title
 *   `textarea[aria-label="Page title"]` is `readOnly: true`, and the notice `docs.NO_WRITE_ACCESS_NOTICE` is in a
 *   `role="note"` block (the local `Notice` at `docs-page-view.tsx:1309-1322` renders `role="note"` for `tone="muted"`
 *   and `role="alert"` for `tone="warning"`). Typing into the body and into the title afterwards produced **no** write:
 *   no `PUT`/`POST`/`PATCH` under `/api/plugins/docs` in the browser's own requests nor in the mock's log, the body text
 *   did not change and the title kept its stored name. The letters typed there are chosen for a reason that is itself a
 *   measurement — on a page with nothing editable, a keystroke is the app's shortcut key rather than text, and typing
 *   `… the …` there was measured to run `themeToggle` (`light → dark`) and, in run `-5.log`, to open the "Keyboard
 *   shortcuts" dialog; `tryTyping` carries the numbers, the two probe logs and the source lines.
 * - `canWrite: true` (B) and `canWrite` absent (C): one `contenteditable="true"` editor, `readOnly: false` on the title,
 *   and no no-write notice. (In the probe, typing there did save — `PUT /api/plugins/docs/documents/<id>/content`,
 *   `s2-lane-c-docs-probe-{true,absent}.log` — but these two cases do not type, so the shared mock is never written.)
 * - `canWrite: false` + `isLocked: true` (D): the locked notice `docs.LOCKED_NOTICE` is the only note, the no-write
 *   notice is absent — the condition at `docs-page-view.tsx:1001` excludes it — and the page is read-only.
 * - `canWrite: false` + `isArchived: true` (E): the trash notice `docs.IN_TRASH_NOTICE` (a `role="alert"`) with its
 *   `Restore` button, no no-write notice, read-only. `unsupported` is the fourth way `isReadOnly` (`:798`) turns on and
 *   the fourth way the notice is skipped; it needs content this editor cannot carry, which no case here builds.
 * - `canWrite: false` with anchored blocks (F): the read-only body holds `[data-block-id="<uuid>"]` for both blocks —
 *   the selector a `?block=` link is resolved with (`blockSelectorOf`, `docs-page-view.tsx:114-117`), rendered from the
 *   JSON because the stored HTML carried none. That is 217661ac8 pinned.
 * - `canWrite` absent + the save refused 403 (G): what the person gets is the alert
 *   `docs.SAVE_FORBIDDEN` ("You can read this page, but not change it: the last change was not saved. …") — with the editor still editable, the typed text still
 *   in it, the toolbar's `role="status"` saying `docs.NOT_SAVED`, exactly one refused `PUT` in the mock's log
 *   (no retry), and no `docs.NO_WRITE_ACCESS_NOTICE` (the platform never said `canWrite: false`). The app classifies
 *   the status at `use-docs-autosave.ts:365` (`403 → 'forbidden'`) and renders it at `docs-page-view.tsx:1040-1042`.
 *   It is a clear refusal, so nothing in this file is marked "measured, not intended". Measured on the editor itself:
 *   the block it was typed into reads `Probe paragraph text. probe reply` afterwards (`s2-lane-c-docs-probe-403-safe.log`,
 *   where the same run moved the page's word count from 5 to 7), so this case asserts the editor `toContainText` of both
 *   halves rather than an exact match on the stored sentence.
 * - `shield.consoleErrors()` is deliberately not asserted in G: the refusal reports itself twice
 *   (`Failed to load resource: … 403` and `[ERROR] [HttpClient] 🚨 CRITICAL: HTTP 403 Forbidden - PUT
 *   /plugins/docs/documents/<id>/content - Permission Denied`), which is the app naming a refusal rather than a defect.
 *   Every other case does assert it.
 */

const MOCK_API_ORIGIN = new URL(MOCK_ORIGIN).origin;

/** `docsService.BASE` (`core/services/client/api/docs/docs.service.ts:29`) on the mock origin, proxy-prefixed. */
const DOCS_PREFIX = '/api/plugins/docs';
const DOCS_BASE = '/api/plugins/docs/documents';

/** A synthetic page: the lane mock has no document of its own (`cypress/support/mock-gauzy-server.mjs` has no docs handler). */
const PAGE_ID = 'playwright-docs-write-access';
const PAGE_NAME = 'Playwright Write Access Probe';
/** The editor's own block anchors: version 4 UUIDs, or `isBlockId` (block-id-extension.ts:26-28) drops them. */
const BLOCK_HEADING = '2f7b6a3c-1c0d-4f0a-9a6c-1c2c6b7c9a11';
const BLOCK_PARAGRAPH = '3f7b6a3c-1c0d-4f0a-9a6c-1c2c6b7c9a22';
/**
 * What every case types into the body (`tryTyping`), so a run log says what was typed where.
 *
 * Its letters are chosen: on a page with no editable field a keystroke is not text, it is the app's own shortcut key
 * (see `tryTyping`), so nothing here types `a`, `c`, `h`, `g`, `n`, `t` or `/`.
 */
const TYPED_INTO_BODY = 'probe reply';

/** The mock's own CORS answer, restated on every answer this spec writes (`clients-access-ui.spec.ts:138-145`). */
const CORS_HEADERS = {
	'access-control-allow-origin': APP_ORIGIN,
	'access-control-allow-credentials': 'true',
	'access-control-allow-headers': 'authorization, content-type, tenant-id, organization-id, organization-team-id',
	'access-control-allow-methods': 'DELETE, GET, OPTIONS, PATCH, POST, PUT',
	'access-control-expose-headers': '*',
	'cache-control': 'no-store'
};

/**
 * The English the page renders, read from `locales/en.json` when the file loads, by the key the component asks for — so
 * a change of copy (#5723's notices were reworded on develop on 2026-11-23) moves these cases with it instead of
 * breaking them. The cases pin which notice appears, not its wording.
 */
const EN_DOCS = (
	JSON.parse(readFileSync(join(__dirname, '../../../locales/en.json'), 'utf8')) as { docs: Record<string, string> }
).docs;
const TEXT = {
	noWriteAccess: EN_DOCS.NO_WRITE_ACCESS_NOTICE,
	locked: EN_DOCS.LOCKED_NOTICE,
	inTrash: EN_DOCS.IN_TRASH_NOTICE,
	saveForbidden: EN_DOCS.SAVE_FORBIDDEN,
	notSaved: EN_DOCS.NOT_SAVED, // the SaveStateLabel of docs-page-view.tsx for state 'forbidden'
	restore: EN_DOCS.RESTORE,
	pageTitle: EN_DOCS.PAGE_TITLE,
	heading: 'Probe heading',
	paragraph: 'Probe paragraph text.'
};

/** Prints what one case saw, so the run log carries the numbers its assertions are pinned on. */
function measure(label: string, seen: Record<string, unknown>): void {
	const parts = Object.entries(seen)
		.map(([key, value]) => `${key} ${typeof value === 'object' ? JSON.stringify(value) : value}`)
		.join(' · ');
	console.log(`[lane-c docs write access] MEASURE ${label} · ${parts}`);
}

/** What the app under test publishes as its public runtime env, read off the document it serves. */
let docsFlag: string | undefined;
async function readDocsFlag(request: APIRequestContext): Promise<string | undefined> {
	if (docsFlag === undefined) {
		const html = await (await request.get('/')).text();
		const match = html.match(/data-ever-teams-runtime-env="([^"]*)"/);
		const json = (match?.[1] ?? '')
			.replace(/&quot;/g, '"')
			.replace(/&#x27;/g, "'")
			.replace(/&lt;/g, '<')
			.replace(/&gt;/g, '>')
			.replace(/&amp;/g, '&');
		let env: Record<string, string> = {};
		try {
			env = json ? (JSON.parse(json) as Record<string, string>) : {};
		} catch {
			env = {};
		}
		docsFlag = env.NEXT_PUBLIC_DOCS_ENABLED;
	}
	return docsFlag;
}

test.beforeEach(async ({ request }) => {
	const flag = await readDocsFlag(request);
	test.skip(
		flag !== 'true',
		`this app publishes NEXT_PUBLIC_DOCS_ENABLED = ${JSON.stringify(flag ?? null)}, so /docs/<id> bounces to the ` +
			`app home (docs-page.tsx:87,121) and no case here can be reached — start the lane with E2E_DOCS=1 ` +
			`(playwright/test-servers.ts sharedEnv)`
	);
});

type PageOverrides = {
	/** `absent` is a platform that predates the field: the answer carries no `canWrite` at all. */
	canWrite?: boolean | 'absent';
	isLocked?: boolean;
	isArchived?: boolean;
};

/** One page, built from `IDocumentPage` (`core/types/interfaces/common/docs.ts:56-94`). */
function stubPageOf(fixture: BootstrapFixture, overrides: PageOverrides): Record<string, unknown> {
	const page: Record<string, unknown> = {
		id: PAGE_ID,
		tenantId: fixture.ids.tenantA,
		organizationId: fixture.ids.organizationA,
		kind: 'PAGE',
		parentId: null,
		index: 0,
		name: PAGE_NAME,
		icon: null,
		color: null,
		description: null,
		contentJson: {
			type: 'doc',
			content: [
				{
					type: 'heading',
					attrs: { level: 2, blockId: BLOCK_HEADING },
					content: [{ type: 'text', text: TEXT.heading }]
				},
				{
					type: 'paragraph',
					attrs: { blockId: BLOCK_PARAGRAPH },
					content: [{ type: 'text', text: TEXT.paragraph }]
				}
			]
		},
		// The platform's HTML cache keeps no block anchors — exactly the gap the anchored read-only view closes
		// (docs-page-view.tsx:602-617, docs-editor-html.ts:14-24).
		contentHtml: `<h2>${TEXT.heading}</h2><p>${TEXT.paragraph}</p>`,
		visibility: 'ORGANIZATION',
		organizationTeamId: null,
		isArchived: overrides.isArchived === true,
		archivedAt: overrides.isArchived === true ? '2026-01-06T09:00:00.000Z' : null,
		createdByUserId: fixture.ids.user,
		createdAt: '2026-01-05T09:00:00.000Z',
		updatedAt: '2026-01-05T09:00:00.000Z',
		version: 1
	};
	if (overrides.canWrite !== 'absent') page.canWrite = overrides.canWrite === true;
	if (overrides.isLocked === true) page.isLocked = true;
	return page;
}

/**
 * Answers the two reads that describe this page and lets every other docs call through to the mock
 * (`route.fallback()`), so the mock's log still records what the page really asked. Routes go on **before** the
 * navigation, or the answer has already been given (`clients-access-ui.spec.ts:210-237`).
 */
async function stubDocsPage(page: Page, fixture: BootstrapFixture, overrides: PageOverrides): Promise<void> {
	await page.route(
		(url) => url.origin === MOCK_API_ORIGIN && url.pathname.startsWith(DOCS_PREFIX),
		async (route) => {
			const method = route.request().method();
			const pathname = new URL(route.request().url()).pathname;
			if (method === 'GET' && pathname === `${DOCS_BASE}/${PAGE_ID}`) {
				// Asked of the mock first, so its log carries the read this spec then answers.
				await route.fetch();
				return route.fulfill({ status: 200, headers: CORS_HEADERS, json: stubPageOf(fixture, overrides) });
			}
			if (method === 'GET' && pathname === `${DOCS_BASE}/${PAGE_ID}/path`) {
				await route.fetch();
				return route.fulfill({ status: 200, headers: CORS_HEADERS, json: [] });
			}
			return route.fallback();
		}
	);
}

/** Routes first, then the scenario, then the cookies, then the navigation (`playwright/helpers.ts:439-451`). */
async function openDocsPage(
	page: Page,
	fixture: BootstrapFixture,
	overrides: PageOverrides,
	scenario: MockScenario = {}
): Promise<void> {
	await stubDocsPage(page, fixture, overrides);
	await signInAndVisit(page, fixture, `/docs/${encodeURIComponent(PAGE_ID)}`, { scenario });
}

/** The body's editable editor: tiptap's own `contenteditable="true"` (0 when the page opens read-only). */
const editableEditor = (page: Page): Locator => page.locator('[contenteditable="true"]');
/** The read-only body's block anchors, the same selector a `?block=` link resolves with (docs-page-view.tsx:114-117). */
const blockAnchor = (page: Page, blockId: string): Locator =>
	page.locator(`[data-block-id="${blockId}"], [data-blockid="${blockId}"]`);
const titleField = (page: Page): Locator => page.getByRole('textbox', { name: TEXT.pageTitle, exact: true });
const notice = (page: Page, role: 'note' | 'alert', text: string): Locator =>
	page.getByRole(role).filter({ hasText: text });

/** The title gets the same treatment as the body: letters the app does not bind as shortcut keys (`tryTyping`). */
const TYPED_INTO_TITLE = 'probe';

/**
 * Types into the body — and, unless told otherwise, into the title too — then waits past the autosave's debounce
 * (`use-docs-autosave.ts:14`, 2 000 ms) and past the title's own (`docs-page-view.tsx:667`).
 *
 * **Why the typed words avoid `a`, `c`, `g`, `h`, `n`, `t` and `/`.** On a page the person may not change there is no
 * editable target: clicking the body text measured `document.activeElement = BODY`
 * (`E:\Coding\.tmp\s2-lane-c-docs-probe-type-safe-false.log`, `…-insert-false.log`), and hotkeys-js lets a shortcut
 * through unless the target is editable — `node_modules/hotkeys-js/dist/hotkeys.esm.js:220-229` stands down for
 * `isContentEditable` or a non-`readOnly` `INPUT`/`TEXTAREA`/`SELECT`, so even the read-only title field is not a typing
 * target for it. The keystrokes then reach the app's own keys: `HostKeys.SHORTCUT_LIST` is `shift+h,h`
 * (`core/hooks/common/use-hotkeys.ts:105`, bound while `core/components/layouts/app/keyboard-shortcuts-mount.tsx:66-79`
 * is mounted) and the registry binds `themeToggle` as the sequence `t h` (`core/lib/keyboard/shortcuts.ts:68`). Both
 * were measured. Typing the sentence ` typed by the probe` on the read-only page flipped the app theme `light → dark`
 * (that `t h`, `s2-lane-c-docs-probe-type-false.log`) and, in run `s2-lane-c-docs-5.log`, its `h` opened the
 * "Keyboard shortcuts" dialog, behind which the title stopped answering `getByRole('textbox', …)` — that dialog, not the
 * Docs page, is what made that run red. `probe reply` / `probe` hit no bound key: same probe, `shortcutsDialog 0`,
 * theme still `light`, body unchanged, nothing sent. In case G the target **is** the editor (`activeElement` measured as
 * `DIV` with `contenteditable="true"`), where hotkeys-js stands down and the same letters are ordinary text — measured by
 * the refused save that typing there causes.
 */
async function tryTyping(page: Page, { intoTitle = true } = {}): Promise<void> {
	await page.getByText(TEXT.paragraph, { exact: true }).first().click();
	await page.keyboard.press('End');
	await page.keyboard.type(` ${TYPED_INTO_BODY}`);
	if (intoTitle) {
		const title = titleField(page).first();
		await title.click();
		await page.keyboard.press('End');
		await page.keyboard.type(` ${TYPED_INTO_TITLE}`);
	}
	await page.waitForTimeout(4_000);
}

/** The docs writes the browser itself sent, independent of what the mock recorded. */
function docsWritesSent(page: Page): Array<{ method: string; path: string }> {
	const sent: Array<{ method: string; path: string }> = [];
	page.on('request', (request) => {
		const url = new URL(request.url());
		if (url.origin !== MOCK_API_ORIGIN || !url.pathname.startsWith(DOCS_PREFIX)) return;
		if (request.method() === 'GET' || request.method() === 'OPTIONS' || request.method() === 'HEAD') return;
		sent.push({ method: request.method(), path: url.pathname });
	});
	return sent;
}

/** The docs writes the mock recorded: every docs read here is a GET, so anything else is a write. */
async function docsWritesLogged(mock: {
	requests: () => Promise<Array<{ method: string; path: string; status: number }>>;
}): Promise<Array<{ method: string; path: string; status: number }>> {
	return (await mock.requests()).filter(
		(request) => request.path.startsWith(DOCS_PREFIX) && !['GET', 'OPTIONS', 'HEAD'].includes(request.method)
	);
}

async function openAutosavedDocument(page: Page, fixture: BootstrapFixture) {
	const documentUrl = MOCK_API_ORIGIN + DOCS_BASE + '/' + PAGE_ID;
	const contentUrl = documentUrl + '/content';
	const initialPage = stubPageOf(fixture, { canWrite: true });
	let stored = initialPage;
	const saves: Array<Record<string, unknown>> = [];
	await openDocsPage(page, fixture, { canWrite: true });
	const editor = editableEditor(page);
	await expect(editor.getByText(TEXT.paragraph, { exact: true })).toBeVisible();
	await page.route(
		(url) => [documentUrl, contentUrl].includes(url.origin + url.pathname),
		async (route) => {
			const request = route.request();
			const url = new URL(request.url());
			if (request.method() === 'PUT' && url.origin + url.pathname === contentUrl) {
				const body = request.postDataJSON() as Record<string, unknown>;
				saves.push(body);
				stored = {
					...stored,
					contentJson: body.contentJson,
					contentHtml: body.contentHtml,
					version: Number(stored.version) + 1,
					updatedAt: new Date(Date.parse(String(stored.updatedAt)) + 1000).toISOString()
				};
				return route.fulfill({ status: 200, headers: CORS_HEADERS, json: stored });
			}
			if (request.method() === 'GET' && url.origin + url.pathname === documentUrl) {
				return route.fulfill({ status: 200, headers: CORS_HEADERS, json: stored });
			}
			return route.fallback();
		}
	);
	return { documentUrl, contentUrl, initialPage, editor, saves };
}

test('restoring a previewed document version replaces the current content after reload', async ({ page, fixture }) => {
	const documentPath = DOCS_BASE + '/' + PAGE_ID;
	const versionsPath = documentPath + '/versions';
	const older = {
		id: 'revision-one',
		documentId: PAGE_ID,
		name: 'First outline',
		lastSavedAt: '2026-01-03T11:00:00Z',
		contentHtml: '<p>Publish the first outline.</p>',
		contentJson: {
			type: 'doc',
			content: [
				{
					type: 'paragraph',
					attrs: { blockId: BLOCK_PARAGRAPH },
					content: [{ type: 'text', text: 'Publish the first outline.' }]
				}
			]
		}
	};
	const newer = {
		id: 'revision-two',
		documentId: PAGE_ID,
		name: 'Second outline',
		lastSavedAt: '2026-01-04T11:00:00Z'
	};
	const previewPath = versionsPath + '/' + older.id;
	const restorePath = previewPath + '/restore';
	const writes = docsWritesSent(page);
	await openDocsPage(page, fixture, { canWrite: true });
	const editor = editableEditor(page);
	await expect(editor.getByText(TEXT.paragraph, { exact: true })).toBeVisible();
	let stored = stubPageOf(fixture, { canWrite: true });
	await page.route(
		(url) =>
			url.origin === MOCK_API_ORIGIN && (url.pathname === documentPath || url.pathname.startsWith(versionsPath)),
		async (route) => {
			const method = route.request().method();
			const path = new URL(route.request().url()).pathname;
			const reply = (json: unknown) => route.fulfill({ status: 200, headers: CORS_HEADERS, json });
			if (method === 'GET' && path === documentPath) return reply(stored);
			if (method === 'GET' && path === versionsPath) return reply({ items: [newer, older], total: 2 });
			if (method === 'GET' && path === previewPath) return reply(older);
			if (method === 'POST' && path === restorePath) {
				stored = {
					...stored,
					name: older.name,
					contentHtml: older.contentHtml,
					contentJson: older.contentJson,
					version: 2,
					updatedAt: '2026-01-06T09:00:00Z'
				};
				return reply(stored);
			}
			return route.fallback();
		}
	);
	await page.getByRole('button', { name: EN_DOCS.VERSION_HISTORY, exact: true }).click();
	const history = page.getByRole('complementary', { name: EN_DOCS.VERSION_HISTORY });
	await expect(history.getByRole('button', { name: new RegExp(newer.name) })).toBeVisible();
	await history.getByRole('button', { name: new RegExp(older.name) }).click();
	await expect(history.getByRole('heading', { name: older.name })).toBeVisible();
	await expect(history.getByText('Publish the first outline.', { exact: true })).toBeVisible();
	await expect(editor.getByText(TEXT.paragraph, { exact: true })).toBeVisible();
	const restore = history.getByRole('button', { name: EN_DOCS.RESTORE_VERSION, exact: true });
	await restore.click();
	const confirm = page.getByRole('alertdialog');
	await confirm.getByRole('button', { name: EN_DOCS.CANCEL, exact: true }).click();
	await expect(confirm).toHaveCount(0);
	expect(writes).toEqual([]);
	await restore.click();
	const [saved] = await Promise.all([
		page.waitForResponse(
			(resp) => resp.request().method() === 'POST' && resp.url() === MOCK_API_ORIGIN + restorePath
		),
		confirm.getByRole('button', { name: EN_DOCS.RESTORE, exact: true }).click()
	]);
	expect(saved.ok()).toBe(true);
	expect(saved.request().postDataJSON()).toEqual({
		tenantId: fixture.ids.tenantA,
		organizationId: fixture.ids.organizationA
	});
	await expect(editor).toHaveText('Publish the first outline.');
	const fresh = page
		.waitForEvent('framenavigated', (frame) => frame === page.mainFrame())
		.then(() =>
			page.waitForRequest((req) => {
				const url = new URL(req.url());
				return (
					req.frame() === page.mainFrame() &&
					req.method() === 'GET' &&
					url.origin === MOCK_API_ORIGIN &&
					url.pathname === documentPath
				);
			})
		);
	const [read] = await Promise.all([fresh, page.reload({ waitUntil: 'domcontentloaded' })]);
	const response = await read.response();
	expect(response?.ok()).toBe(true);
	expect(await response!.json()).toMatchObject({
		id: PAGE_ID,
		version: 2,
		contentHtml: older.contentHtml,
		contentJson: older.contentJson
	});
	await expect(editor).toHaveText('Publish the first outline.');
	expect(writes).toEqual([{ method: 'POST', path: restorePath }]);
});

test.describe('Docs on a touch screen', () => {
	test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

	test('a writer taps Bold and reopens the saved paragraph with only its new words bold', async ({
		page,
		fixture
	}) => {
		const { documentUrl, contentUrl, initialPage, saves } = await openAutosavedDocument(page, fixture);
		const paragraph = blockAnchor(page, BLOCK_PARAGRAPH);
		const toolbar = page.locator('[data-docs-mobile-format-bar]');
		const bold = toolbar.getByRole('button', { name: 'Bold', exact: true });
		const suffix = ' Review approved.';
		await paragraph.tap();
		await page.keyboard.press('End');
		await expect(toolbar).toHaveAccessibleName(EN_DOCS.FORMATTING);
		await expect(bold).toHaveAttribute('aria-pressed', 'false');
		// The dev indicator overlaps the button's center on this viewport. Its lower-left corner is exposed.
		await bold.tap({ position: { x: 6, y: 31 }, timeout: 15_000 });
		await expect(bold).toHaveAttribute('aria-pressed', 'true');
		await expect(editableEditor(page)).toBeFocused();
		const [save] = await Promise.all([
			page.waitForResponse((response) => {
				const url = new URL(response.url());
				return response.request().method() === 'PUT' && url.origin + url.pathname === contentUrl;
			}),
			page.keyboard.insertText(suffix)
		]);
		expect(save.status()).toBe(200);
		expect(saves).toHaveLength(1);
		expect(saves[0].expectedUpdatedAt).toBe(initialPage.updatedAt);
		const expectedParagraph = expect.objectContaining({
			type: 'paragraph',
			attrs: expect.objectContaining({ blockId: BLOCK_PARAGRAPH }),
			content: [
				{ type: 'text', text: TEXT.paragraph },
				{ type: 'text', text: suffix, marks: [{ type: 'bold' }] }
			]
		});
		expect(saves[0].contentJson).toMatchObject({ content: expect.arrayContaining([expectedParagraph]) });
		const savedStatus = page.getByRole('status').filter({ hasText: EN_DOCS.SAVED });
		await expect(savedStatus).toHaveText(EN_DOCS.SAVED);
		await expect(savedStatus.locator('svg')).toBeVisible();
		const fresh = page
			.waitForEvent('framenavigated', (frame) => frame === page.mainFrame())
			.then(() =>
				page.waitForRequest((req) => {
					const url = new URL(req.url());
					return (
						req.method() === 'GET' &&
						req.frame() === page.mainFrame() &&
						url.origin + url.pathname === documentUrl
					);
				})
			);
		const [request] = await Promise.all([fresh, page.reload({ waitUntil: 'domcontentloaded' })]);
		const read = await request.response();
		expect(read?.ok()).toBe(true);
		const reloaded = await read!.json();
		expect(reloaded).toMatchObject({
			version: Number(initialPage.version) + 1,
			contentJson: { content: expect.arrayContaining([expectedParagraph]) }
		});
		await expect(paragraph).toHaveText(TEXT.paragraph + suffix);
		await expect(paragraph.locator('strong')).toHaveCount(1);
		await expect(paragraph.locator('strong')).toHaveText(suffix.trim());
		await expect(blockAnchor(page, BLOCK_HEADING)).toHaveText(TEXT.heading);
		expect(saves).toHaveLength(1);
	});
});

test.describe('lane-c · a page the person may read and not change (docs-page-access → docs-page-view.tsx:600,798,1001)', () => {
	test('A · canWrite:false — read-only body, the no-write notice, and typing changes nothing', async ({
		page,
		fixture,
		mock,
		shield
	}) => {
		const sent = docsWritesSent(page);
		await openDocsPage(page, fixture, { canWrite: false });

		const editors = editableEditor(page);
		await expect(
			page.getByText(TEXT.noWriteAccess, { exact: true }),
			`the page must say docs.NO_WRITE_ACCESS_NOTICE (${await page.getByText(TEXT.noWriteAccess, { exact: true }).count()} found)`
		).toBeVisible({ timeout: 30_000 });
		await expect(
			notice(page, 'note', TEXT.noWriteAccess),
			`and it is the muted Notice, i.e. role="note" (docs-page-view.tsx:1309-1322)`
		).toHaveCount(1);
		await expect(
			page.getByText(TEXT.paragraph, { exact: true }),
			`the body is the read-only RichTextView, so its text is there (${await page.getByText(TEXT.paragraph, { exact: true }).count()})`
		).toHaveCount(1);
		await expect(
			editors,
			`a page the person may not change mounts no editable editor at all (docs-page-view.tsx:1115-1117 renders RichTextView instead; ${await editors.count()} found)`
		).toHaveCount(0);
		await expect(
			titleField(page).first(),
			`the title field is readOnly too (docs-page-view.tsx:1088)`
		).toHaveAttribute('readonly');

		const titleBefore = await titleField(page).first().inputValue();
		await tryTyping(page);
		const logged = await docsWritesLogged(mock);
		measure('A canWrite:false', {
			editors: await editors.count(),
			noWriteNotice: await notice(page, 'note', TEXT.noWriteAccess).count(),
			titleReadonly: await titleField(page).first().getAttribute('readonly'),
			titleBefore,
			titleAfter: await titleField(page).first().inputValue(),
			browserWrites: sent,
			mockWrites: logged
		});
		expect(sent, `typing into a read-only page sent a write (${JSON.stringify(sent)})`).toEqual([]);
		expect(logged, `and the mock was never asked to write this page (${JSON.stringify(logged)})`).toEqual([]);
		await expect(
			page.getByText(TEXT.paragraph, { exact: true }),
			`the body still reads as it was stored: nothing typed landed in it`
		).toHaveCount(1);
		await expect(
			titleField(page).first(),
			`the read-only title still holds the stored name: nothing typed landed there either`
		).toHaveValue(titleBefore);
		expect(
			shield.consoleErrors(),
			`the page reported console errors: ${shield.consoleErrors().join(' | ')}`
		).toEqual([]);
	});

	test('B · canWrite:true — the editable editor, and no such notice', async ({ page, fixture, mock, shield }) => {
		await openDocsPage(page, fixture, { canWrite: true });

		const editors = editableEditor(page);
		await expect(
			editors.first(),
			`a page the person may change opens its editor (${await editors.count()} found)`
		).toBeVisible({ timeout: 30_000 });
		await expect(
			notice(page, 'note', TEXT.noWriteAccess),
			`and says nothing about lacking write access`
		).toHaveCount(0);
		const title = titleField(page).first();
		measure('B canWrite:true', {
			editors: await editors.count(),
			noWriteNotice: await notice(page, 'note', TEXT.noWriteAccess).count(),
			titleReadonly: await title.getAttribute('readonly'),
			mockWrites: await docsWritesLogged(mock)
		});
		await expect(
			title,
			`the title field is writable (no readonly attribute = ${String(await title.getAttribute('readonly'))})`
		).not.toHaveAttribute('readonly');
		await expect(
			page.getByText(TEXT.paragraph, { exact: true }),
			`the stored text is in the editor, not in a read-only view`
		).toHaveCount(1);
		expect(
			shield.consoleErrors(),
			`the page reported console errors: ${shield.consoleErrors().join(' | ')}`
		).toEqual([]);
	});

	test('PDF export waits for a refused edit to be saved and downloads the recovered page', async ({
		page,
		fixture
	}) => {
		const documentPath = DOCS_BASE + '/' + PAGE_ID;
		const savePath = documentPath + '/content';
		const pdfPath = documentPath + '/export.pdf';
		const probePath = DOCS_PREFIX + '/exports/pdf';
		const paragraph = TEXT.paragraph + ' Ready for export.';
		// A one-page PDF containing “Ready for export.” served by the loopback export route.
		const pdf = Buffer.from(
			'JVBERi0xLjQKMSAwIG9iago8PCAvVHlwZSAvQ2F0YWxvZyAvUGFnZXMgMiAwIFIgPj4KZW5kb2JqCjIgMCBvYmoKPDwgL1R5cGUgL1BhZ2VzIC9Db3VudCAxIC9LaWRzIFszIDAgUl0gPj4KZW5kb2JqCjMgMCBvYmoKPDwgL1R5cGUgL1BhZ2UgL1BhcmVudCAyIDAgUiAvTWVkaWFCb3ggWzAgMCAxODAgODBdIC9SZXNvdXJjZXMgPDwgL0ZvbnQgPDwgL0YxIDQgMCBSID4+ID4+IC9Db250ZW50cyA1IDAgUiA+PgplbmRvYmoKNCAwIG9iago8PCAvVHlwZSAvRm9udCAvU3VidHlwZSAvVHlwZTEgL0Jhc2VGb250IC9IZWx2ZXRpY2EgPj4KZW5kb2JqCjUgMCBvYmoKPDwgL0xlbmd0aCA0OCA+PgpzdHJlYW0KQlQgL0YxIDEyIFRmIDEyIDYwIFRkIChSZWFkeSBmb3IgZXhwb3J0LikgVGogRVQKZW5kc3RyZWFtCmVuZG9iagp4cmVmCjAgNgowMDAwMDAwMDAwIDY1NTM1IGYgCjAwMDAwMDAwMDkgMDAwMDAgbiAKMDAwMDAwMDA1OCAwMDAwMCBuIAowMDAwMDAwMTE1IDAwMDAwIG4gCjAwMDAwMDAyNDAgMDAwMDAgbiAKMDAwMDAwMDMxMCAwMDAwMCBuIAp0cmFpbGVyCjw8IC9TaXplIDYgL1Jvb3QgMSAwIFIgPj4Kc3RhcnR4cmVmCjQwNwolJUVPRgo=',
			'base64'
		);
		const filename = 'planning-notes.pdf';
		const downloads: string[] = [];
		page.on('download', (download) => downloads.push(download.suggestedFilename()));
		let refuse = true;
		const initial = stubPageOf(fixture, { canWrite: true });
		let stored = initial;
		const events: string[] = [];
		const exported: URL[] = [];
		await stubDocsPage(page, fixture, { canWrite: true });
		await page.route(
			(url) =>
				url.origin === MOCK_API_ORIGIN && [documentPath, savePath, probePath, pdfPath].includes(url.pathname),
			async (route) => {
				const request = route.request();
				const url = new URL(request.url());
				if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS_HEADERS });
				if (url.pathname === probePath && request.method() === 'GET')
					return route.fulfill({ headers: CORS_HEADERS, json: { maxPages: 100 } });
				if (url.pathname === documentPath && request.method() === 'GET')
					return route.fulfill({ headers: CORS_HEADERS, json: stored });
				if (url.pathname === savePath && request.method() === 'PUT') {
					if (refuse) {
						events.push('refused');
						return route.fulfill({
							status: 500,
							headers: CORS_HEADERS,
							json: { statusCode: 500, message: 'Save temporarily unavailable' }
						});
					}
					const body = request.postDataJSON();
					events.push('saved');
					stored = {
						...stored,
						contentJson: body.contentJson,
						contentHtml: body.contentHtml,
						version: Number(stored.version) + 1,
						updatedAt: '2026-01-05T09:00:01.000Z'
					};
					return route.fulfill({ headers: CORS_HEADERS, json: stored });
				}
				if (url.pathname === pdfPath && request.method() === 'GET') {
					events.push('exported');
					exported.push(url);
					return route.fulfill({
						headers: {
							...CORS_HEADERS,
							'content-type': 'application/pdf',
							'access-control-expose-headers': 'content-disposition',
							'content-disposition': 'attachment; filename="' + filename + '"'
						},
						body: pdf
					});
				}
				return route.fallback();
			}
		);
		await signInAndVisit(page, fixture, '/docs/' + PAGE_ID);
		const editor = editableEditor(page);
		await editor.getByText(TEXT.paragraph, { exact: true }).click();
		await page.keyboard.press('End');
		await page.keyboard.insertText(' Ready for export.');
		await expect(page.getByText(EN_DOCS.SAVE_ERROR, { exact: true })).toBeVisible();
		const exportPage = async () => {
			await page.getByRole('button', { name: EN_DOCS.PAGE_MENU, exact: true }).click();
			await page.getByRole('menuitem', { name: EN_DOCS.EXPORT_PDF, exact: true }).click();
		};
		await exportPage();
		await expect(
			page.locator('[data-sonner-toast]').getByText(EN_DOCS.EXPORT_UNSAVED, { exact: true })
		).toBeVisible();
		expect(events).toContain('refused');
		expect(exported).toEqual([]);
		expect(downloads).toEqual([]);
		await expect(editor.getByText(paragraph, { exact: true })).toBeVisible();

		refuse = false;
		const [save] = await Promise.all([
			page.waitForResponse(
				(response) =>
					response.ok() &&
					response.request().method() === 'PUT' &&
					response.url() === MOCK_API_ORIGIN + savePath
			),
			page.getByRole('button', { name: EN_DOCS.RETRY, exact: true }).click()
		]);
		expect(save.request().postDataJSON()).toMatchObject({
			expectedUpdatedAt: initial.updatedAt,
			contentHtml: expect.stringContaining(paragraph)
		});
		expect(await save.json()).toMatchObject({
			id: PAGE_ID,
			version: Number(initial.version) + 1,
			updatedAt: stored.updatedAt,
			contentHtml: expect.stringContaining(paragraph)
		});
		await expect(page.getByRole('status').getByText(EN_DOCS.SAVED, { exact: true })).toBeVisible();
		expect(exported).toEqual([]);
		const [download] = await Promise.all([page.waitForEvent('download'), exportPage()]);
		expect(events.slice(events.indexOf('saved'))).toEqual(['saved', 'exported']);
		expect(exported.map((url) => Object.fromEntries(url.searchParams))).toEqual([
			{ organizationId: fixture.ids.organizationA, tenantId: fixture.ids.tenantA }
		]);
		expect(downloads).toEqual([filename]);
		const file = await download.path();
		if (!file) throw new Error('The PDF download has no local file');
		expect(readFileSync(file)).toEqual(pdf);
	});

	test('undoing an autosaved paragraph edit restores the original text after reload', async ({ page, fixture }) => {
		const { documentUrl, contentUrl, initialPage, editor, saves } = await openAutosavedDocument(page, fixture);
		const paragraph = (text: string) =>
			expect.objectContaining({
				type: 'paragraph',
				attrs: expect.objectContaining({ blockId: BLOCK_PARAGRAPH }),
				content: [{ type: 'text', text }]
			});
		const contentSave = () =>
			page.waitForResponse(
				(r) =>
					r.request().method() === 'PUT' && new URL(r.url()).origin + new URL(r.url()).pathname === contentUrl
			);
		const updated = TEXT.paragraph + ' More.';
		await editor.getByText(TEXT.paragraph, { exact: true }).click();
		await page.keyboard.press('End');
		const [first] = await Promise.all([contentSave(), page.keyboard.insertText(' More.')]);
		expect(first.ok()).toBe(true);
		const firstPage = await first.json();
		expect(firstPage.version).toBe(2);
		expect(firstPage.contentJson.content).toContainEqual(paragraph(updated));
		await expect(blockAnchor(page, BLOCK_PARAGRAPH)).toHaveText(updated);
		await expect(page.getByRole('status').getByText(EN_DOCS.SAVED, { exact: true })).toBeVisible();
		const [undo] = await Promise.all([contentSave(), page.keyboard.press('Control+z')]);
		expect(undo.ok()).toBe(true);
		const undone = await undo.json();
		expect(undone.version).toBe(3);
		expect(undone.contentJson.content).toContainEqual(paragraph(TEXT.paragraph));
		const [reloaded] = await Promise.all([
			page.waitForResponse(
				(r) =>
					r.request().method() === 'GET' &&
					new URL(r.url()).origin + new URL(r.url()).pathname === documentUrl
			),
			page.reload({ waitUntil: 'domcontentloaded' })
		]);
		expect(reloaded.ok()).toBe(true);
		expect(await reloaded.json()).toMatchObject({
			version: 3,
			updatedAt: undone.updatedAt,
			contentJson: { content: expect.arrayContaining([paragraph(TEXT.paragraph)]) }
		});
		await expect(blockAnchor(page, BLOCK_PARAGRAPH)).toHaveText(TEXT.paragraph);
		await expect(blockAnchor(page, BLOCK_HEADING)).toHaveText(TEXT.heading);
		expect(saves.map((save) => save.expectedUpdatedAt)).toEqual([initialPage.updatedAt, firstPage.updatedAt]);
	});

	test('an autosaved paragraph and its heading reopen from the saved document', async ({ page, fixture, shield }) => {
		const { documentUrl, initialPage, editor, saves } = await openAutosavedDocument(page, fixture);

		const addition = ' Ready for review.';
		const paragraph = TEXT.paragraph + addition;
		await editor.getByText(TEXT.paragraph, { exact: true }).click();
		await page.keyboard.press('End');
		await page.keyboard.insertText(addition);
		await expect(page.getByRole('status').getByText(EN_DOCS.SAVED, { exact: true })).toBeVisible();
		expect(saves).toHaveLength(1);
		expect(saves[0].expectedUpdatedAt).toBe(initialPage.updatedAt);
		expect(saves[0].contentHtml).toEqual(expect.stringContaining(paragraph));

		const [read] = await Promise.all([
			page.waitForResponse((response) => {
				const url = new URL(response.url());
				return response.request().method() === 'GET' && url.origin + url.pathname === documentUrl;
			}),
			page.reload({ waitUntil: 'domcontentloaded' })
		]);
		expect(read.ok()).toBe(true);
		const savedPage = await read.json();
		expect(savedPage.version).toBe(2);
		expect(savedPage.contentJson.content).toContainEqual(
			expect.objectContaining({
				type: 'paragraph',
				attrs: expect.objectContaining({ blockId: BLOCK_PARAGRAPH }),
				content: [expect.objectContaining({ type: 'text', text: paragraph })]
			})
		);
		await expect(blockAnchor(page, BLOCK_HEADING)).toHaveText(TEXT.heading);
		await expect(blockAnchor(page, BLOCK_PARAGRAPH)).toHaveText(paragraph);
		expect(saves).toHaveLength(1);
		expect(shield.consoleErrors()).toEqual([]);
	});

	test('a comment on selected text reopens from its highlight after reload', async ({ page, fixture }) => {
		const threadId = '71000000-0000-4000-8000-000000000003';
		const word = 'paragraph';
		const message = 'Could we clarify this wording?';
		const commentsPath = '/api/comment';
		const documentPath = `${DOCS_BASE}/${PAGE_ID}`;
		const anchorsPath = `${documentPath}/comment-anchors`;
		const rangePath = `${documentPath}/comments/${threadId}/anchor`;
		const scope = { tenantId: fixture.ids.tenantA, organizationId: fixture.ids.organizationA };
		const commentsRead = (url: URL) =>
			url.pathname === commentsPath &&
			url.searchParams.get('where[entity]') === 'Document' &&
			url.searchParams.get('where[entityId]') === PAGE_ID &&
			url.searchParams.get('where[tenantId]') === scope.tenantId &&
			url.searchParams.get('where[organizationId]') === scope.organizationId;
		const anchorsRead = (url: URL) =>
			url.pathname === anchorsPath &&
			url.searchParams.get('tenantId') === scope.tenantId &&
			url.searchParams.get('organizationId') === scope.organizationId;
		const comments: Record<string, unknown>[] = [];
		const anchors: Record<string, unknown>[] = [];
		const writes: Array<{ method: string; path: string; body: unknown }> = [];
		const stamp = { employeeId: fixture.ids.employee, createdByUserId: fixture.ids.user, parentId: null };
		await page.route(
			(url) => url.origin === MOCK_API_ORIGIN && [commentsPath, anchorsPath, rangePath].includes(url.pathname),
			async (route) => {
				const request = route.request();
				const method = request.method();
				const url = new URL(request.url());
				const path = url.pathname;
				if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS_HEADERS });
				if (method === 'GET' && commentsRead(url)) {
					return route.fulfill({ headers: CORS_HEADERS, json: { items: comments, total: comments.length } });
				}
				if (method === 'GET' && anchorsRead(url)) {
					return route.fulfill({
						headers: CORS_HEADERS,
						json: { documentId: PAGE_ID, revision: 1, live: false, items: anchors }
					});
				}
				if (path === commentsPath && method === 'POST') {
					const body = request.postDataJSON();
					writes.push({ method, path, body });
					const comment = { ...body, ...stamp, id: threadId, createdAt: '2026-01-05T10:00:00Z' };
					comments.push(comment);
					return route.fulfill({ status: 201, headers: CORS_HEADERS, json: comment });
				}
				if (path === rangePath && method === 'PUT') {
					const body = request.postDataJSON();
					writes.push({ method, path, body });
					const { blockId, start, end, quote, prefix, suffix } = body;
					const anchor = {
						commentId: threadId,
						documentId: PAGE_ID,
						blockId,
						start,
						end,
						quote,
						prefix,
						suffix,
						position: { status: 'exact', method: 'offsets', blockId, start, end, text: quote }
					};
					anchors.push(anchor);
					return route.fulfill({ headers: CORS_HEADERS, json: anchor });
				}
				return route.fallback();
			}
		);
		await openDocsPage(page, fixture, { canWrite: true });
		const paragraph = blockAnchor(page, BLOCK_PARAGRAPH);
		await expect(paragraph).toHaveText(TEXT.paragraph);
		await paragraph.click();
		await page.keyboard.press('Home');
		await page.keyboard.press('Control+ArrowRight');
		// Wait for Chrome to deliver the final selection to the editor before invoking a separate command.
		const selectionChanged = page.evaluate(
			(expected) =>
				new Promise<void>((resolve) => {
					const onChange = () => {
						if (document.getSelection()?.toString() !== expected) return;
						document.removeEventListener('selectionchange', onChange);
						resolve();
					};
					document.addEventListener('selectionchange', onChange);
				}),
			word
		);
		for (let i = 0; i < word.length; i++) await page.keyboard.press('Shift+ArrowRight');
		await selectionChanged;
		expect(await page.evaluate(() => getSelection()?.toString())).toBe(word);
		await page.keyboard.press('Control+Alt+m');
		const panel = page.getByRole('complementary', { name: EN_DOCS.COMMENTS, exact: true });
		await expect(panel.getByText(word, { exact: true })).toBeVisible();
		const composer = panel.getByPlaceholder(EN_DOCS.COMMENT_ON_SELECTION_PLACEHOLDER);
		await composer.fill(message);
		const [posted, placed] = await Promise.all([
			page.waitForResponse(
				(response) =>
					response.request().method() === 'POST' && response.url() === MOCK_API_ORIGIN + commentsPath
			),
			page.waitForResponse(
				(response) => response.request().method() === 'PUT' && response.url() === MOCK_API_ORIGIN + rangePath
			),
			composer.press('Control+Enter')
		]);
		expect(posted.status()).toBe(201);
		expect(placed.ok()).toBe(true);
		const highlight = paragraph.locator(`[data-thread-range="${threadId}"]`);
		await expect(highlight).toHaveText(word);
		const range = { blockId: BLOCK_PARAGRAPH, start: 6, end: 15, quote: word, prefix: 'Probe ', suffix: ' text.' };
		const otherMessage = 'A separate point about the whole block';
		const otherId = '71000000-0000-4000-8000-000000000004';
		// Another member opens a newer thread on this block while the first member reloads.
		comments.push({
			id: otherId,
			entity: 'Document',
			entityId: PAGE_ID,
			comment: `[[block:${BLOCK_PARAGRAPH}]]\n${otherMessage}`,
			employeeId: fixture.ids.teammateEmployee,
			createdByUserId: fixture.ids.teammateUser,
			parentId: null,
			createdAt: '2026-01-05T10:01:00Z'
		});
		const readFromDocument = async (matches: (url: URL) => boolean) => {
			const request = await page.waitForRequest((request) => {
				const url = new URL(request.url());
				return (
					request.frame() === page.mainFrame() &&
					request.method() === 'GET' &&
					url.origin === MOCK_API_ORIGIN &&
					matches(url)
				);
			});
			const response = await request.response();
			if (!response?.ok()) throw new Error(`The reloaded document could not read ${request.url()}`);
			return response.json();
		};
		const [[read, threads]] = await Promise.all([
			page
				.waitForEvent('framenavigated', (frame) => frame === page.mainFrame())
				.then(() => Promise.all([readFromDocument(anchorsRead), readFromDocument(commentsRead)])),
			page.reload({ waitUntil: 'domcontentloaded' })
		]);
		expect(read).toMatchObject({ documentId: PAGE_ID, items: [{ commentId: threadId, ...range }] });
		expect(threads).toMatchObject({ items: [{ id: threadId }, { id: otherId }] });
		await expect(highlight).toHaveText(word);
		await expect(panel).toBeHidden();
		await highlight.click();
		const selected = panel.locator(`[data-thread-id="${threadId}"]`);
		await expect(selected.getByText(message, { exact: true })).toBeVisible();
		await expect(selected.getByText(word, { exact: true })).toBeVisible();
		await expect(panel.getByText(otherMessage, { exact: true })).toBeVisible();
		await expect(highlight).toHaveClass(/\bdocs-comment-range-active\b/);
		expect(writes).toEqual([
			{
				method: 'POST',
				path: commentsPath,
				body: {
					...scope,
					entity: 'Document',
					entityId: PAGE_ID,
					entityName: PAGE_NAME,
					comment: `[[block:${BLOCK_PARAGRAPH}]]\n${message}`
				}
			},
			{ method: 'PUT', path: rangePath, body: { ...scope, ...range } }
		]);
	});

	test('reopening a resolved document discussion keeps its reply with the original thread', async ({
		page,
		fixture,
		shield
	}) => {
		const root = {
			id: '71000000-0000-4000-8000-000000000001',
			entity: 'Document',
			entityId: PAGE_ID,
			comment: 'Review the revised schedule',
			createdAt: '2026-01-05T10:00:00.000Z',
			employeeId: fixture.ids.employee,
			createdByUserId: fixture.ids.user,
			parentId: null
		};
		const reply = {
			...root,
			id: '72000000-0000-4000-8000-000000000002',
			parentId: root.id,
			employeeId: fixture.ids.teammateEmployee,
			createdByUserId: fixture.ids.teammateUser,
			comment: 'The revised dates work for me',
			createdAt: '2026-01-05T10:05:00.000Z'
		};
		let resolution: { resolved: boolean; resolvedAt: string | null } = { resolved: false, resolvedAt: null };
		const writes: Array<{ method: string; path: string; body: unknown }> = [];
		const commentsPath = '/api/comment';
		const rootPath = `${commentsPath}/${root.id}`;
		await page.route(
			(url) =>
				url.origin === MOCK_API_ORIGIN &&
				(url.pathname === commentsPath || url.pathname.startsWith(commentsPath + '/')),
			async (route) => {
				const request = route.request();
				const method = request.method();
				const url = new URL(request.url());
				if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS_HEADERS });
				if (method === 'GET') {
					if (
						url.pathname !== commentsPath ||
						url.searchParams.get('where[entity]') !== 'Document' ||
						url.searchParams.get('where[entityId]') !== PAGE_ID
					)
						return route.fallback();
					return route.fulfill({
						headers: CORS_HEADERS,
						json: { items: [{ ...root, ...resolution }, reply], total: 2 }
					});
				}
				const body = request.postDataJSON();
				writes.push({ method, path: url.pathname, body });
				if (method !== 'PUT' || url.pathname !== rootPath) return route.fallback();
				resolution = { resolved: body.resolved, resolvedAt: body.resolvedAt };
				return route.fulfill({ headers: CORS_HEADERS, json: { ...root, ...resolution } });
			}
		);

		await openDocsPage(page, fixture, { canWrite: true });
		const commentsButton = page.getByRole('button', { name: EN_DOCS.COMMENTS, exact: true });
		await commentsButton.click();
		const panel = page.getByRole('complementary', { name: EN_DOCS.COMMENTS, exact: true });
		const openTab = panel.getByRole('tab').filter({ hasText: EN_DOCS.COMMENTS_OPEN });
		const resolvedTab = panel.getByRole('tab').filter({ hasText: EN_DOCS.COMMENTS_RESOLVED });
		const thread = panel.locator(`[data-thread-id="${root.id}"]`);
		const resolve = thread.getByRole('button', { name: EN_DOCS.COMMENT_RESOLVE, exact: true });
		await expect(thread.getByText(reply.comment, { exact: true })).toBeVisible();
		await resolve.click();
		await expect(resolvedTab).toContainText('1');
		await resolvedTab.click();
		await expect(thread.getByText(root.comment, { exact: true })).toBeVisible();
		await expect(thread.getByText(reply.comment, { exact: true })).toBeVisible();
		await thread.getByRole('button', { name: EN_DOCS.COMMENT_REOPEN, exact: true }).click();
		await expect(openTab).toContainText('1');

		await page.reload({ waitUntil: 'domcontentloaded' });
		await commentsButton.click();
		await expect(openTab).toHaveAttribute('aria-selected', 'true');
		await expect(resolvedTab).toContainText('0');
		await expect(resolve).toBeVisible();
		await expect(thread.getByText(root.comment, { exact: true })).toBeVisible();
		await expect(thread.getByText(reply.comment, { exact: true })).toBeVisible();
		expect(writes).toMatchObject([
			{
				method: 'PUT',
				path: rootPath,
				body: { resolved: true, resolvedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/) }
			},
			{ method: 'PUT', path: rootPath, body: { resolved: false, resolvedAt: null } }
		]);
		expect(shield.consoleErrors()).toEqual([]);
	});

	test('C · canWrite absent (a platform that predates the field) — editable, and no such notice', async ({
		page,
		fixture,
		mock,
		shield
	}) => {
		await openDocsPage(page, fixture, { canWrite: 'absent' });

		const editors = editableEditor(page);
		await expect(
			editors.first(),
			`isPageWithoutWriteAccess (core/lib/utils/docs-page-access.ts:9-11) counts only an explicit false, so the page opens editable as before (${await editors.count()} editors)`
		).toBeVisible({ timeout: 30_000 });
		await expect(
			notice(page, 'note', TEXT.noWriteAccess),
			`and no notice is shown for a field the platform never sent`
		).toHaveCount(0);
		measure('C canWrite absent', {
			editors: await editors.count(),
			noWriteNotice: await notice(page, 'note', TEXT.noWriteAccess).count(),
			titleReadonly: await titleField(page).first().getAttribute('readonly'),
			mockWrites: await docsWritesLogged(mock)
		});
		await expect(titleField(page).first(), 'and the title field stays writable').not.toHaveAttribute('readonly');
		expect(
			shield.consoleErrors(),
			`the page reported console errors: ${shield.consoleErrors().join(' | ')}`
		).toEqual([]);
	});

	test('D · canWrite:false + isLocked — the locked notice says it, the no-write notice stays out', async ({
		page,
		fixture,
		mock,
		shield
	}) => {
		await openDocsPage(page, fixture, { canWrite: false, isLocked: true });

		await expect(
			notice(page, 'note', TEXT.locked).first(),
			`the locked page says docs.LOCKED_NOTICE (${await notice(page, 'note', TEXT.locked).count()})`
		).toBeVisible({ timeout: 30_000 });
		measure('D canWrite:false + isLocked', {
			lockedNotice: await notice(page, 'note', TEXT.locked).count(),
			noWriteNotice: await notice(page, 'note', TEXT.noWriteAccess).count(),
			editors: await editableEditor(page).count(),
			mockWrites: await docsWritesLogged(mock)
		});
		await expect(
			notice(page, 'note', TEXT.noWriteAccess),
			`docs-page-view.tsx:1001 keeps docs.NO_WRITE_ACCESS_NOTICE out when the page is locked, so the person is told once`
		).toHaveCount(0);
		await expect(
			editableEditor(page),
			'and the page is still read-only (a locked page was read-only before #5723)'
		).toHaveCount(0);
		expect(
			shield.consoleErrors(),
			`the page reported console errors: ${shield.consoleErrors().join(' | ')}`
		).toEqual([]);
	});

	test('E · canWrite:false + isArchived — the trash notice and its Restore, no no-write notice', async ({
		page,
		fixture,
		mock,
		shield
	}) => {
		await openDocsPage(page, fixture, { canWrite: false, isArchived: true });

		const trash = notice(page, 'alert', TEXT.inTrash);
		await expect(
			trash.first(),
			`a trashed page says docs.IN_TRASH_NOTICE as the warning Notice, i.e. role="alert" (${await trash.count()})`
		).toBeVisible({ timeout: 30_000 });
		await expect(
			trash.first().getByRole('button', { name: TEXT.restore, exact: true }),
			`with its Restore button beside the sentence (docs-page-view.tsx:987-994)`
		).toHaveCount(1);
		measure('E canWrite:false + isArchived', {
			trashNotice: await trash.count(),
			noWriteNotice: await notice(page, 'note', TEXT.noWriteAccess).count(),
			editors: await editableEditor(page).count(),
			mockWrites: await docsWritesLogged(mock)
		});
		await expect(
			notice(page, 'note', TEXT.noWriteAccess),
			'docs-page-view.tsx:1001 keeps the no-write notice out of a trashed page too'
		).toHaveCount(0);
		await expect(editableEditor(page), 'and a trashed page is read-only').toHaveCount(0);
		expect(
			shield.consoleErrors(),
			`the page reported console errors: ${shield.consoleErrors().join(' | ')}`
		).toEqual([]);
	});

	test('a copied block link highlights the same paragraph when opened with read access', async ({
		page,
		context,
		fixture
	}) => {
		await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: APP_ORIGIN });
		await openDocsPage(page, fixture, { canWrite: true });
		const source = blockAnchor(page, BLOCK_PARAGRAPH);
		await expect(source).toHaveText(TEXT.paragraph);
		await source.click();
		await page.keyboard.press('Home');
		await page.keyboard.press('Shift+End');
		expect(await page.evaluate(() => getSelection()?.toString())).toBe(TEXT.paragraph);
		await page.getByRole('button', { name: EN_DOCS.COPY_BLOCK_LINK, exact: true }).click();
		await expect(page.getByText(EN_DOCS.LINK_COPIED, { exact: true })).toBeVisible();
		const copied = await page.evaluate(() => navigator.clipboard.readText());
		expect(
			copied === `${APP_ORIGIN}/docs/${PAGE_ID}?block=${BLOCK_PARAGRAPH}`,
			'Clipboard contains the selected paragraph link'
		).toBe(true);

		const reader = await context.newPage();
		await stubDocsPage(reader, fixture, { canWrite: false });
		const documentRead = reader.waitForResponse(
			(response) =>
				response.request().method() === 'GET' &&
				response.url().split('?')[0] === `${MOCK_API_ORIGIN}${DOCS_BASE}/${PAGE_ID}`
		);
		await reader.goto(copied, { waitUntil: 'domcontentloaded' });
		const target = blockAnchor(reader, BLOCK_PARAGRAPH);
		const fresh = await documentRead;
		expect(fresh.status()).toBe(200);
		// The highlight lasts four seconds. Check each rendered frame once the reader receives the document.
		await reader.waitForFunction(
			(id) => {
				const marked = document.querySelectorAll(
					'.docs-active-block[data-block-id], .docs-active-block[data-blockid]'
				);
				return (
					marked.length === 1 &&
					(marked[0].getAttribute('data-block-id') ?? marked[0].getAttribute('data-blockid')) === id
				);
			},
			BLOCK_PARAGRAPH,
			{ polling: 'raf', timeout: 15_000 }
		);
		await expect(target).toHaveText(TEXT.paragraph);
		await expect(target).toBeInViewport();
		expect(await fresh.json()).toMatchObject({ id: PAGE_ID, canWrite: false });
		await expect(notice(reader, 'note', TEXT.noWriteAccess)).toBeVisible();
		await expect(editableEditor(reader)).toHaveCount(0);
	});

	test('F · canWrite:false with anchored blocks — the read-only body keeps its block links (217661ac8)', async ({
		page,
		fixture,
		mock,
		shield
	}) => {
		await openDocsPage(page, fixture, { canWrite: false });

		const heading = blockAnchor(page, BLOCK_HEADING);
		const paragraph = blockAnchor(page, BLOCK_PARAGRAPH);
		await expect(
			heading.first(),
			`the stored HTML carried no anchor for this block, so the read-only body must render it from the JSON ` +
				`(docs-page-view.tsx:605-617 → docs-editor-html.ts:14-24): ${await heading.count()} element(s) for ${BLOCK_HEADING}`
		).toBeVisible({ timeout: 30_000 });
		const anchors = page.locator('[data-block-id], [data-blockid]');
		measure('F canWrite:false, anchored body', {
			anchors: await anchors.count(),
			ids: await anchors.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-block-id'))),
			editors: await editableEditor(page).count(),
			mockWrites: await docsWritesLogged(mock)
		});
		await expect(
			paragraph,
			`both blocks keep their anchor (${await paragraph.count()} for ${BLOCK_PARAGRAPH})`
		).toHaveCount(1);
		await expect(
			anchors,
			`exactly the two anchors of the stored page, and no other (${await anchors.count()})`
		).toHaveCount(2);
		// The anchor is what a `?block=` link points at: blockSelectorOf (docs-page-view.tsx:114-117) is the same selector.
		expect(
			await anchors.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-block-id'))),
			"the anchors in the read-only body are the page's own block ids"
		).toEqual([BLOCK_HEADING, BLOCK_PARAGRAPH]);
		await expect(
			editableEditor(page),
			'while the page stays read-only — the anchors are kept without giving the person an editor'
		).toHaveCount(0);
		expect(
			shield.consoleErrors(),
			`the page reported console errors: ${shield.consoleErrors().join(' | ')}`
		).toEqual([]);
	});
});

test.describe('lane-c · a platform that never answered canWrite refuses the save (docs-page-access.ts:4-7)', () => {
	// No `shield` here on purpose: the refusal logs itself twice (see the header), which is the app naming a refusal.
	test('G · canWrite absent + PUT …/content refused 403 — the person is told the save was refused, in their own words', async ({
		page,
		fixture,
		mock
	}) => {
		const contentPath = `${DOCS_BASE}/${PAGE_ID}/content`;
		// The refusal comes from the mock (its route handler is skipped for an armed path), so its log carries it.
		await openDocsPage(page, fixture, { canWrite: 'absent' }, { fails: { [contentPath]: 403 } });

		await expect(
			editableEditor(page).first(),
			'the page opened editable, because the platform never said it may not be written'
		).toBeVisible({ timeout: 30_000 });
		// Only the body: the title's own save (docs-page-view.tsx:643-660 → PUT …/documents/<id>) is not armed, so
		// typing there would send a write this case does not need.
		await tryTyping(page, { intoTitle: false });

		const refusal = notice(page, 'alert', TEXT.saveForbidden);
		await expect(
			refusal.first(),
			`the refused save says docs.SAVE_FORBIDDEN (docs-page-view.tsx:1040-1042, autosave 'forbidden' from the 403 at ` +
				`use-docs-autosave.ts:365); the page says ${await page
					.locator('article')
					.innerText()
					.then((text) => text.replace(/\s+/g, ' ').trim().slice(0, 200))}`
		).toBeVisible({ timeout: 30_000 });
		const refusedSaves = (await mock.calls(contentPath)).filter((call) => call.status === 403);
		measure('G canWrite absent + 403 save', {
			refusals: refusedSaves.length,
			saveForbiddenNotice: await refusal.count(),
			noWriteNotice: await notice(page, 'note', TEXT.noWriteAccess).count(),
			notSavedLabel: await page.getByRole('status').filter({ hasText: TEXT.notSaved }).count(),
			editors: await editableEditor(page).count()
		});
		expect(
			refusedSaves.length,
			`the save reached the mock exactly once and was refused there (${JSON.stringify(await mock.calls(contentPath))})`
		).toBe(1);
		await expect(
			notice(page, 'note', TEXT.noWriteAccess),
			'no read-only notice is shown: the platform never answered canWrite, so the refusal is the only thing the person is told'
		).toHaveCount(0);
		await expect(
			page.getByRole('status').filter({ hasText: TEXT.notSaved }).first(),
			`and the toolbar says ${JSON.stringify(TEXT.notSaved)} beside the save state (docs-page-view.tsx:1291-1300)`
		).toHaveCount(1);
		await expect(
			editableEditor(page),
			'the editor stays open with the text in it, so nothing typed here is lost'
		).toHaveCount(1);
		// The block it was typed into now reads "Probe paragraph text. typed by the probe", which is the point: the
		// refused save left the text where it was typed (an exact match on the stored sentence is gone by then).
		await expect(
			editableEditor(page).first(),
			'the editor still holds the stored sentence it was typed onto'
		).toContainText(TEXT.paragraph);
		await expect(editableEditor(page).first(), `and the typed text itself (${TYPED_INTO_BODY})`).toContainText(
			TYPED_INTO_BODY
		);
	});
});

test('the document outline jumps to the correct section after an empty heading', async ({ page, fixture }) => {
	await page.setViewportSize({ width: 1500, height: 900 });
	const sections = [
		{ label: 'Start', level: 1 },
		{ label: '', level: 2 },
		{ label: 'Delivery notes', level: 2 }
	];
	const paragraphs = Array.from({ length: 45 }, (_, i) => 'Document paragraph ' + (i + 1));
	const contentJson = {
		type: 'doc',
		content: sections.flatMap(({ label, level }) => [
			{ type: 'heading', attrs: { level }, content: label ? [{ type: 'text', text: label }] : [] },
			...paragraphs.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] }))
		])
	};
	const contentHtml = sections
		.map(
			({ label, level }) =>
				'<h' +
				level +
				'>' +
				label +
				'</h' +
				level +
				'>' +
				paragraphs.map((text) => '<p>' + text + '</p>').join('')
		)
		.join('');
	await stubDocsPage(page, fixture, { canWrite: false });
	const documentUrl = MOCK_API_ORIGIN + DOCS_BASE + '/' + PAGE_ID;
	await page.route(
		(url) => url.origin + url.pathname === documentUrl,
		(route) => {
			if (route.request().method() !== 'GET') return route.fallback();
			return route.fulfill({
				status: 200,
				headers: CORS_HEADERS,
				json: { ...stubPageOf(fixture, { canWrite: false }), contentJson, contentHtml }
			});
		}
	);
	await signInAndVisit(page, fixture, '/docs/' + PAGE_ID);
	const outline = page.getByRole('navigation', { name: 'On this page', exact: true });
	await expect(outline.getByRole('button')).toHaveText(['Start', 'Delivery notes']);
	const article = page.getByRole('article');
	const start = article.getByRole('heading', { name: 'Start', exact: true });
	const target = article.getByRole('heading', { name: 'Delivery notes', exact: true });
	const unnamed = article.getByRole('heading', { level: 2, name: '', exact: true });
	await expect(unnamed).toHaveCount(1);
	await expect(start).toBeInViewport();
	await expect(target).not.toBeInViewport();
	await outline.getByRole('button', { name: 'Delivery notes', exact: true }).click();
	await expect(target).toBeInViewport({ ratio: 1 });
	await expect(start).not.toBeInViewport();
	await expect(unnamed).not.toBeInViewport();
	await outline.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(start).toBeInViewport({ ratio: 1 });
	await expect(target).not.toBeInViewport();
	await expect(page).toHaveURL(new RegExp('/docs/' + PAGE_ID + '$'));
});

test('checking off one document action item preserves the unfinished item after reload', async ({ page, fixture }) => {
	const { documentUrl, contentUrl, editor } = await openAutosavedDocument(page, fixture);
	const names = ['Review the draft', 'Send the summary'];
	const item = (text: string, checked: boolean) =>
		expect.objectContaining({
			type: 'taskItem',
			attrs: expect.objectContaining({ checked }),
			content: [expect.objectContaining({ type: 'paragraph', content: [{ type: 'text', text }] })]
		});
	const expectedList = (checked: boolean) =>
		expect.objectContaining({ type: 'taskList', content: [item(names[0], checked), item(names[1], false)] });
	const paragraph = blockAnchor(page, BLOCK_PARAGRAPH);
	await paragraph.click();
	await page.keyboard.press('Control+End');
	await expect
		.poll(() =>
			paragraph.evaluate((node) => {
				const caret = window.getSelection();
				return (
					caret?.isCollapsed &&
					caret.focusNode === node.lastChild &&
					caret.focusOffset === node.textContent?.length
				);
			})
		)
		.toBe(true);
	await page.keyboard.press('Enter');
	const nextParagraph = paragraph.locator('+ p');
	await expect(nextParagraph).toBeEmpty();
	await expect
		.poll(() => nextParagraph.evaluate((node) => node.contains(window.getSelection()?.focusNode ?? null)))
		.toBe(true);
	await page.keyboard.type('[ ] ');
	await page.keyboard.insertText(names[0]);
	await page.keyboard.press('Enter');
	await page.keyboard.insertText(names[1]);
	const boxes = editor.getByRole('checkbox');
	const firstBox = editor.getByRole('checkbox', { name: 'Task item checkbox for ' + names[0], exact: true });
	const secondBox = editor.getByRole('checkbox', { name: 'Task item checkbox for ' + names[1], exact: true });
	await expect(boxes).toHaveCount(2);
	await expect(firstBox).not.toBeChecked();
	await expect(secondBox).not.toBeChecked();
	const firstChecked = page.waitForResponse((resp) => {
		if (resp.request().method() !== 'PUT' || resp.url().split('?')[0] !== contentUrl) return false;
		const blocks = resp.request().postDataJSON().contentJson.content as Array<{
			type: string;
			content?: Array<{ attrs?: { checked?: boolean } }>;
		}>;
		return blocks.find((block) => block.type === 'taskList')?.content?.[0]?.attrs?.checked === true;
	});
	await firstBox.check({ timeout: 15000 });
	const saved = await firstChecked;
	expect(saved.status()).toBe(200);
	expect(saved.request().postDataJSON().contentJson.content).toContainEqual(expectedList(true));
	const stored = await saved.json();
	await expect(secondBox).not.toBeChecked();
	const fresh = page
		.waitForEvent('framenavigated', (frame) => frame === page.mainFrame())
		.then(() =>
			page.waitForRequest(
				(req) =>
					req.method() === 'GET' &&
					req.frame() === page.mainFrame() &&
					req.url().split('?')[0] === documentUrl
			)
		);
	await page.reload({ waitUntil: 'domcontentloaded' });
	const read = await (await fresh).response();
	expect(read?.status()).toBe(200);
	expect(await read!.json()).toMatchObject({
		version: stored.version,
		updatedAt: stored.updatedAt,
		contentJson: { content: expect.arrayContaining([expectedList(true)]) }
	});
	await expect(editor.getByRole('listitem').getByRole('paragraph')).toHaveText(names);
	await expect(firstBox).toBeChecked();
	await expect(secondBox).not.toBeChecked();
});

test('opening a formatted document task link shows the task without leaving the document', async ({
	page,
	fixture
}) => {
	const taskHref = '/task/' + fixture.ids.task;
	const link = { type: 'link', attrs: { href: taskHref } };
	const contentJson = {
		type: 'doc',
		content: [
			{
				type: 'paragraph',
				attrs: { blockId: BLOCK_PARAGRAPH },
				content: [
					{ type: 'text', text: 'Read the ', marks: [link] },
					{ type: 'text', text: 'brief', marks: [link, { type: 'bold' }] }
				]
			}
		]
	};
	const writes = docsWritesSent(page);
	await stubDocsPage(page, fixture, { canWrite: true });
	await page.route(
		(url) => url.origin === MOCK_API_ORIGIN && url.pathname === DOCS_BASE + '/' + PAGE_ID,
		async (route) => {
			if (route.request().method() !== 'GET') return route.fallback();
			const response = await route.fetch();
			return route.fulfill({
				response,
				status: 200,
				json: {
					...stubPageOf(fixture, { canWrite: true }),
					contentJson,
					contentHtml: `<p><a href="${taskHref}">Read the <strong>brief</strong></a></p>`
				}
			});
		}
	);
	await signInAndVisit(page, fixture, '/docs/' + PAGE_ID);
	const editor = editableEditor(page);
	const chip = editor.locator('button.docs-task-chip[data-task-id="' + fixture.ids.task + '"]');
	const taskLink = 'a[href="' + taskHref + '"]';
	const boldWord = editor.locator(taskLink + ' strong, strong ' + taskLink);
	await expect(editor).toContainText('Read the brief');
	await expect(boldWord).toHaveText('brief');
	await expect(chip).toHaveCount(1);
	await expect(chip).toHaveAccessibleName(/Open task/);
	await chip.click();
	const fullPage = page.getByRole('link', { name: 'Open full page', exact: true });
	const drawer = page.getByRole('dialog').filter({ has: fullPage });
	await expect(
		drawer.getByRole('heading', { level: 1 }).getByRole('button', { name: fixture.names.task, exact: true })
	).toBeVisible();
	await expect(fullPage).toHaveAttribute('href', taskHref);
	await page.keyboard.press('Escape');
	await expect(drawer).toBeHidden();
	await expect(page).toHaveURL((url) => url.pathname.endsWith('/docs/' + PAGE_ID));
	await expect(chip).toBeVisible();
	await expect(boldWord).toBeVisible();
	expect(writes).toEqual([]);
});

test('a stale link to a removed block explains what is missing and keeps the document readable', async ({
	page,
	fixture,
	mock
}) => {
	const missingId = 'c9353a0c-6e4a-48a6-8a5e-bcfb3a5db99a';
	const detailPath = `/docs/${encodeURIComponent(PAGE_ID)}`;
	const detailApi = `${MOCK_API_ORIGIN}${DOCS_BASE}/${PAGE_ID}`;
	await stubDocsPage(page, fixture, { canWrite: false });
	const [read] = await Promise.all([
		page.waitForResponse(
			(response) =>
				response.request().method() === 'GET' &&
				response.request().frame() === page.mainFrame() &&
				response.url().split('?')[0] === detailApi &&
				new URL(page.url()).pathname === detailPath
		),
		expect(page.locator('[data-sonner-toast]').getByText(EN_DOCS.BLOCK_NOT_FOUND, { exact: true })).toBeVisible({
			timeout: 45_000
		}),
		signInAndVisit(page, fixture, `${detailPath}?block=${missingId}`, { scenario: {} })
	]);
	expect(read.status()).toBe(200);
	expect(await read.json()).toMatchObject({ id: PAGE_ID, canWrite: false });
	await expect(blockAnchor(page, missingId)).toHaveCount(0);
	const heading = blockAnchor(page, BLOCK_HEADING);
	const paragraph = blockAnchor(page, BLOCK_PARAGRAPH);
	await expect(heading).toHaveText(TEXT.heading);
	await expect(paragraph).toHaveText(TEXT.paragraph);
	await expect(heading).toBeVisible();
	await expect(paragraph).toBeVisible();
	await expect(notice(page, 'note', TEXT.noWriteAccess)).toBeVisible();
	expect(await docsWritesLogged(mock)).toEqual([]);
});

test('pasting a two-line document title saves one line and preserves the page body', async ({
	page,
	fixture,
	context
}) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: APP_ORIGIN });
	await stubDocsPage(page, fixture, { canWrite: true });
	const original = stubPageOf(fixture, { canWrite: true });
	const docUrl = MOCK_API_ORIGIN + DOCS_BASE + '/' + PAGE_ID;
	let name = PAGE_NAME;
	const writes: Array<{ url: string; body: unknown }> = [];
	page.on('request', (req) => {
		if (req.url().startsWith(docUrl) && req.method() === 'PUT')
			writes.push({ url: req.url().split('?')[0], body: req.postDataJSON() });
	});
	await page.route(
		(url) => url.origin + url.pathname === docUrl,
		async (route) => {
			const req = route.request();
			if (req.method() === 'PUT') {
				const body = req.postDataJSON();
				if (typeof body?.name !== 'string')
					return route.fulfill({
						status: 422,
						headers: CORS_HEADERS,
						json: { message: 'Document name required' }
					});
				name = body.name;
			} else if (req.method() !== 'GET') return route.fallback();
			return route.fulfill({ headers: CORS_HEADERS, json: { ...original, name } });
		}
	);
	await signInAndVisit(page, fixture, '/docs/' + PAGE_ID);
	const title = titleField(page);
	await expect(title).toHaveValue(PAGE_NAME);
	await expect(editableEditor(page).getByText(TEXT.paragraph, { exact: true })).toBeVisible();
	await page.evaluate((value) => navigator.clipboard.writeText(value), 'Sprint review\n  action items');
	await title.click();
	await page.keyboard.press('Control+A');
	const savedName = 'Sprint review action items';
	const [answer] = await Promise.all([
		page.waitForResponse((resp) => resp.request().method() === 'PUT' && resp.url().split('?')[0] === docUrl),
		page.keyboard.press('Control+V')
	]);
	expect(answer.ok()).toBe(true);
	const expectedBody = { name: savedName, organizationId: fixture.ids.organizationA, tenantId: fixture.ids.tenantA };
	expect(answer.request().postDataJSON()).toEqual(expectedBody);
	await expect(title).toHaveValue(savedName);
	let reloaded = false;
	page.on('framenavigated', (frame) => {
		if (frame === page.mainFrame()) reloaded = true;
	});
	const fresh = page.waitForRequest(
		(req) =>
			reloaded && req.frame() === page.mainFrame() && req.method() === 'GET' && req.url().split('?')[0] === docUrl
	);
	await page.reload({ waitUntil: 'domcontentloaded' });
	const read = await (await fresh).response();
	expect(read?.ok()).toBe(true);
	expect(await read?.json()).toMatchObject({
		id: PAGE_ID,
		name: savedName,
		contentJson: original.contentJson,
		contentHtml: original.contentHtml
	});
	await expect(title).toHaveValue(savedName);
	await expect(editableEditor(page).getByText(TEXT.paragraph, { exact: true })).toBeVisible();
	expect(writes).toEqual([{ url: docUrl, body: expectedBody }]);
});

test('downloading Markdown recovers a document edit after its save is refused', async ({ page, fixture }) => {
	const documentUrl = MOCK_API_ORIGIN + DOCS_BASE + '/' + PAGE_ID;
	const saveUrl = documentUrl + '/content';
	const paragraph = TEXT.paragraph + ' Bring the prototype.';
	const saveStatuses: number[] = [];
	page.on('response', (resp) => {
		if (resp.url() === saveUrl && resp.request().method() === 'PUT') saveStatuses.push(resp.status());
	});
	await page.route(
		(url) => url.origin + url.pathname === saveUrl,
		(route) => {
			if (route.request().method() !== 'PUT') return route.fallback();
			return route.fulfill({
				status: 500,
				headers: CORS_HEADERS,
				json: { statusCode: 500, message: 'Save temporarily unavailable' }
			});
		}
	);
	await openDocsPage(page, fixture, { canWrite: true });
	const editor = editableEditor(page);
	await editor.getByText(TEXT.paragraph, { exact: true }).click();
	await page.keyboard.press('End');
	const [refused] = await Promise.all([
		page.waitForResponse((resp) => resp.url() === saveUrl && resp.request().method() === 'PUT'),
		page.keyboard.insertText(' Bring the prototype.')
	]);
	expect(refused.status()).toBe(500);
	expect(refused.request().postDataJSON()).toMatchObject({
		organizationId: fixture.ids.organizationA,
		tenantId: fixture.ids.tenantA,
		contentHtml: expect.stringContaining(paragraph)
	});
	await expect(page.getByText(EN_DOCS.SAVE_ERROR, { exact: true })).toBeVisible();
	await expect(editor.getByText(paragraph, { exact: true })).toBeVisible();
	await page.getByRole('button', { name: EN_DOCS.PAGE_MENU, exact: true }).click();
	const [file] = await Promise.all([
		page.waitForEvent('download'),
		page.getByRole('menuitem', { name: EN_DOCS.EXPORT_MARKDOWN, exact: true }).click()
	]);
	expect(file.suggestedFilename()).toBe(PAGE_NAME + '.md');
	expect(new URL(file.url()).protocol).toBe('blob:');
	const path = await file.path();
	if (!path) throw new Error('The Markdown download has no local file');
	const expected = ['# ' + PAGE_NAME, '', '## ' + TEXT.heading, '', paragraph, ''].join('\n');
	expect(readFileSync(path)).toEqual(Buffer.from(expected, 'utf8'));
	expect(saveStatuses.length).toBeGreaterThan(0);
	expect(saveStatuses.every((status) => status === 500)).toBe(true);
});

test('downloading a document folder saves its Markdown pages together', async ({ page, fixture }) => {
	const folder = {
		...stubPageOf(fixture, { canWrite: true }),
		id: PAGE_ID,
		kind: 'FOLDER',
		name: 'Field notes',
		contentHtml: '',
		contentJson: null
	};
	const children = ['Agenda', 'Minutes'].map((name, index) => ({
		...stubPageOf(fixture, { canWrite: true }),
		id: PAGE_ID + '-child-' + index,
		name,
		parentId: PAGE_ID,
		index
	}));
	const folderPath = DOCS_BASE + '/' + PAGE_ID,
		exportPath = folderPath + '/export/markdown';
	// A ZIP containing Agenda.md and Minutes.md, with a different paragraph in each.
	const archive = Buffer.from(
		'UEsDBBQAAAAAAAAAIVzpiNGLHQAAAB0AAAAJAAAAQWdlbmRhLm1kIyBBZ2VuZGEKClRodXJzZGF5IHBsYW5uaW5nLgpQSwMEFAAAAAAAAAAhXM7p2rYdAAAAHQAAAAoAAABNaW51dGVzLm1kIyBNaW51dGVzCgpSZXZpZXcgdGhlIGRhdGVzLgpQSwECFAAUAAAAAAAAACFc6YjRix0AAAAdAAAACQAAAAAAAAAAAAAAgAEAAAAAQWdlbmRhLm1kUEsBAhQAFAAAAAAAAAAhXM7p2rYdAAAAHQAAAAoAAAAAAAAAAAAAAIABRAAAAE1pbnV0ZXMubWRQSwUGAAAAAAIAAgBvAAAAiQAAAAAA',
		'base64'
	);
	const exports: URL[] = [],
		writes: string[] = [],
		downloads: string[] = [];
	page.on('download', (download) => downloads.push(download.suggestedFilename()));
	page.on('request', (req) => {
		const url = new URL(req.url());
		if (
			url.origin === MOCK_API_ORIGIN &&
			url.pathname.startsWith(DOCS_PREFIX) &&
			!['GET', 'OPTIONS'].includes(req.method())
		)
			writes.push(req.method() + ' ' + url.pathname);
	});
	await stubDocsPage(page, fixture, { canWrite: true });
	await page.route(
		(url) => url.origin === MOCK_API_ORIGIN && [DOCS_BASE, folderPath, exportPath].includes(url.pathname),
		async (route) => {
			const req = route.request(),
				url = new URL(req.url());
			if (req.method() !== 'GET') return route.fallback();
			if (url.pathname === folderPath) return route.fulfill({ headers: CORS_HEADERS, json: folder });
			if (url.pathname === DOCS_BASE) {
				const items = url.searchParams.get('archived') === 'only' ? [] : [folder, ...children];
				return route.fulfill({ headers: CORS_HEADERS, json: { items, total: items.length } });
			}
			exports.push(url);
			return route.fulfill({ headers: { ...CORS_HEADERS, 'content-type': 'application/zip' }, body: archive });
		}
	);
	await signInAndVisit(page, fixture, '/docs/' + PAGE_ID);
	const subpages = page.getByRole('region', { name: EN_DOCS.SUB_PAGES, exact: true });
	for (const child of children) {
		await expect(subpages.getByRole('link', { name: child.name, exact: true })).toHaveAttribute(
			'href',
			'/docs/' + child.id
		);
	}
	const folderActions = page
		.getByRole('button', { name: EN_DOCS.PAGE_MENU, exact: true })
		.and(page.locator('button:not([role="tree"] button)'));
	await folderActions.click();
	const [download, response] = await Promise.all([
		page.waitForEvent('download'),
		page.waitForResponse(
			(resp) =>
				resp.request().method() === 'GET' &&
				new URL(resp.url()).origin + new URL(resp.url()).pathname === MOCK_API_ORIGIN + exportPath
		),
		page.getByRole('menuitem', { name: EN_DOCS.EXPORT_FOLDER_ZIP, exact: true }).click()
	]);
	expect(response.status()).toBe(200);
	expect(exports.map((url) => Object.fromEntries(url.searchParams))).toEqual([
		{ organizationId: fixture.ids.organizationA, tenantId: fixture.ids.tenantA, subtree: 'true' }
	]);
	expect(downloads).toEqual(['Field notes.zip']);
	const file = await download.path();
	if (!file) throw new Error('The folder export has no local file');
	expect(readFileSync(file)).toEqual(archive);
	await expect(page).toHaveURL(APP_ORIGIN + '/docs/' + PAGE_ID);
	expect(writes).toEqual([]);
});

test('mentioning the same teammate twice in a document preserves both mentions and one recipient', async ({
	page,
	fixture
}) => {
	const { documentUrl, contentUrl, editor } = await openAutosavedDocument(page, fixture);
	const id = fixture.ids.teammateEmployee;
	const label = fixture.names.teammate;
	const option = page
		.getByRole('listbox')
		.getByRole('option')
		.filter({ has: page.getByText(label, { exact: true }) });
	const rendered = editor.locator('span[data-type="mention"][data-id="' + id + '"]');
	type Mention = { id?: string; label?: string };
	type EditorNode = { type: string; attrs?: Mention; content?: EditorNode[] };
	const mentionsOf = (node: EditorNode | null | undefined): Mention[] => {
		if (node?.type === 'mention') return [{ id: node.attrs?.id, label: node.attrs?.label }];
		return (node?.content ?? []).flatMap(mentionsOf);
	};
	await editor.getByText(TEXT.paragraph, { exact: true }).click();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await page.keyboard.type('@');
	await option.click();
	await expect(rendered).toHaveCount(1);
	await page.keyboard.type('and @');
	await expect(option).toBeVisible();
	const [save] = await Promise.all([
		page.waitForResponse(
			(resp) =>
				resp.request().method() === 'PUT' &&
				resp.url().split('?')[0] === contentUrl &&
				mentionsOf(resp.request().postDataJSON()?.contentJson).length === 2
		),
		option.click()
	]);
	expect(save.status()).toBe(200);
	const saved = save.request().postDataJSON();
	expect(saved).toMatchObject({
		organizationId: fixture.ids.organizationA,
		tenantId: fixture.ids.tenantA,
		mentionEmployeeIds: [id]
	});
	const expected = [
		{ id, label },
		{ id, label }
	];
	expect(mentionsOf(saved.contentJson)).toEqual(expected);
	await expect(rendered).toHaveText(['@' + label, '@' + label]);
	const fresh = page
		.waitForEvent('framenavigated', (frame) => frame === page.mainFrame())
		.then(() =>
			page.waitForRequest(
				(req) =>
					req.frame() === page.mainFrame() &&
					req.method() === 'GET' &&
					req.url().split('?')[0] === documentUrl
			)
		);
	await page.reload({ waitUntil: 'domcontentloaded' });
	const read = await (await fresh).response();
	expect(read?.status()).toBe(200);
	expect(mentionsOf((await read!.json()).contentJson)).toEqual(expected);
	await expect(editor.getByText(TEXT.paragraph, { exact: true })).toBeVisible();
	await expect(rendered).toHaveText(['@' + label, '@' + label]);
});

test('following a muted document restores its subscription after reload', async ({ page, fixture }) => {
	const detailPath = DOCS_BASE + '/' + PAGE_ID;
	const followPath = detailPath + '/follow';
	const mutePath = detailPath + '/mute';
	const followed = { following: true, muted: false };
	const muted = { following: false, muted: true };
	let preference = followed;
	const writes = docsWritesSent(page);
	await page.route(
		(url) =>
			url.origin === MOCK_API_ORIGIN &&
			[DOCS_BASE + '/count', DOCS_BASE + '/spaces', followPath, mutePath].includes(url.pathname),
		async (route) => {
			const req = route.request();
			const path = new URL(req.url()).pathname;
			if (req.method() === 'GET') {
				if (path === DOCS_BASE + '/count') return route.fulfill({ headers: CORS_HEADERS, json: 1 });
				if (path === DOCS_BASE + '/spaces')
					return route.fulfill({
						headers: CORS_HEADERS,
						json: [{ kind: 'organization', name: 'Workspace', documentCount: 1 }]
					});
				if (path === followPath) return route.fulfill({ headers: CORS_HEADERS, json: preference });
			}
			if (req.method() === 'POST' && (path === followPath || path === mutePath)) {
				preference = path === mutePath ? muted : followed;
				return route.fulfill({ status: 201, headers: CORS_HEADERS, json: preference });
			}
			return route.fallback();
		}
	);
	await openDocsPage(page, fixture, { canWrite: false });
	const menu = page.getByRole('button', { name: EN_DOCS.PAGE_MENU, exact: true });
	const item = (name: string) => page.getByRole('menuitem', { name, exact: true });
	await menu.click();
	await expect(item(EN_DOCS.UNFOLLOW)).toBeVisible();
	const change = async (label: string, path: string, expected: typeof followed) => {
		const [response] = await Promise.all([
			page.waitForResponse(
				(resp) =>
					resp.request().frame() === page.mainFrame() &&
					resp.request().method() === 'POST' &&
					resp.url() === MOCK_API_ORIGIN + path
			),
			item(label).click()
		]);
		expect(response.status()).toBe(201);
		expect(response.request().postDataJSON()).toEqual({
			organizationId: fixture.ids.organizationA,
			tenantId: fixture.ids.tenantA
		});
		expect(await response.json()).toEqual(expected);
		const read = page
			.waitForEvent('framenavigated', (frame) => frame === page.mainFrame())
			.then(() =>
				page.waitForRequest(
					(req) =>
						req.frame() === page.mainFrame() &&
						req.method() === 'GET' &&
						req.url() === MOCK_API_ORIGIN + followPath
				)
			);
		await page.reload({ waitUntil: 'domcontentloaded' });
		const fresh = await (await read).response();
		expect(fresh?.status()).toBe(200);
		expect(await fresh!.json()).toEqual(expected);
		await menu.click();
	};
	await change(EN_DOCS.MUTE, mutePath, muted);
	await expect(item(EN_DOCS.UNMUTE)).toBeVisible();
	await change(EN_DOCS.FOLLOW, followPath, followed);
	await expect(item(EN_DOCS.UNFOLLOW)).toBeVisible();
	await expect(item(EN_DOCS.MUTE)).toBeVisible();
	expect(writes).toEqual([
		{ method: 'POST', path: mutePath },
		{ method: 'POST', path: followPath }
	]);
});

test('correcting a document comment keeps it on the original paragraph after reload', async ({ page, fixture }) => {
	const { ids } = fixture;
	const rootId = 'ff300000-0000-4000-8000-000000000341';
	const otherId = 'ff300000-0000-4000-8000-000000000342';
	const prefix = '[[block:' + BLOCK_PARAGRAPH + ']]\n';
	const oldText = 'Please check the delivery date';
	const revised = 'Please confirm the revised delivery date';
	const root = {
		id: rootId,
		entity: 'Document',
		entityId: PAGE_ID,
		comment: prefix + oldText,
		employeeId: ids.employee,
		createdByUserId: ids.user,
		parentId: null,
		createdAt: '2026-03-10T12:00:00Z'
	};
	const sibling = {
		...root,
		id: otherId,
		comment: 'Ready for the weekly review',
		employeeId: ids.teammateEmployee,
		createdByUserId: ids.teammateUser
	};
	const path = '/api/comment';
	const isList = (url: URL) =>
		url.origin === MOCK_API_ORIGIN &&
		url.pathname === path &&
		url.searchParams.get('where[entity]') === 'Document' &&
		url.searchParams.get('where[entityId]') === PAGE_ID &&
		url.searchParams.get('where[tenantId]') === ids.tenantA &&
		url.searchParams.get('where[organizationId]') === ids.organizationA;
	const writes: Array<{ method: string; path: string; body: unknown }> = [];
	await page.route(
		(url) => url.origin === MOCK_API_ORIGIN && (url.pathname === path || url.pathname.startsWith(path + '/')),
		async (route) => {
			const req = route.request(),
				method = req.method(),
				url = new URL(req.url());
			if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS_HEADERS });
			if (method === 'GET') {
				if (!isList(url)) return route.fallback();
				return route.fulfill({ headers: CORS_HEADERS, json: { items: [root, sibling], total: 2 } });
			}
			const body = req.postDataJSON();
			writes.push({ method, path: url.pathname, body });
			if (method !== 'PUT' || url.pathname !== path + '/' + rootId || typeof body?.comment !== 'string')
				return route.fallback();
			root.comment = body.comment;
			return route.fulfill({ headers: CORS_HEADERS, json: root });
		}
	);
	await openDocsPage(page, fixture, { canWrite: true });
	const button = page.getByRole('button', { name: EN_DOCS.COMMENTS, exact: true });
	const panel = page.getByRole('complementary', { name: EN_DOCS.COMMENTS, exact: true });
	const thread = panel.locator(`[data-thread-id="${rootId}"]`);
	const other = panel.locator(`[data-thread-id="${otherId}"]`);
	await button.click();
	await expect(thread.getByText(oldText, { exact: true })).toBeVisible();
	await expect(thread.getByText(TEXT.paragraph, { exact: true })).toBeVisible();
	await thread.getByRole('button', { name: EN_DOCS.COMMENT_MENU, exact: true }).click();
	await page.getByRole('menuitem', { name: EN_DOCS.COMMENT_EDIT, exact: true }).click();
	const editor = thread.getByRole('textbox');
	await expect(editor).toHaveValue(oldText);
	await editor.fill(revised);
	const [saved] = await Promise.all([
		page.waitForResponse(
			(resp) =>
				resp.frame() === page.mainFrame() &&
				resp.request().method() === 'PUT' &&
				resp.url().split('?')[0] === MOCK_API_ORIGIN + path + '/' + rootId
		),
		thread.getByRole('button', { name: EN_DOCS.SAVE, exact: true }).click()
	]);
	expect(saved.status()).toBe(200);
	expect(await saved.json()).toMatchObject({ id: rootId, comment: prefix + revised });
	await expect(thread.getByText(revised, { exact: true })).toBeVisible();
	const fresh = page
		.waitForEvent('framenavigated', (frame) => frame === page.mainFrame())
		.then(() =>
			page.waitForRequest(
				(req) => req.frame() === page.mainFrame() && req.method() === 'GET' && isList(new URL(req.url()))
			)
		);
	await page.reload({ waitUntil: 'domcontentloaded' });
	await button.click();
	const response = await (await fresh).response();
	expect(response?.status()).toBe(200);
	expect((await response!.json()).items).toEqual([
		expect.objectContaining({ id: rootId, comment: prefix + revised }),
		sibling
	]);
	await expect(thread.getByText(revised, { exact: true })).toBeVisible();
	await expect(thread.getByText(TEXT.paragraph, { exact: true })).toBeVisible();
	await expect(other.getByText(sibling.comment, { exact: true })).toBeVisible();
	expect(writes).toEqual([
		{
			method: 'PUT',
			path: path + '/' + rootId,
			body: { comment: prefix + revised, tenantId: ids.tenantA, organizationId: ids.organizationA }
		}
	]);
});

test('reloading a document locked during editing replaces the unsaved draft with its locked text', async ({
	page,
	fixture
}) => {
	const documentUrl = MOCK_API_ORIGIN + DOCS_BASE + '/' + PAGE_ID;
	const saveUrl = documentUrl + '/content';
	const initial = stubPageOf(fixture, { canWrite: true });
	const publishedText = 'Published plan.';
	const locked = {
		...initial,
		canWrite: false,
		isLocked: true,
		updatedAt: '2026-01-06T09:00:00.000Z',
		version: 2,
		contentHtml: '<p>' + publishedText + '</p>',
		contentJson: {
			type: 'doc',
			content: [
				{
					type: 'paragraph',
					attrs: { blockId: BLOCK_PARAGRAPH },
					content: [{ type: 'text', text: publishedText }]
				}
			]
		}
	};
	await stubDocsPage(page, fixture, { canWrite: true });
	let remoteLocked = false;
	const changes = docsWritesSent(page);
	await page.route(
		(url) => [documentUrl, saveUrl].includes(url.origin + url.pathname),
		async (route) => {
			const req = route.request();
			const url = new URL(req.url());
			if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS_HEADERS });
			if (url.origin + url.pathname === documentUrl && req.method() === 'GET')
				return route.fulfill({ headers: CORS_HEADERS, json: remoteLocked ? locked : initial });
			if (url.origin + url.pathname === saveUrl && req.method() === 'PUT' && remoteLocked)
				return route.fulfill({
					status: 423,
					headers: CORS_HEADERS,
					json: { statusCode: 423, message: 'Document locked' }
				});
			return route.fallback();
		}
	);
	await signInAndVisit(page, fixture, '/docs/' + PAGE_ID);
	const editor = editableEditor(page);
	await editor.getByText(TEXT.paragraph, { exact: true }).click();
	remoteLocked = true;
	await page.keyboard.press('End');
	const suffix = ' Draft revision.';
	const draft = TEXT.paragraph + suffix;
	const [refused] = await Promise.all([
		page.waitForResponse((resp) => resp.url() === saveUrl && resp.request().method() === 'PUT'),
		page.keyboard.insertText(suffix)
	]);
	expect(refused.status()).toBe(423);
	const body = refused.request().postDataJSON();
	expect(body.contentHtml).toContain(draft);
	expect(body.contentJson.content).toContainEqual(
		expect.objectContaining({ type: 'paragraph', content: [{ type: 'text', text: draft }] })
	);
	const warning = page.getByRole('alert').filter({ hasText: EN_DOCS.LOCKED_WHILE_EDITING });
	await expect(warning).toBeVisible();
	await expect(editor.getByText(draft, { exact: true })).toBeVisible();
	const [read] = await Promise.all([
		page.waitForRequest((req) => {
			const url = new URL(req.url());
			return (
				req.frame() === page.mainFrame() && req.method() === 'GET' && url.origin + url.pathname === documentUrl
			);
		}),
		warning.getByRole('button', { name: EN_DOCS.RELOAD, exact: true }).click()
	]);
	const response = await read.response();
	expect(response?.status()).toBe(200);
	expect(await response?.json()).toEqual(locked);
	await expect(notice(page, 'note', TEXT.locked)).toBeVisible();
	await expect(page.locator('article').getByText(publishedText, { exact: true })).toBeVisible();
	await expect(page.locator('article').getByText(draft, { exact: true })).toHaveCount(0);
	await expect(editor).toHaveCount(0);
	expect(changes).toEqual([{ method: 'PUT', path: DOCS_BASE + '/' + PAGE_ID + '/content' }]);
});
