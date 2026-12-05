// cspell:ignore Showable
import {
	CLOUD_LICENCE_SUMMARY,
	CLOUD_MEMO_MS,
	CLOUD_MEMO_STORAGE_KEY,
	ILicenceNotice,
	ILicenceSummary,
	NOTICE_DISMISSAL_MS,
	dismissNotice,
	dismissalsKeyOf,
	formatUsdPrice,
	hasLicence,
	isCloudAnswer,
	isCloudMemoFresh,
	isShowable,
	licenceActionOf,
	licencePlanOf,
	noticeActionKindOf,
	parseDismissals,
	parseLicenceSummary,
	readCloudMemo,
	readDismissals,
	shouldShowNotice,
	shownAddressOf,
	writeCloudMemo
} from './licence-suggestions';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 5, 12);

/** A browser storage that keeps what it is given, as `localStorage` does. */
function memoryStorage(initial: Record<string, string> = {}) {
	const items = new Map(Object.entries(initial));
	return {
		items,
		getItem: (key: string) => items.get(key) ?? null,
		setItem: (key: string, value: string) => void items.set(key, value)
	};
}

/** What the Gauzy API answers for a self-hosted installation over its licence. */
const OVER = {
	selfHosted: true,
	connectAvailable: true,
	connected: true,
	licence: { ids: ['lic_1'], planCode: 'team', tier: 'team', status: 'valid' },
	members: { used: 27, employees: 25, agents: 2, covered: 25 },
	state: 'over',
	notice: { kind: 'over_licence', members: 27, covered: 25, extra: 2 },
	pricing: { includedMembers: 25, additionalMemberMonthlyUsd: 5 },
	links: {
		connect: 'https://app.ever.co/connect/new?product=gauzy',
		addMembers: 'https://app.ever.co/o/acme/billing',
		pricing: 'https://ever.team/pricing'
	}
};

/** The same installation with no licence and no connection. */
const NO_LICENCE = {
	...OVER,
	connected: false,
	licence: null,
	members: { used: 31, employees: 31, agents: 0, covered: null },
	state: 'not_connected',
	notice: { kind: 'no_licence', members: 31, covered: 25, extra: 6 }
};

const over: ILicenceNotice = { kind: 'over_licence', members: 27, covered: 25, extra: 2 };
const none: ILicenceNotice = { kind: 'no_licence', members: 31, covered: 25, extra: 6 };

describe('parseLicenceSummary', () => {
	it('reads the summary of an installation over its licence, and leaves the certificate ids behind', () => {
		const summary = parseLicenceSummary({ ...OVER, somethingNew: 'x' }) as ILicenceSummary;

		expect(summary.state).toBe('over');
		expect(summary.members).toEqual({ used: 27, employees: 25, agents: 2, covered: 25 });
		expect(summary.notice).toEqual(over);
		expect(summary.pricing).toEqual({ includedMembers: 25, additionalMemberMonthlyUsd: 5 });
		expect(summary.licence).toEqual({ planCode: 'team', tier: 'team', status: 'valid' });
		expect(JSON.stringify(summary)).not.toContain('lic_1');
		expect(summary).not.toHaveProperty('somethingNew');
	});

	it('reads an installation without a licence: nothing covered, the notice of its kind', () => {
		const summary = parseLicenceSummary(NO_LICENCE) as ILicenceSummary;

		expect(summary.licence).toBeNull();
		expect(summary.members.covered).toBeNull();
		expect(summary.notice).toEqual(none);
	});

	it.each([
		['selfHosted: false', { ...OVER, selfHosted: false }],
		["state: 'cloud'", { ...OVER, state: 'cloud' }],
		['the short cloud answer', { selfHosted: false, state: 'cloud' }]
	])('answers the cloud summary for %s, whatever else the answer carries', (_name, answer) => {
		const summary = parseLicenceSummary(answer) as ILicenceSummary;

		expect(summary).toBe(CLOUD_LICENCE_SUMMARY);
		expect(isCloudAnswer(summary)).toBe(true);
		expect(isShowable(summary)).toBe(false);
		expect(summary.notice).toBeNull();
	});

	it.each([
		['nothing', null],
		['a string', 'over'],
		['a list', [OVER]],
		['an error body', { statusCode: 404, message: 'Not Found' }],
		['an unknown state', { ...OVER, state: 'blocked' }],
		['no members', { ...OVER, members: undefined }],
		['a negative count', { ...OVER, members: { ...OVER.members, used: -1 } }],
		['a count that is not a whole number', { ...OVER, members: { ...OVER.members, used: 27.5 } }],
		['no pricing', { ...OVER, pricing: null }],
		['a price that is not a number', { ...OVER, pricing: { includedMembers: 25, additionalMemberMonthlyUsd: '5' } }]
	])('answers null for %s', (_name, answer) => {
		expect(parseLicenceSummary(answer)).toBeNull();
	});

	it('drops a notice it cannot read instead of the whole summary', () => {
		const summary = parseLicenceSummary({ ...OVER, notice: { kind: 'pay_now', members: 27 } }) as ILicenceSummary;

		expect(summary.state).toBe('over');
		expect(summary.notice).toBeNull();
	});

	it('keeps an address only when it is text', () => {
		const summary = parseLicenceSummary({ ...OVER, links: { connect: 7, addMembers: null } }) as ILicenceSummary;

		expect(summary.links).toEqual({ connect: '', addMembers: '', pricing: '' });
	});
});

describe('a licence that counts no members (members.covered: null)', () => {
	/**
	 * The Gauzy API's contract: with a licence, `covered` is `null` for an unlimited plan and for a document
	 * that names no number or expired. Its own settings offer no "Add members" then.
	 */
	const UNCOUNTED = { ...OVER, state: 'covered', notice: null, members: { ...OVER.members, covered: null } };

	it('offers no "Add members": there is nothing to add members to', () => {
		const summary = parseLicenceSummary(UNCOUNTED) as ILicenceSummary;

		expect(hasLicence(summary)).toBe(true);
		expect(summary.members.covered).toBeNull();
		expect(licenceActionOf(summary)).toBeNull();
	});

	it('says nothing about being over it, whatever the number of members', () => {
		const summary = parseLicenceSummary({
			...UNCOUNTED,
			members: { used: 5000, employees: 4990, agents: 10, covered: null }
		}) as ILicenceSummary;

		expect(summary.notice).toBeNull();
		expect(shouldShowNotice(summary.notice, {}, NOW)).toBe(false);
	});

	it('drops an "over the licence" notice from an answer that names no number: it contradicts itself', () => {
		// The Gauzy API never answers `over` without a number; this is what an answer that did comes down to
		const claimed = parseLicenceSummary({
			...OVER,
			members: { ...OVER.members, covered: null }
		}) as ILicenceSummary;

		expect(claimed.notice).toBeNull();
		expect(shouldShowNotice(claimed.notice, {}, NOW)).toBe(false);
		expect(licenceActionOf(claimed)).toBeNull();
	});

	it('keeps the notice of an installation without a licence, whose `covered` is null as well', () => {
		const summary = parseLicenceSummary(NO_LICENCE) as ILicenceSummary;

		expect(summary.members.covered).toBeNull();
		expect(summary.notice).toEqual(none);
		expect(licenceActionOf(summary)?.kind).toBe('see_licences');
	});
});

describe('what the Licence section says', () => {
	it('names the plan of a licensed installation, and none for the free plan of a connected one', () => {
		const licensed = parseLicenceSummary(OVER) as ILicenceSummary;
		const free = parseLicenceSummary({
			...NO_LICENCE,
			connected: true,
			state: 'no_licence',
			licence: { ids: [], planCode: '', tier: 'free', status: 'valid' }
		}) as ILicenceSummary;

		expect(hasLicence(licensed)).toBe(true);
		expect(licencePlanOf(licensed)).toBe('team');
		expect(hasLicence(free)).toBe(false);
		expect(licencePlanOf(free)).toBe('');
	});

	it('offers "Add members" with a licence, "See licences" without one, each at the address of the answer', () => {
		expect(licenceActionOf(parseLicenceSummary(OVER) as ILicenceSummary)).toEqual({
			kind: 'add_members',
			address: 'https://app.ever.co/o/acme/billing'
		});
		expect(licenceActionOf(parseLicenceSummary(NO_LICENCE) as ILicenceSummary)).toEqual({
			kind: 'see_licences',
			address: 'https://ever.team/pricing'
		});
	});

	it('offers nothing where the licence covers any number of members, or on the cloud', () => {
		const unlimited = parseLicenceSummary({
			...OVER,
			state: 'covered',
			notice: null,
			members: { ...OVER.members, covered: null }
		}) as ILicenceSummary;

		expect(licenceActionOf(unlimited)).toBeNull();
		expect(licenceActionOf(CLOUD_LICENCE_SUMMARY)).toBeNull();
	});

	it('names the action of each kind of notice', () => {
		expect(noticeActionKindOf(over)).toBe('add_members');
		expect(noticeActionKindOf(none)).toBe('see_licences');
	});

	it.each([
		['plain http', 'http://app.ever.co/billing'],
		['a script', 'javascript:alert(1)'],
		['credentials', 'https://user:pass@app.ever.co/billing'],
		['a port of its own', 'https://app.ever.co:8443/billing'],
		['no address', ''],
		['a path', '/billing']
	])('shows no address for %s', (_name, address) => {
		expect(shownAddressOf(address)).toBe('');
	});

	it('writes a price as the language does, without cents on a whole amount', () => {
		expect(formatUsdPrice(5, 'en')).toBe('$5');
		expect(formatUsdPrice(4.5, 'en')).toBe('$4.50');
		expect(formatUsdPrice(5, 'not a locale')).toBe('$5');
	});
});

describe('when the members notice shows', () => {
	it('shows a notice with a gap that was never dismissed', () => {
		expect(shouldShowNotice(over, {}, NOW)).toBe(true);
		expect(shouldShowNotice(none, {}, NOW)).toBe(true);
	});

	it('shows nothing without a notice, or without a gap', () => {
		expect(shouldShowNotice(null, {}, NOW)).toBe(false);
		expect(shouldShowNotice(undefined, {}, NOW)).toBe(false);
		expect(shouldShowNotice({ ...over, extra: 0 }, {}, NOW)).toBe(false);
	});

	it('stays away for 30 days after it is dismissed, even when the gap grows', () => {
		const dismissals = { over_licence: { at: NOW, extra: 2 } };

		expect(shouldShowNotice({ ...over, extra: 2 }, dismissals, NOW + 29 * DAY)).toBe(false);
		expect(shouldShowNotice({ ...over, extra: 9 }, dismissals, NOW + 29 * DAY)).toBe(false);
		expect(shouldShowNotice({ ...over, extra: 9 }, dismissals, NOW + NOTICE_DISMISSAL_MS - 1)).toBe(false);
	});

	it('comes back after 30 days only if the gap grew', () => {
		const dismissals = { over_licence: { at: NOW, extra: 2 } };
		const later = NOW + NOTICE_DISMISSAL_MS;

		expect(shouldShowNotice({ ...over, extra: 2 }, dismissals, later)).toBe(false);
		expect(shouldShowNotice({ ...over, extra: 1 }, dismissals, later + 300 * DAY)).toBe(false);
		expect(shouldShowNotice({ ...over, extra: 3 }, dismissals, later)).toBe(true);
	});

	it('keeps each kind of notice apart: dismissing one says nothing of the other', () => {
		const dismissals = { over_licence: { at: NOW, extra: 2 } };

		expect(shouldShowNotice(over, dismissals, NOW + DAY)).toBe(false);
		expect(shouldShowNotice(none, dismissals, NOW + DAY)).toBe(true);
	});
});

describe('dismissing', () => {
	it('records the moment and the gap, per kind, under the person own key', () => {
		const storage = memoryStorage();

		dismissNotice(storage, 'user-1', over, NOW);
		const dismissals = dismissNotice(storage, 'user-1', none, NOW + DAY);

		expect(dismissals).toEqual({
			over_licence: { at: NOW, extra: 2 },
			no_licence: { at: NOW + DAY, extra: 6 }
		});
		expect([...storage.items.keys()]).toEqual([dismissalsKeyOf('user-1')]);
		expect(readDismissals(storage, 'user-1')).toEqual(dismissals);
	});

	it('is one person own: another person on the same browser still sees the notice', () => {
		const storage = memoryStorage();

		dismissNotice(storage, 'user-1', over, NOW);

		expect(shouldShowNotice(over, readDismissals(storage, 'user-1'), NOW + DAY)).toBe(false);
		expect(readDismissals(storage, 'user-2')).toEqual({});
		expect(shouldShowNotice(over, readDismissals(storage, 'user-2'), NOW + DAY)).toBe(true);
	});

	it.each([
		['broken JSON', '{'],
		['a list', '[1,2]'],
		['a number', '7'],
		['records of another shape', '{"over_licence":{"at":"yesterday"},"no_licence":7}']
	])('reads %s as nothing dismissed', (_name, stored) => {
		const storage = memoryStorage({ [dismissalsKeyOf('user-1')]: stored });

		expect(readDismissals(storage, 'user-1')).toEqual({});
		expect(parseDismissals(stored)).toEqual({});
	});

	it('reads a stored record as it is handed over (by another tab), keeping only the kinds it knows', () => {
		const record = JSON.stringify({
			over_licence: { at: NOW, extra: 2, by: 'someone' },
			no_licence: { at: NOW + DAY, extra: 6 },
			pay_now: { at: NOW, extra: 1 }
		});

		expect(parseDismissals(record)).toEqual({
			over_licence: { at: NOW, extra: 2 },
			no_licence: { at: NOW + DAY, extra: 6 }
		});
		expect(parseDismissals(null)).toEqual({});
		expect(parseDismissals('')).toEqual({});
	});

	it('answers the dismissal where the browser stores nothing, so the notice hides for the visit', () => {
		const refusing = {
			getItem: () => {
				throw new Error('blocked');
			},
			setItem: () => {
				throw new Error('blocked');
			}
		};

		expect(dismissNotice(refusing, 'user-1', over, NOW)).toEqual({ over_licence: { at: NOW, extra: 2 } });
		expect(dismissNotice(null, 'user-1', over, NOW)).toEqual({ over_licence: { at: NOW, extra: 2 } });
		expect(readDismissals(refusing, 'user-1')).toEqual({});
	});
});

describe('remembering the cloud', () => {
	it('holds for one hour, and not a moment longer', () => {
		expect(isCloudMemoFresh(NOW, NOW)).toBe(true);
		expect(isCloudMemoFresh(NOW, NOW + CLOUD_MEMO_MS - 1)).toBe(true);
		expect(isCloudMemoFresh(NOW, NOW + CLOUD_MEMO_MS)).toBe(false);
	});

	it('does not hold for a moment in the future (a clock set back), or for nothing', () => {
		expect(isCloudMemoFresh(NOW + DAY, NOW)).toBe(false);
		expect(isCloudMemoFresh(null, NOW)).toBe(false);
		expect(isCloudMemoFresh(Number.NaN, NOW)).toBe(false);
	});

	it('is written to and read from the browser storage', () => {
		const storage = memoryStorage();

		expect(readCloudMemo(storage)).toBeNull();
		writeCloudMemo(storage, NOW);

		expect(readCloudMemo(storage)).toBe(NOW);
		expect([...storage.items.keys()]).toEqual([CLOUD_MEMO_STORAGE_KEY]);
	});

	it('reads anything else as not remembered', () => {
		expect(readCloudMemo(memoryStorage({ [CLOUD_MEMO_STORAGE_KEY]: '{' }))).toBeNull();
		expect(readCloudMemo(memoryStorage({ [CLOUD_MEMO_STORAGE_KEY]: '{"at":"now"}' }))).toBeNull();
		expect(readCloudMemo(null)).toBeNull();
	});
});
