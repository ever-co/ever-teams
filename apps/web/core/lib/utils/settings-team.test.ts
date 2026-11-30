import type { TOrganizationTeam, TOrganizationTeamEmployee } from '@/core/types/schemas';
import { memberEmailOf, memberIsPlaceholderOf, memberTeamOf } from './settings-team';

function teamMember(employee: Record<string, unknown> | null): TOrganizationTeamEmployee {
	return { employee } as TOrganizationTeamEmployee;
}

describe('settings-team members without an account', () => {
	it('reads the email of the account, or the one given to a member without an account', () => {
		expect(memberEmailOf(teamMember({ user: { email: 'ada@ever.co' } }))).toBe('ada@ever.co');
		expect(
			memberEmailOf(
				teamMember({ isPlaceholder: true, placeholderEmail: 'amina@acme.com', user: { email: null } })
			)
		).toBe('amina@acme.com');
		expect(memberEmailOf(teamMember({ isPlaceholder: true, placeholderEmail: null, user: null }))).toBe('');
		expect(memberEmailOf(teamMember(null))).toBe('');
	});

	it('tells a member without an account from one with an account', () => {
		expect(memberIsPlaceholderOf(teamMember({ isPlaceholder: true }))).toBe(true);
		expect(memberIsPlaceholderOf(teamMember({ isPlaceholder: false }))).toBe(false);
		expect(memberIsPlaceholderOf(teamMember({}))).toBe(false);
		expect(memberIsPlaceholderOf(teamMember(null))).toBe(false);
	});
});

describe('memberTeamOf', () => {
	const CEDAR = { id: 'team-cedar', name: 'Cedar Room' } as TOrganizationTeam;
	const JUNIPER = { id: 'team-juniper', name: 'Juniper Hall' } as TOrganizationTeam;

	it("is the row's own team on All teams, even when another team is active", () => {
		const member = { organizationTeamId: 'team-juniper' } as TOrganizationTeamEmployee;

		expect(memberTeamOf(member, [CEDAR, JUNIPER], CEDAR)).toBe(JUNIPER);
	});

	it('is the active team for a member that names no team, as on the team page', () => {
		expect(memberTeamOf({} as TOrganizationTeamEmployee, [CEDAR, JUNIPER], CEDAR)).toBe(CEDAR);
		expect(memberTeamOf(undefined, [CEDAR], CEDAR)).toBe(CEDAR);
	});

	it('is no team when the member names a team that is not loaded, never the active one in its place', () => {
		const member = { organizationTeamId: 'team-gone' } as TOrganizationTeamEmployee;

		expect(memberTeamOf(member, [CEDAR], CEDAR)).toBeNull();
	});
});
