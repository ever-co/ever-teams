import { ERoleName } from '@/core/types/generics/enums/role';

export interface InvitableRole {
	id: string;
	name: string;
}

/** The role an invitation carries, and whether the invitees become managers of the team when they accept. */
export interface InvitationRole {
	roleId?: string;
	isTeamManager: boolean;
}

/**
 * What an invitation sends for the role picked in the Invite dialog. "Manager" there means a manager of the invited
 * team, as in the members list: the person is invited with the Member role and made the team's manager when they
 * accept. The organization's Manager role has fewer rights than a member and no team (#5739). Without a Member role in
 * the list, no role is sent and the API invites with the Member role.
 *
 * @param pickedRoleId - The role picked for the batch, if any.
 * @param roles - The roles the dialog offers.
 */
export function invitationRoleOf(pickedRoleId: string | undefined, roles: readonly InvitableRole[]): InvitationRole {
	const pickedRole = roles.find((role) => role.id === pickedRoleId);
	const picksTeamManager = pickedRole?.name === ERoleName.MANAGER;
	if (!picksTeamManager) {
		return { roleId: pickedRoleId, isTeamManager: false };
	}

	const memberRole = roles.find((role) => role.name === ERoleName.EMPLOYEE);
	return { roleId: memberRole?.id, isTeamManager: true };
}
