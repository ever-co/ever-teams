'use client';
import {
	activeTeamCreatorUserIdState,
	activeTeamState,
	findTeamManagerOfUser,
	isTeamCreatorUser,
	organizationTeamsState
} from '@/core/stores';
import { isTeamManagerMember } from '@/core/stores/teams/organization-team';
import { atom, useAtomValue } from 'jotai';
import { selectAtom } from 'jotai/utils';
import { useMemo } from 'react';
import { useTeamManagerRole } from './use-team-member';
import { TOrganizationTeamEmployee, TUser } from '@/core/types/schemas';
import { useUserQuery } from '../../queries/user-user.query';

/**
 * Resolves identity and role information for a given team member.
 *
 * Provides cheap, lightweight identity checks without subscribing to
 * task state, statistics, or other heavy atoms. It reads the team's managers and creator, never the whole team, so a
 * member row does not re-render on every team refresh.
 *
 * @param member - The team member to resolve identity for
 * @returns Identity and role flags for the member
 */
export function useMemberIdentity(member: TOrganizationTeamEmployee | undefined) {
	const { data: authUser } = useUserQuery();

	const { isTeamManager: isAuthTeamManager } = useTeamManagerRole(authUser?.id);
	const teamCreatorUserId = useAtomValue(activeTeamCreatorUserIdState);

	const memberUser: TUser | undefined = member?.employee?.user;
	const isAuthUser = !!member?.employee?.userId && member.employee.userId === authUser?.id;

	const { isTeamManager, isTeamCreator } = useTeamManagerRole(memberUser?.id);

	const isTeamOwner = teamCreatorUserId === memberUser?.id;

	return {
		memberUser,
		isAuthUser,
		isAuthTeamManager,
		isTeamManager,
		isTeamCreator,
		isTeamOwner,
		member
	};
}

export type I_MemberIdentityHook = ReturnType<typeof useMemberIdentity>;

type TMemberTeamRoles = Pick<I_MemberIdentityHook, 'isAuthTeamManager' | 'isTeamManager' | 'isTeamCreator'>;

function haveSameRoles(previous: TMemberTeamRoles | null, next: TMemberTeamRoles | null) {
	if (previous === next) {
		return true;
	}
	if (!previous || !next) {
		return false;
	}
	const isSameAuthRole = previous.isAuthTeamManager === next.isAuthTeamManager;
	const isSameMemberRole = previous.isTeamManager === next.isTeamManager;
	return isSameAuthRole && isSameMemberRole && previous.isTeamCreator === next.isTeamCreator;
}

/**
 * `useMemberIdentity` for a member row that may belong to a team other than the active one (All teams lists every
 * team the user manages): the manager roles are read from the row's own team (`memberTeamOf`, the team its actions
 * write), so the row menu offers "Unmake a manager" to a manager of that team, and its member items to a viewer who
 * manages that team. A row of the active team, or of a team that is not loaded, gets `useMemberIdentity` unchanged.
 * Only the three booleans are subscribed to, so the row re-renders when one of them changes, not on every refresh.
 */
export function useRowTeamMemberIdentity(member: TOrganizationTeamEmployee | undefined): I_MemberIdentityHook {
	const identity = useMemberIdentity(member);
	const { data: authUser } = useUserQuery();
	const authUserId = authUser?.id;
	const memberUserId = identity.memberUser?.id;
	// Keyed by the team id, not the member object, which a team refresh rebuilds
	const teamId = member?.organizationTeamId;

	const rolesAtom = useMemo(() => {
		const rolesOfRowTeam = atom((get): TMemberTeamRoles | null => {
			// The team the row's actions write, as `memberTeamOf` finds it: no team id is the active team, whose roles
			// `useMemberIdentity` already reads, and a team that is not loaded is none
			if (!teamId || get(activeTeamState)?.id === teamId) {
				return null;
			}
			const team = get(organizationTeamsState).find((item) => item.id === teamId);
			if (!team) {
				return null;
			}
			const managers = (team.members ?? []).filter(isTeamManagerMember);
			const isTeamCreator = isTeamCreatorUser(team.createdByUserId, memberUserId);
			const isAuthTeamCreator = isTeamCreatorUser(team.createdByUserId, authUserId);
			return {
				isAuthTeamManager: Boolean(findTeamManagerOfUser(managers, authUserId)) || isAuthTeamCreator,
				isTeamManager: Boolean(findTeamManagerOfUser(managers, memberUserId)) || isTeamCreator,
				isTeamCreator
			};
		});
		return selectAtom(rolesOfRowTeam, (roles) => roles, haveSameRoles);
	}, [teamId, authUserId, memberUserId]);
	const rowTeamRoles = useAtomValue(rolesAtom);

	if (!rowTeamRoles) {
		return identity;
	}
	return { ...identity, ...rowTeamRoles };
}
