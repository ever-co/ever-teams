/**
 * @jest-environment jsdom
 */
/**
 * How the members notice remembers that a person closed it: in the browser's storage per person and per kind,
 * in memory for the visit where the browser stores nothing, and across the tabs of the same person. The
 * rules are the real ones; only the answer is given.
 */
import { act, renderHook } from '@testing-library/react';
import { ILicenceSummary, dismissalsKeyOf, parseLicenceSummary } from '@/core/lib/licence/licence-suggestions';

let mockReading: { userId: string; summary: ILicenceSummary } | null = null;

jest.mock('./use-licence-summary', () => ({
	useLicenceSummary: () => mockReading
}));

import { useLicenceMembersNotice } from './use-licence-members-notice';

const BASE = {
	selfHosted: true,
	connectAvailable: true,
	pricing: { includedMembers: 25, additionalMemberMonthlyUsd: 5 },
	links: {
		connect: 'https://app.ever.co/connect/new?product=gauzy',
		addMembers: 'https://app.ever.co/o/acme/billing',
		pricing: 'https://ever.team/pricing'
	}
};

function overLicence(members = 27, covered = 25): ILicenceSummary {
	return parseLicenceSummary({
		...BASE,
		connected: true,
		licence: { ids: [], planCode: 'team', tier: 'team', status: 'valid' },
		members: { used: members, employees: members, agents: 0, covered },
		state: 'over',
		notice: { kind: 'over_licence', members, covered, extra: members - covered }
	}) as ILicenceSummary;
}

function noLicence(members = 31): ILicenceSummary {
	return parseLicenceSummary({
		...BASE,
		connected: false,
		licence: null,
		members: { used: members, employees: members, agents: 0, covered: null },
		state: 'not_connected',
		notice: { kind: 'no_licence', members, covered: 25, extra: members - 25 }
	}) as ILicenceSummary;
}

/** The hook for one person, with a way to hand it the next answer. */
function read(summary: ILicenceSummary, userId = 'user-1') {
	mockReading = { userId, summary };
	const rendered = renderHook(() => useLicenceMembersNotice());
	const answer = (next: ILicenceSummary, nextUserId = userId) => {
		mockReading = { userId: nextUserId, summary: next };
		rendered.rerender();
	};
	return { ...rendered, answer };
}

/** What another tab of the same browser does when it stores something: the browser tells this one. */
function otherTabStores(key: string | null, value: string | null) {
	if (key !== null && value !== null) window.localStorage.setItem(key, value);
	act(() => {
		window.dispatchEvent(new StorageEvent('storage', { key, newValue: value }));
	});
}

beforeEach(() => {
	window.localStorage.clear();
	mockReading = null;
});

describe('where the browser stores nothing', () => {
	let setItem: jest.SpyInstance;

	beforeEach(() => {
		setItem = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
			throw new Error('refused');
		});
	});

	afterEach(() => {
		setItem.mockRestore();
	});

	it('keeps each kind closed for the visit: closing the second kind does not bring the first back', () => {
		const { result, answer } = read(noLicence());
		expect(result.current?.notice.kind).toBe('no_licence');
		act(() => result.current?.dismiss());
		expect(result.current).toBeNull();

		// The workspace gets a licence that covers fewer members than it has: the other kind of notice
		answer(overLicence());
		expect(result.current?.notice.kind).toBe('over_licence');
		act(() => result.current?.dismiss());
		expect(result.current).toBeNull();

		// And loses it again, with the same gap as when the first notice was closed
		answer(noLicence());
		expect(result.current).toBeNull();
		answer(overLicence());
		expect(result.current).toBeNull();
		expect(window.localStorage.getItem(dismissalsKeyOf('user-1'))).toBeNull();
	});

	it('keeps each person apart: what one closed stays closed after another closes theirs', () => {
		const { result, answer } = read(overLicence(), 'user-1');
		act(() => result.current?.dismiss());
		expect(result.current).toBeNull();

		answer(overLicence(), 'user-2');
		expect(result.current?.notice.kind).toBe('over_licence');
		act(() => result.current?.dismiss());
		expect(result.current).toBeNull();

		answer(overLicence(), 'user-1');
		expect(result.current).toBeNull();
		answer(noLicence(), 'user-1');
		expect(result.current?.notice.kind).toBe('no_licence');
	});
});

describe('across the tabs of the same person', () => {
	const KEY = dismissalsKeyOf('user-1');
	const closedNow = () => JSON.stringify({ over_licence: { at: Date.now(), extra: 2 } });

	it('goes away in this tab when it is closed in another', () => {
		const { result } = read(overLicence());
		expect(result.current?.notice.kind).toBe('over_licence');

		otherTabStores(KEY, closedNow());

		expect(result.current).toBeNull();
	});

	it('follows that key only: another person closing theirs, or any other entry, is no reason to look', () => {
		const { result } = read(overLicence());

		// This person's record changes without a word; what the browser announces is about other entries
		window.localStorage.setItem(KEY, closedNow());
		otherTabStores(dismissalsKeyOf('user-2'), closedNow());
		otherTabStores('ever-teams:something-else', 'x');
		expect(result.current?.notice.kind).toBe('over_licence');

		otherTabStores(KEY, closedNow());
		expect(result.current).toBeNull();
	});

	it('is per kind there too: the other kind closed in another tab leaves this one', () => {
		const { result } = read(overLicence());

		otherTabStores(KEY, JSON.stringify({ no_licence: { at: Date.now(), extra: 6 } }));

		expect(result.current?.notice.kind).toBe('over_licence');
	});

	it('takes only the kind closed here into the visit: an old record of the other kind does not outweigh a newer one', () => {
		const fortyDaysAgo = Date.now() - 40 * 24 * 60 * 60 * 1000;
		window.localStorage.setItem(KEY, JSON.stringify({ over_licence: { at: fortyDaysAgo, extra: 1 } }));
		const { result, answer } = read(noLicence());
		act(() => result.current?.dismiss());
		expect(result.current).toBeNull();

		// The answer changes: over the licence now, and the old dismissal has run out (40 days, a larger gap)
		answer(overLicence());
		expect(result.current?.notice.kind).toBe('over_licence');

		// Another tab closes it: its record is newer than anything this visit holds of that kind
		otherTabStores(
			KEY,
			JSON.stringify({ over_licence: { at: Date.now(), extra: 2 }, no_licence: { at: Date.now(), extra: 6 } })
		);
		expect(result.current).toBeNull();
	});

	it('comes back when another tab clears the site data, unless it was closed during this visit', () => {
		window.localStorage.setItem(KEY, closedNow());
		const { result, answer } = read(overLicence());
		expect(result.current).toBeNull();

		// A cleared storage is announced without a key
		window.localStorage.clear();
		otherTabStores(null, null);
		expect(result.current?.notice.kind).toBe('over_licence');

		act(() => result.current?.dismiss());
		window.localStorage.clear();
		otherTabStores(null, null);
		expect(result.current).toBeNull();
		answer(overLicence());
		expect(result.current).toBeNull();
	});

	it('keeps what this tab closed where the browser stores nothing, whatever the other tabs say', () => {
		const setItem = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
			throw new Error('refused');
		});
		try {
			const { result } = read(overLicence());
			act(() => result.current?.dismiss());
			expect(result.current).toBeNull();

			act(() => {
				window.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue: null }));
			});

			expect(result.current).toBeNull();
		} finally {
			setItem.mockRestore();
		}
	});

	it('ignores a record it cannot read', () => {
		const { result } = read(overLicence());

		otherTabStores(KEY, '{not json');

		expect(result.current?.notice.kind).toBe('over_licence');
	});

	it('listens while it is shown and stops when the page leaves', () => {
		const added = jest.spyOn(window, 'addEventListener');
		const removed = jest.spyOn(window, 'removeEventListener');
		try {
			const { unmount } = read(overLicence());
			const listeners = added.mock.calls.filter(([type]) => type === 'storage').map(([, listener]) => listener);
			expect(listeners).toHaveLength(1);

			unmount();

			expect(removed.mock.calls.some(([type, listener]) => type === 'storage' && listener === listeners[0])).toBe(
				true
			);
		} finally {
			added.mockRestore();
			removed.mockRestore();
		}
	});

	it('listens to nothing when there is nobody to show it to', () => {
		const added = jest.spyOn(window, 'addEventListener');
		try {
			mockReading = null;
			const { result } = renderHook(() => useLicenceMembersNotice());

			expect(result.current).toBeNull();
			expect(added.mock.calls.filter(([type]) => type === 'storage')).toHaveLength(0);
		} finally {
			added.mockRestore();
		}
	});
});
