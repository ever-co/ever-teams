/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';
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

const memberOf = (teamId: string | undefined, employeeId: string, isManager = false) =>
	({
		id: `${teamId ?? 'none'}-${employeeId}`,
		employeeId,
		isManager,
		...(teamId ? { organizationTeamId: teamId } : {})
	}) as unknown as TOrganizationTeamEmployee;

const alpha = {
	id: 'team-alpha',
	name: 'Alpha',
	members: [memberOf('team-alpha', 'lead', true), memberOf('team-alpha', 'ann'), memberOf('team-alpha', 'bob')]
} as unknown as TOrganizationTeam;
const beta = {
	id: 'team-beta',
	name: 'Beta',
	members: [memberOf('team-beta', 'lead', true), memberOf('team-beta', 'cat')]
} as unknown as TOrganizationTeam;

/** A manager of both teams, with Alpha active: the All teams page lists the two. */
function renderActions(member: TOrganizationTeamEmployee) {
	const store = createStore();
	store.set(organizationTeamsState, [alpha, beta]);
	store.set(activeTeamIdState, alpha.id);
	const wrapper = ({ children }: PropsWithChildren) => <Provider store={store}>{children}</Provider>;
	return renderHook(() => useTeamMemberRoleActions(member), { wrapper }).result;
}

beforeEach(() => {
	mockUpdateOrganizationTeam.mockReset();
	mockDeleteEmployeeFromTasks.mockReset().mockResolvedValue(undefined);
});

/** The All teams row menu acts on the team of the row clicked, not on the active team. */
describe('useTeamMemberRoleActions on a row of a team that is not the active one', () => {
	const cat = beta.members?.[1] as TOrganizationTeamEmployee;

	it('makes the member a manager of their own team, with that team roster', () => {
		const result = renderActions(cat);
		act(() => result.current.makeMemberManager());

		expect(mockUpdateOrganizationTeam).toHaveBeenCalledTimes(1);
		expect(mockUpdateOrganizationTeam).toHaveBeenCalledWith(beta, {
			memberIds: ['lead', 'cat'],
			managerIds: ['lead', 'cat']
		});
	});

	it('takes the manager role back in their own team', () => {
		const result = renderActions(memberOf('team-beta', 'lead', true));
		act(() => result.current.unMakeMemberManager());

		expect(mockUpdateOrganizationTeam).toHaveBeenCalledWith(beta, { memberIds: ['lead', 'cat'], managerIds: [] });
	});

	it('removes the member from their own team, and off that team tasks only', () => {
		const result = renderActions(cat);
		act(() => result.current.removeMemberFromTeam());

		expect(mockDeleteEmployeeFromTasks).toHaveBeenCalledWith('cat', 'team-beta');
		expect(mockUpdateOrganizationTeam).toHaveBeenCalledWith(beta, { memberIds: ['lead'], managerIds: ['lead'] });
	});
});

describe('useTeamMemberRoleActions on the active team', () => {
	it('acts on the active team for one of its rows', () => {
		const result = renderActions(alpha.members?.[1] as TOrganizationTeamEmployee);
		act(() => result.current.removeMemberFromTeam());

		expect(mockDeleteEmployeeFromTasks).toHaveBeenCalledWith('ann', 'team-alpha');
		expect(mockUpdateOrganizationTeam).toHaveBeenCalledWith(alpha, {
			memberIds: ['lead', 'bob'],
			managerIds: ['lead']
		});
	});

	it('acts on the active team for a member that names no team', () => {
		const result = renderActions(memberOf(undefined, 'bob'));
		act(() => result.current.makeMemberManager());

		expect(mockUpdateOrganizationTeam).toHaveBeenCalledWith(alpha, {
			memberIds: ['lead', 'ann', 'bob'],
			managerIds: ['lead', 'bob']
		});
	});
});

describe('useTeamMemberRoleActions for a team that is not loaded', () => {
	it('writes nothing rather than the active team', () => {
		const result = renderActions(memberOf('team-gone', 'dan'));
		act(() => {
			result.current.makeMemberManager();
			result.current.unMakeMemberManager();
			result.current.removeMemberFromTeam();
		});

		expect(mockUpdateOrganizationTeam).not.toHaveBeenCalled();
		expect(mockDeleteEmployeeFromTasks).not.toHaveBeenCalled();
	});
});
