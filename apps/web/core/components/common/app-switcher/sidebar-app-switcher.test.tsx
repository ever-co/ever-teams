/** @jest-environment jsdom */

import { render } from '@testing-library/react';

/** Where the person put the App Launcher, and whether the sidebar is a phone's sheet: changed per case. */
const mockShell = { placement: 'rail' as 'sidebar' | 'header' | 'rail' | null, isMobile: false };

jest.mock('@/core/hooks/common/use-app-switcher-placement', () => ({
	useAppSwitcherPlacement: () => mockShell.placement
}));
jest.mock('@/core/components/common/sidebar', () => ({
	useSidebar: () => ({ isMobile: mockShell.isMobile, state: 'expanded' })
}));
jest.mock('./app-switcher-menu', () => ({
	AppSwitcherMenu: () => <button type="button">launcher</button>
}));

import { SidebarAppSwitcher } from './sidebar-app-switcher';

function markIn(container: HTMLElement) {
	return container.querySelector('svg');
}

beforeEach(() => {
	mockShell.placement = 'rail';
	mockShell.isMobile = false;
});

describe('The Ever mark at the head of the sidebar', () => {
	it('is not drawn while the rail is: the rail starts with the mark, one Ever figure and not two', () => {
		const { container } = render(<SidebarAppSwitcher />);

		expect(container.innerHTML).toBe('');
	});

	it('opens the launcher on phones, where the rail is not drawn', () => {
		mockShell.isMobile = true;

		const { getByRole } = render(<SidebarAppSwitcher />);

		expect(getByRole('button', { name: 'launcher' })).toBeTruthy();
	});

	it('turns, plain, while the launcher sits in the top bar', () => {
		mockShell.placement = 'header';

		const { container } = render(<SidebarAppSwitcher />);

		expect(markIn(container)?.getAttribute('class')).toContain('motion-safe:animate-[spin_9s_linear_infinite]');
	});

	it('opens the launcher while it sits in the sidebar', () => {
		mockShell.placement = 'sidebar';

		const { getByRole } = render(<SidebarAppSwitcher />);

		expect(getByRole('button', { name: 'launcher' })).toBeTruthy();
	});

	it('is not drawn where the deployment links no other app', () => {
		mockShell.placement = null;

		const { container } = render(<SidebarAppSwitcher />);

		expect(container.innerHTML).toBe('');
	});
});
