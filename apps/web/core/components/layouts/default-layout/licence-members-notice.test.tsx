/**
 * @jest-environment jsdom
 */
// cspell:ignore Deine Füge Lizenz Mitglied Mitglieder Monat deckt hinzu hinzufügen
/**
 * The members notice as a person reads it: the real English sentences with the figures of the answer, one
 * action that stays inside the app, and a close button that keeps it away for 30 days per person and per
 * kind of notice. The translations and the dismissal rule are the real ones; only the answer is given.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import english from '@/locales/en.json';
import german from '@/locales/de.json';
import {
	ILicenceSummary,
	NOTICE_DISMISSAL_MS,
	dismissalsKeyOf,
	parseLicenceSummary
} from '@/core/lib/licence/licence-suggestions';

let mockReading: { userId: string; summary: ILicenceSummary } | null = null;

jest.mock('@/core/hooks/licence/use-licence-summary', () => ({
	useLicenceSummary: () => mockReading
}));
jest.mock('@/core/components/common/toast-orb', () => ({
	ToastOrb: () => null,
	orbToneColor: () => 'currentColor'
}));
jest.mock('next/link', () => ({
	__esModule: true,
	default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
		<a href={href} {...rest}>
			{children}
		</a>
	)
}));

import { LICENCE_SECTION_HREF, LicenceMembersNotice } from './licence-members-notice';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 5, 12);

const OVER_TEXT = 'You have 27 members. Your licence covers 25. Add 2 members: $5 per member per month.';
const NO_LICENCE_TEXT =
	'You have 31 members. Free under AGPL. Running it for your business? A licence covers 25 members, and $5 per additional member per month.';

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

function overLicence(members = 27, covered = 25, price = 5): ILicenceSummary {
	return parseLicenceSummary({
		...BASE,
		connected: true,
		licence: { ids: [], planCode: 'team', tier: 'team', status: 'valid' },
		members: { used: members, employees: members, agents: 0, covered },
		state: 'over',
		notice: { kind: 'over_licence', members, covered, extra: members - covered },
		pricing: { includedMembers: 25, additionalMemberMonthlyUsd: price }
	}) as ILicenceSummary;
}

function noLicence(members = 31): ILicenceSummary {
	return parseLicenceSummary({
		...BASE,
		connected: false,
		licence: null,
		members: { used: members, employees: members, agents: 0, covered: null },
		state: 'not_connected',
		notice: members > 25 ? { kind: 'no_licence', members, covered: 25, extra: members - 25 } : null
	}) as ILicenceSummary;
}

function show(summary: ILicenceSummary | null, userId = 'user-1', locale = 'en', messages: unknown = english) {
	mockReading = summary ? { userId, summary } : null;
	return render(
		<NextIntlClientProvider locale={locale} messages={messages as Record<string, never>}>
			<LicenceMembersNotice />
		</NextIntlClientProvider>
	);
}

let now: jest.SpyInstance;

beforeEach(() => {
	window.localStorage.clear();
	now = jest.spyOn(Date, 'now').mockReturnValue(NOW);
});

afterEach(() => {
	now.mockRestore();
});

describe('LicenceMembersNotice', () => {
	it('says an installation over its licence, in the exact words, with "Add members"', () => {
		show(overLicence());

		expect(screen.getByText(OVER_TEXT)).toBeTruthy();
		expect(screen.getByRole('link', { name: 'Add members' }).getAttribute('href')).toBe(LICENCE_SECTION_HREF);
		expect(screen.queryByText('See licences')).toBeNull();
	});

	it('says an installation without a licence and more than 25 members, in the exact words, with "See licences"', () => {
		show(noLicence());

		expect(screen.getByText(NO_LICENCE_TEXT)).toBeTruthy();
		expect(screen.getByRole('link', { name: 'See licences' }).getAttribute('href')).toBe(LICENCE_SECTION_HREF);
		expect(screen.queryByText('Add members')).toBeNull();
	});

	it('takes every figure from the answer: members, what is covered, the gap and the price', () => {
		show(overLicence(41, 40, 7.5));

		expect(
			screen.getByText('You have 41 members. Your licence covers 40. Add 1 member: $7.50 per member per month.')
		).toBeTruthy();
	});

	it('is one strip: one sentence, one action that stays in the app, one close button, nothing disabled', () => {
		const { container } = show(overLicence());

		expect(screen.getAllByRole('link')).toHaveLength(1);
		expect(screen.getAllByRole('button')).toHaveLength(1);
		expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
		expect(LICENCE_SECTION_HREF).toBe('/settings/workspace#licence');
		// No dialog, no countdown, nothing switched off, and no address outside this app
		expect(container.querySelector('[role="dialog"], [role="alertdialog"], dialog')).toBeNull();
		expect(container.querySelector('[disabled], [aria-disabled="true"]')).toBeNull();
		expect(container.querySelector('[href^="http"], [src], form, input')).toBeNull();
	});

	it('shows nothing when there is nothing to say', () => {
		// Not an administrator, Ever cloud, a refusal or a network error: the reading is null
		expect(show(null).container.innerHTML).toBe('');
		// A self-hosted installation at or under what a licence includes
		expect(show(noLicence(25)).container.innerHTML).toBe('');
	});

	it.each([
		['no address', ''],
		['an address that is not https', 'http://ever.team/pricing'],
		['something that is not an address', 'see the website']
	])('keeps its sentence and offers no action when the answer names %s', (_name, pricing) => {
		const summary = parseLicenceSummary({
			...BASE,
			connected: false,
			licence: null,
			members: { used: 31, employees: 31, agents: 0, covered: null },
			state: 'not_connected',
			notice: { kind: 'no_licence', members: 31, covered: 25, extra: 6 },
			links: { ...BASE.links, pricing }
		});

		show(summary);

		expect(screen.getByText(NO_LICENCE_TEXT)).toBeTruthy();
		expect(screen.queryByRole('link')).toBeNull();
		expect(screen.queryByText('See licences')).toBeNull();
		expect(screen.getAllByRole('button')).toHaveLength(1);
		expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
	});

	it('offers no "Add members" either when that address is missing', () => {
		const summary = parseLicenceSummary({
			...BASE,
			connected: true,
			licence: { ids: [], planCode: 'team', tier: 'team', status: 'valid' },
			members: { used: 27, employees: 27, agents: 0, covered: 25 },
			state: 'over',
			notice: { kind: 'over_licence', members: 27, covered: 25, extra: 2 },
			links: { ...BASE.links, addMembers: '' }
		});

		show(summary);

		expect(screen.getByText(OVER_TEXT)).toBeTruthy();
		expect(screen.queryByRole('link')).toBeNull();
	});

	it('says nothing about a licence that counts no members, even if the answer claimed "over"', () => {
		// `members.covered: null`: an unlimited plan, or a document that names no number. Nobody is over that.
		const claimed = parseLicenceSummary({
			...BASE,
			connected: true,
			licence: { ids: [], planCode: 'enterprise', tier: 'enterprise', status: 'valid' },
			members: { used: 27, employees: 27, agents: 0, covered: null },
			state: 'over',
			notice: { kind: 'over_licence', members: 27, covered: 25, extra: 2 }
		});

		expect(show(claimed).container.innerHTML).toBe('');
	});

	it('reads in the language of the page', () => {
		show(overLicence(), 'user-1', 'de', german);

		expect(
			screen.getByText(
				/^Du hast 27 Mitglieder\. Deine Lizenz deckt 25 ab\. Füge 2 Mitglieder hinzu: 5\s?\$ pro Mitglied und Monat\.$/
			)
		).toBeTruthy();
		expect(screen.getByRole('link', { name: 'Mitglieder hinzufügen' })).toBeTruthy();
	});
});

describe('dismissing the notice', () => {
	it('hides it at once and records the moment and the gap for this person and this kind', () => {
		const { container } = show(overLicence());

		fireEvent.click(screen.getByRole('button', { name: 'Close' }));

		expect(container.innerHTML).toBe('');
		expect(JSON.parse(window.localStorage.getItem(dismissalsKeyOf('user-1')) ?? 'null')).toEqual({
			over_licence: { at: NOW, extra: 2 }
		});
	});

	it('stays away on the next pages, and for 30 days even when the gap grows', () => {
		show(overLicence()).unmount();
		show(overLicence());
		fireEvent.click(screen.getByRole('button', { name: 'Close' }));

		now.mockReturnValue(NOW + DAY);
		expect(show(overLicence()).container.innerHTML).toBe('');
		now.mockReturnValue(NOW + 29 * DAY);
		expect(show(overLicence(40, 25)).container.innerHTML).toBe('');
	});

	it('comes back after 30 days only if the gap grew', () => {
		show(overLicence());
		fireEvent.click(screen.getByRole('button', { name: 'Close' }));

		now.mockReturnValue(NOW + NOTICE_DISMISSAL_MS);
		expect(show(overLicence()).container.innerHTML).toBe('');
		expect(show(overLicence(26, 25)).container.innerHTML).toBe('');

		show(overLicence(30, 25));
		expect(
			screen.getByText('You have 30 members. Your licence covers 25. Add 5 members: $5 per member per month.')
		).toBeTruthy();
	});

	it('is per kind of notice: the other kind still shows', () => {
		show(overLicence());
		fireEvent.click(screen.getByRole('button', { name: 'Close' }));

		show(noLicence());

		expect(screen.getByText(NO_LICENCE_TEXT)).toBeTruthy();
	});

	it('is per person: another administrator on the same browser still sees it', () => {
		show(overLicence(), 'user-1');
		fireEvent.click(screen.getByRole('button', { name: 'Close' }));

		show(overLicence(), 'user-2');

		expect(screen.getByText(OVER_TEXT)).toBeTruthy();
		expect(window.localStorage.getItem(dismissalsKeyOf('user-2'))).toBeNull();
	});

	it('hides for the visit where the browser refuses to store', () => {
		const setItem = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
			throw new Error('blocked');
		});
		try {
			const { container } = show(overLicence());

			fireEvent.click(screen.getByRole('button', { name: 'Close' }));

			expect(container.innerHTML).toBe('');
		} finally {
			setItem.mockRestore();
		}
	});
});
