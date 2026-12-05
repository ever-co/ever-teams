/**
 * The licence suggestions of a self-hosted workspace: what its Gauzy API answers at
 * `GET /api/ever-connect/licence-summary`, and the rules of the two places that show it (the members notice in
 * the signed-in shell, the Licence section of the workspace settings).
 *
 * It only ever suggests. Nothing reads these values to refuse, hold, disable or limit anything: a self-hosted
 * workspace works in full with no account, no licence and no connection, for any number of members.
 *
 * Pure functions, safe in the browser: no request is made here and no host is named (the addresses arrive
 * checked from this app's own `/api/licence-summary` route).
 */
// cspell:ignore Showable

export type LicenceState = 'cloud' | 'not_connected' | 'no_licence' | 'covered' | 'over';

export type LicenceNoticeKind = 'over_licence' | 'no_licence';

/** The one suggestion an administrator may see, or none. */
export interface ILicenceNotice {
	/** `over_licence`: more members than the licence covers. `no_licence`: no licence, and more than one includes. */
	kind: LicenceNoticeKind;
	members: number;
	/** What the licence covers, or what a licence includes when there is none. */
	covered: number;
	/** `members - covered`: a dismissed notice comes back only once this has grown. */
	extra: number;
}

export interface ILicenceSummary {
	/** `false` where Ever operates the installation: nothing is shown there. */
	selfHosted: boolean;
	connectAvailable: boolean;
	connected: boolean;
	/** The plan of the installation's entitlement, when it has one (a connected installation without a licence has the free one). */
	licence: { planCode: string; tier: string; status: 'valid' | 'grace' | 'expired' } | null;
	/**
	 * `used`: active people and active agents.
	 *
	 * `covered`: how many members the licence covers, as a number only when its document says so and still
	 * applies. `null` without a licence, and with a licence that covers any number of members (an unlimited
	 * plan) or whose document does not say (it names no number, or it expired). With `null` there is nothing
	 * to add members to: no "Add members" is offered and nothing is ever said about being over the licence.
	 * The Gauzy API never answers `over` without a number.
	 */
	members: { used: number; employees: number; agents: number; covered: number | null };
	state: LicenceState;
	notice: ILicenceNotice | null;
	pricing: { includedMembers: number; additionalMemberMonthlyUsd: number };
	/** Addresses a person may open, each checked by this app's route (https, on an Ever domain) or empty. */
	links: { connect: string; addMembers: string; pricing: string };
}

const STATES: ReadonlySet<string> = new Set(['cloud', 'not_connected', 'no_licence', 'covered', 'over']);
const NOTICE_KIND_LIST: ReadonlyArray<LicenceNoticeKind> = ['over_licence', 'no_licence'];
const NOTICE_KINDS: ReadonlySet<string> = new Set(NOTICE_KIND_LIST);
const LICENCE_STATUSES: ReadonlySet<string> = new Set(['valid', 'grace', 'expired']);
const MAX_TEXT = 120;
const MAX_ADDRESS = 2048;

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

/** A whole number of members (0 or more), or `null`. */
function countOf(value: unknown): number | null {
	if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return null;
	return value;
}

function textOf(value: unknown): string {
	if (typeof value !== 'string') return '';
	return value.trim().slice(0, MAX_TEXT);
}

function addressOf(value: unknown): string {
	if (typeof value !== 'string' || value.length > MAX_ADDRESS) return '';
	return value.trim();
}

/** What the summary of an installation Ever operates comes down to: nothing to count, nothing to show. */
export const CLOUD_LICENCE_SUMMARY: ILicenceSummary = Object.freeze({
	selfHosted: false,
	connectAvailable: false,
	connected: false,
	licence: null,
	members: Object.freeze({ used: 0, employees: 0, agents: 0, covered: null }),
	state: 'cloud',
	notice: null,
	pricing: Object.freeze({ includedMembers: 0, additionalMemberMonthlyUsd: 0 }),
	links: Object.freeze({ connect: '', addMembers: '', pricing: '' })
}) as ILicenceSummary;

function noticeOf(value: unknown): ILicenceNotice | null {
	if (!isRecord(value) || typeof value.kind !== 'string' || !NOTICE_KINDS.has(value.kind)) return null;
	const members = countOf(value.members);
	const covered = countOf(value.covered);
	const extra = countOf(value.extra);
	if (members === null || covered === null || extra === null) return null;
	return { kind: value.kind as LicenceNoticeKind, members, covered, extra };
}

function licenceOf(value: unknown): ILicenceSummary['licence'] {
	if (!isRecord(value) || typeof value.status !== 'string' || !LICENCE_STATUSES.has(value.status)) return null;
	return {
		planCode: textOf(value.planCode),
		tier: textOf(value.tier),
		status: value.status as 'valid' | 'grace' | 'expired'
	};
}

/**
 * The summary in an answer, with only the fields above (anything else the answer carries, the licence
 * certificate ids included, is left behind), or `null` when the answer is not a summary. An answer that says
 * "not self-hosted" or "cloud" is {@link CLOUD_LICENCE_SUMMARY}, whatever else it carries.
 */
export function parseLicenceSummary(value: unknown): ILicenceSummary | null {
	if (!isRecord(value)) return null;
	if (value.selfHosted === false || value.state === 'cloud') return CLOUD_LICENCE_SUMMARY;
	if (value.selfHosted !== true || typeof value.state !== 'string' || !STATES.has(value.state)) return null;
	if (!isRecord(value.members) || !isRecord(value.pricing)) return null;

	const used = countOf(value.members.used);
	const includedMembers = countOf(value.pricing.includedMembers);
	const price = value.pricing.additionalMemberMonthlyUsd;
	if (used === null || includedMembers === null) return null;
	if (typeof price !== 'number' || !Number.isFinite(price) || price < 0) return null;

	const links = isRecord(value.links) ? value.links : {};
	const covered = countOf(value.members.covered);
	const notice = noticeOf(value.notice);
	return {
		selfHosted: true,
		connectAvailable: value.connectAvailable === true,
		connected: value.connected === true,
		licence: licenceOf(value.licence),
		members: {
			used,
			employees: countOf(value.members.employees) ?? 0,
			agents: countOf(value.members.agents) ?? 0,
			covered
		},
		state: value.state as LicenceState,
		// Nobody is over a licence that counts no members: such an answer contradicts itself, and says nothing
		notice: notice?.kind === 'over_licence' && covered === null ? null : notice,
		pricing: { includedMembers, additionalMemberMonthlyUsd: price },
		links: {
			connect: addressOf(links.connect),
			addMembers: addressOf(links.addMembers),
			pricing: addressOf(links.pricing)
		}
	};
}

/** Whether the answer says Ever operates this installation. */
export function isCloudAnswer(summary: ILicenceSummary): boolean {
	return summary.selfHosted !== true || summary.state === 'cloud';
}

/** Whether there is anything to show at all: a self-hosted installation, with its members counted. */
export function isShowable(summary: ILicenceSummary | null | undefined): summary is ILicenceSummary {
	return !!summary && !isCloudAnswer(summary);
}

/** Whether the installation holds a licence (the free plan of a connected installation is not one). */
export function hasLicence(summary: ILicenceSummary): boolean {
	return summary.state === 'covered' || summary.state === 'over';
}

/** The plan a licensed installation names, or an empty string. */
export function licencePlanOf(summary: ILicenceSummary): string {
	if (!hasLicence(summary) || !summary.licence) return '';
	return summary.licence.planCode || summary.licence.tier;
}

/* ------------------------------------------------------------------------------------------------------------
 * The one action
 * ---------------------------------------------------------------------------------------------------------- */

export type LicenceActionKind = 'add_members' | 'see_licences';

export interface LicenceAction {
	kind: LicenceActionKind;
	/**
	 * The address, as text a person may copy, or open in a new tab from a button. Never rendered as a link
	 * (see `tools/egress-audit`).
	 */
	address: string;
}

/**
 * An https address without credentials and without a port of its own, or an empty string: what the route
 * keeps (`safeLicenceLink`), apart from the host, which the route already checked and browser code never
 * names. It is what is shown, copied and opened, so the three are always the same address.
 */
export function shownAddressOf(address: string): string {
	let url: URL;
	try {
		url = new URL(address);
	} catch {
		return '';
	}
	if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
	return url.href;
}

/**
 * The single action of the notice and of the Licence section:
 *
 * - "Add members" for an installation with a licence whose document says how many members it covers;
 * - none for an installation with a licence and `members.covered: null` (an unlimited plan, or a document that
 *   names no number or expired): there is nothing to add members to. The Gauzy API's own settings offer no
 *   "Add members" there either;
 * - "See licences" for an installation without a licence;
 * - none where the address is missing.
 */
export function licenceActionOf(summary: ILicenceSummary): LicenceAction | null {
	if (!isShowable(summary)) return null;
	let kind: LicenceActionKind = 'see_licences';
	let address = summary.links.pricing;
	if (hasLicence(summary)) {
		// `null` is "any number, or not said", never "a number we failed to read": see `ILicenceSummary.members`
		if (summary.members.covered === null) return null;
		kind = 'add_members';
		address = summary.links.addMembers;
	}
	const shown = shownAddressOf(address);
	if (!shown) return null;
	return { kind, address: shown };
}

/** The action a notice names: over a licence "Add members", without one "See licences". */
export function noticeActionKindOf(notice: ILicenceNotice): LicenceActionKind {
	return notice.kind === 'over_licence' ? 'add_members' : 'see_licences';
}

/* ------------------------------------------------------------------------------------------------------------
 * The members notice: when it shows, and how it is dismissed
 * ---------------------------------------------------------------------------------------------------------- */

/** A dismissed notice stays away at least this long. */
export const NOTICE_DISMISSAL_DAYS = 30;
export const NOTICE_DISMISSAL_MS = NOTICE_DISMISSAL_DAYS * 24 * 60 * 60 * 1000;

export interface LicenceDismissal {
	/** When it was dismissed (epoch milliseconds). */
	at: number;
	/** The gap (`extra`) it was dismissed at. */
	extra: number;
}

/** What one person dismissed in this browser, per kind of notice. */
export type LicenceDismissals = Partial<Record<LicenceNoticeKind, LicenceDismissal>>;

type ReadStorage = Pick<Storage, 'getItem'>;
type WriteStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** The key of one person's dismissals: another person on the same browser has their own. */
export function dismissalsKeyOf(userId: string): string {
	return `ever-teams:licence-notice:dismissed:${userId}`;
}

function dismissalOf(value: unknown): LicenceDismissal | null {
	if (!isRecord(value)) return null;
	const { at, extra } = value;
	if (typeof at !== 'number' || !Number.isFinite(at) || typeof extra !== 'number' || !Number.isFinite(extra)) {
		return null;
	}
	return { at, extra };
}

/** What a stored record says. Anything unreadable (nothing stored, another shape, broken JSON) counts as nothing. */
export function parseDismissals(record: string | null | undefined): LicenceDismissals {
	if (!record) return {};
	let parsed: unknown;
	try {
		parsed = JSON.parse(record);
	} catch {
		return {};
	}
	if (!isRecord(parsed)) return {};
	const dismissals: LicenceDismissals = {};
	for (const kind of NOTICE_KIND_LIST) {
		const dismissal = dismissalOf(parsed[kind]);
		if (dismissal) dismissals[kind] = dismissal;
	}
	return dismissals;
}

/** What `userId` dismissed. No storage, or a storage that cannot be read, counts as nothing. */
export function readDismissals(storage: ReadStorage | null | undefined, userId: string): LicenceDismissals {
	if (!storage || !userId) return {};
	let record: string | null;
	try {
		record = storage.getItem(dismissalsKeyOf(userId));
	} catch {
		return {};
	}
	return parseDismissals(record);
}

/**
 * Whether the notice shows: there is one with a gap, and this person either never dismissed this kind, or
 * dismissed it at least {@link NOTICE_DISMISSAL_DAYS} days ago AND the gap has grown since.
 */
export function shouldShowNotice(
	notice: ILicenceNotice | null | undefined,
	dismissals: LicenceDismissals,
	now: number
): notice is ILicenceNotice {
	if (!notice || notice.extra <= 0) return false;
	const dismissed = dismissals[notice.kind];
	if (!dismissed) return true;
	const longEnoughAgo = now - dismissed.at >= NOTICE_DISMISSAL_MS;
	return longEnoughAgo && notice.extra > dismissed.extra;
}

/**
 * Records that `userId` dismissed this notice now, at its gap, and answers their dismissals. The other kind of
 * notice keeps its own record. Where the browser refuses to store, the answer still carries it (the caller
 * keeps the notice hidden for the visit).
 */
export function dismissNotice(
	storage: WriteStorage | null | undefined,
	userId: string,
	notice: ILicenceNotice,
	now: number
): LicenceDismissals {
	const dismissals: LicenceDismissals = {
		...readDismissals(storage, userId),
		[notice.kind]: { at: now, extra: notice.extra }
	};
	try {
		storage?.setItem(dismissalsKeyOf(userId), JSON.stringify(dismissals));
	} catch {
		// The browser stores nothing (full, or site data off): the notice stays hidden for this visit only.
	}
	return dismissals;
}

/* ------------------------------------------------------------------------------------------------------------
 * "This installation is Ever's cloud": remembered for an hour, so nothing is asked again
 * ---------------------------------------------------------------------------------------------------------- */

export const CLOUD_MEMO_MS = 60 * 60 * 1000;
export const CLOUD_MEMO_STORAGE_KEY = 'ever-teams:licence-summary:cloud';

/** Whether a cloud answer learnt at `learntAt` still holds at `now` (a clock set back does not extend it). */
export function isCloudMemoFresh(learntAt: number | null | undefined, now: number): boolean {
	if (typeof learntAt !== 'number' || !Number.isFinite(learntAt)) return false;
	const age = now - learntAt;
	return age >= 0 && age < CLOUD_MEMO_MS;
}

/** When this browser last learnt that the installation is Ever's cloud, or `null`. */
export function readCloudMemo(storage: ReadStorage | null | undefined): number | null {
	if (!storage) return null;
	try {
		const parsed: unknown = JSON.parse(storage.getItem(CLOUD_MEMO_STORAGE_KEY) ?? 'null');
		if (isRecord(parsed) && typeof parsed.at === 'number' && Number.isFinite(parsed.at)) return parsed.at;
	} catch {
		// Unreadable: as if nothing was remembered.
	}
	return null;
}

export function writeCloudMemo(storage: Pick<Storage, 'setItem'> | null | undefined, now: number): void {
	try {
		storage?.setItem(CLOUD_MEMO_STORAGE_KEY, JSON.stringify({ at: now }));
	} catch {
		// The browser stores nothing (full, or site data off): the caller remembers it in memory for the visit.
	}
}

/* ------------------------------------------------------------------------------------------------------------
 * Figures
 * ---------------------------------------------------------------------------------------------------------- */

/**
 * A price in US dollars as the reader's language writes it: `$5` in English (no cents on a whole amount),
 * `$4.50` otherwise. The amount always comes from the answer.
 */
export function formatUsdPrice(amount: number, locale: string): string {
	const fractionDigits = Number.isInteger(amount) ? 0 : 2;
	try {
		return new Intl.NumberFormat(locale, {
			style: 'currency',
			currency: 'USD',
			minimumFractionDigits: fractionDigits,
			maximumFractionDigits: fractionDigits
		}).format(amount);
	} catch {
		return `$${amount.toFixed(fractionDigits)}`;
	}
}
