/**
 * @jest-environment jsdom
 */
import { renderHook } from '@testing-library/react';
import { useProcessedTeamMembers } from './use-processed-team-members';

function memberOf(userId: string) {
	return { id: `member-${userId}`, employeeId: `employee-${userId}`, employee: { id: `employee-${userId}`, userId } };
}

function teamWith(userIds: string[]) {
	return {
		id: 'team-security',
		name: 'Security',
		organizationId: 'organization-1',
		tenantId: 'tenant-1',
		members: userIds.map(memberOf)
	} as never;
}

const DIANE = { id: 'user-diane', employee: { id: 'employee-diane' } } as never;

function listedUserIds(userIds: string[], viewer: never) {
	const { result } = renderHook(() => useProcessedTeamMembers(teamWith(userIds), viewer));
	return result.current.allMembersWithCurrent.map((member) => member.employee?.userId);
}

describe('useProcessedTeamMembers (#5740)', () => {
	it("lists only the team's members for an admin who opened a team she is not in", () => {
		const listed = listedUserIds(['user-kofi'], DIANE);

		expect(listed).toEqual(['user-kofi']);
	});

	it('counts the members the team menu counts', () => {
		const listed = listedUserIds(['user-kofi', 'user-ama'], DIANE);

		expect(listed).toHaveLength(2);
	});

	it('lists a member of the team once, among the others', () => {
		const listed = listedUserIds(['user-kofi', 'user-diane'], DIANE);

		expect(listed).toEqual(['user-diane', 'user-kofi']);
	});

	it('lists nobody for an empty team the user is not in', () => {
		expect(listedUserIds([], DIANE)).toEqual([]);
	});
});
