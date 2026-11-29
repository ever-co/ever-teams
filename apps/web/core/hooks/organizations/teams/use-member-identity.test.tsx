/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react';
import { createStore, Provider } from 'jotai';
import type { PropsWithChildren } from 'react';

import { activeTeamIdState, organizationTeamsState } from '@/core/stores';
import type { TOrganizationTeam, TOrganizationTeamEmployee } from '@/core/types/schemas';

let mockAuthUserId = 'u-lead';
jest.mock('../../queries/user-user.query', () => ({
	useUserQuery: () => ({ data: { id: mockAuthUserId } })
}));

import { useRowTeamMemberIdentity } from './use-member-identity';

const memberOf = (teamId: string, userId: string, isManager = false) =>
	({
		id: `${teamId}-${userId}`,
		employeeId: `e-${userId}`,
		isManager,
		organizationTeamId: teamId,
		employee: { id: `e-${userId}`, userId, user: { id: userId } }
	}) as unknown as TOrganizationTeamEmployee;

/** Alpha, active: Lead and Ann manage it. Beta: Lead and Cat manage it, Dan does not, Cat created it. */
const alpha = {
	id: 'team-alpha',
	createdByUserId: 'u-lead',
	members: [memberOf('team-alpha', 'u-lead', true), memberOf('team-alpha', 'u-ann', true)]
} as unknown as TOrganizationTeam;
const beta = {
	id: 'team-beta',
	createdByUserId: 'u-cat',
	members: [
		memberOf('team-beta', 'u-lead', true),
		memberOf('team-beta', 'u-cat', true),
		memberOf('team-beta', 'u-dan'),
		memberOf('team-beta', 'u-ann')
	]
} as unknown as TOrganizationTeam;

function identityOf(member: TOrganizationTeamEmployee) {
	const store = createStore();
	store.set(organizationTeamsState, [alpha, beta]);
	store.set(activeTeamIdState, alpha.id);
	const wrapper = ({ children }: PropsWithChildren) => <Provider store={store}>{children}</Provider>;
	return renderHook(() => useRowTeamMemberIdentity(member), { wrapper }).result.current;
}

beforeEach(() => {
	mockAuthUserId = 'u-lead';
});

/** The All teams row menu reads the roles of the row's own team, which may not be the active team. */
describe('useRowTeamMemberIdentity on a row of a team that is not the active one', () => {
	it('reads the member role in that team: a member there, though they manage the active team', () => {
		const identity = identityOf(beta.members?.[3] as TOrganizationTeamEmployee);

		expect(identity.isTeamManager).toBe(false);
		expect(identity.isAuthTeamManager).toBe(true);
	});

	it('reads a manager of that team as a manager, and its creator as its creator', () => {
		const identity = identityOf(beta.members?.[1] as TOrganizationTeamEmployee);

		expect(identity.isTeamManager).toBe(true);
		expect(identity.isTeamCreator).toBe(true);
	});

	it('reads the signed-in user role in that team, not in the active team', () => {
		mockAuthUserId = 'u-ann';
		const identity = identityOf(beta.members?.[2] as TOrganizationTeamEmployee);

		expect(identity.isAuthTeamManager).toBe(false);
		expect(identity.isTeamManager).toBe(false);
	});
});

describe('useRowTeamMemberIdentity on a row of the active team', () => {
	it('answers like useMemberIdentity', () => {
		const identity = identityOf(alpha.members?.[1] as TOrganizationTeamEmployee);

		expect(identity.isTeamManager).toBe(true);
		expect(identity.isAuthTeamManager).toBe(true);
		expect(identity.isTeamCreator).toBe(false);
		expect(identity.isAuthUser).toBe(false);
	});
});

describe('useRowTeamMemberIdentity for a team that is not loaded', () => {
	it('falls back to the active team roles', () => {
		const identity = identityOf(memberOf('team-gone', 'u-ann'));

		expect(identity.isTeamManager).toBe(true);
		expect(identity.isAuthTeamManager).toBe(true);
	});
});
