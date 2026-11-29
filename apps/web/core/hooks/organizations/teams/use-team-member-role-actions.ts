'use client';
import { useCallback } from 'react';
import { useStore } from 'jotai';
import { activeTeamState, organizationTeamsState } from '@/core/stores';
import { useUpdateOrganizationTeam } from './use-update-organization-team';
import { useDeleteTask } from './use-delete-task';
import { TOrganizationTeamEmployee } from '@/core/types/schemas';
import { isTeamManagerMember } from '@/core/stores/teams/organization-team';
import {
	employeeIdOf,
	memberTeamOf,
	rosterWithRole,
	rosterWithout,
	teamRosterOf
} from '@/core/lib/utils/settings-team';

/**
 * Provides role management and team membership actions for a given team member.
 *
 * Handles:
 * - makeMemberManager: promotes the member to manager role
 * - unMakeMemberManager: demotes the member from manager role
 * - removeMemberFromTeam: removes the member from the team and deletes their task assignments
 * - updateOTeamLoading: loading state for team update operations
 *
 * Reads the member's own team when an action runs, so a member row does not re-render on every team refresh. On All
 * teams that is the team of the row, not the active team, which wrote another team before.
 * Every action sends the whole roster, built like the team settings build it: employee ids, and every manager,
 * flagged or by role. A manager left out of the list loses the team's management when the team is saved.
 *
 * @param member - The team member to manage roles for
 */
export function useTeamMemberRoleActions(member: TOrganizationTeamEmployee | undefined) {
	const store = useStore();
	const getMemberTeam = useCallback(
		() => memberTeamOf(member, store.get(organizationTeamsState), store.get(activeTeamState)),
		[member, store]
	);
	const { updateOrganizationTeam, loading: updateOTeamLoading } = useUpdateOrganizationTeam();
	const { deleteEmployeeFromTasks } = useDeleteTask();

	/**
	 * Give the manager role to the member
	 */
	const makeMemberManager = useCallback(() => {
		const employeeId = member ? employeeIdOf(member) : null;

		const team = getMemberTeam();
		if (!team || !employeeId) return;

		const roster = teamRosterOf(team.members ?? [], isTeamManagerMember);
		updateOrganizationTeam(team, rosterWithRole(roster, employeeId, 'manager'));
	}, [updateOrganizationTeam, member, getMemberTeam]);

	/**
	 * Remove manager role from the member
	 */
	const unMakeMemberManager = useCallback(() => {
		const employeeId = member ? employeeIdOf(member) : null;

		const team = getMemberTeam();
		if (!team || !employeeId) return;

		const roster = teamRosterOf(team.members ?? [], isTeamManagerMember);
		updateOrganizationTeam(team, rosterWithRole(roster, employeeId, 'member'));
	}, [updateOrganizationTeam, member, getMemberTeam]);

	/**
	 * Remove member from team and delete their task assignments
	 */
	const removeMemberFromTeam = useCallback(() => {
		const employeeId = member ? employeeIdOf(member) : null;
		const team = getMemberTeam();
		if (!team || !employeeId) return;

		const roster = teamRosterOf(team.members ?? [], isTeamManagerMember);
		deleteEmployeeFromTasks(employeeId, team.id).catch(console.error);
		updateOrganizationTeam(team, rosterWithout(roster, employeeId));
	}, [updateOrganizationTeam, member, getMemberTeam, deleteEmployeeFromTasks]);

	return {
		makeMemberManager,
		unMakeMemberManager,
		removeMemberFromTeam,
		updateOTeamLoading
	};
}

export type I_TeamMemberRoleActionsHook = ReturnType<typeof useTeamMemberRoleActions>;
