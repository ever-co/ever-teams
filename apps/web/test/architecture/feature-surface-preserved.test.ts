import { execFileSync, spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

type Violation = {
	category: string;
	kind: string;
	value: string;
};

type Surface = Record<string, string[]>;

type PreservationReport = {
	base: { surface: Surface };
	head: { surface: Surface };
	ok: boolean;
	violations: Violation[];
};

type CliResult = {
	report?: PreservationReport;
	status: number;
	stderr: string;
	stdout: string;
};

const REPOSITORY_ROOT = resolve(__dirname, '../../../..');
const SCRIPT = resolve(REPOSITORY_ROOT, 'tools/preservation/ever-teams-surface.mjs');

function git(repository: string, ...args: string[]): string {
	return execFileSync('git', args, { cwd: repository, encoding: 'utf8' }).trim();
}

function write(repository: string, path: string, contents: string): void {
	const destination = join(repository, path);
	mkdirSync(resolve(destination, '..'), { recursive: true });
	writeFileSync(destination, contents, 'utf8');
}

function checkedSpawn(result: SpawnSyncReturns<string>): SpawnSyncReturns<string> & { status: number } {
	if (result.error) throw result.error;
	if (result.status === null) throw new Error(`Child process ended without an exit status: ${result.signal}`);
	return result as SpawnSyncReturns<string> & { status: number };
}

function runCli(repository: string, base: string, head: string, allow = '[]', name = 'report.json'): CliResult {
	const output = join(repository, name);
	if (existsSync(output)) rmSync(output);
	const result = checkedSpawn(
		spawnSync(
			process.execPath,
			[SCRIPT, `--base=${base}`, `--head=${head}`, `--allow=${allow}`, `--out=${output}`],
			{ cwd: repository, encoding: 'utf8' }
		)
	);
	return {
		report: existsSync(output) ? (JSON.parse(readFileSync(output, 'utf8')) as PreservationReport) : undefined,
		status: result.status,
		stderr: result.stderr,
		stdout: result.stdout
	};
}

function createSyntheticHistory(): { base: string; head: string; repository: string } {
	const repository = mkdtempSync(join(tmpdir(), 'ever-teams-preservation-'));
	git(repository, 'init', '--quiet');
	git(repository, 'config', 'user.email', 'preservation-test@example.invalid');
	git(repository, 'config', 'user.name', 'Preservation Test');

	write(repository, 'apps/web/app/page.tsx', 'export default function RootPage() { return null; }\n');
	write(repository, 'apps/web/app/layout.tsx', 'export default function RootLayout() { return null; }\n');
	write(repository, 'apps/web/app/account/page.tsx', 'export default function AccountPage() { return null; }\n');
	write(
		repository,
		'apps/web/.env.sample',
		'NEXT_PUBLIC_SUFFIXED_ENV_RETAINED=true\nNEXT_PUBLIC_SUFFIXED_ENV_REMOVED=true\n'
	);
	write(
		repository,
		'apps/web/app/api/sample/route.ts',
		[
			'const load = async () => undefined;',
			'export { load as GET };',
			'export async function POST() { return undefined; }',
			'export const PUT = async () => undefined;'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/web/core/navigation.tsx',
		[
			"export const links = [<a href='/same' />, <a href='/same' />, <a href='/a' />, <a href='/z' />, <a href='/ä' />];",
			"export const menu = [{ href: '/object' }];",
			"export const ACCOUNT_ROUTE = '/account';",
			"export const SETTINGS_PATH = '/settings';",
			'export const api = [process.env.NEXT_PUBLIC_API_URL, process.env.NEXT_PUBLIC_API_URL];',
			'export const assets = import.meta.env.NEXT_PUBLIC_ASSET_URL;',
			'const { NEXT_PUBLIC_DESTRUCTURED, NEXT_PUBLIC_DUPLICATE: processDuplicate } = process.env;',
			'const { NEXT_PUBLIC_IMPORT_ALIAS: importAlias, NEXT_PUBLIC_DUPLICATE: importDuplicate } = import.meta.env;',
			`const fixture = "<a href='/fake-href' /> process.env.NEXT_PUBLIC_FAKE";`,
			"// const commented = { href: '/comment-href', env: process.env.NEXT_PUBLIC_COMMENT };",
			'void fixture; void NEXT_PUBLIC_DESTRUCTURED; void processDuplicate; void importAlias; void importDuplicate;'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/web/core/public/index.ts',
		[
			"export { default } from './account-feature';",
			"export { default as AccountFeature, type AccountType, helper as renamedHelper } from './account-feature';",
			"export * as AccountNamespace from './account-feature';",
			"export * from './extra';",
			"export type { ExtraType } from './extra';",
			"export * from './middle';",
			'export default function PublicDefault() {}',
			'export const directExport = true;'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/web/core/public/account-feature.ts',
		'export default true; export const helper = true; export type AccountType = {};\n'
	);
	write(repository, 'apps/web/core/public/extra.ts', 'export const extra = true; export type ExtraType = {};\n');
	write(repository, 'apps/web/core/public/middle.ts', "export * from './leaf'; export * from './cycle';\n");
	write(
		repository,
		'apps/web/core/public/leaf.ts',
		[
			'export const LeafRuntime = true;',
			'export const RuntimeToType = true;',
			'export type LeafType = { value: string };',
			'const PrivateLeaf = true;',
			'void PrivateLeaf;'
		].join('\n') + '\n'
	);
	write(repository, 'apps/web/core/public/cycle.ts', "export * from './middle'; export const CycleRuntime = true;\n");
	write(repository, 'packages/contracts/index.d.ts', "export * from './leaf.js';\n");
	write(repository, 'packages/contracts/leaf.d.ts', 'export interface DeclaredOnly { value: string }\n');
	write(repository, 'packages/contracts-mts/index.d.mts', "export * from './leaf.mjs';\n");
	write(repository, 'packages/contracts-mts/leaf.d.mts', 'export type DeclaredMts = string;\n');
	write(repository, 'packages/contracts-cts/index.d.cts', "export * from './leaf.cjs';\n");
	write(repository, 'packages/contracts-cts/leaf.d.cts', 'export type DeclaredCts = string;\n');
	write(repository, 'packages/ambiguous/index.ts', "export * from './a'; export * from './b';\n");
	write(repository, 'packages/ambiguous/a.ts', 'export const SharedName = true; export const OnlyA = true;\n');
	write(repository, 'packages/ambiguous/b.ts', 'export const OnlyB = true;\n');
	write(repository, 'packages/shared-leaf.ts', 'export const SharedBinding = true;\n');
	write(repository, 'packages/same-binding/index.ts', "export * from './left'; export * from './right';\n");
	write(
		repository,
		'packages/same-binding/left.ts',
		"export { SharedBinding as SharedSame } from '../shared-leaf';\n"
	);
	write(
		repository,
		'packages/same-binding/right.ts',
		"export { SharedBinding as SharedSame } from '../shared-leaf';\n"
	);
	write(repository, 'packages/type-star/index.ts', "export type * from './leaf';\n");
	write(
		repository,
		'packages/type-star/leaf.ts',
		[
			'export const RuntimeOnly = true;',
			'export interface TypeOnly { value: string }',
			'export class RuntimeAndTypeClass {}',
			'export enum RuntimeAndTypeEnum { Value }'
		].join('\n') + '\n'
	);
	write(
		repository,
		'packages/imported/index.ts',
		[
			"import DefaultThing, { NamedThing as LocalNamed, type TypeThing as LocalType } from './leaf';",
			"import * as ThingNamespace from './namespace';",
			'export { DefaultThing as ImportedDefault, LocalNamed as ImportedNamed, LocalType as ImportedType, ThingNamespace };',
			"export * from './star-a';",
			"export * from './star-b';"
		].join('\n') + '\n'
	);
	write(
		repository,
		'packages/imported/leaf.ts',
		'export default function DefaultThing() {} export const NamedThing = true; export interface TypeThing { value: string }\n'
	);
	write(repository, 'packages/imported/namespace.ts', 'export const NamespaceValue = true;\n');
	write(
		repository,
		'packages/imported/star-a.ts',
		"export const ImportedNamed = 'star'; export const StarOnly = true;\n"
	);
	write(repository, 'packages/imported/star-b.ts', 'export const OtherStar = true;\n');
	write(repository, 'packages/cross-kind/index.ts', "export * from './runtime'; export * from './types';\n");
	write(repository, 'packages/cross-kind/runtime.ts', 'export const CrossKind = true;\n');
	write(repository, 'packages/cross-kind/types.ts', 'export interface OtherType { value: string }\n');
	write(repository, 'packages/shared-class.ts', 'export class SharedClass {}\n');
	write(repository, 'packages/same-class/index.ts', "export * from './left'; export * from './right';\n");
	write(repository, 'packages/same-class/left.ts', "export { SharedClass } from '../shared-class';\n");
	write(repository, 'packages/same-class/right.ts', "export { SharedClass } from '../shared-class';\n");
	write(
		repository,
		'apps/web/core/components/overlays.tsx',
		[
			'export const DialogTrigger = () => null;',
			'export function DialogContent() { return null; }',
			'const DrawerTrigger = () => null;',
			'export { DrawerTrigger };',
			`const fixture = 'FakeModal in a string';`,
			'// function CommentDrawer() {}',
			'void fixture;'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/web/core/components/anonymous-modal.tsx',
		'export default function Surface() { return null; }\n'
	);
	write(
		repository,
		'apps/web/core/components/overlay-identities.tsx',
		[
			'type DialogState = { open: boolean };',
			'const DialogOpen = false;',
			'const InternalModal = () => null;',
			'const CommandDialog = () => null;',
			'const StoredDrawer = { open: () => undefined };',
			'export { CommandDialog, CommandDialog as QuickDialog, StoredDrawer as ExportedDrawer };',
			'export default CommandDialog;',
			'void DialogOpen;'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/web/core/services/account.service.ts',
		[
			'export class AccountService {',
			'\tconstructor() {}',
			'\tpublic createAccount: ({ name }: { name: string }) => Promise<void> = async (',
			'\t\t{ name }: { name: string }',
			'\t): Promise<void> => { void name; };',
			'\tgetAccount(',
			'\t\tid: string',
			'\t): string { return id; }',
			'\tpublic lookupAccount = function (',
			'\t\t{ id }: { id: string }',
			'\t): string { return id; };',
			'\tprivate hiddenAccount() {}',
			'\tprotected guardedAccount = async () => undefined;',
			'}'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/web/core/services/requests/callables.ts',
		[
			'export function directRequest() {}',
			'export default function defaultRequest() {}',
			'export const arrowRequest = () => undefined;',
			'const localRequest = function () {};',
			'const aliasedRequest = () => undefined;',
			'const serviceObject = { getThing() {}, postThing: async () => undefined, state: true };',
			'export { localRequest, aliasedRequest as renamedRequest, serviceObject as RequestService };',
			'export const InlineService = { deleteThing() {}, patchThing: () => undefined, state: false };'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/web/core/services/client/api/tasks/task-status.service.ts',
		[
			'export class TaskStatusService { getTaskStatuses() { return []; } }',
			'export const taskStatusService = new TaskStatusService();',
			'const taskPriorityService = new TaskStatusService();',
			'export { taskPriorityService as metadataService };'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/web/core/services/client/api/tasks/aliased-task.service.ts',
		[
			'export class AliasedTaskService { getTasks() { return []; } }',
			'const primary = new AliasedTaskService();',
			'const alias = primary;',
			'export { alias as outwardTaskService };'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/web/core/services/client/api/tasks/source.service.ts',
		[
			'export class SourceService { getSource() { return []; } }',
			'export const sourceService = new SourceService();'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/web/core/services/client/api/tasks/metadata.service.ts',
		"export { sourceService as outwardMetadataService } from './source.service';\n"
	);
	write(
		repository,
		'apps/web/core/account.cy.ts',
		[
			"describe.each([{ name: 'one' }])('account $name', () => {",
			"\tit.each([1])('loads %s', () => undefined);",
			"\ttest.concurrent.each([1])('parallel %s', () => undefined);",
			"\tit.each`value`('tagged loads %s', () => undefined);",
			"\ttest.concurrent.each`value`('tagged parallel %s', () => undefined);",
			"\tit('legacy %s', () => undefined);",
			'});',
			"describe.each`value`('tagged account %s', () => undefined);",
			`const fixture = "test.skip('fixture is not a test')";`,
			"// describe.only('comment is not a test', () => undefined);",
			'void fixture;'
		].join('\n') + '\n'
	);
	write(repository, 'apps/web/core/account.e2e.ts', "test('e2e account', () => undefined);\n");
	write(
		repository,
		'apps/web/core/aliases.test.ts',
		[
			"import { test as check, describe as suite } from '@jest/globals';",
			"import * as jestGlobals from '@jest/globals';",
			'const local = check;',
			"check('named alias', () => undefined);",
			"jestGlobals.test('namespace alias', () => undefined);",
			"local('local alias', () => undefined);",
			"suite('aliased suite', () => undefined);"
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/web/core/imperative-navigation.ts',
		[
			'const env = process.env;',
			'const publicEnv = env;',
			'const metaEnv = import.meta.env;',
			'const aliasUses = [publicEnv.NEXT_PUBLIC_ALIAS_URL, metaEnv.NEXT_PUBLIC_META_ALIAS_URL];',
			'const { NEXT_PUBLIC_ALIAS_DESTRUCTURED } = publicEnv;',
			"router.push('/imperative');",
			"navigation.replace('/replace');",
			"redirect('/redirect');",
			'permanentRedirect(dynamicDestination);',
			"location.assign('/assign');",
			'window.location.replace(dynamicDestination);',
			"const items = ['/not-navigation'];",
			"items.push('/still-not-navigation');",
			'void aliasUses; void NEXT_PUBLIC_ALIAS_DESTRUCTURED;'
		].join('\n') + '\n'
	);
	write(
		repository,
		'nx.json',
		JSON.stringify(
			{
				targetDefaults: {
					test: {
						executor: '@nx/jest:jest',
						options: {
							roots: ['apps/web'],
							testPathPattern: ['apps/web'],
							testFile: 'apps/web/all.test.ts'
						}
					},
					'@nx/jest:jest': {
						options: {
							testNamePattern: 'preserved',
							findRelatedTests: 'apps/web/core/base.ts',
							onlyChanged: false,
							changedSince: 'main',
							watch: false
						}
					},
					unit: {
						options: {
							jestConfig: 'apps/web/jest.config.ts',
							testRegex: 'unit\\.test\\.ts$'
						}
					}
				}
			},
			null,
			2
		) + '\n'
	);
	write(
		repository,
		'apps/web/project.json',
		JSON.stringify(
			{
				name: 'web',
				targets: {
					test: {
						executor: '@nx/jest:jest',
						options: {
							jestConfig: 'apps/web/jest.config.ts',
							passWithNoTests: false,
							testFile: 'apps/web/all.test.ts',
							findRelatedTests: 'apps/web/core/base.ts',
							onlyChanged: false,
							changedSince: 'main',
							watch: false
						}
					}
				}
			},
			null,
			2
		) + '\n'
	);
	write(
		repository,
		'apps/web/jest.config.ts',
		[
			"const TEST_MATCH = ['<rootDir>/**/*.test.ts', '<rootDir>/**/*.cy.ts', '<rootDir>/**/*.e2e.ts'];",
			"const TEST_REGEX = ['.*\\\\.spec\\\\.ts$'];",
			"const ROOTS = ['<rootDir>/core'];",
			"const IGNORES = ['/node_modules/'];",
			'const BASE_SELECTION = { testMatch: TEST_MATCH, testRegex: TEST_REGEX };',
			'const config = { ...BASE_SELECTION };',
			'config.roots = ROOTS;',
			'config.testPathIgnorePatterns = IGNORES;',
			'export default config;'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/secondary/jest.config.ts',
		[
			"const config = { testMatch: ['<rootDir>/**/*.test.ts'] };",
			"const effective = { ...config, testPathIgnorePatterns: ['/generated/'] };",
			'export default effective;'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/common/jest.config.js',
		[
			"const selection = { testRegex: ['.*\\\\.test\\\\.js$'] };",
			'module.exports = { ...selection };',
			"module.exports.testPathIgnorePatterns = ['/node_modules/'];"
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/exports/jest.config.js',
		["exports.testMatch = ['<rootDir>/**/*.spec.js'];", "exports.testPathIgnorePatterns = ['/vendor/'];"].join(
			'\n'
		) + '\n'
	);
	write(
		repository,
		'apps/assign-esm/jest.config.ts',
		[
			"const selection = { testMatch: ['<rootDir>/**/*.test.ts'] };",
			"const ignored = { testPathIgnorePatterns: ['/generated/'] };",
			'export default Object.assign({}, selection, ignored);'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/assign-cjs/jest.config.js',
		[
			"const selection = { testRegex: ['.*\\\\.spec\\\\.js$'] };",
			"const ignored = { testPathIgnorePatterns: ['/vendor/'] };",
			'module.exports = Object.assign({}, selection, ignored);'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/unknown-esm/jest.config.ts',
		"export default mysteryConfig({ testMatch: ['<rootDir>/**/*.test.ts'] });\n"
	);
	write(
		repository,
		'apps/unknown-cjs/jest.config.js',
		"module.exports = unknownFactory({ roots: ['<rootDir>'] });\n"
	);
	write(
		repository,
		'apps/mutating/jest.config.ts',
		[
			"const config = { testMatch: ['<rootDir>/**/*.test.ts', '<rootDir>/**/*.spec.ts'], testPathIgnorePatterns: ['/node_modules/'] };",
			"config.testPathIgnorePatterns.push('/generated/');",
			'if (process.env.CI) { config.testMatch.splice(1, 1); }',
			'export default config;'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/function/jest.config.ts',
		[
			"const config = { testMatch: ['<rootDir>/**/*.test.ts', '<rootDir>/**/*.spec.ts'] };",
			'function resolveConfig() {',
			"\tconfig.testMatch = ['<rootDir>/**/*.test.ts', '<rootDir>/**/*.spec.ts'];",
			'\treturn config;',
			'}',
			'resolveConfig();',
			'export default config;'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/conditional/jest.config.ts',
		[
			"const config = { testMatch: ['<rootDir>/**/*.test.ts', '<rootDir>/**/*.spec.ts'] };",
			"if (process.env.CI) config.testMatch = ['<rootDir>/**/*.test.ts', '<rootDir>/**/*.spec.ts'];",
			'config.onlyChanged = false;',
			'config.passWithNoTests = false;',
			'export default config;'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/projects/jest.config.ts',
		"export default { projects: [{ testMatch: ['<rootDir>/**/*.test.ts', '<rootDir>/**/*.spec.ts'] }] };\n"
	);
	write(
		repository,
		'apps/function-return/jest.config.ts',
		[
			'function makeConfig() {',
			"\treturn { projects: [{ testMatch: ['<rootDir>/**/*.test.ts', '<rootDir>/**/*.spec.ts'] }] };",
			'}',
			'export default makeConfig();'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/directional-mutation/jest.config.ts',
		[
			"const config = { testMatch: ['<rootDir>/**/*.test.ts', '<rootDir>/**/*.spec.ts'] };",
			"if (process.env.CI) config.testMatch = ['<rootDir>/**/*.test.ts'];",
			'config.onlyChanged = true;',
			'export default config;'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/dynamic/jest.config.ts',
		["const config = { testMatch: ['<rootDir>/**/*.test.ts'] };", 'export default async () => config;'].join('\n') +
			'\n'
	);
	write(
		repository,
		'apps/wrapped/jest.config.js',
		["const config = { roots: ['<rootDir>'] };", 'module.exports = wrap(config);'].join('\n') + '\n'
	);
	write(
		repository,
		'apps/config-package/package.json',
		JSON.stringify(
			{
				name: 'config-package',
				jest: {
					testMatch: ['<rootDir>/**/*.test.ts'],
					testPathIgnorePatterns: ['/generated/']
				}
			},
			null,
			2
		) + '\n'
	);
	write(repository, 'apps/unit/jest.config.ts', "export default { roots: ['<rootDir>'] };\n");
	write(
		repository,
		'apps/unit/project.json',
		JSON.stringify(
			{
				name: 'unit',
				targets: {
					unit: {
						executor: '@nx/jest:jest',
						options: { jestConfig: 'apps/unit/jest.config.ts', roots: ['apps/unit'] }
					}
				}
			},
			null,
			2
		) + '\n'
	);
	write(
		repository,
		'workspace.json',
		JSON.stringify(
			{
				projects: {
					other: {
						targets: {
							test: {
								executor: '@nx/jest:jest',
								options: {
									roots: ['apps/other'],
									onlyChanged: true,
									watch: true,
									passWithNoTests: true
								}
							}
						}
					}
				}
			},
			null,
			2
		) + '\n'
	);
	git(repository, 'add', '.');
	git(repository, 'commit', '--quiet', '-m', 'synthetic base');
	const base = git(repository, 'rev-parse', 'HEAD');

	write(repository, 'apps/web/.env.sample', 'NEXT_PUBLIC_SUFFIXED_ENV_RETAINED=true\n');
	git(
		repository,
		'rm',
		'--quiet',
		'apps/web/app/page.tsx',
		'apps/web/app/layout.tsx',
		'apps/web/core/components/anonymous-modal.tsx'
	);
	write(
		repository,
		'apps/web/app/api/sample/route.ts',
		[
			'const load = async () => undefined;',
			'export { load as GET };',
			'async function POST() { return undefined; }',
			'export const PUT = async () => undefined;'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/web/core/navigation.tsx',
		[
			"export const links = [<a href='/same' />, <a href='/a' />, <a href='/z' />, <a href='/ä' />];",
			"export const menu = [{ href: '/object' }];",
			"export const ACCOUNT_ROUTE = '/account';",
			"export const SETTINGS_PATH = '/settings';",
			'export const api = [process.env.NEXT_PUBLIC_API_URL];',
			'export const assets = import.meta.env.NEXT_PUBLIC_ASSET_URL;',
			'const { NEXT_PUBLIC_DESTRUCTURED, NEXT_PUBLIC_DUPLICATE: processDuplicate } = process.env;',
			'const { NEXT_PUBLIC_IMPORT_ALIAS: importAlias } = import.meta.env;',
			`const fixture = "<a href='/fake-href' /> process.env.NEXT_PUBLIC_FAKE";`,
			"// const commented = { href: '/comment-href', env: process.env.NEXT_PUBLIC_COMMENT };",
			'void fixture; void NEXT_PUBLIC_DESTRUCTURED; void processDuplicate; void importAlias;'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/web/core/imperative-navigation.ts',
		[
			'const env = process.env;',
			'const publicEnv = env;',
			'const metaEnv = import.meta.env;',
			'const aliasUses = [metaEnv.NEXT_PUBLIC_META_ALIAS_URL];',
			'const { NEXT_PUBLIC_ALIAS_DESTRUCTURED } = publicEnv;',
			"navigation.replace('/replace');",
			"redirect('/changed-redirect');",
			'permanentRedirect(dynamicDestination);',
			"location.assign('/assign');",
			'window.location.replace(dynamicDestination);',
			"const items = ['/not-navigation'];",
			"items.push('/still-not-navigation');",
			'void aliasUses; void NEXT_PUBLIC_ALIAS_DESTRUCTURED;'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/web/core/public/index.ts',
		["export { default as AccountFeature } from './account-feature';", "export * from './middle';"].join('\n') +
			'\n'
	);
	write(
		repository,
		'apps/web/core/public/leaf.ts',
		[
			'export type RuntimeToType = { value: string };',
			'export type LeafType = { value: string };',
			'const PrivateLeaf = true;',
			'void PrivateLeaf;'
		].join('\n') + '\n'
	);
	write(repository, 'packages/contracts/leaf.d.ts', 'interface PrivateDeclaredOnly { value: string }\n');
	write(repository, 'packages/contracts-mts/leaf.d.mts', 'type PrivateDeclaredMts = string;\n');
	write(repository, 'packages/contracts-cts/leaf.d.cts', 'type PrivateDeclaredCts = string;\n');
	write(repository, 'packages/ambiguous/b.ts', 'export const OnlyB = true; export const SharedName = false;\n');
	write(
		repository,
		'packages/imported/index.ts',
		[
			"import DefaultThing, { NamedThing as LocalNamed, type TypeThing as LocalType } from './leaf';",
			"import * as ThingNamespace from './namespace';",
			'export { LocalNamed as ImportedNamed, LocalType as ImportedType, ThingNamespace };',
			"export * from './star-a';",
			"export * from './star-b';",
			'void DefaultThing;'
		].join('\n') + '\n'
	);
	write(
		repository,
		'packages/imported/star-b.ts',
		'export const OtherStar = true; export const ImportedNamed = false;\n'
	);
	write(repository, 'packages/cross-kind/types.ts', 'export interface CrossKind { value: string }\n');
	write(
		repository,
		'packages/type-star/leaf.ts',
		[
			'export interface TypeOnly { value: string }',
			'export class RuntimeAndTypeClass {}',
			'export enum RuntimeAndTypeEnum { Value }'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/web/core/components/overlays.tsx',
		[
			'export const DialogTrigger = () => null;',
			'const DrawerTrigger = () => null;',
			'export { DrawerTrigger };',
			`const fixture = 'FakeModal in a string';`,
			'// function CommentDrawer() {}',
			'void fixture;'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/web/core/components/overlay-identities.tsx',
		[
			'type DialogState = { open: boolean };',
			'const DialogOpen = false;',
			'const InternalModal = () => null;',
			'const CommandDialog = () => null;',
			'const StoredDrawer = { open: () => undefined };',
			'export { StoredDrawer as ExportedDrawer };',
			'void DialogOpen; void CommandDialog;'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/web/core/services/account.service.ts',
		[
			'export class AccountService {',
			'\tconstructor() {}',
			'\tgetAccount(id: string): string { return id; }',
			'\tprivate hiddenAccount() {}',
			'}'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/web/core/services/requests/callables.ts',
		[
			'function directRequest() {}',
			'export default function defaultRequest() {}',
			'const arrowRequest = () => undefined;',
			'const localRequest = function () {};',
			'const aliasedRequest = () => undefined;',
			'const serviceObject = { getThing() {}, postThing: async () => undefined, state: true };',
			'export { localRequest, serviceObject as RequestService };',
			'export const InlineService = { deleteThing() {}, state: false };',
			'void directRequest; void arrowRequest; void aliasedRequest;'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/web/core/services/client/api/tasks/task-status.service.ts',
		[
			'export class TaskStatusService { getTaskStatuses() { return []; } }',
			'const taskStatusService = new TaskStatusService();',
			'const taskPriorityService = new TaskStatusService();',
			'void taskStatusService; void taskPriorityService;'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/web/core/services/client/api/tasks/aliased-task.service.ts',
		[
			'export class AliasedTaskService { getTasks() { return []; } }',
			'const primary = new AliasedTaskService();',
			'const alias = primary;',
			'void alias;'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/web/core/services/client/api/tasks/metadata.service.ts',
		"export { sourceService } from './source.service';\n"
	);
	write(
		repository,
		'apps/web/core/account.cy.ts',
		[
			"describe.skip.each([{ name: 'one' }])('account $name', () => {",
			"\tit.skip.each([1])('loads %s', () => undefined);",
			"\ttest.concurrent.only.each([1])('parallel %s', () => undefined);",
			"\tit.skip.each`value`('tagged loads %s', () => undefined);",
			"\ttest.concurrent.only.each`value`('tagged parallel %s', () => undefined);",
			"\txit('legacy %s', () => undefined);",
			'});',
			"describe.only.each`value`('tagged account %s', () => undefined);",
			`const fixture = "test.skip('fixture is not a test')";`,
			"// describe.only('comment is not a test', () => undefined);",
			'void fixture;'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/web/core/aliases.test.ts',
		[
			"import { test as check, describe as suite } from '@jest/globals';",
			"import * as jestGlobals from '@jest/globals';",
			'const local = check;',
			"check.skip('named alias', () => undefined);",
			"jestGlobals.test.todo('namespace alias');",
			"suite('aliased suite', () => undefined);",
			'void local;'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/web/project.json',
		JSON.stringify(
			{
				name: 'web',
				targets: {
					test: {
						executor: 'nx:run-commands',
						options: {
							jestConfig: 'apps/web/other-jest.config.ts',
							passWithNoTests: true,
							findRelatedTests: 'apps/web/core/head.ts',
							onlyChanged: true,
							changedSince: 'develop',
							watch: true,
							config: '{"testMatch":["only"]}'
						}
					}
				}
			},
			null,
			2
		) + '\n'
	);
	write(
		repository,
		'apps/web/jest.config.ts',
		[
			"const TEST_MATCH = ['<rootDir>/**/*.test.ts'];",
			"const TEST_REGEX = ['.*\\\\.spec\\\\.ts$'];",
			"const ROOTS = ['<rootDir>/core'];",
			"const IGNORES = ['/node_modules/', '/architecture/'];",
			'const BASE_SELECTION = { testMatch: TEST_MATCH, testRegex: TEST_REGEX };',
			'const config = { ...BASE_SELECTION };',
			'config.roots = ROOTS;',
			'config.testPathIgnorePatterns = IGNORES;',
			"config.testNamePattern = 'account';",
			'export default config;'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/secondary/jest.config.ts',
		[
			"const config = { testMatch: ['<rootDir>/**/*.test.ts'] };",
			"const effective = { ...config, testPathIgnorePatterns: ['/generated/', '/architecture/'] };",
			'export default effective;'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/common/jest.config.js',
		[
			"const selection = { testRegex: ['.*\\\\.test\\\\.js$'] };",
			'module.exports = { ...selection };',
			"module.exports.testPathIgnorePatterns = ['/node_modules/', '/legacy/'];"
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/exports/jest.config.js',
		[
			"exports.testMatch = ['<rootDir>/**/*.spec.js'];",
			"exports.testPathIgnorePatterns = ['/vendor/', '/skipped/'];"
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/assign-esm/jest.config.ts',
		[
			"const selection = { testMatch: ['<rootDir>/**/*.test.ts'] };",
			"const ignored = { testPathIgnorePatterns: ['/generated/', '/architecture/'] };",
			'export default Object.assign({}, selection, ignored);'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/assign-cjs/jest.config.js',
		[
			"const selection = { testRegex: ['.*\\\\.spec\\\\.js$'] };",
			"const ignored = { testPathIgnorePatterns: ['/vendor/', '/legacy/'] };",
			'module.exports = Object.assign({}, selection, ignored);'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/unknown-esm/jest.config.ts',
		"export default mysteryConfig({ testMatch: ['<rootDir>/only.test.ts'] });\n"
	);
	write(
		repository,
		'apps/unknown-cjs/jest.config.js',
		"module.exports = unknownFactory({ roots: ['<rootDir>/only'] });\n"
	);
	write(
		repository,
		'apps/mutating/jest.config.ts',
		[
			"const config = { testMatch: ['<rootDir>/**/*.test.ts', '<rootDir>/**/*.spec.ts'], testPathIgnorePatterns: ['/node_modules/'] };",
			"config.testPathIgnorePatterns.push('/architecture/');",
			'if (process.env.CI) { config.testMatch.splice(0, 1); }',
			'export default config;'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/function/jest.config.ts',
		[
			"const config = { testMatch: ['<rootDir>/**/*.test.ts', '<rootDir>/**/*.spec.ts'] };",
			'function resolveConfig() {',
			"\tconfig.testMatch = ['<rootDir>/only.test.ts'];",
			'\treturn config;',
			'}',
			'resolveConfig();',
			'export default config;'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/conditional/jest.config.ts',
		[
			"const config = { testMatch: ['<rootDir>/**/*.test.ts', '<rootDir>/**/*.spec.ts'] };",
			"if (process.env.CI) config.testMatch = ['<rootDir>/only.test.ts'];",
			'config.onlyChanged = false;',
			'config.passWithNoTests = false;',
			'export default config;'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/projects/jest.config.ts',
		"export default { projects: [{ testMatch: ['<rootDir>/only.test.ts'] }] };\n"
	);
	write(
		repository,
		'apps/function-return/jest.config.ts',
		[
			'function makeConfig() {',
			"\treturn { projects: [{ testMatch: ['<rootDir>/**/*.test.ts'] }] };",
			'}',
			'export default makeConfig();'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/directional-mutation/jest.config.ts',
		[
			"const config = { testMatch: ['<rootDir>/**/*.test.ts', '<rootDir>/**/*.spec.ts'] };",
			"if (process.env.CI) config.testMatch = ['<rootDir>/**/*.test.ts'];",
			'config.onlyChanged = false;',
			'export default config;'
		].join('\n') + '\n'
	);
	write(
		repository,
		'apps/dynamic/jest.config.ts',
		["const config = { testMatch: ['<rootDir>/only.test.ts'] };", 'export default async () => config;'].join('\n') +
			'\n'
	);
	write(
		repository,
		'apps/wrapped/jest.config.js',
		["const config = { roots: ['<rootDir>/only'] };", 'module.exports = wrap(config);'].join('\n') + '\n'
	);
	write(
		repository,
		'apps/config-package/package.json',
		JSON.stringify(
			{
				name: 'config-package',
				jest: {
					testMatch: ['<rootDir>/**/*.test.ts'],
					testPathIgnorePatterns: ['/generated/', '/architecture/']
				}
			},
			null,
			2
		) + '\n'
	);
	write(
		repository,
		'apps/unit/project.json',
		JSON.stringify(
			{
				name: 'unit',
				targets: {
					unit: {
						executor: '@nx/jest:jest',
						options: {
							jestConfig: 'apps/unit/jest.config.ts',
							roots: ['apps/unit/specs'],
							testPathIgnorePatterns: ['legacy']
						}
					}
				}
			},
			null,
			2
		) + '\n'
	);
	write(
		repository,
		'workspace.json',
		JSON.stringify(
			{
				projects: {
					other: {
						targets: {
							test: {
								executor: '@nx/jest:jest',
								options: {
									roots: ['apps/other'],
									onlyChanged: false,
									watch: false,
									passWithNoTests: false
								}
							}
						}
					}
				}
			},
			null,
			2
		) + '\n'
	);
	write(
		repository,
		'nx.json',
		JSON.stringify(
			{
				targetDefaults: {
					test: {
						executor: '@nx/jest:jest',
						options: {
							roots: ['apps/web/core'],
							testPathPattern: ['apps/web/core'],
							testPathIgnorePatterns: ['architecture'],
							watch: true
						}
					},
					'@nx/jest:jest': {
						options: {
							testNamePattern: 'account',
							findRelatedTests: 'apps/web/core/head.ts',
							onlyChanged: true,
							changedSince: 'develop'
						}
					}
				}
			},
			null,
			2
		) + '\n'
	);
	git(repository, 'add', '.');
	git(repository, 'commit', '--quiet', '-m', 'synthetic regression');

	return { base, head: git(repository, 'rev-parse', 'HEAD'), repository };
}

// The real surface's JSON outgrew spawnSync's 1 MiB default output buffer (ENOBUFS) once the Docs, chat and
// integration proxies landed; it is read whole, so the buffer is sized well past it.
const SURFACE_MAX_BUFFER = 64 * 1024 * 1024;

let realHeadSurface: Surface | undefined;

function collectRealHeadSurface(): Surface {
	if (realHeadSurface) return realHeadSurface;
	const expression = [
		`import { collectSurface } from ${JSON.stringify(pathToFileURL(SCRIPT).href)};`,
		`const result = collectSurface('HEAD', { cwd: ${JSON.stringify(REPOSITORY_ROOT)} });`,
		'process.stdout.write(JSON.stringify(result.surface));'
	].join('\n');
	const result = checkedSpawn(
		spawnSync(process.execPath, ['--input-type=module', '--eval', expression], {
			encoding: 'utf8',
			maxBuffer: SURFACE_MAX_BUFFER
		})
	);
	if (result.status !== 0) throw new Error(result.stderr);
	realHeadSurface = JSON.parse(result.stdout) as Surface;
	return realHeadSurface;
}

describe('Ever Teams feature surface preservation', () => {
	let fixture: ReturnType<typeof createSyntheticHistory>;
	let violationRun: CliResult;

	beforeAll(() => {
		fixture = createSyntheticHistory();
		violationRun = runCli(fixture.repository, fixture.base, fixture.head);
	});

	afterAll(() => {
		rmSync(fixture.repository, { recursive: true, force: true });
	});

	it('exits 1, writes evidence, and reports violations on stderr', () => {
		expect(violationRun.status).toBe(1);
		expect(violationRun.stderr).toContain('feature preservation failed');
		expect(violationRun.report?.ok).toBe(false);
		expect(violationRun.report?.violations.length).toBeGreaterThan(0);
	});

	it('protects root and nested App Router pages and layouts', () => {
		expect(violationRun.report?.violations).toEqual(
			expect.arrayContaining([
				{ category: 'routes', kind: 'removed', value: 'apps/web/app/page.tsx' },
				{ category: 'routes', kind: 'removed', value: 'apps/web/app/layout.tsx' }
			])
		);
		expect(violationRun.report?.base.surface.routes).toContain('apps/web/app/account/page.tsx');
	});

	it('protects route handler files and each outward HTTP verb independently', () => {
		expect(violationRun.report?.base.surface.routes).toEqual(
			expect.arrayContaining([
				'apps/web/app/api/sample/route.ts',
				'apps/web/app/api/sample/route.ts::GET',
				'apps/web/app/api/sample/route.ts::POST',
				'apps/web/app/api/sample/route.ts::PUT'
			])
		);
		expect(violationRun.report?.head.surface.routes).toContain('apps/web/app/api/sample/route.ts');
		expect(violationRun.report?.violations).toContainEqual({
			category: 'routes',
			kind: 'removed',
			value: 'apps/web/app/api/sample/route.ts::POST'
		});
	});

	it('collects public method declarations and typed arrow/function properties only', () => {
		expect(violationRun.report?.base.surface.serviceMethods).toEqual(
			expect.arrayContaining([
				'apps/web/core/services/account.service.ts::AccountService.createAccount',
				'apps/web/core/services/account.service.ts::AccountService.getAccount',
				'apps/web/core/services/account.service.ts::AccountService.lookupAccount'
			])
		);
		expect(violationRun.report?.base.surface.serviceMethods).not.toEqual(
			expect.arrayContaining([
				'apps/web/core/services/account.service.ts::AccountService.constructor',
				'apps/web/core/services/account.service.ts::AccountService.hiddenAccount',
				'apps/web/core/services/account.service.ts::AccountService.guardedAccount'
			])
		);
		expect(violationRun.report?.violations).toContainEqual({
			category: 'serviceMethods',
			kind: 'removed',
			value: 'apps/web/core/services/account.service.ts::AccountService.createAccount'
		});
	});

	it('protects every outward top-level and exported service-object callable', () => {
		const path = 'apps/web/core/services/requests/callables.ts';
		expect(violationRun.report?.base.surface.serviceMethods).toEqual(
			expect.arrayContaining([
				`${path}::directRequest`,
				`${path}::default`,
				`${path}::arrowRequest`,
				`${path}::localRequest`,
				`${path}::renamedRequest`,
				`${path}::RequestService.getThing`,
				`${path}::RequestService.postThing`,
				`${path}::InlineService.deleteThing`,
				`${path}::InlineService.patchThing`
			])
		);
		expect(violationRun.report?.base.surface.serviceMethods.join('\n')).not.toContain('InlineService.state');
		expect(violationRun.report?.violations).toEqual(
			expect.arrayContaining([
				{ category: 'serviceMethods', kind: 'removed', value: `${path}::directRequest` },
				{ category: 'serviceMethods', kind: 'removed', value: `${path}::arrowRequest` },
				{ category: 'serviceMethods', kind: 'removed', value: `${path}::renamedRequest` },
				{ category: 'serviceMethods', kind: 'removed', value: `${path}::InlineService.patchThing` }
			])
		);
	});

	it('preserves direct and aliased outward identities for class-instance service singletons', () => {
		const path = 'apps/web/core/services/client/api/tasks/task-status.service.ts';
		expect(violationRun.report?.base.surface.serviceMethods).toEqual(
			expect.arrayContaining([
				`${path}::TaskStatusService.getTaskStatuses`,
				`${path}::taskStatusService`,
				`${path}::metadataService`
			])
		);
		expect(violationRun.report?.head.surface.serviceMethods).toContain(
			`${path}::TaskStatusService.getTaskStatuses`
		);
		expect(violationRun.report?.violations).toEqual(
			expect.arrayContaining([
				{ category: 'serviceMethods', kind: 'removed', value: `${path}::taskStatusService` },
				{ category: 'serviceMethods', kind: 'removed', value: `${path}::metadataService` }
			])
		);
	});

	it('preserves singleton identity through local aliases and source-module reexports', () => {
		const aliasPath = 'apps/web/core/services/client/api/tasks/aliased-task.service.ts';
		const sourcePath = 'apps/web/core/services/client/api/tasks/source.service.ts';
		const reexportPath = 'apps/web/core/services/client/api/tasks/metadata.service.ts';
		expect(violationRun.report?.base.surface.serviceMethods).toEqual(
			expect.arrayContaining([
				`${aliasPath}::outwardTaskService`,
				`${aliasPath}::outwardTaskService=>${aliasPath}::primary`,
				`${reexportPath}::outwardMetadataService`,
				`${reexportPath}::outwardMetadataService=>${sourcePath}::sourceService`
			])
		);
		expect(violationRun.report?.head.surface.serviceMethods).toEqual(
			expect.arrayContaining([
				`${aliasPath}::AliasedTaskService.getTasks`,
				`${sourcePath}::SourceService.getSource`,
				`${sourcePath}::sourceService`
			])
		);
		expect(violationRun.report?.violations).toEqual(
			expect.arrayContaining([
				{ category: 'serviceMethods', kind: 'removed', value: `${aliasPath}::outwardTaskService` },
				{
					category: 'serviceMethods',
					kind: 'removed',
					value: `${aliasPath}::outwardTaskService=>${aliasPath}::primary`
				},
				{ category: 'serviceMethods', kind: 'removed', value: `${reexportPath}::outwardMetadataService` },
				{
					category: 'serviceMethods',
					kind: 'removed',
					value: `${reexportPath}::outwardMetadataService=>${sourcePath}::sourceService`
				}
			])
		);
	});

	it('resolves transitive barrel exports, kinds, and cycles without exposing private declarations', () => {
		expect(violationRun.report?.base.surface.publicExports).toEqual(
			expect.arrayContaining([
				'apps/web/core/public/index.ts::runtime::default',
				'apps/web/core/public/index.ts::runtime::AccountFeature',
				'apps/web/core/public/index.ts::runtime::AccountNamespace',
				'apps/web/core/public/index.ts::type::AccountType',
				'apps/web/core/public/index.ts::type::ExtraType',
				'apps/web/core/public/index.ts::runtime::renamedHelper',
				'apps/web/core/public/index.ts::runtime::directExport',
				'apps/web/core/public/index.ts::runtime::LeafRuntime',
				'apps/web/core/public/index.ts::runtime::RuntimeToType',
				'apps/web/core/public/index.ts::type::LeafType',
				'apps/web/core/public/index.ts::runtime::CycleRuntime',
				'packages/contracts/index.d.ts::type::DeclaredOnly',
				'packages/contracts-mts/index.d.mts::type::DeclaredMts',
				'packages/contracts-cts/index.d.cts::type::DeclaredCts'
			])
		);
		expect(violationRun.report?.base.surface.publicExports.join('\n')).not.toContain('PrivateLeaf');
		expect(violationRun.report?.violations).toContainEqual({
			category: 'publicExports',
			kind: 'removed',
			value: 'apps/web/core/public/index.ts::runtime::LeafRuntime'
		});
		expect(violationRun.report?.violations).toContainEqual({
			category: 'publicExports',
			kind: 'removed',
			value: 'apps/web/core/public/index.ts::runtime::RuntimeToType'
		});
		expect(violationRun.report?.violations).toEqual(
			expect.arrayContaining([
				{
					category: 'publicExports',
					kind: 'removed',
					value: 'packages/contracts/index.d.ts::type::DeclaredOnly'
				},
				{
					category: 'publicExports',
					kind: 'removed',
					value: 'packages/contracts-mts/index.d.mts::type::DeclaredMts'
				},
				{
					category: 'publicExports',
					kind: 'removed',
					value: 'packages/contracts-cts/index.d.cts::type::DeclaredCts'
				}
			])
		);
	});

	it('removes newly ambiguous star names while retaining one shared source binding', () => {
		expect(violationRun.report?.base.surface.publicExports).toEqual(
			expect.arrayContaining([
				'packages/ambiguous/index.ts::runtime::SharedName',
				'packages/same-binding/index.ts::runtime::SharedSame'
			])
		);
		expect(violationRun.report?.head.surface.publicExports).toContain(
			'packages/same-binding/index.ts::runtime::SharedSame'
		);
		expect(violationRun.report?.violations).toContainEqual({
			category: 'publicExports',
			kind: 'removed',
			value: 'packages/ambiguous/index.ts::runtime::SharedName'
		});
	});

	it('propagates only actual type bindings through export type star', () => {
		expect(violationRun.report?.base.surface.publicExports).toEqual(
			expect.arrayContaining([
				'packages/type-star/index.ts::type::TypeOnly',
				'packages/type-star/index.ts::type::RuntimeAndTypeClass',
				'packages/type-star/index.ts::type::RuntimeAndTypeEnum'
			])
		);
		expect(violationRun.report?.base.surface.publicExports).not.toContain(
			'packages/type-star/index.ts::type::RuntimeOnly'
		);
		expect(violationRun.report?.violations).not.toContainEqual({
			category: 'publicExports',
			kind: 'removed',
			value: 'packages/type-star/index.ts::type::RuntimeOnly'
		});
	});

	it('resolves imported-local exports and applies ambiguity across runtime and type origins', () => {
		expect(violationRun.report?.base.surface.publicExports).toEqual(
			expect.arrayContaining([
				'packages/imported/index.ts::runtime::ImportedDefault',
				'packages/imported/index.ts::runtime::ImportedNamed',
				'packages/imported/index.ts::type::ImportedType',
				'packages/imported/index.ts::runtime::ThingNamespace',
				'packages/cross-kind/index.ts::runtime::CrossKind',
				'packages/same-class/index.ts::runtime::SharedClass',
				'packages/same-class/index.ts::type::SharedClass'
			])
		);
		expect(violationRun.report?.violations).toContainEqual({
			category: 'publicExports',
			kind: 'removed',
			value: 'packages/imported/index.ts::runtime::ImportedDefault'
		});
		expect(violationRun.report?.head.surface.publicExports).toContain(
			'packages/imported/index.ts::runtime::ImportedNamed'
		);
		expect(violationRun.report?.head.surface.publicExports).not.toContain(
			'packages/cross-kind/index.ts::runtime::CrossKind'
		);
		expect(violationRun.report?.head.surface.publicExports).not.toContain(
			'packages/cross-kind/index.ts::type::CrossKind'
		);
		expect(violationRun.report?.violations).toContainEqual({
			category: 'publicExports',
			kind: 'removed',
			value: 'packages/cross-kind/index.ts::runtime::CrossKind'
		});
	});

	it('protects every exported overlay symbol in a multi-component file', () => {
		expect(violationRun.report?.base.surface.overlayComponents).toEqual(
			expect.arrayContaining([
				'apps/web/core/components/overlays.tsx::DialogTrigger',
				'apps/web/core/components/overlays.tsx::DialogContent',
				'apps/web/core/components/overlays.tsx::DrawerTrigger',
				'apps/web/core/components/anonymous-modal.tsx'
			])
		);
		expect(violationRun.report?.base.surface.overlayComponents.join('\n')).not.toContain('FakeModal');
		expect(violationRun.report?.base.surface.overlayComponents.join('\n')).not.toContain('CommentDrawer');
		expect(violationRun.report?.violations).toContainEqual({
			category: 'overlayComponents',
			kind: 'removed',
			value: 'apps/web/core/components/overlays.tsx::DialogContent'
		});
		expect(violationRun.report?.violations).toContainEqual({
			category: 'overlayComponents',
			kind: 'removed',
			value: 'apps/web/core/components/anonymous-modal.tsx'
		});
	});

	it('distinguishes overlay components and outward runtime export identities from type or state names', () => {
		const path = 'apps/web/core/components/overlay-identities.tsx';
		expect(violationRun.report?.base.surface.overlayComponents).toEqual(
			expect.arrayContaining([
				`${path}::InternalModal`,
				`${path}::CommandDialog`,
				`${path}::export::CommandDialog`,
				`${path}::export::QuickDialog`,
				`${path}::export::ExportedDrawer`,
				`${path}::export::default`
			])
		);
		expect(violationRun.report?.base.surface.overlayComponents.join('\n')).not.toContain('DialogState');
		expect(violationRun.report?.base.surface.overlayComponents.join('\n')).not.toContain('DialogOpen');
		expect(violationRun.report?.head.surface.overlayComponents).toContain(`${path}::CommandDialog`);
		expect(violationRun.report?.violations).toEqual(
			expect.arrayContaining([
				{ category: 'overlayComponents', kind: 'removed', value: `${path}::export::CommandDialog` },
				{ category: 'overlayComponents', kind: 'removed', value: `${path}::export::QuickDialog` },
				{ category: 'overlayComponents', kind: 'removed', value: `${path}::export::default` }
			])
		);
	});

	it('finds cy/e2e tests and every skip/only chain without parsing strings or comments', () => {
		expect(violationRun.report?.base.surface.testNames).toEqual(
			expect.arrayContaining([
				'apps/web/core/account.cy.ts::account $name::#1',
				'apps/web/core/account.cy.ts::loads %s::#1',
				'apps/web/core/account.cy.ts::parallel %s::#1',
				'apps/web/core/account.e2e.ts::e2e account::#1'
			])
		);
		expect(violationRun.report?.head.surface.testMarkers).toEqual(
			expect.arrayContaining([
				'apps/web/core/account.cy.ts::describe.skip.each::account $name::#1',
				'apps/web/core/account.cy.ts::it.skip.each::loads %s::#1',
				'apps/web/core/account.cy.ts::test.concurrent.only.each::parallel %s::#1',
				'apps/web/core/account.cy.ts::xit::legacy %s::#1',
				'apps/web/core/account.cy.ts::it.skip.each::tagged loads %s::#1',
				'apps/web/core/account.cy.ts::test.concurrent.only.each::tagged parallel %s::#1',
				'apps/web/core/account.cy.ts::describe.only.each::tagged account %s::#1'
			])
		);
		expect(violationRun.report?.head.surface.testNames.join('\n')).not.toContain('fixture is not a test');
		expect(violationRun.report?.head.surface.testNames.join('\n')).not.toContain('comment is not a test');
	});

	it('resolves Jest global imports, namespaces, and simple local test aliases', () => {
		const path = 'apps/web/core/aliases.test.ts';
		expect(violationRun.report?.base.surface.testNames).toEqual(
			expect.arrayContaining([
				`${path}::named alias::#1`,
				`${path}::namespace alias::#1`,
				`${path}::local alias::#1`,
				`${path}::aliased suite::#1`
			])
		);
		expect(violationRun.report?.head.surface.testMarkers).toEqual(
			expect.arrayContaining([`${path}::test.skip::named alias::#1`, `${path}::test.todo::namespace alias::#1`])
		);
		expect(violationRun.report?.violations).toContainEqual({
			category: 'testNames',
			kind: 'removed',
			value: `${path}::local alias::#1`
		});
	});

	it('protects effective Jest/Nx selection and wiring', () => {
		expect(violationRun.report?.violations).toEqual(
			expect.arrayContaining([
				{
					category: 'testConfiguration',
					kind: 'removed',
					value: 'apps/web/project.json::targets.test.executor=@nx/jest:jest'
				},
				{
					category: 'testConfiguration',
					kind: 'removed',
					value: 'apps/web/project.json::targets.test.options.jestConfig=apps/web/jest.config.ts'
				},
				{
					category: 'testConfiguration',
					kind: 'removed',
					value: 'apps/web/jest.config.ts::testMatch=<rootDir>/**/*.cy.ts'
				},
				{
					category: 'exclusions',
					kind: 'added',
					value: 'apps/web/jest.config.ts::testPathIgnorePatterns=/architecture/'
				},
				{
					category: 'testConfiguration',
					kind: 'removed',
					value: 'nx.json::targetDefaults.test.options.testPathPattern=apps/web'
				},
				{
					category: 'testConfiguration',
					kind: 'removed',
					value: 'nx.json::targetDefaults.@nx/jest:jest.options.testNamePattern=preserved'
				},
				{
					category: 'exclusions',
					kind: 'added',
					value: 'nx.json::targetDefaults.test.options.testPathIgnorePatterns=architecture'
				},
				{
					category: 'testConfiguration',
					kind: 'added',
					value: 'apps/web/jest.config.ts::testNamePattern=account'
				}
			])
		);
	});

	it('resolves the exported ESM and CommonJS Jest config objects and their mutations', () => {
		expect(violationRun.report?.base.surface.testConfiguration).toEqual(
			expect.arrayContaining([
				'apps/secondary/jest.config.ts::testMatch=<rootDir>/**/*.test.ts',
				'apps/common/jest.config.js::testRegex=.*\\.test\\.js$',
				'apps/exports/jest.config.js::testMatch=<rootDir>/**/*.spec.js'
			])
		);
		expect(violationRun.report?.base.surface.exclusions).toEqual(
			expect.arrayContaining([
				'apps/secondary/jest.config.ts::testPathIgnorePatterns=/generated/',
				'apps/common/jest.config.js::testPathIgnorePatterns=/node_modules/',
				'apps/exports/jest.config.js::testPathIgnorePatterns=/vendor/'
			])
		);
		expect(violationRun.report?.violations).toEqual(
			expect.arrayContaining([
				{
					category: 'exclusions',
					kind: 'added',
					value: 'apps/secondary/jest.config.ts::testPathIgnorePatterns=/architecture/'
				},
				{
					category: 'exclusions',
					kind: 'added',
					value: 'apps/common/jest.config.js::testPathIgnorePatterns=/legacy/'
				},
				{
					category: 'exclusions',
					kind: 'added',
					value: 'apps/exports/jest.config.js::testPathIgnorePatterns=/skipped/'
				}
			])
		);
	});

	it('merges every Object.assign source for ESM and CommonJS Jest exports', () => {
		expect(violationRun.report?.base.surface.testConfiguration).toEqual(
			expect.arrayContaining([
				'apps/assign-esm/jest.config.ts::testMatch=<rootDir>/**/*.test.ts',
				'apps/assign-cjs/jest.config.js::testRegex=.*\\.spec\\.js$'
			])
		);
		expect(violationRun.report?.base.surface.exclusions).toEqual(
			expect.arrayContaining([
				'apps/assign-esm/jest.config.ts::testPathIgnorePatterns=/generated/',
				'apps/assign-cjs/jest.config.js::testPathIgnorePatterns=/vendor/'
			])
		);
		expect(violationRun.report?.violations).toEqual(
			expect.arrayContaining([
				{
					category: 'exclusions',
					kind: 'added',
					value: 'apps/assign-esm/jest.config.ts::testPathIgnorePatterns=/architecture/'
				},
				{
					category: 'exclusions',
					kind: 'added',
					value: 'apps/assign-cjs/jest.config.js::testPathIgnorePatterns=/legacy/'
				}
			])
		);
	});

	it('fails closed with expression-specific tokens for unknown ESM and CommonJS calls', () => {
		expect(violationRun.report?.base.surface.exclusions).toEqual(
			expect.arrayContaining([
				"apps/unknown-esm/jest.config.ts::<unresolvedConfig>=mysteryConfig({ testMatch: ['<rootDir>/**/*.test.ts'] })",
				"apps/unknown-cjs/jest.config.js::<unresolvedConfig>=unknownFactory({ roots: ['<rootDir>'] })"
			])
		);
		expect(
			violationRun.report?.base.surface.testConfiguration.some((value) => value.startsWith('apps/unknown-'))
		).toBe(false);
		expect(violationRun.report?.violations).toEqual(
			expect.arrayContaining([
				{
					category: 'exclusions',
					kind: 'added',
					value: "apps/unknown-esm/jest.config.ts::<unresolvedConfig>=mysteryConfig({ testMatch: ['<rootDir>/only.test.ts'] })"
				},
				{
					category: 'exclusions',
					kind: 'added',
					value: "apps/unknown-cjs/jest.config.js::<unresolvedConfig>=unknownFactory({ roots: ['<rootDir>/only'] })"
				}
			])
		);
	});

	it('fails closed on nested config mutations and source-sensitive dynamic wrappers', () => {
		const mutationPrefix = 'apps/mutating/jest.config.ts::<configMutation>=';
		const baseMutationTokens = violationRun.report?.base.surface.exclusions.filter((value) =>
			value.startsWith(mutationPrefix)
		);
		const headMutationTokens = violationRun.report?.head.surface.exclusions.filter((value) =>
			value.startsWith(mutationPrefix)
		);
		expect(baseMutationTokens).toHaveLength(2);
		expect(headMutationTokens).toHaveLength(2);
		expect(baseMutationTokens).not.toEqual(headMutationTokens);

		for (const path of ['apps/dynamic/jest.config.ts', 'apps/wrapped/jest.config.js']) {
			const prefix = `${path}::<unresolvedConfig>=`;
			const baseToken = violationRun.report?.base.surface.exclusions.find((value) => value.startsWith(prefix));
			const headToken = violationRun.report?.head.surface.exclusions.find((value) => value.startsWith(prefix));
			if (!baseToken || !headToken) throw new Error(`Missing unresolved config evidence for ${path}`);
			expect(baseToken).toContain('::source=');
			expect(headToken).toContain('::source=');
			expect(baseToken).not.toBe(headToken);
			expect(violationRun.report?.violations).toContainEqual({
				category: 'exclusions',
				kind: 'added',
				value: headToken
			});
		}
	});

	it('fails closed when local function and conditional assignments narrow an exported Jest config', () => {
		for (const path of ['apps/function/jest.config.ts', 'apps/conditional/jest.config.ts']) {
			const prefix = `${path}::<configMutation>=`;
			const baseToken = violationRun.report?.base.surface.exclusions.find((value) => value.startsWith(prefix));
			const headToken = violationRun.report?.head.surface.exclusions.find((value) => value.startsWith(prefix));
			if (!baseToken || !headToken) throw new Error(`Missing assignment evidence for ${path}`);
			expect(baseToken).not.toBe(headToken);
			expect(violationRun.report?.violations).toContainEqual({
				category: 'exclusions',
				kind: 'added',
				value: headToken
			});
		}
		expect(
			violationRun.report?.base.surface.exclusions.some((value) =>
				value.startsWith('apps/conditional/jest.config.ts::<configMutation>=config.onlyChanged = false')
			)
		).toBe(false);
		expect(
			violationRun.report?.base.surface.exclusions.some((value) =>
				value.startsWith('apps/conditional/jest.config.ts::<configMutation>=config.passWithNoTests = false')
			)
		).toBe(false);
	});

	it('fingerprints selector sources returned from a named local config function', () => {
		const path = 'apps/function-return/jest.config.ts';
		const prefix = `${path}::<unresolvedConfig>=makeConfig()`;
		const baseToken = violationRun.report?.base.surface.exclusions.find((value) => value.startsWith(prefix));
		const headToken = violationRun.report?.head.surface.exclusions.find((value) => value.startsWith(prefix));
		if (!baseToken || !headToken) throw new Error(`Missing returned config evidence for ${path}`);
		expect(baseToken).toContain('::source=');
		expect(headToken).toContain('::source=');
		expect(baseToken).not.toBe(headToken);
		expect(violationRun.report?.violations).toContainEqual({
			category: 'exclusions',
			kind: 'added',
			value: headToken
		});
	});

	it('keeps safe directional booleans from changing retained selector mutation evidence', () => {
		const path = 'apps/directional-mutation/jest.config.ts';
		const prefix = `${path}::<configMutation>=`;
		const baseToken = violationRun.report?.base.surface.exclusions.find(
			(value) => value.startsWith(prefix) && value.includes('config.testMatch')
		);
		const headToken = violationRun.report?.head.surface.exclusions.find(
			(value) => value.startsWith(prefix) && value.includes('config.testMatch')
		);
		if (!baseToken || !headToken) throw new Error(`Missing conditional selector evidence for ${path}`);
		expect(baseToken).toBe(headToken);
		expect(violationRun.report?.violations.filter(({ value }) => value.startsWith(`${path}::`))).toEqual([]);
	});

	it('preserves selection options nested inside Jest project configuration', () => {
		const path = 'apps/projects/jest.config.ts';
		expect(violationRun.report?.base.surface.testConfiguration).toContain(
			`${path}::projects[0].testMatch=<rootDir>/**/*.spec.ts`
		);
		expect(violationRun.report?.violations).toContainEqual({
			category: 'testConfiguration',
			kind: 'removed',
			value: `${path}::projects[0].testMatch=<rootDir>/**/*.spec.ts`
		});
	});

	it('collects package Jest settings and every matching Nx project target', () => {
		expect(violationRun.report?.base.surface.testConfiguration).toEqual(
			expect.arrayContaining([
				'apps/config-package/package.json::jest.testMatch=<rootDir>/**/*.test.ts',
				'apps/unit/project.json::targets.unit.executor=@nx/jest:jest',
				'apps/unit/project.json::targets.unit.options.jestConfig=apps/unit/jest.config.ts',
				'workspace.json::projects.other.targets.test.options.roots=apps/other'
			])
		);
		expect(violationRun.report?.base.surface.exclusions).toContain(
			'apps/config-package/package.json::jest.testPathIgnorePatterns=/generated/'
		);
		expect(violationRun.report?.violations).toEqual(
			expect.arrayContaining([
				{
					category: 'exclusions',
					kind: 'added',
					value: 'apps/config-package/package.json::jest.testPathIgnorePatterns=/architecture/'
				},
				{
					category: 'testConfiguration',
					kind: 'added',
					value: 'apps/unit/project.json::targets.unit.options.roots=apps/unit/specs'
				},
				{
					category: 'exclusions',
					kind: 'added',
					value: 'apps/unit/project.json::targets.unit.options.testPathIgnorePatterns=legacy'
				}
			])
		);
	});

	it('protects every installed Nx Jest selector in project and target defaults', () => {
		expect(violationRun.report?.violations).toEqual(
			expect.arrayContaining([
				{
					category: 'testConfiguration',
					kind: 'removed',
					value: 'apps/web/project.json::targets.test.options.testFile=apps/web/all.test.ts'
				},
				{
					category: 'testConfiguration',
					kind: 'added',
					value: 'apps/web/project.json::targets.test.options.findRelatedTests=apps/web/core/head.ts'
				},
				{
					category: 'testConfiguration',
					kind: 'removed',
					value: 'apps/web/project.json::targets.test.options.changedSince=main'
				},
				{
					category: 'exclusions',
					kind: 'added',
					value: 'apps/web/project.json::targets.test.options.watch=true'
				},
				{
					category: 'testConfiguration',
					kind: 'added',
					value: 'apps/web/project.json::targets.test.options.config={"testMatch":["only"]}'
				},
				{
					category: 'testConfiguration',
					kind: 'removed',
					value: 'nx.json::targetDefaults.test.options.testFile=apps/web/all.test.ts'
				},
				{
					category: 'testConfiguration',
					kind: 'removed',
					value: 'nx.json::targetDefaults.@nx/jest:jest.options.findRelatedTests=apps/web/core/base.ts'
				},
				{
					category: 'testConfiguration',
					kind: 'removed',
					value: 'nx.json::targetDefaults.unit.options.jestConfig=apps/web/jest.config.ts'
				},
				{
					category: 'testConfiguration',
					kind: 'removed',
					value: 'nx.json::targetDefaults.unit.options.testRegex=unit\\.test\\.ts$'
				},
				{
					category: 'exclusions',
					kind: 'added',
					value: 'nx.json::targetDefaults.@nx/jest:jest.options.onlyChanged=true'
				}
			])
		);
	});

	it('normalizes neutral false selectors while preserving truthy narrowing modes', () => {
		const baseConfiguration = violationRun.report?.base.surface.testConfiguration ?? [];
		expect(baseConfiguration.join('\n')).not.toContain('onlyChanged=false');
		expect(baseConfiguration.join('\n')).not.toContain('watch=false');
		expect(violationRun.report?.violations.some(({ value }) => value.includes('onlyChanged=false'))).toBe(false);
		expect(violationRun.report?.violations.some(({ value }) => value.includes('watch=false'))).toBe(false);
		expect(baseConfiguration.join('\n')).not.toContain('passWithNoTests=false');
		expect(violationRun.report?.violations).toEqual(
			expect.arrayContaining([
				{
					category: 'exclusions',
					kind: 'added',
					value: 'apps/web/project.json::targets.test.options.onlyChanged=true'
				},
				{
					category: 'exclusions',
					kind: 'added',
					value: 'nx.json::targetDefaults.test.options.watch=true'
				},
				{
					category: 'exclusions',
					kind: 'added',
					value: 'apps/web/project.json::targets.test.options.passWithNoTests=true'
				}
			])
		);
		expect(
			violationRun.report?.violations.some(({ value }) =>
				value.startsWith('workspace.json::projects.other.targets.test.options.')
			)
		).toBe(false);
	});

	it('protects duplicate navigation while inventorying NEXT_PUBLIC occurrences with stable ordinals', () => {
		expect(violationRun.report?.base.surface.navigation).toEqual(
			expect.arrayContaining([
				'apps/web/core/navigation.tsx::href=/object::#1',
				'apps/web/core/navigation.tsx::ACCOUNT_ROUTE=/account::#1',
				'apps/web/core/navigation.tsx::SETTINGS_PATH=/settings::#1'
			])
		);
		expect(violationRun.report?.base.surface.nextPublicOccurrences).toContain(
			'apps/web/core/navigation.tsx::NEXT_PUBLIC_ASSET_URL::#1'
		);
		expect(violationRun.report?.base.surface.nextPublicOccurrences).toEqual(
			expect.arrayContaining([
				'apps/web/core/navigation.tsx::NEXT_PUBLIC_DESTRUCTURED::#1',
				'apps/web/core/navigation.tsx::NEXT_PUBLIC_IMPORT_ALIAS::#1',
				'apps/web/core/navigation.tsx::NEXT_PUBLIC_DUPLICATE::#1',
				'apps/web/core/navigation.tsx::NEXT_PUBLIC_DUPLICATE::#2'
			])
		);
		expect(violationRun.report?.base.surface.navigation.join('\n')).not.toContain('fake-href');
		expect(violationRun.report?.base.surface.navigation.join('\n')).not.toContain('comment-href');
		expect(violationRun.report?.base.surface.nextPublicOccurrences.join('\n')).not.toContain('NEXT_PUBLIC_FAKE');
		expect(violationRun.report?.base.surface.nextPublicOccurrences.join('\n')).not.toContain('NEXT_PUBLIC_COMMENT');
		expect(violationRun.report?.violations).toEqual(
			expect.arrayContaining([
				{
					category: 'navigation',
					kind: 'removed',
					value: 'apps/web/core/navigation.tsx::href=/same::#2'
				}
			])
		);
		expect(violationRun.report?.violations.filter(({ category }) => category === 'nextPublicOccurrences')).toEqual(
			[]
		);
	});

	it('protects imperative navigation calls without treating generic array pushes as routes', () => {
		const path = 'apps/web/core/imperative-navigation.ts';
		expect(violationRun.report?.base.surface.navigation).toEqual(
			expect.arrayContaining([
				`${path}::router.push=/imperative::#1`,
				`${path}::navigation.replace=/replace::#1`,
				`${path}::redirect=/redirect::#1`,
				`${path}::permanentRedirect=<dynamic:dynamicDestination>::#1`,
				`${path}::location.assign=/assign::#1`,
				`${path}::location.replace=<dynamic:dynamicDestination>::#1`
			])
		);
		expect(violationRun.report?.base.surface.navigation.join('\n')).not.toContain('still-not-navigation');
		expect(violationRun.report?.violations).toEqual(
			expect.arrayContaining([
				{ category: 'navigation', kind: 'removed', value: `${path}::router.push=/imperative::#1` },
				{ category: 'navigation', kind: 'removed', value: `${path}::redirect=/redirect::#1` }
			])
		);
	});

	it('inventories simple process.env and import.meta.env aliases for NEXT_PUBLIC uses', () => {
		const path = 'apps/web/core/imperative-navigation.ts';
		expect(violationRun.report?.base.surface.nextPublicOccurrences).toEqual(
			expect.arrayContaining([
				`${path}::NEXT_PUBLIC_ALIAS_URL::#1`,
				`${path}::NEXT_PUBLIC_META_ALIAS_URL::#1`,
				`${path}::NEXT_PUBLIC_ALIAS_DESTRUCTURED::#1`
			])
		);
		expect(
			violationRun.report?.violations.some(
				({ category, value }) => category === 'nextPublicOccurrences' && value.startsWith(`${path}::`)
			)
		).toBe(false);
	});

	it('inventories NEXT_PUBLIC occurrences in tracked environment samples without blocking cleanup', () => {
		const path = 'apps/web/.env.sample';
		expect(violationRun.report?.base.surface.nextPublicOccurrences).toEqual(
			expect.arrayContaining([
				`${path}::NEXT_PUBLIC_SUFFIXED_ENV_RETAINED::#1`,
				`${path}::NEXT_PUBLIC_SUFFIXED_ENV_REMOVED::#1`
			])
		);
		expect(
			violationRun.report?.violations.some(
				({ category, value }) => category === 'nextPublicOccurrences' && value.startsWith(`${path}::`)
			)
		).toBe(false);
	});

	it('uses deterministic code-point order rather than locale collation', () => {
		const navigation = violationRun.report?.base.surface.navigation.filter((value) => value.includes('::href=/'));
		expect(navigation).toEqual([
			'apps/web/core/navigation.tsx::href=/a::#1',
			'apps/web/core/navigation.tsx::href=/object::#1',
			'apps/web/core/navigation.tsx::href=/same::#1',
			'apps/web/core/navigation.tsx::href=/same::#2',
			'apps/web/core/navigation.tsx::href=/z::#1',
			'apps/web/core/navigation.tsx::href=/ä::#1'
		]);
	});

	it('exits 0 for both a clean comparison and a fully allowed comparison', () => {
		const clean = runCli(fixture.repository, fixture.base, fixture.base, '[]', 'clean.json');
		expect(clean.status).toBe(0);
		expect(clean.stderr).toBe('');
		expect(clean.stdout).toContain('feature preservation passed');
		expect(clean.report).toEqual(expect.objectContaining({ ok: true, violations: [] }));

		const allow = JSON.stringify(
			violationRun.report?.violations.map(({ category, kind, value }) => `${kind}:${category}:${value}`)
		);
		const allowed = runCli(fixture.repository, fixture.base, fixture.head, allow, 'allowed.json');
		expect(allowed.status).toBe(0);
		expect(allowed.stderr).toBe('');
		expect(allowed.report).toEqual(expect.objectContaining({ ok: true, violations: [] }));
	});

	it('refuses HEAD when tracked index or worktree changes would be ignored', () => {
		write(fixture.repository, 'apps/web/core/services/account.service.ts', 'export class DirtyService {}\n');
		const dirty = runCli(fixture.repository, 'HEAD', 'HEAD', '[]', 'dirty.json');
		expect(dirty.status).toBe(2);
		expect(dirty.stderr).toContain('Refusing --head=HEAD because tracked changes differ from HEAD');
		expect(dirty.report).toBeUndefined();
	});

	it('covers real class and standalone service callables from the repository', () => {
		const surface = collectRealHeadSurface();
		expect(surface.serviceMethods).toEqual(
			expect.arrayContaining([
				'apps/web/core/services/client/api/tasks/task.service.ts::TaskService.createTask',
				'apps/web/core/services/client/api/tasks/task.service.ts::TaskService.getTasks',
				'apps/web/core/services/client/api/activities/activity.service.ts::ActivityService.getActivities',
				'apps/web/core/services/client/api/currencies/currency.service.ts::CurrencyService.getCurrencies',
				'apps/web/core/services/client/axios.ts::getAPI',
				'apps/web/core/services/client/axios.ts::getAPIDirect',
				'apps/web/core/services/client/axios.ts::get',
				'apps/web/core/services/client/axios.ts::post',
				'apps/web/core/services/client/axios.ts::deleteApi',
				'apps/web/core/services/client/axios.ts::put',
				'apps/web/core/services/client/axios.ts::patch',
				'apps/web/core/services/server/requests/auth.ts::registerUserRequest'
			])
		);
		expect(surface.serviceMethods.length).toBeGreaterThan(400);
	});

	it('covers the real exported task metadata service singleton identity', () => {
		expect(collectRealHeadSurface().serviceMethods).toContain(
			'apps/web/core/services/client/api/tasks/task-status.service.ts::taskStatusService'
		);
	});

	it('covers all real App Router route files and outward handler verbs', () => {
		const routes = collectRealHeadSurface().routes;
		// Every route.ts under apps/web/app (`git ls-files 'apps/web/app/**/route.ts'`) and every handler verb they
		// export: 173 files and 229 verbs on develop 2026-11-06 (the November PR sweeps added routes, none went away;
		// #4931 added PUT /api/organization/[id]); 182 files and 241 verbs with the Linear integration proxies
		// (/api/integration/linear/**: status, install/state, [id], teams, teams/[teamId], mappings, mappings/[mappingId],
		// mappings/[mappingId]/import, runs); 193 files and 255 verbs with the Asana integration proxies
		// (/api/integration/asana/**: status, install/state, [id], metadata, workspaces/[workspaceGid]/projects,
		// projects/[projectGid]/sections, mappings, mappings/[mappingId], mappings/[mappingId]/webhook,
		// mappings/[mappingId]/import, runs); 204 files and 269 verbs with the Trello integration proxies
		// (/api/integration/trello/**: status, install/state, connect, [id], metadata, boards/[boardId]/lists, mappings,
		// mappings/[mappingId], mappings/[mappingId]/webhook, mappings/[mappingId]/import, runs).
		// A new route raises these numbers; a lower number means a route or a verb was lost.
		// 210 files and 278 verbs with the task views, bulk and preferences proxies on top (+6 files, +9 verbs).
		// 214 files and 282 verbs with the real-time routes on top (GET /api/realtime/events, GET /api/realtime/status,
		// POST /api/realtime/presence, POST /api/realtime/typing).
		// 219 files and 287 verbs with the Inbox page proxies (/api/inbox/items, [id], [id]/state, counts, mark-all-read) on top.
		// 247 files and 323 verbs with the chat proxies (/api/chat/**) on top.
		// 262 files and 341 verbs with the Docs proxies (/api/docs/**) on top.
		// 265 files and 345 verbs with the web push device proxies (/api/inbox/push-subscriptions, public-key, [id]).
		// 266 files and 346 verbs with the decision reply proxy (/api/inbox/items/[id]/reply).
		// 267 files and 347 verbs with the create-task-from-a-message proxy (/api/chat/messages/[id]/create-task).
		// 268 files and 348 verbs with the What's new changelog proxy (GET /api/changelog).
		// 269 files and 349 verbs with the proxy of the organization's people for chat (GET /api/chat/people).
		// 270 files and 350 verbs with the files of a conversation (GET /api/chat/conversations/[id]/files).
		// 279 files and 360 verbs with the Docs live and collaboration proxies (/api/plugins/docs/live/status,
		// documents/spaces, documents/[id]/space, follow (GET, POST), unfollow, mute, unmute, live/updates, live/awareness).
		// 280 files and 361 verbs with the proxy of the labels added in bulk from the catalog (POST /api/tags/bulk).
		// 281 files and 362 verbs with the proxy of the favourite tasks of every team (GET /api/favorite/type).
		// 282 files and 363 verbs with the favicons of the visited sites, opt-in (GET /api/favicons/[host]).
		// 283 files and 364 verbs with the workspace creation (POST /api/auth/create-workspace, #5025).
		// 289 files and 370 verbs with the integrations' sync conflict proxies (/api/integration/{linear,asana,trello}/[id]/conflicts,
		// GET, and [id]/conflicts/[conflictId]/resolve, POST).
		// 290 files and 371 verbs with the link previews of chat messages (GET /api/chat/link-preview).
		// 292 files and 374 verbs with the comment proxy (/api/comment/[id], PUT and DELETE) and the Docs Markdown export
		// (GET /api/plugins/docs/documents/[id]/export/markdown), which develop added without raising these numbers.
		// 294 files and 377 verbs with the scheduled meetings' proxies (/api/employee-appointment GET, POST and [id] DELETE).
		// 295 files and 378 verbs with the Inbox delivery status proxy (GET /api/inbox/delivery/status).
		// 296 files and 379 verbs with the link preview pictures proxy (GET /api/chat/link-preview/image).
		// 298 files and 381 verbs with the clicks on app message buttons (POST /api/chat/messages/[id]/interactions,
		// GET /api/chat/interactions/[id]).
		// 299 files and 382 verbs with the lookup of the time a manual entry would overlap
		// (GET /api/timesheet/time-log/conflict, #5089).
		// 300 files and 384 verbs with the Board app's session check (/api/board/session, GET and its CORS OPTIONS).
		// 300 files and 385 verbs with the reschedule of a scheduled meeting (/api/employee-appointment/[id] PUT).
		// 304 files and 390 verbs with the Docs import and PDF export proxies (/api/plugins/docs/imports GET and POST,
		// imports/[id] GET, documents/[id]/export.pdf GET, exports/pdf GET).
		// 311 files and 398 verbs with the comments and trash proxies: /api/comment/[id]/soft (DELETE) and /recover
		// (PUT), /api/reaction (POST), /api/reaction/comments (GET), /api/tasks/trash (GET), /api/tasks/[id]/soft
		// (DELETE) and /recover (PUT), and DELETE on /api/tasks/[id] (a task deleted for good from the trash).
		// 315 files and 402 verbs with the chat's typing, task card, unsent upload and category order proxies
		// (/api/chat/conversations/[id]/typing POST, messages/[id]/tasks/[taskId] PATCH, attachments/[documentId] DELETE,
		// categories/reorder POST).
		// 317 files and 405 verbs with the Docs comment range proxies (/api/plugins/docs/documents/[id]/comment-anchors GET,
		// documents/[id]/comments/[commentId]/anchor PUT and DELETE).
		// 323 files and 414 verbs with the task automations proxies (/api/task-automations GET POST, templates GET,
		// order PUT, [id] GET PUT DELETE, [id]/test POST, [id]/runs GET).
		// 325 files and 416 verbs with the members settings proxies: the inactive employees (GET /api/employee/inactive)
		// and the workspace role of an account (PUT /api/user/[id]/role).
		// 326 files and 417 verbs with the workspace rename proxy (PUT /api/tenant, #5087).
		// 327 files and 418 verbs with the trash's Delete forever, which deletes a task only while it is still in the
		// trash (/api/tasks/[id]/trashed DELETE).
		// 332 files and 423 verbs: develop's 327 / 418 plus the clients' proxies (/api/organization-contact POST, pagination GET, [id] PUT,
		// [id]/soft DELETE, [id]/recover PUT; #5082).
		// 336 files and 427 verbs: 4 more with the invoices' proxies (/api/invoices POST, pagination GET, highest GET,
		// download/[id] GET; #5088).
		// 341 files and 435 verbs with the Jira integration proxies (/api/integration/jira/**: status GET, install/state
		// POST, [id] GET and DELETE, [id]/sites GET, [id]/site PUT, [id]/projects GET, [id]/projects/[projectId] GET,
		// [id]/mappings GET and POST, [id]/mappings/[mappingId] PUT and DELETE, [id]/mappings/[mappingId]/import POST,
		// [id]/webhook POST, [id]/runs GET, [id]/conflicts GET, [id]/conflicts/[conflictId]/resolve POST).
		// 350 files and 444 verbs: the 9 / 9 of the clients and invoices with the 341 / 435 of develop and its Jira proxies.
		// 353 files and 449 verbs with the management of a channel's incoming webhooks
		// (/api/chat/conversations/[id]/webhooks GET and POST, /api/chat/webhooks/[id] PATCH and DELETE,
		// /api/chat/webhooks/[id]/secret POST).
		// 356 files and 452 verbs with the proxies that e-mail, settle and delete an invoice (/api/invoices/email/[email]
		// PUT, [id]/action PUT, [id] DELETE; #5158).
		// 356 files and 453 verbs with the read of one invoice, which a sending checks before marking it Sent
		// (/api/invoices/[id] GET; #5158).
		// 357 files and 455 verbs with the proxies that update one invoice and replace its lines (/api/invoices/[id]
		// PUT, /api/invoice-item/bulk/[invoiceId] POST; #5159). Its read of one invoice is #5158's.
		// 360 files and 459 verbs with the personal API token proxies (/api/user-api-tokens/config GET,
		// /api/user-api-tokens GET and POST, /api/user-api-tokens/[id] DELETE; #5209).
		// 361 files and 460 verbs with the team menu's organizations of the workspace in proxy mode
		// (/api/organization-team/organizations GET; #5204).
		// 362 files and 461 verbs with the correction of the running timer's start (/api/timer/started-at PUT, #5203).
		// 363 files and 462 verbs with the discard of the running timer (/api/timer/discard POST; #5219).
		// 364 files and 463 verbs with the export of all of the workspace's data (/api/export GET; #5208).
		// 371 files and 470 verbs with the two-factor authentication proxies (/api/auth/two-factor GET, enroll, confirm,
		// disable, recovery-codes and verify POST, users/[userId] DELETE; #5210).
		// 373 files and 472 verbs with the history of a time entry and the changes of a period
		// (GET /api/timesheet/time-log/[id]/history, GET /api/timesheet/time-log/history; #5222).
		// 378 files and 478 verbs with the time goals proxies (/api/time-goals GET and POST, progress GET, [id] PUT,
		// [id]/archive PUT, [id]/restore PUT; #5213).
		// 381 files and 481 verbs with the signed-in user's sessions (/api/auth/sessions GET, sign-out-others POST, [id]
		// DELETE; #5220, ever-gauzy #11943).
		// 388 files and 488 verbs with the deletion of an organization (/api/organization/[id]/counts GET,
		// [id]/soft DELETE; #5207, ever-gauzy #11970).
		// 391 files and 493 verbs with the clients' billing schedules (/api/invoice-schedules GET and POST, [id] PUT
		// and DELETE, [id]/runs GET; #5323, ever-gauzy #11855).
		// 395 files and 500 verbs with the saved reports proxies (/api/saved-reports GET and POST, [id] PUT and DELETE,
		// [id]/share POST and DELETE, /api/public/saved-reports/[token] GET; #5200).
		// 401 files and 507 verbs with an invoice's public page and paying it online (/api/public/invoice/[id]/[token]
		// GET and download GET, /api/public/invoice-payments/invoice/[id]/[token] GET and checkout POST,
		// /api/invoice-payments/connection GET and PUT, rotate-secret POST; ever-gauzy #11856).
		// 402 files and 508 verbs with the meetings one is invited to (/api/employee-appointment/invited GET; #5022,
		// ever-gauzy #11995).
		// 403 files and 509 verbs with the read of a window of time slots that a Keep's catch-up write goes by
		// (/api/timer/slot/window GET; #5123).
		// 405 files and 513 verbs with the Board app's share and mention notifications (/api/board/notify POST and
		// /api/board/members GET, each with its CORS OPTIONS; #5022, ever-gauzy #12007).
		// 406 files and 514 verbs with the save of an invoice's fields and lines in one request, under the updatedAt it
		// was read at (/api/invoices/[id]/with-items PUT; #5243, ever-gauzy #12033).
		// 407 files and 515 verbs with the change of a time entry's own labels (/api/timesheet/time-log/[id]/tags PUT;
		// #5368, ever-gauzy #12029).
		// 408 files and 516 verbs with the split of one entry (/api/timesheet/time-log/[id]/split POST; #5369,
		// ever-gauzy #12030).
		// 413 files and 523 verbs with Settings → Embeds (/api/embed-credentials GET and POST, config GET, [id] DELETE,
		// /api/embed-allowed-origins GET and POST, [id] DELETE; #5437, ever-gauzy #12065 and #12066).
		// 414 files and 524 verbs with a person's sign-in from an allowed site (/api/embed/authorize POST; #5528,
		// ever-gauzy #12094).
		// 414 files and 525 verbs with its setting on each allowed site (/api/embed-allowed-origins/[id] PATCH; #5528).
		// 415 files and 532 verbs with the link that begins the Ever ID sign-in (/api/auth/ever-id/start GET, and HEAD,
		// POST, PUT, PATCH, DELETE and OPTIONS, which answer 404).
		// 416 files and 533 verbs with the e-mail verification status of the signed-in user (/api/auth/verify/status GET;
		// #5677).
		// 417 files and 534 verbs with a profile's month summary (/api/timesheet/statistics/profile-activity GET; #5612).
		// 419 files and 536 verbs with the sites the signed-in person signed in from (/api/embed/grants GET, [id] DELETE;
		// #5595).
		// 420 files and 537 verbs with the call that adds one assignee to a task (/api/tasks/[id]/members/[employeeId] PUT).
		// 421 files and 538 verbs with the licence summary of a self-hosted workspace (/api/licence-summary GET; #5960,
		// ever-gauzy #12344).
		expect(routes.filter((value) => /\/route\.[jt]s$/.test(value))).toHaveLength(421);
		expect(
			routes.filter((value) => /\/route\.[jt]s::(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(value))
		).toHaveLength(538);
		expect(routes).toEqual(
			expect.arrayContaining([
				// Proxy mode twin of Gauzy's e-mail verification status (#5677)
				'apps/web/app/api/auth/verify/status/route.ts::GET',
				// Proxy mode twins of Gauzy's embed credentials and allowed origins (ever-gauzy #12065, #12066; #5437)
				'apps/web/app/api/embed-credentials/route.ts::GET',
				'apps/web/app/api/embed-credentials/route.ts::POST',
				'apps/web/app/api/embed-credentials/config/route.ts::GET',
				'apps/web/app/api/embed-credentials/[id]/route.ts::DELETE',
				'apps/web/app/api/embed-allowed-origins/route.ts::GET',
				'apps/web/app/api/embed-allowed-origins/route.ts::POST',
				'apps/web/app/api/embed-allowed-origins/[id]/route.ts::DELETE',
				// Proxy mode twin of Gauzy's sign-in of a person from an allowed site (ever-gauzy #12094, #5528)
				'apps/web/app/api/embed/authorize/route.ts::POST',
				'apps/web/app/api/embed-allowed-origins/[id]/route.ts::PATCH',
				// Proxy mode twins of the sites the signed-in person signed in from (#5595)
				'apps/web/app/api/embed/grants/route.ts::GET',
				'apps/web/app/api/embed/grants/[id]/route.ts::DELETE',
				// Proxy mode twin of Gauzy's split of one entry, its slots going with each part (ever-gauzy #12030, #5369)
				'apps/web/app/api/timesheet/time-log/[id]/split/route.ts::POST',
				// Proxy mode twin of Gauzy's change of a time entry's own labels (ever-gauzy #12029, #5368)
				'apps/web/app/api/timesheet/time-log/[id]/tags/route.ts::PUT',
				// Proxy mode twin of Gauzy's save of an invoice's fields and lines in one request (ever-gauzy #12033, #5243)
				'apps/web/app/api/invoices/[id]/with-items/route.ts::PUT',
				// The Board app's share and mention notifications, forwarded with the session of the cookies (#5022)
				'apps/web/app/api/board/notify/route.ts::POST',
				'apps/web/app/api/board/notify/route.ts::OPTIONS',
				'apps/web/app/api/board/members/route.ts::GET',
				'apps/web/app/api/board/members/route.ts::OPTIONS',
				// Proxy mode read of a window of time slots, which a Keep's catch-up write goes by (#5123)
				'apps/web/app/api/timer/slot/window/route.ts::GET',
				// Proxy mode twin of Gauzy's list of the meetings one is invited to (ever-gauzy #11995, #5022)
				'apps/web/app/api/employee-appointment/invited/route.ts::GET',
				// Proxy mode twins of Gauzy's saved reports routes and the read of a shared report (ever-gauzy #11912, #5200)
				'apps/web/app/api/saved-reports/route.ts::GET',
				'apps/web/app/api/saved-reports/route.ts::POST',
				'apps/web/app/api/saved-reports/[id]/route.ts::PUT',
				'apps/web/app/api/saved-reports/[id]/route.ts::DELETE',
				'apps/web/app/api/saved-reports/[id]/share/route.ts::POST',
				'apps/web/app/api/saved-reports/[id]/share/route.ts::DELETE',
				'apps/web/app/api/public/saved-reports/[token]/route.ts::GET',
				// Proxy mode twins of Gauzy's public invoice and online payment routes (ever-gauzy #11856)
				'apps/web/app/api/public/invoice/[id]/[token]/route.ts::GET',
				'apps/web/app/api/public/invoice/[id]/[token]/download/route.ts::GET',
				'apps/web/app/api/public/invoice-payments/invoice/[id]/[token]/route.ts::GET',
				'apps/web/app/api/public/invoice-payments/invoice/[id]/[token]/checkout/route.ts::POST',
				'apps/web/app/api/invoice-payments/connection/route.ts::GET',
				'apps/web/app/api/invoice-payments/connection/route.ts::PUT',
				'apps/web/app/api/invoice-payments/connection/rotate-secret/route.ts::POST',
				// Proxy mode twins of Gauzy's billing schedules of clients (#5323, ever-gauzy #11855)
				'apps/web/app/api/invoice-schedules/route.ts::GET',
				'apps/web/app/api/invoice-schedules/route.ts::POST',
				'apps/web/app/api/invoice-schedules/[id]/route.ts::PUT',
				'apps/web/app/api/invoice-schedules/[id]/route.ts::DELETE',
				'apps/web/app/api/invoice-schedules/[id]/runs/route.ts::GET',
				// Proxy mode twins of Gauzy's routes of an organization's deletion (#5207, ever-gauzy #11970)
				'apps/web/app/api/organization/[id]/counts/route.ts::GET',
				'apps/web/app/api/organization/[id]/soft/route.ts::DELETE',
				// Proxy mode twins of Gauzy's members without an account (ever-gauzy #11913, #5202)
				'apps/web/app/api/employee-placeholder/route.ts::POST',
				'apps/web/app/api/employee-placeholder/bulk/route.ts::POST',
				'apps/web/app/api/employee-placeholder/[id]/claim/route.ts::POST',
				'apps/web/app/api/employee-placeholder/[id]/merge-preview/route.ts::GET',
				'apps/web/app/api/employee-placeholder/[id]/merge/route.ts::POST',
				// Proxy mode twins of Gauzy's routes of the signed-in user's own sessions (#5220, ever-gauzy #11943)
				'apps/web/app/api/auth/sessions/route.ts::GET',
				'apps/web/app/api/auth/sessions/sign-out-others/route.ts::POST',
				'apps/web/app/api/auth/sessions/[id]/route.ts::DELETE',
				// Proxy mode twins of the platform's time goal routes (#5213, ever-co/ever-gauzy#11918)
				'apps/web/app/api/time-goals/route.ts::GET',
				'apps/web/app/api/time-goals/route.ts::POST',
				'apps/web/app/api/time-goals/progress/route.ts::GET',
				'apps/web/app/api/time-goals/[id]/route.ts::PUT',
				'apps/web/app/api/time-goals/[id]/archive/route.ts::PUT',
				'apps/web/app/api/time-goals/[id]/restore/route.ts::PUT',
				// Proxy mode twins of Gauzy's personal API token routes (#5209)
				'apps/web/app/api/user-api-tokens/config/route.ts::GET',
				'apps/web/app/api/user-api-tokens/route.ts::GET',
				'apps/web/app/api/user-api-tokens/route.ts::POST',
				'apps/web/app/api/user-api-tokens/[id]/route.ts::DELETE',
				// The team menu's organizations of the workspace in proxy mode (#5204)
				'apps/web/app/api/organization-team/organizations/route.ts::GET',
				// Proxy mode twin of Gauzy's route that moves the start of the running timer (#5203)
				'apps/web/app/api/timer/started-at/route.ts::PUT',
				// Proxy mode twin of Gauzy's export of every table of the workspace (#5208)
				'apps/web/app/api/export/route.ts::GET',
				// Proxy mode twins of Gauzy's two-factor authentication routes (ever-gauzy #11916, #5210)
				'apps/web/app/api/auth/two-factor/route.ts::GET',
				'apps/web/app/api/auth/two-factor/enroll/route.ts::POST',
				'apps/web/app/api/auth/two-factor/confirm/route.ts::POST',
				'apps/web/app/api/auth/two-factor/disable/route.ts::POST',
				'apps/web/app/api/auth/two-factor/recovery-codes/route.ts::POST',
				'apps/web/app/api/auth/two-factor/verify/route.ts::POST',
				'apps/web/app/api/auth/two-factor/users/[userId]/route.ts::DELETE',
				// Proxy mode twins of the platform's incoming webhook management of a channel (ever-gauzy #11799)
				'apps/web/app/api/chat/conversations/[id]/webhooks/route.ts::GET',
				'apps/web/app/api/chat/conversations/[id]/webhooks/route.ts::POST',
				'apps/web/app/api/chat/webhooks/[id]/route.ts::PATCH',
				'apps/web/app/api/chat/webhooks/[id]/route.ts::DELETE',
				'apps/web/app/api/chat/webhooks/[id]/secret/route.ts::POST',
				// Proxy mode twins of Gauzy's routes that update one invoice and replace its lines (#5159)
				'apps/web/app/api/invoices/[id]/route.ts::PUT',
				'apps/web/app/api/invoice-item/bulk/[invoiceId]/route.ts::POST',
				// Proxy mode twins of Gauzy's routes that e-mail, read, settle and delete an invoice (#5158)
				'apps/web/app/api/invoices/email/[email]/route.ts::PUT',
				'apps/web/app/api/invoices/[id]/action/route.ts::PUT',
				'apps/web/app/api/invoices/[id]/route.ts::DELETE',
				'apps/web/app/api/invoices/[id]/route.ts::GET',
				// Proxy mode twins of Gauzy's invoice routes (#5088)
				'apps/web/app/api/invoices/route.ts::POST',
				'apps/web/app/api/invoices/pagination/route.ts::GET',
				'apps/web/app/api/invoices/highest/route.ts::GET',
				'apps/web/app/api/invoices/download/[id]/route.ts::GET',
				// Proxy mode twins of Gauzy's organization contacts of the client type (#5082)
				'apps/web/app/api/organization-contact/pagination/route.ts::GET',
				'apps/web/app/api/organization-contact/route.ts::POST',
				'apps/web/app/api/organization-contact/[id]/route.ts::PUT',
				'apps/web/app/api/organization-contact/[id]/soft/route.ts::DELETE',
				'apps/web/app/api/organization-contact/[id]/recover/route.ts::PUT',
				// Proxy mode twins of the platform's Jira Cloud integration routes (2026-11-12)
				'apps/web/app/api/integration/jira/status/route.ts::GET',
				'apps/web/app/api/integration/jira/install/state/route.ts::POST',
				'apps/web/app/api/integration/jira/[id]/route.ts::GET',
				'apps/web/app/api/integration/jira/[id]/route.ts::DELETE',
				'apps/web/app/api/integration/jira/[id]/sites/route.ts::GET',
				'apps/web/app/api/integration/jira/[id]/site/route.ts::PUT',
				'apps/web/app/api/integration/jira/[id]/projects/route.ts::GET',
				'apps/web/app/api/integration/jira/[id]/projects/[projectId]/route.ts::GET',
				'apps/web/app/api/integration/jira/[id]/mappings/route.ts::GET',
				'apps/web/app/api/integration/jira/[id]/mappings/route.ts::POST',
				'apps/web/app/api/integration/jira/[id]/mappings/[mappingId]/route.ts::PUT',
				'apps/web/app/api/integration/jira/[id]/mappings/[mappingId]/route.ts::DELETE',
				'apps/web/app/api/integration/jira/[id]/mappings/[mappingId]/import/route.ts::POST',
				'apps/web/app/api/integration/jira/[id]/webhook/route.ts::POST',
				'apps/web/app/api/integration/jira/[id]/runs/route.ts::GET',
				'apps/web/app/api/integration/jira/[id]/conflicts/route.ts::GET',
				'apps/web/app/api/integration/jira/[id]/conflicts/[conflictId]/resolve/route.ts::POST',
				// Proxy mode twin of the platform's Delete forever from the task trash (2026-11-12)
				'apps/web/app/api/tasks/[id]/trashed/route.ts::DELETE',
				// Proxy mode twins of the platform's task automations routes (2026-11-11)
				'apps/web/app/api/task-automations/route.ts::GET',
				'apps/web/app/api/task-automations/route.ts::POST',
				'apps/web/app/api/task-automations/templates/route.ts::GET',
				'apps/web/app/api/task-automations/order/route.ts::PUT',
				'apps/web/app/api/task-automations/[id]/route.ts::GET',
				'apps/web/app/api/task-automations/[id]/route.ts::PUT',
				'apps/web/app/api/task-automations/[id]/route.ts::DELETE',
				'apps/web/app/api/task-automations/[id]/test/route.ts::POST',
				'apps/web/app/api/task-automations/[id]/runs/route.ts::GET',
				// Proxy mode twins of the platform's Docs comment ranges (2026-11-12)
				'apps/web/app/api/plugins/docs/documents/[id]/comment-anchors/route.ts::GET',
				'apps/web/app/api/plugins/docs/documents/[id]/comments/[commentId]/anchor/route.ts::PUT',
				'apps/web/app/api/plugins/docs/documents/[id]/comments/[commentId]/anchor/route.ts::DELETE',
				// Proxy mode routes of the members settings: deactivated members and workspace roles (#5092)
				'apps/web/app/api/employee/inactive/route.ts::GET',
				'apps/web/app/api/user/[id]/role/route.ts::PUT',
				// Proxy mode twin of Gauzy's PUT /tenant, for the workspace's name (#5087)
				'apps/web/app/api/tenant/route.ts::PUT',
				// Proxy mode twins of the platform's comment withdrawal, reactions and task trash (2026-11-12)
				'apps/web/app/api/comment/[id]/soft/route.ts::DELETE',
				'apps/web/app/api/comment/[id]/recover/route.ts::PUT',
				'apps/web/app/api/reaction/route.ts::POST',
				'apps/web/app/api/reaction/comments/route.ts::GET',
				'apps/web/app/api/tasks/trash/route.ts::GET',
				'apps/web/app/api/tasks/[id]/soft/route.ts::DELETE',
				'apps/web/app/api/tasks/[id]/recover/route.ts::PUT',
				'apps/web/app/api/tasks/[id]/route.ts::DELETE',
				// Proxy mode twins of the platform's Docs import of exported workspaces and PDF export (2026-11-12)
				'apps/web/app/api/plugins/docs/imports/route.ts::GET',
				'apps/web/app/api/plugins/docs/imports/route.ts::POST',
				'apps/web/app/api/plugins/docs/imports/[id]/route.ts::GET',
				'apps/web/app/api/plugins/docs/documents/[id]/export.pdf/route.ts::GET',
				'apps/web/app/api/plugins/docs/exports/pdf/route.ts::GET',
				// Proxy mode twin of the platform's link preview pictures (2026-11-12)
				'apps/web/app/api/chat/link-preview/image/route.ts::GET',
				// Proxy mode twin of Gauzy's lookup of the time a manual entry would overlap (#5089)
				'apps/web/app/api/timesheet/time-log/conflict/route.ts::GET',
				// Proxy mode twins of the platform's clicks on app message buttons (incoming webhooks, 2026-11-11)
				'apps/web/app/api/chat/messages/[id]/interactions/route.ts::POST',
				'apps/web/app/api/chat/interactions/[id]/route.ts::GET',
				// Proxy mode twin of the platform's Inbox delivery status (2026-11-11)
				'apps/web/app/api/inbox/delivery/status/route.ts::GET',
				// Proxy mode twins of Gauzy's employee appointments, the scheduled meetings (#5021)
				'apps/web/app/api/employee-appointment/route.ts::GET',
				'apps/web/app/api/employee-appointment/route.ts::POST',
				'apps/web/app/api/employee-appointment/[id]/route.ts::DELETE',
				'apps/web/app/api/employee-appointment/[id]/route.ts::PUT',
				// Proxy mode twins of the platform's Docs live sessions and collaboration routes (2026-11-11)
				'apps/web/app/api/plugins/docs/live/status/route.ts::GET',
				'apps/web/app/api/plugins/docs/documents/[id]/live/updates/route.ts::POST',
				'apps/web/app/api/plugins/docs/documents/[id]/live/awareness/route.ts::POST',
				'apps/web/app/api/plugins/docs/documents/spaces/route.ts::GET',
				'apps/web/app/api/plugins/docs/documents/[id]/follow/route.ts::GET',
				// Proxy mode twins of Gauzy's public account deletion by e-mail link (2026-10-27)
				'apps/web/app/api/account-deletion/request/route.ts::POST',
				'apps/web/app/api/account-deletion/verify/route.ts::POST',
				'apps/web/app/api/account-deletion/confirm/route.ts::POST',
				// ... and of its signed-in deletion of the current account (Danger Zone "Delete all data")
				'apps/web/app/api/account-deletion/me/route.ts::GET',
				'apps/web/app/api/account-deletion/me/route.ts::POST',
				// Proxy mode twin of Gauzy's POST /auth/switch-organization (organization boundary, 2026-10-24)
				'apps/web/app/api/auth/switch-organization/route.ts::POST',
				// Finishes the workspace of an e-mail sign-up confirmed after register (direct API mode, 2026-10-24)
				'apps/web/app/api/auth/finish-setup/route.ts::POST',
				// Proxy routes added by the 2026-10 PR batch, and the old misspelled toggle path kept as an alias
				'apps/web/app/api/auth/request-password/route.ts::POST',
				'apps/web/app/api/auth/reset-password/route.ts::POST',
				'apps/web/app/api/auth/switch-workspace/route.ts::POST',
				'apps/web/app/api/auth/workspaces/route.ts::GET',
				'apps/web/app/api/currency/route.ts::GET',
				'apps/web/app/api/daily-plan/[id]/task/route.ts::POST',
				'apps/web/app/api/daily-plan/[id]/task/route.ts::PUT',
				'apps/web/app/api/daily-plan/employee/[employeeId]/route.ts::GET',
				'apps/web/app/api/employee/me/presence/route.ts::PUT',
				'apps/web/app/api/employee/members/route.ts::GET',
				'apps/web/app/api/favorite/[id]/route.ts::DELETE',
				'apps/web/app/api/favorite/employee/route.ts::GET',
				'apps/web/app/api/favorite/route.ts::POST',
				'apps/web/app/api/invite/accept/route.ts::POST',
				'apps/web/app/api/organization-projects/[id]/route.ts::DELETE',
				'apps/web/app/api/organization/[id]/route.ts::GET',
				// Organization admins set the time entry requirements (#4931, 2026-11-06)
				'apps/web/app/api/organization/[id]/route.ts::PUT',
				'apps/web/app/api/role-permissions/me/route.ts::GET',
				'apps/web/app/api/roles/team-assignable/route.ts::GET',
				'apps/web/app/api/task-estimation/[id]/route.ts::DELETE',
				'apps/web/app/api/task-estimation/[id]/route.ts::PUT',
				'apps/web/app/api/task-estimation/route.ts::POST',
				'apps/web/app/api/task-statuses/reorder/route.ts::PATCH',
				'apps/web/app/api/timer/status/worked/route.ts::GET',
				'apps/web/app/api/timer/discard/route.ts::POST',
				'apps/web/app/api/timer/toggle/route.ts::POST',
				'apps/web/app/api/timer/toogle/route.ts::POST',
				'apps/web/app/api/timesheet/status/route.ts::PUT',
				'apps/web/app/api/timesheet/time-log/[id]/route.ts::PUT',
				'apps/web/app/api/timesheet/time-log/[id]/history/route.ts::GET',
				'apps/web/app/api/timesheet/time-log/history/route.ts::GET',
				'apps/web/app/api/timesheet/time-log/report/weekly/route.ts::GET',
				'apps/web/app/api/timesheet/time-log/route.ts::DELETE',
				'apps/web/app/api/timesheet/time-log/route.ts::GET',
				'apps/web/app/api/timesheet/time-log/route.ts::POST',
				'apps/web/app/api/timesheet/time-log/time-limit/route.ts::GET',
				'apps/web/app/api/auth/[...nextauth]/route.ts::GET',
				'apps/web/app/api/auth/[...nextauth]/route.ts::POST',
				'apps/web/app/api/daily-plan/[id]/route.ts::GET',
				'apps/web/app/api/daily-plan/[id]/route.ts::PUT',
				'apps/web/app/api/daily-plan/[id]/route.ts::DELETE',
				'apps/web/app/api/subscribe/route.ts::POST',
				'apps/web/app/api/auth/ever-id/backchannel-logout/route.ts::POST',
				'apps/web/app/api/auth/ever-id/confirm/route.ts::POST',
				'apps/web/app/api/auth/ever-id/finish-setup/route.ts::POST',
				'apps/web/app/api/auth/ever-id/signup-handoff/route.ts::POST',
				'apps/web/app/api/auth/ever-id/verify-email/route.ts::GET',
				'apps/web/app/api/auth/ever-id/start/route.ts::GET',
				'apps/web/app/api/ever-connect/[...path]/route.ts::GET',
				'apps/web/app/api/ever-connect/[...path]/route.ts::POST',
				'apps/web/app/api/ever-connect/[...path]/route.ts::PUT',
				'apps/web/app/api/ever-connect/[...path]/route.ts::DELETE',
				'apps/web/app/api/ever-stats/enabled/route.ts::PUT',
				'apps/web/app/api/ever-stats/last/route.ts::GET',
				'apps/web/app/api/ever-stats/status/route.ts::GET',
				// The licence summary of a self-hosted workspace, read from its own Gauzy API (ever-gauzy #12344; #5960)
				'apps/web/app/api/licence-summary/route.ts::GET',
				// Public path of the workspace sign-in handler, which lives in a private folder the router skips
				'apps/web/app/api/auth/signin-workspace/route.ts::POST'
			])
		);
	});

	it('covers imported reexports, package Jest config, and outward overlay identity in real files', () => {
		const surface = collectRealHeadSurface();
		expect(surface.publicExports).toEqual(
			expect.arrayContaining([
				'packages/toolkit/builder/app/craft/components/atoms-panel/data/index.ts::runtime::SECTION_IDS',
				'packages/toolkit/builder/app/craft/components/drag-components/layout/row-layout/index.ts::type::RowProps',
				'packages/toolkit/builder/app/craft/components/drag-components/layout/row-layout/index.ts::runtime::ROW_PRESETS'
			])
		);
		expect(surface.exclusions).toEqual(
			expect.arrayContaining([
				'apps/server-web/package.json::jest.testPathIgnorePatterns=release/app/dist',
				'apps/server-web/package.json::jest.testPathIgnorePatterns=.erb/dll'
			])
		);
		expect(surface.overlayComponents).toEqual(
			expect.arrayContaining([
				'apps/web/core/components/common/command.tsx::CommandDialog',
				'apps/web/core/components/common/command.tsx::export::CommandDialog'
			])
		);
	});

	it('collects the effective CommonJS Jest configuration from the real mobile workspace', () => {
		const surface = collectRealHeadSurface();
		expect(surface.exclusions).toEqual(
			expect.arrayContaining([
				'apps/mobile/jest.config.js::testPathIgnorePatterns=<rootDir>/node_modules/',
				'apps/mobile/jest.config.js::testPathIgnorePatterns=@react-native'
			])
		);
		expect(surface.exclusions).not.toContain('apps/mobile/jest.config.js::<unresolvedConfig>');
	});

	it('recognizes the real nextJest-produced local passthrough wrapper', () => {
		const surface = collectRealHeadSurface();
		expect(surface.testConfiguration).toContain('apps/web/jest.config.ts::testMatch=<rootDir>/**/*.test.[jt]s?(x)');
		expect(
			surface.exclusions.some((value) => value.startsWith('apps/web/jest.config.ts::<unresolvedConfig>'))
		).toBe(false);
	});

	it('does not treat architecture fixture strings as real navigation or environment uses', () => {
		const surface = collectRealHeadSurface();
		const fixturePath = 'apps/web/test/architecture/feature-surface-preserved.test.ts::';
		expect(surface.navigation.some((value) => value.startsWith(fixturePath))).toBe(false);
		expect(surface.nextPublicOccurrences.some((value) => value.startsWith(fixturePath))).toBe(false);
	});
});
