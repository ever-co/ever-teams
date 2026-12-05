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
