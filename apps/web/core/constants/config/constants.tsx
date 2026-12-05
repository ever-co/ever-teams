import { JitsuOptions } from '@jitsu/jitsu-react/dist/useJitsu';
import { I_SMTPRequest } from '@/core/types/interfaces/auth/custom-smtp';
import { getNextPublicEnv, getServerRuntimeConfig, readRuntimeEnv } from '@/env-config';
import enLanguage from '@/locales/en.json';
import { BG, CN, DE, ES, FR, IS, IT, NL, PL, PT, RU, SA, US } from 'country-flag-icons/react/1x1';
import { EManualTimeReasons } from '@/core/types/generics/enums/timer';
import { EInviteStatus } from '@/core/types/generics/enums/invite';
import { Shield, User, UserSettings } from '@/core/components/icons';
import {
	DEMO_ACCOUNTS_WARNING,
	parseDemoAccountsJson,
	type DemoAccountCredentials
} from '@/core/lib/demo/demo-accounts';
import { TStatusItem } from '@/core/types/interfaces/task/task-card';

export const BREAKPOINTS = {
	MOBILE: 768
};
type RoleName =
	| 'SUPER_ADMIN'
	| 'ADMIN'
	| 'DATA_ENTRY'
	| 'EMPLOYEE'
	| 'CANDIDATE'
	| 'MANAGER'
	| 'VIEWER'
	| 'INTERVIEWER';

interface Role {
	isActive: boolean;
	isArchived: boolean;
	name: RoleName;
	isSystem: boolean;
}
type PermissionMap = {
	[K in RoleName]?: RoleName[];
};
export const ROLES: Role[] = [
	{
		isActive: true,
		isArchived: false,
		name: 'SUPER_ADMIN',
		isSystem: true
	},
	{
		isActive: true,
		isArchived: false,
		name: 'ADMIN',
		isSystem: true
	},
	{
		isActive: true,
		isArchived: false,
		name: 'DATA_ENTRY',
		isSystem: false
	},
	{
		isActive: true,
		isArchived: false,
		name: 'EMPLOYEE',
		isSystem: true
	},
	{
		isActive: true,
		isArchived: false,
		name: 'CANDIDATE',
		isSystem: true
	},
	{
		isActive: true,
		isArchived: false,
		name: 'MANAGER',
		isSystem: false
	},
	{
		isActive: true,
		isArchived: false,
		name: 'VIEWER',
		isSystem: true
	},
	{
		isActive: true,
		isArchived: false,
		name: 'INTERVIEWER',
		isSystem: false
	}
];
export const PERMISSION_ROLES: PermissionMap = {
	MANAGER: ['SUPER_ADMIN', 'ADMIN', 'MANAGER'],
	DATA_ENTRY: ['SUPER_ADMIN', 'ADMIN', 'DATA_ENTRY', 'MANAGER'],
	EMPLOYEE: ['SUPER_ADMIN', 'ADMIN', 'EMPLOYEE', 'MANAGER'],
	CANDIDATE: ['SUPER_ADMIN', 'ADMIN', 'CANDIDATE'],
	INTERVIEWER: ['SUPER_ADMIN', 'ADMIN', 'INTERVIEWER'],
	VIEWER: ['SUPER_ADMIN', 'ADMIN', 'VIEWER']
};
export const API_BASE_URL = '/api';
// Runtime-configurable (readRuntimeEnv): a published Docker image decides demo mode from its container env.
export const DEFAULT_APP_PATH =
	(readRuntimeEnv('NEXT_PUBLIC_DEMO') || process.env.NEXT_PUBLIC_DEMO) === 'true'
		? '/auth/password'
		: '/auth/passcode';
export const DEFAULT_MAIN_PATH = '/';
/**
 * Optional locale prefix for protected-path matching. Must list the same locales as the
 * proxy matcher in proxy.ts (`/(en|ar|bg|...)/:path*`) and APPLICATION_LANGUAGES_CODE below.
 *
 * Without it every protected path was anchored at "^/settings", "^/task", ... so a
 * NON-DEFAULT-locale URL such as /fr/settings/personal or /de/task/<id> did not match, was
 * treated as public, and was served 200 to an unauthenticated visitor, while
 * /settings/personal correctly redirected to /unauthorized. (The default locale "en" is
 * stripped before matching, which is why only /en/... looked right.) Found by the
 * 2026-08-17 browser sweep.
 */
const LOCALE_PREFIX = '(?:\\/(?:en|fr|ar|bg|zh|nl|de|he|it|pl|pt|ru|es))?';

export const PROTECTED_APP_URL_PATHS: RegExp[] = [
	new RegExp('^' + LOCALE_PREFIX + '\\/?$'),
	new RegExp('^' + LOCALE_PREFIX + '(\\/profile(\\/)?)(.*)$'),
	new RegExp('^' + LOCALE_PREFIX + '(\\/settings(\\/)?)(.*)$'),
	new RegExp('^' + LOCALE_PREFIX + '(\\/task(\\/)?)(.*)$'),
	new RegExp('^' + LOCALE_PREFIX + '(\\/meet(\\/)?)(.*)$'),
	new RegExp('^' + LOCALE_PREFIX + '(\\/board(\\/)?)(.*)$'),
	new RegExp('^' + LOCALE_PREFIX + String.raw`(\/views(\/)?)(.*)$`),
	new RegExp('^' + LOCALE_PREFIX + String.raw`(\/work-diary(\/)?)(.*)$`),
	new RegExp('^' + LOCALE_PREFIX + String.raw`(\/my-week(\/)?)(.*)$`),
	new RegExp('^' + LOCALE_PREFIX + String.raw`(\/goals(\/)?)(.*)$`),
	new RegExp('^' + LOCALE_PREFIX + String.raw`(\/inbox(\/)?)(.*)$`),
	new RegExp('^' + LOCALE_PREFIX + String.raw`(\/favorites(\/)?)(.*)$`),
	new RegExp('^' + LOCALE_PREFIX + '(\\/chat(\\/)?)(.*)$'),
	new RegExp('^' + LOCALE_PREFIX + '(\\/docs(\\/)?)(.*)$'),
	new RegExp('^' + LOCALE_PREFIX + String.raw`(\/about(\/)?)(.*)$`),
	new RegExp('^' + LOCALE_PREFIX + String.raw`(\/workspace(\/)?)(.*)$`)
];

// Cookies
export const TOKEN_COOKIE_NAME = 'auth-token';
export const REFRESH_TOKEN_COOKIE_NAME = 'auth-refresh-token';
export const ACTIVE_TEAM_COOKIE_NAME = 'auth-active-team';
export const ACTIVE_TASK_COOKIE_NAME = 'auth-active-task';
export const ACTIVE_USER_TASK_COOKIE_NAME = 'auth-user-active-task';
export const ACTIVE_USER_ID_COOKIE_NAME = 'auth-user-id';
export const TENANT_ID_COOKIE_NAME = 'auth-tenant-id';
export const ORGANIZATION_ID_COOKIE_NAME = 'auth-organization-id';
export const ACTIVE_LANGUAGE_COOKIE_NAME = 'auth-active-language';
export const ACTIVE_TIMEZONE_COOKIE_NAME = 'auth-timezone';
export const NO_TEAM_POPUP_SHOW_COOKIE_NAME = 'no-team-popup-show';
export const ACTIVE_PROJECT_COOKIE_NAME = 'auth-active-project';
/** Set ('1') on a browser that forgets the session when it closes: a choice of the browser, kept through sign-outs. */
export const SESSION_ENDS_WITH_BROWSER_COOKIE_NAME = 'session-ends-with-browser';

export const IS_DESKTOP_APP = process.env.IS_DESKTOP_APP === 'true';

// Recaptcha
/**
 * A captcha key counts as CONFIGURED only when it is non-blank.
 *
 * On stage the secrets held one-character placeholder values (a single space) for both
 * CAPTCHA_SECRET_KEY and NEXT_PUBLIC_CAPTCHA_SITE_KEY. A space is truthy, so the register route
 * demanded a recaptcha token and the form validator demanded a token — but the widget was
 * rendered with sitekey=" ", which Google rejects, so no token could ever be produced. Result:
 * EVERY signup on stage.ever.team hung on "We are now creating your new workplace, hold on..."
 * with the API answering {"recaptcha":"Please check the ReCaptcha checkbox before continue"}.
 * Found on 2026-08-17. Blank ⇒ unset, everywhere this is read.
 */
const blankToUndefined = (v: string | undefined | null): string | undefined => {
	const t = (v ?? '').trim();
	return t.length > 0 ? t : undefined;
};

/**
 * Logs a configuration warning once per process. Next evaluates this module separately in each server
 * bundle (RSC, SSR, route handlers), so a module-level flag alone would repeat the line.
 */
const warnOnce = (key: string, message: string) => {
	const registry = globalThis as typeof globalThis & { __everTeamsConfigWarnings?: Set<string> };
	registry.__everTeamsConfigWarnings ??= new Set<string>();
	if (registry.__everTeamsConfigWarnings.has(key)) return;
	registry.__everTeamsConfigWarnings.add(key);
	console.warn(message);
};

// getNextPublicEnv's `map` option keeps the lazy runtime-env getter semantics intact.
export const RECAPTCHA_SITE_KEY = getNextPublicEnv('NEXT_PUBLIC_CAPTCHA_SITE_KEY', {
	default: process.env.NEXT_PUBLIC_CAPTCHA_SITE_KEY,
	map: blankToUndefined
});
export const RECAPTCHA_SECRET_KEY = blankToUndefined(process.env.CAPTCHA_SECRET_KEY);
export const CAPTCHA_TYPE = readRuntimeEnv('NEXT_PUBLIC_CAPTCHA_TYPE') || process.env.NEXT_PUBLIC_CAPTCHA_TYPE;
/**
 * Base URL the server-side /api proxy routes call. Most deployments expose Gauzy at one URL, so without
 * GAUZY_API_SERVER_URL the public API URL is the right target; Ever's hosted API is only the last resort,
 * and a production server says so, since a reused image would otherwise proxy to Ever silently.
 */
const resolveGauzyApiServerBase = (): string => {
	const configured =
		blankToUndefined(process.env.GAUZY_API_SERVER_URL) ||
		readRuntimeEnv('NEXT_PUBLIC_GAUZY_API_SERVER_URL') ||
		process.env.NEXT_PUBLIC_GAUZY_API_SERVER_URL;
	if (configured) return configured;
	// Not in the browser (it never proxies) nor during `next build`, where no deployment env is expected.
	if (
		typeof window === 'undefined' &&
		process.env.NODE_ENV === 'production' &&
		process.env.NEXT_PHASE !== 'phase-production-build'
	) {
		warnOnce(
			'GAUZY_API_SERVER_URL',
			'GAUZY_API_SERVER_URL and NEXT_PUBLIC_GAUZY_API_SERVER_URL are not set: ' +
				'the /api routes fall back to https://api.ever.team.'
		);
	}
	return 'https://api.ever.team';
};
let basePath = resolveGauzyApiServerBase();
if (IS_DESKTOP_APP) {
	const serverRuntimeConfig = getServerRuntimeConfig();
	basePath = serverRuntimeConfig?.GAUZY_API_SERVER_URL || basePath;
}

/**
 * The API ORIGIN this server talks to, WITHOUT `/api`: Gauzy serves its static files next to the API
 * rather than under it (`<origin>/public/ever-icons/...`, the task status, priority and size icons).
 * Not the same thing as GAUZY_API_BASE_SERVER_URL, which is what the BROWSER was given.
 */
export const GAUZY_API_SERVER_ORIGIN = basePath;

export const GAUZY_API_SERVER_URL = basePath + '/api';

export const GAUZY_API_BASE_SERVER_URL = getNextPublicEnv(
	'NEXT_PUBLIC_GAUZY_API_SERVER_URL',
	process.env.NEXT_PUBLIC_GAUZY_API_SERVER_URL
);
export const IS_DEV_MODE = process.env.NODE_ENV === 'development';
export const IS_DEMO_MODE = (readRuntimeEnv('NEXT_PUBLIC_DEMO') || process.env.NEXT_PUBLIC_DEMO) === 'true';

/** How each demo account type is presented (the labels are translated, so only these types exist). */
const DEMO_ACCOUNT_TYPES = {
	SUPER_ADMIN: { translationKey: 'DEMO_SUPER_ADMIN', role: 'Super Admin', icon: UserSettings },
	ADMIN: { translationKey: 'DEMO_ADMIN', role: 'Admin', icon: Shield },
	EMPLOYEE: { translationKey: 'DEMO_EMPLOYEE', role: 'Employee', icon: User }
} as const;

/**
 * A demo deployment lists its sign-in presets in NEXT_PUBLIC_DEMO_ACCOUNTS, a JSON array of
 * `{ type, email, password, role? }` with at most one account per type. Unset, the server fills in the
 * accounts of the Gauzy demo seed at start (core/lib/demo/default-demo-accounts.ts, server only) and
 * publishes them with the rest of the runtime env, so they never sit in the client code of a deployment
 * that is not a demo. Any other value lists none, with a warning (never the value itself).
 */
const parseDemoAccounts = (raw: string | undefined): DemoAccountCredentials[] => {
	if (!raw) return [];
	const accounts = parseDemoAccountsJson(raw);
	if (accounts) return accounts;
	warnOnce('NEXT_PUBLIC_DEMO_ACCOUNTS', DEMO_ACCOUNTS_WARNING);
	return [];
};

/**
 * Demo account credentials for auto-login feature
 * Only used when IS_DEMO_MODE is true
 */
export const DEMO_ACCOUNTS_CONFIG = IS_DEMO_MODE
	? parseDemoAccounts(readRuntimeEnv('NEXT_PUBLIC_DEMO_ACCOUNTS') || process.env.NEXT_PUBLIC_DEMO_ACCOUNTS).map(
			({ type, email, password, role }) => ({
				type,
				email,
				password,
				translationKey: DEMO_ACCOUNT_TYPES[type].translationKey,
				role: role?.trim() || DEMO_ACCOUNT_TYPES[type].role,
				icon: DEMO_ACCOUNT_TYPES[type].icon
			})
		)
	: [];

export const ACTIVE_LOCAL_LOG_SYSTEM = getNextPublicEnv(
	'NEXT_PUBLIC_ACTIVE_LOCAL_LOG_SYSTEM',
	process.env.NEXT_PUBLIC_ACTIVE_LOCAL_LOG_SYSTEM
) || { value: process.env.ACTIVE_LOCAL_LOG_SYSTEM || true };
export const LOG_FOLDER_MAX_SIZE = getNextPublicEnv(
	'NEXT_PUBLIC_LOG_FOLDER_MAX_SIZE',
	process.env.NEXT_PUBLIC_LOG_FOLDER_MAX_SIZE
) || { value: process.env.LOG_FOLDER_MAX_SIZE || 10 };

// Invite
export const INVITE_CALLBACK_URL = readRuntimeEnv('INVITE_CALLBACK_URL') || process.env.INVITE_CALLBACK_URL;
export const INVITE_CALLBACK_PATH = '/auth/accept-invite';
/** The page the link of the sign-in code e-mail opens: it takes the link's `?email=&code=` and signs the person in. */
export const SIGN_IN_CALLBACK_PATH = '/auth/passcode';
/** The page the link of the password reset e-mail opens: it takes the link's `?token=` and sets the new password. */
export const RESET_PASSWORD_CALLBACK_PATH = '/auth/reset-password';
export const VERIFY_EMAIL_CALLBACK_URL = process.env.VERIFY_EMAIL_CALLBACK_URL;
export const VERIFY_EMAIL_CALLBACK_PATH = '/verify-email';
export const GA_MEASUREMENT_ID = getNextPublicEnv(
	'NEXT_PUBLIC_GA_MEASUREMENT_ID',
	process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID
);

// Chatwoot
export const CHATWOOT_API_KEY = getNextPublicEnv(
	'NEXT_PUBLIC_CHATWOOT_API_KEY',
	process.env.NEXT_PUBLIC_CHATWOOT_API_KEY
);

// Desktop app download link of the screenshots, apps and visited sites empty states; unset hides it.
// `??`: a blank runtime value hides the link instead of reviving a URL baked in at build time.
export const DESKTOP_APP_DOWNLOAD_URL = blankToUndefined(
	readRuntimeEnv('NEXT_PUBLIC_DESKTOP_APP_DOWNLOAD_URL') ?? process.env.NEXT_PUBLIC_DESKTOP_APP_DOWNLOAD_URL
);

export const SMTP_FROM_ADDRESS = process.env.SMTP_FROM_ADDRESS || '';
export const SMTP_HOST = process.env.SMTP_HOST || '';
export const SMTP_PORT = process.env.SMTP_PORT || '';
export const SMTP_SECURE = process.env.SMTP_SECURE || '';
export const SMTP_USERNAME = process.env.SMTP_USERNAME || '';
export const SMTP_PASSWORD = process.env.SMTP_PASSWORD || '';
export const DISABLE_AUTO_REFRESH = getNextPublicEnv('NEXT_PUBLIC_DISABLE_AUTO_REFRESH', {
	default: process.env.NEXT_PUBLIC_DISABLE_AUTO_REFRESH,
	map(value) {
		return value === 'true';
	}
});

// Branding constants - no fallbacks to detect missing values
// Branding is read at RUNTIME (readRuntimeEnv), so a published Docker image can be rebranded with
// `docker run -e APP_NAME=...`; these keys are no longer inlined by next.config's `env` block.
export const APP_NAME = readRuntimeEnv('APP_NAME') || process.env.APP_NAME || 'Ever Teams';
export const SITE_TITLE =
	readRuntimeEnv('NEXT_PUBLIC_SITE_TITLE') ||
	process.env.NEXT_PUBLIC_SITE_TITLE ||
	'Open Work and Project Management Platform';
export const APP_SIGNATURE = readRuntimeEnv('APP_SIGNATURE') || process.env.APP_SIGNATURE || 'Ever Teams';
export const APP_LINK = readRuntimeEnv('APP_LINK') || process.env.APP_LINK || 'https://app.ever.team';

// A loop, not /\/+$/: that regex backtracks polynomially on a long run of slashes.
const withoutTrailingSlashes = (value: string) => {
	let end = value.length;
	while (end > 0 && value[end - 1] === '/') end -= 1;
	return value.slice(0, end);
};
const isAppRelativePath = (value: string) => value.startsWith('/') && !value.startsWith('//');

// The logo as configured; the default is the one this app serves itself.
const APP_LOGO = readRuntimeEnv('APP_LOGO_URL') || process.env.APP_LOGO_URL || '/assets/ever-teams.png';
// The public origin of THIS web app, where a path-valued logo is served. NEXT_PUBLIC_WEB_APP_URL first: some
// deployments point APP_LINK at their marketing site, which does not serve /assets/ever-teams.png.
const APP_LOGO_ORIGIN =
	readRuntimeEnv('NEXT_PUBLIC_WEB_APP_URL') || process.env.NEXT_PUBLIC_WEB_APP_URL?.trim() || APP_LINK;
/**
 * Absolute logo URL: it also goes into auth emails, where a path relative to this app cannot load, so a
 * path is resolved against the app's public origin (unset: https://app.ever.team/assets/ever-teams.png).
 */
export const APP_LOGO_URL = isAppRelativePath(APP_LOGO) ? withoutTrailingSlashes(APP_LOGO_ORIGIN) + APP_LOGO : APP_LOGO;

/**
 * Optional branding (the slogan, the company and legal links) is turned OFF with the literal value 'none'
 * (any case); empty cannot say it, as empty means "use the default". Consumers render nothing for ''.
 */
const optionalBranding = (value: string) => (value.trim().toLowerCase() === 'none' ? '' : value);

export const APP_SLOGAN_TEXT = optionalBranding(
	readRuntimeEnv('APP_SLOGAN_TEXT') || process.env.APP_SLOGAN_TEXT || 'Real-Time Clarity, Real-Time Reality™.'
);

const isHttpUrl = (value?: string | null) => Boolean(value && /^https?:\/\//i.test(value));
const getHostname = (value?: string | null) => {
	if (!value) return undefined;
	try {
		return new URL(value).hostname;
	} catch {
		return undefined;
	}
};

const APP_LINK_HOSTNAME = getHostname(APP_LINK);

const resolveLogoSource = (value: string) => {
	if (!isHttpUrl(value)) {
		return value;
	}

	try {
		const url = new URL(value);
		const isSameHostAsApp = APP_LINK_HOSTNAME && url.hostname === APP_LINK_HOSTNAME;
		const isAppAssetPath = url.pathname.startsWith('/assets/');

		if (isSameHostAsApp && isAppAssetPath) {
			return url.pathname;
		}

		return value;
	} catch {
		return value;
	}
};

// From the logo as configured: a path stays relative to this app, as the UI always loaded it.
export const APP_LOGO_SRC = resolveLogoSource(APP_LOGO);

export const COMPANY_NAME = readRuntimeEnv('COMPANY_NAME') || process.env.COMPANY_NAME || 'Ever Co. LTD';
export const COMPANY_LINK = optionalBranding(
	readRuntimeEnv('COMPANY_LINK') || process.env.COMPANY_LINK || 'https://ever.co'
);

// Utility to detect missing branding variables
export const getMissingBrandingVars = () => {
	const missing: string[] = [];

	if (!APP_NAME) missing.push('APP_NAME');
	if (!APP_SIGNATURE) missing.push('APP_SIGNATURE');
	if (!APP_LOGO_URL) missing.push('APP_LOGO_URL');
	if (!APP_LINK) missing.push('APP_LINK');
	// APP_SLOGAN_TEXT and COMPANY_LINK always have a default: empty means the deployment turned them off.
	if (!COMPANY_NAME) missing.push('COMPANY_NAME');

	return missing;
};

// Check if branding is properly configured
export const isBrandingConfigured = () => getMissingBrandingVars().length === 0;

// Development warning for missing branding variables
if (typeof window !== 'undefined' && process.env.NODE_ENV === 'development') {
	const missing = getMissingBrandingVars();
	if (missing.length > 0) {
		console.warn(
			'🎨 Missing branding environment variables:',
			missing.join(', '),
			'\nUsing default values. Set these in your .env.local file for custom branding.'
		);
	}
}

export const TERMS_LINK = optionalBranding(
	readRuntimeEnv('TERMS_LINK') || process.env.TERMS_LINK || 'https://ever.team/tos'
);
export const PRIVACY_POLICY_LINK = optionalBranding(
	readRuntimeEnv('PRIVACY_POLICY_LINK') || process.env.PRIVACY_POLICY_LINK || 'https://ever.team/privacy'
);

/**
 * Which footer links the operator set, as opposed to the built-in Ever defaults above. Pages the egress audit's UI
 * baseline does not list (tools/egress-audit/ui-baseline.json, which may only shrink) link only to these, so with
 * nothing set they reference no Ever host.
 */
export const BRANDING_LINKS_SET_BY_OPERATOR = {
	app: Boolean(readRuntimeEnv('APP_LINK') || process.env.APP_LINK),
	company: Boolean(readRuntimeEnv('COMPANY_LINK') || process.env.COMPANY_LINK),
	terms: Boolean(readRuntimeEnv('TERMS_LINK') || process.env.TERMS_LINK),
	privacy: Boolean(readRuntimeEnv('PRIVACY_POLICY_LINK') || process.env.PRIVACY_POLICY_LINK)
};

// The defaults stay written inline: test/architecture/self-hosting-docs.test.ts reads each branding default from the
// `readRuntimeEnv('X') || process.env.X || '<default>'` line and checks the compose files and .env.docker against it.
export const MAIN_PICTURE =
	readRuntimeEnv('MAIN_PICTURE') || process.env.MAIN_PICTURE || '/assets/cover/auth-bg-cover.png';
export const MAIN_PICTURE_DARK =
	readRuntimeEnv('MAIN_PICTURE_DARK') || process.env.MAIN_PICTURE_DARK || '/assets/cover/auth-bg-cover-dark.png';

const BUILT_IN_MAIN_PICTURE = '/assets/cover/auth-bg-cover.png';
const BUILT_IN_MAIN_PICTURE_DARK = '/assets/cover/auth-bg-cover-dark.png';

/**
 * Whether the operator chose the auth pictures. The built-in covers are a screenshot of the 2022 interface, so the
 * auth pages draw their own scene unless a deployment sets other pictures. The env samples, the demo compose file and
 * the k8s manifests write the built-in paths explicitly: those values count as not chosen.
 */
function isOperatorPicture(value: string, builtIn: string) {
	const hasValue = Boolean(value);
	const isBuiltIn = value === builtIn;
	return hasValue && !isBuiltIn;
}
export const MAIN_PICTURE_SET_BY_OPERATOR = isOperatorPicture(MAIN_PICTURE, BUILT_IN_MAIN_PICTURE);
export const MAIN_PICTURE_DARK_SET_BY_OPERATOR = isOperatorPicture(MAIN_PICTURE_DARK, BUILT_IN_MAIN_PICTURE_DARK);
// The browser tab icon: a path served by this app or an absolute URL.
export const APP_FAVICON_URL = readRuntimeEnv('APP_FAVICON_URL') || process.env.APP_FAVICON_URL || '/favicon.ico';

export const CHARACTER_LIMIT_TO_SHOW = 20;

/**
 * Length of the passwordless / magic authentication code.
 * Update this single value when the backend code length changes.
 */
export const AUTH_CODE_LENGTH = 8;

export const smtpConfiguration: () => I_SMTPRequest = () => ({
	fromAddress: SMTP_FROM_ADDRESS,
	host: SMTP_HOST,
	port: parseInt(SMTP_PORT, 10) || 0,
	secure: SMTP_SECURE === 'true' ? true : false,
	username: SMTP_USERNAME,
	password: SMTP_PASSWORD
});

/**
 * The domain of the hosted Ever Teams: its app, its API and its cookies live under it. This file is the one
 * place an Ever host may be written (test/architecture/self-hostable-docker-image.test.ts), so the domain is
 * named here for the server code that recognises a deployment Ever operates by it
 * (core/lib/ever-platform/licence-links.ts). It is only compared with: nothing is requested from it, and
 * nothing defaults to it.
 */
export const EVER_TEAMS_HOSTED_DOMAIN = 'ever.team';

// Cookies
export const COOKIE_DOMAINS = getNextPublicEnv('NEXT_PUBLIC_COOKIE_DOMAINS', {
	default: process.env.NEXT_PUBLIC_COOKIE_DOMAINS || 'ever.team',
	map(value) {
		return value?.split(',').map((d) => d.trim()) || [];
	}
});

// MEET Constants
export const MEET_DOMAIN = getNextPublicEnv('NEXT_PUBLIC_MEET_DOMAIN', process.env.NEXT_PUBLIC_MEET_DOMAIN || '');
export const MEET_JWT_APP_ID = process.env.MEET_JWT_APP_ID;
export const MEET_JWT_APP_SECRET = process.env.MEET_JWT_APP_SECRET;
export const MEET_JWT_TOKEN_COOKIE_NAME = 'meet-jwt-session';

// BOARD board
export const BOARD_APP_DOMAIN = getNextPublicEnv(
	'NEXT_PUBLIC_BOARD_APP_DOMAIN',
	process.env.NEXT_PUBLIC_BOARD_APP_DOMAIN || ''
);

export const BOARD_BACKEND_POST_URL = getNextPublicEnv(
	'NEXT_PUBLIC_BOARD_BACKEND_POST_URL',
	process.env.NEXT_PUBLIC_BOARD_BACKEND_POST_URL || ''
);
export const BOARD_FIREBASE_CONFIG = getNextPublicEnv(
	'NEXT_PUBLIC_BOARD_FIREBASE_CONFIG',
	process.env.NEXT_PUBLIC_BOARD_FIREBASE_CONFIG
);

export const POSTHOG_KEY = getNextPublicEnv('NEXT_PUBLIC_POSTHOG_KEY', process.env.NEXT_PUBLIC_POSTHOG_KEY);

// PostHog Cloud (US) unless the deployment names its own host; analytics stay off without POSTHOG_KEY.
export const POSTHOG_HOST = getNextPublicEnv(
	'NEXT_PUBLIC_POSTHOG_HOST',
	process.env.NEXT_PUBLIC_POSTHOG_HOST || 'https://us.i.posthog.com'
);

// Jitsu
export const jitsuConfiguration: () => JitsuOptions = () => ({
	host: getNextPublicEnv('NEXT_PUBLIC_JITSU_BROWSER_URL', process.env.NEXT_PUBLIC_JITSU_BROWSER_URL).value,
	writeKey: getNextPublicEnv('NEXT_PUBLIC_JITSU_BROWSER_WRITE_KEY', process.env.NEXT_PUBLIC_JITSU_BROWSER_WRITE_KEY)
		.value,
	// if enabled - events will be sent to the console but no data sent to Jitsu.
	// Strange this is not mentioned in the documentation https://github.com/jitsucom/jitsu/blob/35c4ecaff54d61a87853381cb17262b7bfbd4a6e/libs/jitsu-js/src/jitsu.ts#L40
	echoEvents: false,
	debug: false
});

// Github Integration
// The slug of the deployment's own GitHub App, no default: a default would send every self-hosted
// installation to Ever's app. Unset => the integration settings offer no install link.
export const GITHUB_APP_NAME = getNextPublicEnv(
	'NEXT_PUBLIC_GITHUB_APP_NAME',
	process.env.NEXT_PUBLIC_GITHUB_APP_NAME || ''
);

// Application Languages
export const APPLICATION_LANGUAGES = [
	'English',
	'French',
	'Arabic',
	'Bulgaria',
	'Chinese',
	'Dutch',
	'German',
	'Hebrew',
	'Portuguese',
	'Russian',
	'Spanish'
];

export const APPLICATION_DEFAULT_LANGUAGE = 'en';

export const APPLICATION_LANGUAGES_CODE = [
	'en',
	'fr',
	'ar',
	'bg',
	'zh',
	'nl',
	'de',
	'he',
	'it',
	'pl',
	'pt',
	'ru',
	'es'
];
export type Languages = typeof enLanguage;
export enum ActivityFilters {
	TASKS = 'Tasks',
	SCREENSHOOTS = 'Screenshots',
	APPS = 'Apps',
	VISITED_SITES = 'Visited Sites'
}

export enum KanbanTabs {
	ALL = 'ALL',
	TODAY = 'TODAY',
	YESTERDAY = 'YESTERDAY',
	TOMORROW = 'TOMORROW'
}

export enum IssuesView {
	CARDS = 'CARDS',
	TABLE = 'TABLE',
	BLOCKS = 'BLOCKS',
	KANBAN = 'KANBAN'
}

export const TaskStatus = {
	INPROGRESS: 'in-progress'
};

export const tasksStatusSvgCacheDuration = 1000 * 60 * 60;

export const languagesFlags = [
	{
		Flag: US,
		country: 'United Kingdom',
		code: 'en'
	},
	{
		Flag: CN,
		country: 'China',
		code: 'zh'
	},
	{
		Flag: ES,
		country: 'Spain',
		code: 'es'
	},
	{
		Flag: RU,
		country: 'Russia',
		code: 'ru'
	},
	{
		Flag: PT,
		country: 'Portugal',
		code: 'pt'
	},
	{
		Flag: IT,
		country: 'Italy',
		code: 'it'
	},
	{
		Flag: DE,
		country: 'Germany',
		code: 'de'
	},
	{
		Flag: BG,
		country: 'Bulgaria',
		code: 'bg'
	},
	{
		Flag: SA,
		country: 'Saudi Arabia',
		code: 'ar'
	},
	{
		Flag: NL,
		country: 'Netherlands',
		code: 'nl'
	},
	{
		Flag: FR,
		country: 'France',
		code: 'fr'
	},
	{
		Flag: PL,
		country: 'Poland',
		code: 'pl'
	},
	{
		Flag: IS,
		country: 'Israel',
		code: 'he'
	}
];

// Local storage keys
export const LAST_WORKSPACE_AND_TEAM = 'last-workspace-and-team';
export const USER_SAW_OUTSTANDING_NOTIFICATION = 'user-saw-notif';
export const DAILY_PLAN_SUGGESTION_MODAL_DATE = 'daily-plan-suggestion-modal-date';
export const TASKS_ESTIMATE_HOURS_MODAL_DATE = 'tasks-estimate-hours-modal-date';
export const DAILY_PLAN_ESTIMATE_HOURS_MODAL_DATE = 'daily-plan-estimate-hours-modal';
export const DEFAULT_PLANNED_TASK_ID = 'default-planned-task-id';
export const LAST_OPTION__CREATE_DAILY_PLAN_MODAL = 'last-option--create-daily-plan-modal';
export const HAS_VISITED_OUTSTANDING_TASKS = 'has-visited-outstanding-tasks';
export const HAS_SEEN_DAILY_PLAN_SUGGESTION_MODAL = 'has-seen-daily-plan-suggestion-modal';
export const LAST_SELECTED_PROJECTS_VIEW = 'last-selected-projects-view';
export const PROJECTS_TABLE_VIEW_LAST_SORTING = 'projects-table-view-last-sorting';
export const PROJECTS_LIST_GROUPING = 'projects-list-grouping';
export const PROJECTS_LIST_HIDDEN_COLUMNS = 'projects-list-hidden-columns';
export const LAST_SELECTED_TEAM_MEMBERS_VIEW_MODE = 'last-selected-team-members-view-mode';

// OAuth provider's keys

export const AUTH_SECRET = process.env.AUTH_SECRET;

export const APPLE_CLIENT_ID = process.env.APPLE_CLIENT_ID;
export const APPLE_CLIENT_SECRET = process.env.APPLE_CLIENT_SECRET;

export const DISCORD_CLIENT_ID = process.env.DISCORD_CLIENT_ID;
export const DISCORD_CLIENT_SECRET = process.env.DISCORD_CLIENT_SECRET;

export const FACEBOOK_CLIENT_ID = process.env.FACEBOOK_CLIENT_ID;
export const FACEBOOK_CLIENT_SECRET = process.env.FACEBOOK_CLIENT_SECRET;

export const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
export const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET;

export const GITHUB_CLIENT_ID = process.env.GITHUB_CLIENT_ID;
export const GITHUB_CLIENT_SECRET = process.env.GITHUB_CLIENT_SECRET;

export const LINKEDIN_CLIENT_ID = process.env.LINKEDIN_CLIENT_ID;
export const LINKEDIN_CLIENT_SECRET = process.env.LINKEDIN_CLIENT_SECRET;

export const MICROSOFT_CLIENT_ID = process.env.MICROSOFT_CLIENT_ID;
export const MICROSOFT_CLIENT_SECRET = process.env.MICROSOFT_CLIENT_SECRET;
// Entra tenant id; empty = 'common' (multi-tenant app registrations only).
export const MICROSOFT_TENANT_ID = process.env.MICROSOFT_TENANT_ID;

export const SLACK_CLIENT_ID = process.env.SLACK_CLIENT_ID;
export const SLACK_CLIENT_SECRET = process.env.SLACK_CLIENT_SECRET;

export const TWITTER_CLIENT_ID = process.env.TWITTER_CLIENT_ID;
export const TWITTER_CLIENT_SECRET = process.env.TWITTER_CLIENT_SECRET;

/**
 * Ever ID sign-in (an OpenID Connect provider), server-only and OFF unless configured: next-auth serves it
 * only when NEXT_PUBLIC_EVER_ID_APP_NAME is set AND the issuer, client id and client secret below are all
 * non-blank (core/lib/auth/ever-id/config.ts). Nothing here is published to the browser, and nothing
 * contacts the issuer before someone actually signs in with it.
 *
 * EVER_ID_ISSUER is the deprecated name of EVER_ID_ISSUER_URL: still read, with one warning per process. The
 * value is used exactly as configured (an issuer identifier is compared character for character).
 */
const resolveEverIdIssuerUrl = (): string | undefined => {
	const issuer = blankToUndefined(process.env.EVER_ID_ISSUER_URL);
	if (issuer) return issuer;
	const deprecated = blankToUndefined(process.env.EVER_ID_ISSUER);
	if (!deprecated) return undefined;
	warnOnce('EVER_ID_ISSUER', 'EVER_ID_ISSUER is deprecated: set EVER_ID_ISSUER_URL instead.');
	return deprecated;
};
export const EVER_ID_ISSUER_URL = resolveEverIdIssuerUrl();
export const EVER_ID_CLIENT_ID = blankToUndefined(process.env.EVER_ID_CLIENT_ID);
export const EVER_ID_CLIENT_SECRET = blankToUndefined(process.env.EVER_ID_CLIENT_SECRET);
/** Optional: when set, the sign-in also asks for the platform project audience. */
export const EVER_PLATFORM_PROJECT_ID = blankToUndefined(process.env.EVER_PLATFORM_PROJECT_ID);
/**
 * Off by default. An Ever ID sign-in without a workspace never creates one: it ends on a page that explains why.
 * Exactly 'true' makes that page also offer the usual sign-up, where an account is created only once the person
 * confirms it.
 */
export const EVER_ID_TEAMS_AUTO_PROVISION = blankToUndefined(process.env.EVER_ID_TEAMS_AUTO_PROVISION) === 'true';

export const developmentAuthSecret = 'DEFAULT_VALUE_OF_SECRET_FOR_DEVELOPMENT';
export const isDevelopment = process.env.NODE_ENV === 'development';

/**
 * AUTH_SECRET values published in this repository (`apps/web/.env`, `.env.dev.docker`). Next.js loads `apps/web/.env`
 * in production too, so a deployment built from the repository without an AUTH_SECRET of its own signed next-auth's
 * cookies with a value anyone can read. Outside `next dev` they count as unset.
 */
export const PUBLISHED_AUTH_SECRETS: readonly string[] = ['ever-app-auth-secret', 'ever-app-auth-secret-dev'];

/** Whether `value` is one of the {@link PUBLISHED_AUTH_SECRETS}. */
export const isPublishedAuthSecret = (value: string | undefined): boolean =>
	!!value && PUBLISHED_AUTH_SECRETS.includes(value.trim());

/**
 * The secret from AUTH_SECRET: a blank one counts as unset, and so does a published one outside `next dev`; any other
 * is used as written. Only `next dev` has a built-in one.
 */
export function resolveAuthSecret(value: string | undefined, development: boolean): string | undefined {
	const configured = value?.trim() && (development || !isPublishedAuthSecret(value)) ? value : undefined;
	return configured ?? (development ? developmentAuthSecret : undefined);
}

/** The secret next-auth and the Ever ID hand-off use (see {@link resolveAuthSecret}). */
export const authSecret = resolveAuthSecret(AUTH_SECRET, isDevelopment);

// Add manual timer reason

export const manualTimeReasons: EManualTimeReasons[] = [
	EManualTimeReasons.LOST_ELECTRICITY,
	EManualTimeReasons.LOST_INTERNET,
	EManualTimeReasons.FORGOT_TO_START_TIMER,
	EManualTimeReasons.ERROR,
	EManualTimeReasons.UNPLANNED_WORK,
	EManualTimeReasons.TESTED_TIMER
];
export const STOP_TIMER_DEBOUNCE_MS = 500; // 0.5 seconds
export const STOP_TIMER_EFFECT_DEBOUNCE_MS = 2000; // 2 seconds
// Matches Gauzy BACKGROUND_SYNC_INTERVAL, used by its web and desktop apps to resync a timer changed elsewhere.
export const TEAM_PRESENCE_REFRESH_INTERVAL = 25_000; // 25 seconds
export const SYNC_TIMER_INTERVAL = 60000; // 1 minute
// Gauzy's own cut-off for a timer without time slots (calculateStoppedAt, inactivityTimeLimit default).
export const STALE_TIMER_THRESHOLD_MS = 10 * 60 * 1000; // 10 minutes
/**
 * How long a running Ever Teams timer may go without a heartbeat before the app stops it at its last
 * heartbeat (a tab closed without stopping it). NEXT_PUBLIC_STALE_TIMER_THRESHOLD_MINUTES, default 10;
 * 0 turns the automatic stop off. Value in milliseconds.
 */
export const STALE_TIMER_THRESHOLD = getNextPublicEnv('NEXT_PUBLIC_STALE_TIMER_THRESHOLD_MINUTES', {
	default: process.env.NEXT_PUBLIC_STALE_TIMER_THRESHOLD_MINUTES,
	map(value) {
		if (value === undefined || value === null || String(value).trim() === '') return STALE_TIMER_THRESHOLD_MS;
		const minutes = Number(value);
		return Number.isFinite(minutes) && minutes >= 0 ? minutes * 60 * 1000 : STALE_TIMER_THRESHOLD_MS;
	}
});

export const LOCAL_TIMER_STORAGE_KEY = 'local-timer-ever-team';

export const INIT_DELAY_MS = 2000;

export const statusOptions = [
	{ value: 'Approved', label: 'Approved' },
	{ value: 'Pending', label: 'Pending' },
	{ value: 'Rejected', label: 'Rejected' }
];

export const DEFAULT_WORK_HOURS_PER_DAY = 8;

export const DEFAULT_CURRENCIES = {
	AFN: 'Afghan Afghani',
	AFA: 'Afghan Afghani (1927\u20132002)',
	ALL: 'Albanian Lek',
	ALK: 'Albanian Lek (1946\u20131965)',
	DZD: 'Algerian Dinar',
	ADP: 'Andorran Peseta',
	AOA: 'Angolan Kwanza',
	AOK: 'Angolan Kwanza (1977\u20131991)',
	AON: 'Angolan New Kwanza (1990\u20132000)',
	AOR: 'Angolan Readjusted Kwanza (1995\u20131999)',
	ARA: 'Argentine Austral',
	ARS: 'Argentine Peso',
	ARM: 'Argentine Peso (1881\u20131970)',
	ARP: 'Argentine Peso (1983\u20131985)',
	ARL: 'Argentine Peso Ley (1970\u20131983)',
	AMD: 'Armenian Dram',
	AWG: 'Aruban Florin',
	AUD: 'Australian Dollar',
	ATS: 'Austrian Schilling',
	AZN: 'Azerbaijani Manat',
	AZM: 'Azerbaijani Manat (1993\u20132006)',
	BSD: 'Bahamian Dollar',
	BHD: 'Bahraini Dinar',
	BDT: 'Bangladeshi Taka',
	BBD: 'Barbadian Dollar',
	BYN: 'Belarusian Ruble',
	BYB: 'Belarusian Ruble (1994\u20131999)',
	BYR: 'Belarusian Ruble (2000\u20132016)',
	BEF: 'Belgian Franc',
	BEC: 'Belgian Franc (convertible)',
	BEL: 'Belgian Franc (financial)',
	BZD: 'Belize Dollar',
	BMD: 'Bermudan Dollar',
	BTN: 'Bhutanese Ngultrum',
	BOB: 'Bolivian Boliviano',
	BOL: 'Bolivian Boliviano (1863\u20131963)',
	BOV: 'Bolivian Mvdol',
	BOP: 'Bolivian Peso',
	BAM: 'Bosnia-Herzegovina Convertible Mark',
	BAD: 'Bosnia-Herzegovina Dinar (1992\u20131994)',
	BAN: 'Bosnia-Herzegovina New Dinar (1994\u20131997)',
	BWP: 'Botswanan Pula',
	BRC: 'Brazilian Cruzado (1986\u20131989)',
	BRZ: 'Brazilian Cruzeiro (1942\u20131967)',
	BRE: 'Brazilian Cruzeiro (1990\u20131993)',
	BRR: 'Brazilian Cruzeiro (1993\u20131994)',
	BRN: 'Brazilian New Cruzado (1989\u20131990)',
	BRB: 'Brazilian New Cruzeiro (1967\u20131986)',
	BRL: 'Brazilian Real',
	GBP: 'British Pound',
	BND: 'Brunei Dollar',
	BGL: 'Bulgarian Hard Lev',
	BGN: 'Bulgarian Lev',
	BGO: 'Bulgarian Lev (1879\u20131952)',
	BGM: 'Bulgarian Socialist Lev',
	BUK: 'Burmese Kyat',
	BIF: 'Burundian Franc',
	XPF: 'CFP Franc',
	KHR: 'Cambodian Riel',
	CAD: 'Canadian Dollar',
	CVE: 'Cape Verdean Escudo',
	KYD: 'Cayman Islands Dollar',
	XAF: 'Central African CFA Franc',
	CLE: 'Chilean Escudo',
	CLP: 'Chilean Peso',
	CLF: 'Chilean Unit of Account (UF)',
	CNX: 'Chinese People\u2019s Bank Dollar',
	CNY: 'Chinese Yuan',
	COP: 'Colombian Peso',
	COU: 'Colombian Real Value Unit',
	KMF: 'Comorian Franc',
	CDF: 'Congolese Franc',
	CRC: 'Costa Rican Col\u00f3n',
	HRD: 'Croatian Dinar',
	HRK: 'Croatian Kuna',
	CUC: 'Cuban Convertible Peso',
	CUP: 'Cuban Peso',
	CYP: 'Cypriot Pound',
	CZK: 'Czech Koruna',
	CSK: 'Czechoslovak Hard Koruna',
	DKK: 'Danish Krone',
	DJF: 'Djiboutian Franc',
	DOP: 'Dominican Peso',
	NLG: 'Dutch Guilder',
	XCD: 'East Caribbean Dollar',
	DDM: 'East German Mark',
	ECS: 'Ecuadorian Sucre',
	ECV: 'Ecuadorian Unit of Constant Value',
	EGP: 'Egyptian Pound',
	GQE: 'Equatorial Guinean Ekwele',
	ERN: 'Eritrean Nakfa',
	EEK: 'Estonian Kroon',
	ETB: 'Ethiopian Birr',
	EUR: 'Euro',
	XEU: 'European Currency Unit',
	FKP: 'Falkland Islands Pound',
	FJD: 'Fijian Dollar',
	FIM: 'Finnish Markka',
	FRF: 'French Franc',
	XFO: 'French Gold Franc',
	XFU: 'French UIC-Franc',
	GMD: 'Gambian Dalasi',
	GEK: 'Georgian Kupon Larit',
	GEL: 'Georgian Lari',
	DEM: 'German Mark',
	GHS: 'Ghanaian Cedi',
	GHC: 'Ghanaian Cedi (1979\u20132007)',
	GIP: 'Gibraltar Pound',
	GRD: 'Greek Drachma',
	GTQ: 'Guatemalan Quetzal',
	GWP: 'Guinea-Bissau Peso',
	GNF: 'Guinean Franc',
	GNS: 'Guinean Syli',
	GYD: 'Guyanaese Dollar',
	HTG: 'Haitian Gourde',
	HNL: 'Honduran Lempira',
	HKD: 'Hong Kong Dollar',
	HUF: 'Hungarian Forint',
	ISK: 'Icelandic Kr\u00f3na',
	ISJ: 'Icelandic Kr\u00f3na (1918\u20131981)',
	INR: 'Indian Rupee',
	IDR: 'Indonesian Rupiah',
	IRR: 'Iranian Rial',
	IQD: 'Iraqi Dinar',
	IEP: 'Irish Pound',
	ILS: 'Israeli New Shekel',
	ILP: 'Israeli Pound',
	ILR: 'Israeli Shekel (1980\u20131985)',
	ITL: 'Italian Lira',
	JMD: 'Jamaican Dollar',
	JPY: 'Japanese Yen',
	JOD: 'Jordanian Dinar',
	KZT: 'Kazakhstani Tenge',
	KES: 'Kenyan Shilling',
	KWD: 'Kuwaiti Dinar',
	KGS: 'Kyrgystani Som',
	LAK: 'Laotian Kip',
	LVL: 'Latvian Lats',
	LVR: 'Latvian Ruble',
	LBP: 'Lebanese Pound',
	LSL: 'Lesotho Loti',
	LRD: 'Liberian Dollar',
	LYD: 'Libyan Dinar',
	LTL: 'Lithuanian Litas',
	LTT: 'Lithuanian Talonas',
	LUL: 'Luxembourg Financial Franc',
	LUC: 'Luxembourgian Convertible Franc',
	LUF: 'Luxembourgian Franc',
	MOP: 'Macanese Pataca',
	MKD: 'Macedonian Denar',
	MKN: 'Macedonian Denar (1992\u20131993)',
	MGA: 'Malagasy Ariary',
	MGF: 'Malagasy Franc',
	MWK: 'Malawian Kwacha',
	MYR: 'Malaysian Ringgit',
	MVR: 'Maldivian Rufiyaa',
	MVP: 'Maldivian Rupee (1947\u20131981)',
	MLF: 'Malian Franc',
	MTL: 'Maltese Lira',
	MTP: 'Maltese Pound',
	MRO: 'Mauritanian Ouguiya',
	MUR: 'Mauritian Rupee',
	MXV: 'Mexican Investment Unit',
	MXN: 'Mexican Peso',
	MXP: 'Mexican Silver Peso (1861\u20131992)',
	MDC: 'Moldovan Cupon',
	MDL: 'Moldovan Leu',
	MCF: 'Monegasque Franc',
	MNT: 'Mongolian Tugrik',
	MAD: 'Moroccan Dirham',
	MAF: 'Moroccan Franc',
	MZE: 'Mozambican Escudo',
	MZN: 'Mozambican Metical',
	MZM: 'Mozambican Metical (1980\u20132006)',
	MMK: 'Myanmar Kyat',
	NAD: 'Namibian Dollar',
	NPR: 'Nepalese Rupee',
	ANG: 'Netherlands Antillean Guilder',
	TWD: 'New Taiwan Dollar',
	NZD: 'New Zealand Dollar',
	NIO: 'Nicaraguan C\u00f3rdoba',
	NIC: 'Nicaraguan C\u00f3rdoba (1988\u20131991)',
	NGN: 'Nigerian Naira',
	KPW: 'North Korean Won',
	NOK: 'Norwegian Krone',
	OMR: 'Omani Rial',
	PKR: 'Pakistani Rupee',
	PAB: 'Panamanian Balboa',
	PGK: 'Papua New Guinean Kina',
	PYG: 'Paraguayan Guarani',
	PEI: 'Peruvian Inti',
	PEN: 'Peruvian Sol',
	PES: 'Peruvian Sol (1863\u20131965)',
	PHP: 'Philippine Peso',
	PLN: 'Polish Zloty',
	PLZ: 'Polish Zloty (1950\u20131995)',
	PTE: 'Portuguese Escudo',
	GWE: 'Portuguese Guinea Escudo',
	QAR: 'Qatari Rial',
	XRE: 'RINET Funds',
	RHD: 'Rhodesian Dollar',
	RON: 'Romanian Leu',
	ROL: 'Romanian Leu (1952\u20132006)',
	RUB: 'Russian Ruble',
	RUR: 'Russian Ruble (1991\u20131998)',
	RWF: 'Rwandan Franc',
	SVC: 'Salvadoran Col\u00f3n',
	WST: 'Samoan Tala',
	SAR: 'Saudi Riyal',
	RSD: 'Serbian Dinar',
	CSD: 'Serbian Dinar (2002\u20132006)',
	SCR: 'Seychellois Rupee',
	SLL: 'Sierra Leonean Leone',
	SGD: 'Singapore Dollar',
	SKK: 'Slovak Koruna',
	SIT: 'Slovenian Tolar',
	SBD: 'Solomon Islands Dollar',
	SOS: 'Somali Shilling',
	ZAR: 'South African Rand',
	ZAL: 'South African Rand (financial)',
	KRH: 'South Korean Hwan (1953\u20131962)',
	KRW: 'South Korean Won',
	KRO: 'South Korean Won (1945\u20131953)',
	SSP: 'South Sudanese Pound',
	SUR: 'Soviet Rouble',
	ESP: 'Spanish Peseta',
	ESA: 'Spanish Peseta (A account)',
	ESB: 'Spanish Peseta (convertible account)',
	LKR: 'Sri Lankan Rupee',
	SHP: 'St. Helena Pound',
	SDD: 'Sudanese Dinar (1992\u20132007)',
	SDG: 'Sudanese Pound',
	SDP: 'Sudanese Pound (1957\u20131998)',
	SRD: 'Surinamese Dollar',
	SRG: 'Surinamese Guilder',
	SZL: 'Swazi Lilangeni',
	SEK: 'Swedish Krona',
	CHF: 'Swiss Franc',
	SYP: 'Syrian Pound',
	STD: 'S\u00e3o Tom\u00e9 & Pr\u00edncipe Dobra',
	TJR: 'Tajikistani Ruble',
	TJS: 'Tajikistani Somoni',
	TZS: 'Tanzanian Shilling',
	THB: 'Thai Baht',
	TPE: 'Timorese Escudo',
	TOP: 'Tongan Pa\u02bbanga',
	TTD: 'Trinidad & Tobago Dollar',
	TND: 'Tunisian Dinar',
	TRY: 'Turkish Lira',
	TRL: 'Turkish Lira (1922\u20132005)',
	TMT: 'Turkmenistani Manat',
	TMM: 'Turkmenistani Manat (1993\u20132009)',
	USD: 'US Dollar',
	USN: 'US Dollar (Next day)',
	USS: 'US Dollar (Same day)',
	UGX: 'Ugandan Shilling',
	UGS: 'Ugandan Shilling (1966\u20131987)',
	UAH: 'Ukrainian Hryvnia',
	UAK: 'Ukrainian Karbovanets',
	AED: 'United Arab Emirates Dirham',
	UYU: 'Uruguayan Peso',
	UYP: 'Uruguayan Peso (1975\u20131993)',
	UYI: 'Uruguayan Peso (Indexed Units)',
	UZS: 'Uzbekistani Som',
	VUV: 'Vanuatu Vatu',
	VEF: 'Venezuelan Bol\u00edvar',
	VEB: 'Venezuelan Bol\u00edvar (1871\u20132008)',
	VND: 'Vietnamese Dong',
	VNN: 'Vietnamese Dong (1978\u20131985)',
	CHE: 'WIR Euro',
	CHW: 'WIR Franc',
	XOF: 'West African CFA Franc',
	YDD: 'Yemeni Dinar',
	YER: 'Yemeni Rial',
	YUN: 'Yugoslavian Convertible Dinar (1990\u20131992)',
	YUD: 'Yugoslavian Hard Dinar (1966\u20131990)',
	YUM: 'Yugoslavian New Dinar (1994\u20132002)',
	YUR: 'Yugoslavian Reformed Dinar (1992\u20131993)',
	ZRN: 'Zairean New Zaire (1993\u20131998)',
	ZRZ: 'Zairean Zaire (1971\u20131993)',
	ZMW: 'Zambian Kwacha',
	ZMK: 'Zambian Kwacha (1968\u20132012)',
	ZWD: 'Zimbabwean Dollar (1980\u20132008)',
	ZWR: 'Zimbabwean Dollar (2008)',
	ZWL: 'Zimbabwean Dollar (2009)'
};

export const FILE_CACHE_MAX_AGE_SEC = 31536000;

export const FILE_UPLOAD_MAX_BYTES = 3 * 1024 * 1024;

export const LOCAL_STORAGE_THEME = 'excalidraw-theme';

export const TIMESHEET_RELATIONS = [
	'project',
	'task',
	'organizationContact',
	'employee.user',
	'task.taskStatus',
	'timesheet'
] as const;
export const PATH_WITH_MORE_THAN_ONE_TIMER = ['/', '/profile'];

export const TIMER_STATUS_CONSTANTS = {
	PAUSE: 'pause',
	TEAMS_SOURCE: 'TEAMS',
	HOURS_THRESHOLD: 24
} as const;

/**
 * Team presence (Online / Idle from a heartbeat every visible tab sends). NEXT_PUBLIC_EMPLOYEE_PRESENCE_ENABLED=false
 * turns it off for a deployment: no heartbeat is sent, and no presence badge or filter is shown. Default: on.
 */
export const EMPLOYEE_PRESENCE_ENABLED = getNextPublicEnv('NEXT_PUBLIC_EMPLOYEE_PRESENCE_ENABLED', {
	default: process.env.NEXT_PUBLIC_EMPLOYEE_PRESENCE_ENABLED,
	map(value) {
		return (
			String(value ?? '')
				.trim()
				.toLowerCase() !== 'false'
		);
	}
});

export const EMPLOYEE_PRESENCE_CONSTANTS = {
	/** A heartbeat is sent this often while the tab is visible. */
	HEARTBEAT_INTERVAL_MS: 60_000,
	/** No keyboard, mouse or touch input for this long makes the heartbeat report idle. */
	IDLE_AFTER_MS: 10 * 60_000,
	/** A member whose last heartbeat is older than this is offline. */
	ONLINE_WINDOW_MS: 3 * 60_000
} as const;

export const paginationPageSizeOptions = [5, 10, 20, 30, 40, 50];

export const InviteStatusDisplayMap = {
	[EInviteStatus.INVITED]: {
		label: 'Pending',
		labelKey: 'modals.invite.PENDING_STATUS',
		foreground: 'rgb(30, 144, 255)',
		background: 'rgba(30, 144, 255, 0.1)'
	},
	[EInviteStatus.ACCEPTED]: {
		label: 'Accepted',
		labelKey: 'common.ACCEPTED',
		foreground: 'rgb(0, 128, 0)',
		background: 'rgba(0, 128, 0, 0.1)'
	},
	[EInviteStatus.EXPIRED]: {
		label: 'Expired',
		labelKey: 'modals.invite.EXPIRED_STATUS',
		foreground: 'rgb(128, 128, 128)',
		background: 'rgba(128, 128, 128, 0.1)'
	},
	[EInviteStatus.REJECTED]: {
		label: 'Rejected',
		labelKey: 'common.REJECTED',
		foreground: 'rgb(255, 99, 71)',
		background: 'rgba(255, 99, 71, 0.1)'
	}
} as const;
export const ITEMS_LENGTH_TO_VIRTUALIZED = 8;

export const sizeOption = [
	{
		name: 'Only me'
	},
	{
		name: '2 - 5'
	},
	{
		name: '6 - 20'
	},
	{
		name: '21 - 100'
	},
	{
		name: '100+'
	}
];

/**
 * Default state for the issues filter.
 * Extracted as a constant to avoid recreating the object on every render.
 */
export const DEFAULT_ISSUES_STATE: TStatusItem = {
	name: 'Issues',
	icon: null,
	bgColor: '',
	value: ''
};
