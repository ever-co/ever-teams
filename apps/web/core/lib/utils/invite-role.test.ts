import { invitationRoleOf } from './invite-role';

/**
 * Diane picks "Manager" in the Invite dialog for Tomasz (#5739). Before, the invitation carried the organization's
 * Manager role, which has fewer rights than a member and no team. Now it carries the Member role and makes Tomasz the
 * team's manager when he accepts. Member and Admin invitations send the role picked, as before.
 */
const ROLES = [
	{ id: 'role-admin', name: 'ADMIN' },
	{ id: 'role-employee', name: 'EMPLOYEE' },
	{ id: 'role-manager', name: 'MANAGER' }
];

describe('invitationRoleOf', () => {
	it('invites a picked Manager with the Member role, as the manager of the team', () => {
		expect(invitationRoleOf('role-manager', ROLES)).toEqual({ roleId: 'role-employee', isTeamManager: true });
	});

	it('never sends the Manager role', () => {
		for (const role of ROLES) {
			expect(invitationRoleOf(role.id, ROLES).roleId).not.toBe('role-manager');
		}
	});

	it.each(['role-employee', 'role-admin'])('sends %s as picked, without making a manager', (roleId) => {
		expect(invitationRoleOf(roleId, ROLES)).toEqual({ roleId, isTeamManager: false });
	});

	it('sends no role for a Manager when the list has no Member role, so the API invites a member', () => {
		const withoutMember = ROLES.filter((role) => role.name !== 'EMPLOYEE');

		expect(invitationRoleOf('role-manager', withoutMember)).toEqual({ roleId: undefined, isTeamManager: true });
	});

	it('sends no role when none is picked, as before', () => {
		expect(invitationRoleOf(undefined, ROLES)).toEqual({ roleId: undefined, isTeamManager: false });
	});
});
