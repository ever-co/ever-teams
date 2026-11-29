/** @jest-environment jsdom */

import React from 'react';
import { render, screen } from '@testing-library/react';
import { Navbar } from './navbar';
import { TOP_BAR_CONTROLS_SELECTOR } from '@/core/lib/utils/top-bar-controls';

jest.mock('jotai', () => ({
	atom: () => Symbol('atom'),
	useAtomValue: () => true
}));
jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
jest.mock('next/navigation', () => ({ usePathname: () => '/en/profile/member-2' }));
jest.mock('@/core/hooks', () => ({
	useModal: () => ({ isOpen: false, openModal: jest.fn(), closeModal: jest.fn() })
}));
jest.mock('@/core/hooks/queries/user-user.query', () => ({
	useUserQuery: () => ({ data: { id: 'viewer' }, isLoading: false })
}));
jest.mock('@/core/stores', () => ({ isTeamMemberState: 'is-team-member', organizationTeamsState: 'teams' }));
jest.mock('@/core/components', () => ({
	Button: ({ children }: React.PropsWithChildren) => <button type="button">{children}</button>
}));
jest.mock('@/core/components/optimized-components/dashboard', () => ({
	LazyMinTimerFrame: () => <div data-testid="top-bar-timer" />,
	LazyCollaborate: () => null,
	LazyUserNavAvatar: () => null
}));
jest.mock('@/core/components/optimized-components/teams', () => ({
	LazyRequestToJoinModal: () => null,
	LazyTeamsDropDown: () => <div data-testid="teams-dropdown" />
}));
jest.mock('@/core/components/notifications/inbox/notification-bell', () => ({ NotificationBell: () => null }));
jest.mock('@/core/components/whats-new/whats-new-button', () => ({ WhatsNewButton: () => null }));
jest.mock('./header/command-palette-trigger', () => ({ CommandPaletteTrigger: () => null }));
jest.mock('../../common/keyboard-shortcuts', () => ({
	KeyboardShortcuts: () => <div data-testid="keyboard-shortcuts" />
}));
jest.mock('@/core/components/common/skeleton/min-timer-skeleton', () => ({ MinTimerSkeleton: () => null }));
jest.mock('@/core/components/common/skeleton/modal-skeleton', () => ({ ModalSkeleton: () => null }));
jest.mock('@/core/components/common/skeleton/user-nav-avatar-skeleton', () => ({ UserNavAvatarSkeleton: () => null }));
jest.mock('@/core/components/common/skeleton/teams-dropdown-skeleton', () => ({ TeamsDropDownSkeleton: () => null }));
jest.mock('@/core/components/common/skeleton/collaborate-skeleton', () => ({ CollaborateSkeleton: () => null }));
jest.mock('@/core/components/timer/tracking-off-notice', () => ({
	TrackingOffPill: () => <div data-testid="tracking-off" />
}));

describe('Navbar timer on a profile page', () => {
	it('draws the compact timer when the page asks for it', () => {
		render(<Navbar showTimer />);

		expect(screen.getByTestId('top-bar-timer')).toBeTruthy();
	});

	it('draws no timer when the page does not ask for it', () => {
		render(<Navbar showTimer={false} />);

		expect(screen.queryByTestId('top-bar-timer')).toBeNull();
	});
});

describe('Navbar, for a member whose tracking is off', () => {
	it('draws the reason in the timer slot', () => {
		render(<Navbar showTimer={false} showTrackingOff />);

		expect(screen.getByTestId('tracking-off')).toBeTruthy();
		expect(screen.queryByTestId('top-bar-timer')).toBeNull();
	});

	it('draws the timer, not the reason, whenever there is a timer to show', () => {
		render(<Navbar showTimer showTrackingOff />);

		expect(screen.getByTestId('top-bar-timer')).toBeTruthy();
		expect(screen.queryByTestId('tracking-off')).toBeNull();
	});

	it('draws no reason by default', () => {
		render(<Navbar showTimer={false} />);

		expect(screen.queryByTestId('tracking-off')).toBeNull();
	});
});

/**
 * Selma works in a 768 px window with the sidebar open (#5691): the bar is 520 px wide, and the controls shown from
 * a 768 px window ran over the breadcrumb and out of the window.
 */
describe('Navbar, in a bar the open sidebar narrows', () => {
	it("shows its secondary controls by the bar's own width, not the window's", () => {
		render(<Navbar showTimer />);

		const group = screen.getByTestId('keyboard-shortcuts').parentElement;

		expect(group?.className).toContain('@4xl/bar:flex');
		expect(group?.className).not.toContain('md:flex');
	});

	it('keeps shortcuts and the theme switch from md up on a public team page, which has no account menu', () => {
		render(<Navbar showTimer publicTeam />);

		const group = screen.getByTestId('keyboard-shortcuts').parentElement;

		expect(group?.className).toContain('md:flex');
		expect(group?.className).not.toContain('@4xl/bar:flex');
	});

	it("shows a public team page's switcher from a 42rem bar, where it fits beside the join button and the timer", () => {
		render(<Navbar showTimer publicTeam />);

		const group = screen.getByTestId('teams-dropdown').parentElement;

		expect(group?.className).toContain('@2xl/bar:flex');
		expect(group?.className).not.toContain('md:flex');
		expect(group?.contains(screen.getByTestId('keyboard-shortcuts'))).toBe(false);
	});

	it('marks the group, so the account menu can tell when the bar hides it', () => {
		render(<Navbar showTimer />);

		const group = screen.getByTestId('keyboard-shortcuts').parentElement;

		expect(document.querySelector(TOP_BAR_CONTROLS_SELECTOR)).toBe(group);
	});
});
