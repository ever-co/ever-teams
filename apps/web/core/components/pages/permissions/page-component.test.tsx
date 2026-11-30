/** @jest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
import { TRolePermission } from '@/core/types/schemas/role/role-permission-schema';

const mockUpdateRolePermission = jest.fn();
let mockRolePermissions: Record<string, TRolePermission> = {};

jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
jest.mock('jotai', () => ({ useAtomValue: () => [] }));
jest.mock('@/core/stores', () => ({ activeTeamManagersState: {} }));
jest.mock('@/core/hooks/queries/user-user.query', () => ({
	useUserQuery: () => ({ data: { id: 'user-1', role: { name: 'ADMIN' } } })
}));
jest.mock('@/core/hooks/organizations', () => ({ useIsMemberManager: () => ({ isTeamManager: true }) }));
jest.mock('@/core/lib/utils/roles', () => ({ isTenantAdminRole: () => true }));
jest.mock('@/core/hooks/roles/use-roles-query', () => ({
	useRolesQuery: () => ({ roles: [{ id: 'role-1', name: 'EMPLOYEE' }], isLoading: false })
}));
jest.mock('@/core/hooks/roles/use-role-permissions-query', () => ({
	useRolePermissionsQuery: () => ({ rolePermissionsFormated: mockRolePermissions, isLoading: false })
}));
jest.mock('@/core/hooks/roles/use-update-role-permission', () => ({
	useUpdateRolePermission: () => ({ updateRolePermission: mockUpdateRolePermission })
}));
jest.mock('@/core/components/layouts/app/authenticator', () => ({
	withAuthentication: (Component: unknown) => Component
}));
jest.mock('@/core/components/layouts/default-layout', () => ({
	PageLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>
}));
jest.mock('@/core/components/pages/404', () => ({ __esModule: true, default: () => null }));
jest.mock('@/core/components/duplicated-components/breadcrumb', () => ({ Breadcrumb: () => null }));
jest.mock('@/core/components/icons', () => ({ ShieldUser: () => null }));
jest.mock('@/core/lib/utils', () => ({ clsxm: (...names: unknown[]) => names.filter(Boolean).join(' ') }));
jest.mock('@/core/components', () => ({
	Text: ({ children, className }: { children: React.ReactNode; className?: string }) => (
		<span className={className}>{children}</span>
	),
	CommonToggle: ({ enabled, onChange }: { enabled?: boolean; onChange?: () => void }) => (
		<button type="button" role="switch" aria-checked={enabled} onClick={onChange} />
	)
}));
jest.mock('./permissions-page-skeleton', () => ({
	PERMISSIONS_GRID: '',
	ROLE_LIST: '',
	PermissionsPageSkeleton: () => null,
	PermissionsToolbar: () => null,
	RoleListSkeleton: () => null,
	SelectRolePrompt: () => null
}));

import Permissions from './page-component';

function held(permission: string, enabled: boolean): TRolePermission {
	return { id: `id-${permission}`, permission, enabled, roleId: 'role-1' } as TRolePermission;
}

function openEmployeeRole() {
	render(<Permissions />);
	fireEvent.click(screen.getByText('EMPLOYEE'));
}

function rowOf(labelKey: string): HTMLElement {
	let node = screen.getByText(labelKey).parentElement;
	while (node && !within(node).queryByRole('switch')) {
		node = node.parentElement;
	}
	if (!node) {
		throw new Error(`no row for ${labelKey}`);
	}
	return node;
}

function switchOfRow(labelKey: string): HTMLElement {
	return within(rowOf(labelKey)).getByRole('switch');
}

function writesOf(permission: string): boolean[] {
	return mockUpdateRolePermission.mock.calls
		.map(([written]: [TRolePermission]) => written)
		.filter((written) => written.permission === permission)
		.map((written) => written.enabled);
}

/**
 * Diane turned "Epics create/close" off and three other switches went off with it (#5729): the four were saved as
 * the same two permissions. The page now shows them as the one switch they are.
 */
describe('the task switch of the role page', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	it('is one switch that names the four abilities it saves', () => {
		mockRolePermissions = { ORG_TASK_ADD: held('ORG_TASK_ADD', true), ORG_TASK_EDIT: held('ORG_TASK_EDIT', true) };
		openEmployeeRole();

		const row = rowOf('pages.settingsTeam.TASKS_CREATE_EDIT');
		expect(within(row).getByText('pages.settingsTeam.TASKS_CREATE_EDIT_DESCRIPTION')).toBeTruthy();
		expect(within(row).getAllByRole('switch')).toHaveLength(1);
		for (const sharedRow of [
			'pages.settingsTeam.ESTIMATE_ISSUE',
			'pages.settingsTeam.EPICS_CREATE_CLOSE',
			'pages.settingsTeam.ISSUE_CREATE_CLOSE',
			'pages.settingsTeam.ISSUE_ASSIGN_UNASSIGN'
		]) {
			expect(screen.queryByText(sharedRow)).toBeNull();
		}
	});

	it('keeps every other switch of the page', () => {
		mockRolePermissions = {};
		openEmployeeRole();

		expect(screen.getAllByRole('switch')).toHaveLength(7);
	});
});

/**
 * Diane, on Roles & permissions, finds EMPLOYEE able to create tasks but not to edit them (#5729). The row reads as
 * off; a click must turn it on, which means turning edit on and leaving create on.
 */
describe('a switch of the role page that saves two permissions', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	it('turns the missing one on and leaves the other on, when only one was on', () => {
		mockRolePermissions = { ORG_TASK_ADD: held('ORG_TASK_ADD', true), ORG_TASK_EDIT: held('ORG_TASK_EDIT', false) };
		openEmployeeRole();

		fireEvent.click(switchOfRow('pages.settingsTeam.TASKS_CREATE_EDIT'));

		expect(writesOf('ORG_TASK_EDIT')).toEqual([true]);
		expect(writesOf('ORG_TASK_ADD')).toEqual([]);
	});

	it('turns both off when both were on', () => {
		mockRolePermissions = {
			ORG_EMPLOYEES_EDIT: held('ORG_EMPLOYEES_EDIT', true),
			CHANGE_SELECTED_EMPLOYEE: held('CHANGE_SELECTED_EMPLOYEE', true)
		};
		openEmployeeRole();

		fireEvent.click(switchOfRow('pages.settingsTeam.REMOVE_MEMBERS'));

		expect(writesOf('ORG_EMPLOYEES_EDIT')).toEqual([false]);
		expect(writesOf('CHANGE_SELECTED_EMPLOYEE')).toEqual([false]);
	});

	it('turns both on from one click on the task switch, when both were off', () => {
		mockRolePermissions = {
			ORG_TASK_ADD: held('ORG_TASK_ADD', false),
			ORG_TASK_EDIT: held('ORG_TASK_EDIT', false)
		};
		openEmployeeRole();

		fireEvent.click(switchOfRow('pages.settingsTeam.TASKS_CREATE_EDIT'));

		expect(writesOf('ORG_TASK_ADD')).toEqual([true]);
		expect(writesOf('ORG_TASK_EDIT')).toEqual([true]);
	});

	it('still saves a switch of one permission as before', () => {
		mockRolePermissions = { TIME_TRACKER: held('TIME_TRACKER', false) };
		openEmployeeRole();

		fireEvent.click(switchOfRow('pages.settingsTeam.TRACK_TIME'));

		expect(writesOf('TIME_TRACKER')).toEqual([true]);
	});
});
