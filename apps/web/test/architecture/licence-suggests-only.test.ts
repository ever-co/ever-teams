/**
 * Architecture guard: the licence summary only suggests.
 *
 * On a self-hosted workspace nothing is required, blocked or degraded: no account, no licence and no
 * connection are needed, for any number of members. These checks fail when someone starts using the summary,
 * the member count or what a licence covers to refuse, disable, hold or limit anything, the "add member" and
 * "invite" paths above all.
 *
 * - The licence code is nine files: a route that only reads, a parser and rules without side effects, a
 *   client that only reads, two hooks and the two things a person sees (a notice, a settings section).
 * - None of them holds what a refusal is built with: a disabled control, a redirect, a dialog, a countdown,
 *   a route that writes, a refusal status, a thrown error.
 * - No other code in the app says the word: only the page layout and the workspace settings page mount the two
 *   components, as elements that hand nothing back, and the query keys name the cache entry.
 * - No file a member is added or invited through knows of a licence at all.
 * - A page outside the app is opened in one place only: the Licence section, from the press of its "Open"
 *   button, in a new tab that gets no handle on this page. Nothing else in the licence code opens anything.
 *
 * Each scan is first run against a known-bad input, which it must flag.
 */
// cspell:ignore invit
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const WEB_ROOT = join(__dirname, '..', '..');
const SCANNED_DIRS = ['app', 'core'];
const ROOT_FILES = ['instrumentation.ts', 'instrumentation-client.ts', 'proxy.ts', 'auth.ts'];
const TEST_FILE = /(\.test\.[jt]sx?$|\/__tests__\/)/;

interface SourceFile {
	file: string;
	source: string;
}

function walk(dir: string, out: string[] = []): string[] {
	for (const entry of readdirSync(dir)) {
		const full = join(dir, entry);
		if (statSync(full).isDirectory()) {
			if (entry === 'node_modules' || entry === '.next') continue;
			walk(full, out);
		} else if (/\.[jt]sx?$/.test(entry) && !/\.d\.ts$/.test(entry)) {
			out.push(full);
		}
	}
	return out;
}

function appSources(): SourceFile[] {
	const files = [
		...SCANNED_DIRS.flatMap((dir) => walk(join(WEB_ROOT, dir))),
		...ROOT_FILES.map((f) => join(WEB_ROOT, f))
	];
	return files
		.map((full) => ({ file: relative(WEB_ROOT, full).split(sep).join('/'), source: readFileSync(full, 'utf8') }))
		.filter(({ file }) => !TEST_FILE.test(file));
}

/** The whole of the licence suggestions. */
const LICENCE_FILES = [
	'app/api/licence-summary/route.ts',
	'core/components/layouts/default-layout/licence-members-notice.tsx',
	'core/components/settings/pages/workspace/workspace-licence-section.tsx',
	'core/hooks/licence/use-licence-members-notice.ts',
	'core/hooks/licence/use-licence-summary.ts',
	'core/lib/ever-platform/licence-links.ts',
	'core/lib/licence/licence-suggestions.ts',
	'core/services/client/api/licence/licence-summary.service.ts',
	'core/services/server/ever-platform/licence-summary.ts'
];

/** The only other files that may say the word, and the one thing each does with it. */
const HOSTS: Record<string, RegExp> = {
	// Mounts the notice among the header's notices: an element with a class name, nothing read back
	'core/components/layouts/default-layout/page-layout.tsx':
		/^<LicenceMembersNotice className=\{STACKED_NOTICE\} \/>$/,
	// Mounts the section in the page: an element without a prop, nothing read back
	'core/components/settings/pages/workspace/workspace-settings-page.tsx': /^<WorkspaceLicenceSection \/>$/
};
const KEYS_FILE = 'core/query/keys/index.ts';

const SAYS_LICENCE = /licence/i;

/** What a refusal would be built with: none of it belongs in code that only informs. */
const REFUSALS: Array<[string, RegExp]> = [
	['a disabled control', /\bdisabled\b|aria-disabled|\binert\b|pointer-events-none/],
	[
		'a redirect',
		/\bredirect\s*\(|\buseRouter\b|\brouter\.(push|replace)\b|location\.(assign|replace)\s*\(|location\.href\s*=/
	],
	['a dialog', /\bDialog\b|\bModal\b|\bAlertDialog\b|role="(alert)?dialog"/],
	['a countdown', /\bsetInterval\b|countdown|\bdaysLeft\b|\bremaining\b/i],
	[
		'a route that writes',
		/export\s+(async\s+)?function\s+(POST|PUT|PATCH|DELETE)\b|method:\s*['"](POST|PUT|PATCH|DELETE)['"]/
	],
	['a refusal status', /jsonAnswer\(\s*40[23]\b|status:\s*40[23]\b|PAYMENT_REQUIRED|\bforbidden\s*\(/],
	['a thrown error', /\bthrow\s+new\b/],
	['a reduced mode', /\breadOnlyMode\b|\breducedMode\b|\bdegraded\b|\blocked\b|\bblocked\b/i]
];

const refusalsIn = (files: SourceFile[]) =>
	files.flatMap(({ file, source }) =>
		REFUSALS.filter(([, re]) => re.test(source)).map(([name]) => `${file}: ${name}`)
	);

/** The lines of code of a file that say the word: its comments are left out (a comment decides nothing). */
function codeLinesSayingLicence(source: string): string[] {
	return source
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter((line) => SAYS_LICENCE.test(line))
		.filter((line) => !/^(\/\/|\/\*|\*|\{\/\*)/.test(line));
}

/** What a file does with the word, beyond importing it. */
function licenceLinesOf(source: string): string[] {
	return codeLinesSayingLicence(source).filter((line) => !/^import\b/.test(line));
}

/** The one file that may open a page outside the app: the Licence section, from its "Open" button. */
const OPENER_FILE = 'core/components/settings/pages/workspace/workspace-licence-section.tsx';
/** What opening a page is written with: `open` (a call or a reference), the location, a link, a target. */
const OPENS_A_PAGE = /\bopen\b|location\s*\.\s*(?:assign|replace|href)\b|<a\b|\btarget=/g;
/** The opener as it must read: a new tab that gets no handle on this page, handed to a press. */
const OPEN_ON_PRESS =
	/const open = \(\) => \{\s*window\.open\(action\.address, '_blank', 'noopener,noreferrer'\);\s*\};[\s\S]*\bonClick=\{open\}/;
/** `open` is written three times and no more: where it is defined, the call inside it, the press it is handed to. */
const OPENER_MENTIONS = 3;

/**
 * Every way a licence file opens a page, but the one allowed. A call when the section shows, a second use of
 * the opener, a tab that keeps a handle on this page, a link, an assignment to the location: each is listed.
 */
function pageOpenersIn(files: SourceFile[]): string[] {
	return files.flatMap(({ file, source }) => {
		const code = source
			.split(/\r?\n/)
			.filter((line) => !/^\s*(\/\/|\/\*|\*|\{\/\*)/.test(line))
			.join('\n');
		const found = code.match(OPENS_A_PAGE) ?? [];
		const isThePress = file === OPENER_FILE && OPEN_ON_PRESS.test(code) && found.length === OPENER_MENTIONS;
		return isThePress ? [] : found.map((opener) => `${file}: ${opener}`);
	});
}

/** Files a member is added or invited through: every source whose path names an invitation, a member or an employee. */
const ADD_MEMBER_PATH = /invit|member|employee|organization-team-join/i;

describe('the scanners (known-bad inputs)', () => {
	it('flag each way of refusing', () => {
		const bad: SourceFile[] = [
			{ file: 'a.tsx', source: '<Button disabled={summary.state === "over"}>Invite</Button>' },
			{ file: 'b.ts', source: "if (over) redirect('/billing');" },
			{ file: 'c.tsx', source: '<Dialog open={over} />' },
			{ file: 'd.ts', source: 'const timer = setInterval(tick, 1000);' },
			{ file: 'e.ts', source: 'export async function POST(req: Request) {}' },
			{ file: 'f.ts', source: 'return jsonAnswer(402, { message: "Payment Required" });' },
			{ file: 'g.ts', source: "throw new Error('over the licence');" },
			{ file: 'h.ts', source: 'const locked = members > covered;' }
		];
		expect(refusalsIn(bad)).toHaveLength(bad.length);
		expect(refusalsIn([{ file: 'ok.tsx', source: '<Notice title={message} onDismiss={dismiss} />' }])).toEqual([]);
	});

	it('read what a file does with the word, beyond importing it', () => {
		const reading = [
			"import { useLicenceSummary } from '@/core/hooks/licence/use-licence-summary';",
			'// The licence summary',
			'const canInvite = useLicenceSummary()?.summary.state !== "over";'
		].join('\n');
		expect(codeLinesSayingLicence(reading)).toHaveLength(2);
		expect(licenceLinesOf(reading)).toEqual(['const canInvite = useLicenceSummary()?.summary.state !== "over";']);
		expect(codeLinesSayingLicence('// Adapted from a library under the MIT licence.')).toEqual([]);
	});

	it('flag every way of opening a page but the press of the one button', () => {
		const press = [
			'const open = () => {',
			"	window.open(action.address, '_blank', 'noopener,noreferrer');",
			'};',
			'return <Button onClick={open}>Open</Button>;'
		].join('\n');
		const notice = 'core/components/layouts/default-layout/licence-members-notice.tsx';
		const bad: SourceFile[] = [
			// On its own, when the section shows
			{
				file: OPENER_FILE,
				source: "useEffect(() => { window.open(action.address, '_blank', 'noopener,noreferrer'); }, []);"
			},
			// The press, and a second use of the opener beside it
			{ file: OPENER_FILE, source: `${press}\nuseEffect(open, []);` },
			// A tab that keeps a handle on this page
			{ file: OPENER_FILE, source: press.replace(", 'noopener,noreferrer'", '') },
			// The same tab, in the place of this page
			{ file: OPENER_FILE, source: press.replace("'_blank'", "'_self'") },
			// From any other file of the licence code
			{ file: notice, source: press },
			{ file: OPENER_FILE, source: '<a href={action.address} target="_blank">Open</a>' },
			{ file: notice, source: 'window.location.href = summary.links.pricing;' },
			{ file: notice, source: 'location.assign(summary.links.pricing);' }
		];

		for (const file of bad) {
			expect(pageOpenersIn([file])).not.toEqual([]);
		}
		expect(pageOpenersIn([{ file: OPENER_FILE, source: press }])).toEqual([]);
		// A comment opens nothing, and neither does the anchor the notice leads to inside the app
		expect(
			pageOpenersIn([{ file: notice, source: '// A person may open it later\n<Link href={HREF} />' }])
		).toEqual([]);
	});
});

describe('the licence suggestions never block anything', () => {
	const sources = appSources();
	const bySaysLicence = sources.filter(
		({ source, file }) => SAYS_LICENCE.test(file) || codeLinesSayingLicence(source).length > 0
	);

	it('scans a meaningful number of files (sanity)', () => {
		expect(sources.length).toBeGreaterThan(200);
	});

	it('are nine files, and nothing in them is what a refusal is built with', () => {
		const own = sources.filter(({ file }) => LICENCE_FILES.includes(file));

		expect(own.map(({ file }) => file).sort()).toEqual([...LICENCE_FILES].sort());
		expect(refusalsIn(own)).toEqual([]);
	});

	it('open a page outside the app only from the press of the "Open" button of the Licence section', () => {
		const own = sources.filter(({ file }) => LICENCE_FILES.includes(file));
		const section = own.find(({ file }) => file === OPENER_FILE);

		expect(pageOpenersIn(own)).toEqual([]);
		// The opener is there: this does not pass on a section that lost its button
		expect(section?.source).toMatch(OPEN_ON_PRESS);
	});

	it('their route only reads: GET, and no other method', () => {
		const route = sources.find(({ file }) => file === 'app/api/licence-summary/route.ts');
		const methods = [...(route?.source ?? '').matchAll(/export\s+(?:async\s+)?function\s+([A-Z]+)\b/g)].map(
			(m) => m[1]
		);

		expect(methods).toEqual(['GET']);
	});

	it('no other code in the app says the word, but the two pages that mount them and the cache key', () => {
		const others = bySaysLicence.map(({ file }) => file).filter((file) => !LICENCE_FILES.includes(file));

		expect(others.sort()).toEqual([...Object.keys(HOSTS), KEYS_FILE].sort());
	});

	it.each(Object.entries(HOSTS))('%s only mounts its component, and reads nothing back', (file, element) => {
		const host = sources.find((source) => source.file === file);
		const lines = licenceLinesOf(host?.source ?? '');

		expect(lines).toHaveLength(1);
		expect(lines[0]).toMatch(element);
	});

	it('the query keys only name the cache entry', () => {
		const keys = sources.find(({ file }) => file === KEYS_FILE);

		expect(licenceLinesOf(keys?.source ?? '')).toEqual([
			'licence: {',
			"all: ['licence'] as const,",
			"['licence', 'summary', tenantId ?? null, userId ?? null] as const"
		]);
	});

	it('no file a member is added or invited through knows of a licence', () => {
		const path = sources.filter(({ file }) => ADD_MEMBER_PATH.test(file) && !LICENCE_FILES.includes(file));
		const knowing = path.filter(({ source }) => SAYS_LICENCE.test(source)).map(({ file }) => file);

		// The invitation routes, hooks, dialogs and tables, the members settings, the employee routes
		expect(path.length).toBeGreaterThan(150);
		expect(path.some(({ file }) => file.startsWith('app/api/invite/'))).toBe(true);
		expect(path.some(({ file }) => file === 'core/hooks/invitations/use-send-team-invitation.ts')).toBe(true);
		expect(path.some(({ file }) => file === 'core/hooks/invitations/use-can-invite-to-active-team.ts')).toBe(true);
		expect(path.some(({ file }) => file.startsWith('core/components/settings/pages/members/'))).toBe(true);
		expect(knowing).toEqual([]);
	});
});
