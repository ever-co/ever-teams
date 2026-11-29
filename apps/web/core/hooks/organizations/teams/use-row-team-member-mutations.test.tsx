/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react';
import { createStore, Provider } from 'jotai';
import type { PropsWithChildren } from 'react';

import { activeTeamIdState, organizationTeamsState } from '@/core/stores';
import type { TOrganizationTeam, TOrganizationTeamEmployee } from '@/core/types/schemas';

const mockMutations = {
	assignTask: jest.fn(),
	unassignTask: jest.fn(),
	assignTaskLoading: false,
	unAssignTaskLoading: false,
	memberUnassignTasks: [{ id: 'task-alpha', title: 'Alpha task', members: [] }]
};
jest.mock('./use-team-member-mutations', () => ({ useTeamMemberMutations: () => mockMutations }));

import { useRowTeamMemberMutations } from './use-row-team-member-mutations';

const TEAMS = [
	{ id: 'team-alpha', name: 'Alpha', members: [] },
	{ id: 'team-beta', name: 'Beta', members: [] }
] as unknown as TOrganizationTeam[];

function renderRow(member: Partial<TOrganizationTeamEmployee>) {
	const store = createStore();
	store.set(organizationTeamsState, TEAMS);
	store.set(activeTeamIdState, 'team-alpha');
	const wrapper = ({ children }: PropsWithChildren) => <Provider store={store}>{children}</Provider>;
	const { result } = renderHook(() => useRowTeamMemberMutations(member as TOrganizationTeamEmployee), { wrapper });
	return result.current;
}

/**
 * Alpha is the active team. The assign list is Alpha's tasks: on a row of Beta it put a member of Beta on an Alpha
 * task. Since the row menu reads the row team's roles, a manager of Beta alone was offered it too.
 */
describe('useRowTeamMemberMutations', () => {
	it('offers nothing to assign on a row of a team that is not the active one', () => {
		const mutations = renderRow({ id: 'row-beta', organizationTeamId: 'team-beta' });

		expect(mutations.memberUnassignTasks).toEqual([]);
		expect(mutations.unassignTask).toBe(mockMutations.unassignTask);
	});

	it('keeps the assign list on a row of the active team', () => {
		const mutations = renderRow({ id: 'row-alpha', organizationTeamId: 'team-alpha' });

		expect(mutations).toBe(mockMutations);
	});

	it('keeps the assign list on a row that names no team, which is a row of the active team', () => {
		const mutations = renderRow({ id: 'row-plain' });

		expect(mutations).toBe(mockMutations);
	});
});
