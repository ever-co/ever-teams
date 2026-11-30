/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react';
import { createStore, Provider } from 'jotai';
import type { PropsWithChildren } from 'react';

import { activeTeamIdState, organizationTeamsState } from '@/core/stores';
import type { TOrganizationTeam, TOrganizationTeamEmployee } from '@/core/types/schemas';

const mockUpdateOrganizationTeam = jest.fn();
const mockDeleteEmployeeFromTasks = jest.fn();

jest.mock('./use-update-organization-team', () => ({
	useUpdateOrganizationTeam: () => ({ updateOrganizationTeam: mockUpdateOrganizationTeam, loading: false })
}));
jest.mock('./use-delete-task', () => ({
	useDeleteTask: () => ({ deleteEmployeeFromTasks: mockDeleteEmployeeFromTasks })
}));

import { useTeamMemberRoleActions } from './use-team-member-role-actions';

function memberOf(teamId: string | undefined, employeeId: string): TOrganizationTeamEmployee {
	return { organizationTeamId: teamId, employeeId, role: null, isManager: false } as TOrganizationTeamEmployee;
}

const NADIA = memberOf('team-juniper', 'employee-nadia');
const OMAR = memberOf('team-juniper', 'employee-omar');
const CEDAR_ROOM = {
	id: 'team-cedar',
	name: 'Cedar Room',
	members: [memberOf('team-cedar', 'employee-lena')]
} as TOrganizationTeam;
const JUNIPER_HALL = { id: 'team-juniper', name: 'Juniper Hall', members: [NADIA, OMAR] } as TOrganizationTeam;

function renderRoleActions(member: TOrganizationTeamEmployee) {
	const store = createStore();
	store.set(organizationTeamsState, [CEDAR_ROOM, JUNIPER_HALL]);
	store.set(activeTeamIdState, 'team-cedar');
	const wrapper = ({ children }: PropsWithChildren) => <Provider store={store}>{children}</Provider>;
	return renderHook(() => useTeamMemberRoleActions(member), { wrapper });
}

/**
 * Lena manages Cedar Room, the active team, and opens All teams. Before, the menu of Nadia's row in Juniper Hall wrote
 * Cedar Room: Remove deleted Nadia's tasks in Cedar Room and left her in Juniper Hall, and Make a manager made her a
 * manager of Cedar Room, a team she is not in.
 */
describe('useTeamMemberRoleActions on a row of a team that is not the active one', () => {
	beforeEach(() => {
		mockUpdateOrganizationTeam.mockReset();
		mockDeleteEmployeeFromTasks.mockReset();
		mockDeleteEmployeeFromTasks.mockResolvedValue(undefined);
	});

	it("makes the member a manager of the row's own team", () => {
		const { result } = renderRoleActions(NADIA);

		result.current.makeMemberManager();

		expect(mockUpdateOrganizationTeam).toHaveBeenCalledWith(JUNIPER_HALL, {
			memberIds: ['employee-nadia', 'employee-omar'],
			managerIds: ['employee-nadia']
		});
	});

	it("removes the member from the row's own team and from that team's tasks only", () => {
		const { result } = renderRoleActions(NADIA);

		result.current.removeMemberFromTeam();

		expect(mockDeleteEmployeeFromTasks).toHaveBeenCalledWith('employee-nadia', 'team-juniper');
		expect(mockUpdateOrganizationTeam).toHaveBeenCalledWith(JUNIPER_HALL, {
			memberIds: ['employee-omar'],
			managerIds: []
		});
	});

	it('still acts on the active team for a member that names no team', () => {
		const { result } = renderRoleActions(memberOf(undefined, 'employee-lena'));

		result.current.unMakeMemberManager();

		expect(mockUpdateOrganizationTeam).toHaveBeenCalledWith(CEDAR_ROOM, {
			memberIds: ['employee-lena'],
			managerIds: []
		});
	});

	it('writes nothing when the row names a team that is not loaded', () => {
		const { result } = renderRoleActions(memberOf('team-gone', 'employee-nadia'));

		result.current.removeMemberFromTeam();

		expect(mockDeleteEmployeeFromTasks).not.toHaveBeenCalled();
		expect(mockUpdateOrganizationTeam).not.toHaveBeenCalled();
	});
});
