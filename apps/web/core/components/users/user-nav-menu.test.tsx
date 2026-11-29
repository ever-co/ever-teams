/** @jest-environment jsdom */

import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { UserNavAvatar } from './user-nav-menu';

// The panel renders its content at once: each render below is the menu as it opens
jest.mock('@headlessui/react', () => ({
	Popover: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
	PopoverButton: ({ children }: React.PropsWithChildren) => <button type="button">{children}</button>,
	PopoverPanel: ({ children, className }: React.PropsWithChildren<{ className?: string }>) => (
		<div data-testid="account-panel" className={className}>
			{children}
		</div>
	)
}));
jest.mock('jotai', () => ({
	atom: () => Symbol('atom'),
	useAtomValue: (atom: string) => atom === 'is-team-member'
}));
jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
jest.mock('next/navigation', () => ({ usePathname: () => '/en/kanban' }));
jest.mock('next/link', () => ({
	__esModule: true,
	default: ({ children, href }: React.PropsWithChildren<{ href: string }>) => <a href={href}>{children}</a>
}));
jest.mock('@/core/hooks', () => ({
	useAuthenticateUser: () => ({ user: { id: 'user-1', name: 'Selma Example' }, logOut: jest.fn() })
}));
jest.mock('@/core/hooks/queries/user-user.query', () => ({
	useUserQuery: () => ({ data: { id: 'user-1', firstName: 'Selma', email: 'selma@example.com' } })
}));
jest.mock('@/core/stores', () => ({
	activeTeamState: 'active-team',
	isTeamManagerState: 'is-team-manager',
	isTeamMemberState: 'is-team-member',
	publicState: 'public',
	timerStatusState: 'timer-status'
}));
jest.mock('@/core/components/icons', () => {
	const Icon = () => null;
	return {
		Briefcase: Icon,
		ChevronRight: Icon,
		ChevronsUpDown: Icon,
		Globe: Icon,
		InformationCircle: Icon,
		LogOut: Icon,
		Moon: Icon,
		Preferences: Icon,
		UserCircle: Icon,
		Users: Icon
	};
});
jest.mock('../timer/timer-status', () => ({ TimerStatus: () => null, getTimerStatusValue: () => 'online' }));
jest.mock('@/core/components/collaborate', () => ({
	__esModule: true,
	default: () => <div data-testid="collaborate" />
}));
jest.mock('../teams/teams-dropdown', () => ({ TeamsDropDown: () => <div data-testid="teams-dropdown" /> }));
jest.mock('@/core/components/common/keyboard-shortcuts', () => ({
	KeyboardShortcuts: () => <div data-testid="keyboard-shortcuts" />
}));
jest.mock('@/core/components/common/sidebar', () => ({
	useSidebar: () => ({ state: 'expanded', isMobile: false })
}));
jest.mock('@/core/components/common/language-dropdown-flags', () => ({ LanguageDropDownWithFlags: () => null }));
jest.mock('@/core/lib/helpers/social-logins', () => ({ signOutFunction: jest.fn() }));
jest.mock('@/core/components/common/avatar', () => ({
	Avatar: ({ children }: React.PropsWithChildren) => <span>{children}</span>,
	AvatarImage: () => null,
	AvatarFallback: ({ children }: React.PropsWithChildren) => <span>{children}</span>
}));
jest.mock('@/core/components/common/entity-tile', () => ({ EntityTile: () => null }));
jest.mock('@/core/components/common/theme-switch', () => ({ ThemeSwitch: () => <div data-testid="theme-switch" /> }));

function drawTheTopBarControls(display: string) {
	const group = document.createElement('div');
	group.setAttribute('data-top-bar-controls', '');
	group.style.display = display;
	document.body.appendChild(group);
	return group;
}

afterEach(() => {
	document.body.innerHTML = '';
});

/**
 * Selma's window is 1150 px with the sidebar open, or Ever SI is open beside a wider one (#5691): the top bar is too
 * narrow for Collaborate, the team switcher and the shortcuts and hides them, so her account menu must carry them.
 */
describe('UserNavAvatar menu, beside a top bar that may hide its controls', () => {
	it('carries Collaborate, the team switcher and the shortcuts while the bar hides them', () => {
		drawTheTopBarControls('none');

		render(<UserNavAvatar variant="sidebar" />);

		expect(screen.getByTestId('collaborate')).toBeTruthy();
		expect(screen.getByTestId('teams-dropdown')).toBeTruthy();
		expect(screen.getByTestId('keyboard-shortcuts')).toBeTruthy();
	});

	it('leaves them to the bar while the bar shows them', () => {
		drawTheTopBarControls('flex');

		render(<UserNavAvatar variant="sidebar" />);

		expect(screen.queryByTestId('collaborate')).toBeNull();
		expect(screen.queryByTestId('teams-dropdown')).toBeNull();
		expect(screen.queryByTestId('keyboard-shortcuts')).toBeNull();
	});

	it('takes them on when the window narrows while the menu is open', () => {
		const group = drawTheTopBarControls('flex');
		render(<UserNavAvatar variant="sidebar" />);

		group.style.display = 'none';
		act(() => {
			window.dispatchEvent(new Event('resize'));
		});

		expect(screen.getByTestId('collaborate')).toBeTruthy();
		expect(screen.getByTestId('keyboard-shortcuts')).toBeTruthy();
	});

	it('opens on the layer every dialog shares, so Collaborate opened from it shows above it', () => {
		drawTheTopBarControls('none');

		render(<UserNavAvatar variant="sidebar" />);

		const panel = screen.getByTestId('account-panel');

		expect(panel.className).toContain('z-[1000]');
		expect(panel.className).not.toContain('z-[1060]');
	});

	it('keeps the theme row either way', () => {
		drawTheTopBarControls('flex');

		render(<UserNavAvatar variant="sidebar" />);

		expect(screen.getByTestId('theme-switch')).toBeTruthy();
	});
});
