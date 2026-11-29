/** @jest-environment jsdom */

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Provider, createStore } from 'jotai';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { activeTeamIdState, organizationTeamsState } from '@/core/stores';
import type { TOrganizationTeamEmployee } from '@/core/types/schemas';

const mockEditOrganizationTeam = jest.fn();

jest.mock('next-intl', () => ({
	useTranslations: () => (key: string, values?: Record<string, string>) => `${key}:${values?.name ?? ''}`
}));
jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock('@/core/hooks/queries/user-user.query', () => ({
	useUserQuery: () => ({ data: { id: 'user-lena', role: { name: 'ADMIN' } } })
}));
jest.mock('@/core/hooks/roles/use-my-role-permissions-query', () => ({
	useMyRolePermissionsQuery: () => ({ myPermissions: [], isSuccess: true })
}));
jest.mock('@/core/hooks/roles/use-roles-query', () => ({ useRolesQuery: () => ({ roles: [] }) }));
jest.mock('@/core/hooks/settings/use-member-access', () => ({
	useMemberWorkEnd: () => ({ setMemberWorkEnd: jest.fn() }),
	useWorkspaceRoleAssignment: () => ({ assignWorkspaceRole: jest.fn() })
}));
jest.mock('@/core/hooks/users/use-settings', () => ({ useSettings: () => ({ updateAvatar: jest.fn() }) }));
jest.mock('@/core/hooks/organizations/employees/use-employee', () => ({
	useEmployeeUpdate: () => ({ updateEmployeeAsync: jest.fn() })
}));
jest.mock('@/core/hooks/organizations/teams/use-delete-task', () => ({
	useDeleteTask: () => ({ deleteEmployeeFromTasks: jest.fn() })
}));
jest.mock('@/core/hooks/organizations/teams/use-edit-organization-team', () => ({
	useEditOrganizationTeam: () => ({ editOrganizationTeam: mockEditOrganizationTeam })
}));
jest.mock('@/core/hooks/organizations/teams/use-organization-teams-employee', () => ({
	useOrganizationEmployeeTeams: () => ({ updateOrganizationTeamEmployee: jest.fn() })
}));
jest.mock('@/core/hooks/organizations/rates/use-rates', () => ({
	useEmployeeRatesMutation: () => ({ saveEmployeeRates: jest.fn() })
}));

import { rosterWithChosenRoles, useTeamMembersSettings } from './use-team-members-settings';

function member(key: string, isManager = false) {
	return {
		id: `row-${key}`,
		employeeId: `employee-${key}`,
		isManager,
		employee: { id: `employee-${key}`, userId: `user-${key}`, fullName: `Member ${key}` }
	};
}

const MEMBERS = [member('lena', true), member('nadia'), member('omar')];
const TEAM = { id: 'team-a', name: 'Team A', organizationId: 'organization-1', tenantId: 'tenant-1', members: MEMBERS };

function renderMembers() {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	const store = createStore();
	store.set(organizationTeamsState, [TEAM] as never);
	store.set(activeTeamIdState, 'team-a');
	const wrapper = ({ children }: PropsWithChildren) => (
		<QueryClientProvider client={client}>
			<Provider store={store}>{children}</Provider>
		</QueryClientProvider>
	);
	return Object.assign(
		renderHook(() => useTeamMembersSettings(), { wrapper }),
		{ store }
	);
}

/**
 * Lena makes Nadia a manager, then Omar, before the first answer comes back. The second write was built from the team
 * as read before the first, so it sent Nadia as a plain member: the server dropped her change while her row said
 * "Manager".
 */
function holdFirstWrite() {
	let answer: (refusal?: Error) => void = () => undefined;
	mockEditOrganizationTeam.mockImplementationOnce(
		() =>
			new Promise<void>((resolve, reject) => {
				answer = (refusal?: Error) => {
					if (refusal) {
						reject(refusal);
						return;
					}
					resolve();
				};
			})
	);
	mockEditOrganizationTeam.mockResolvedValueOnce(undefined);
	return (refusal?: Error) => answer(refusal);
}

describe('two role changes, the second made before the first is answered', () => {
	beforeEach(() => {
		mockEditOrganizationTeam.mockReset();
	});

	it('sends the second once the first is answered, with the first change in it', async () => {
		const answerFirst = holdFirstWrite();
		const { result } = renderMembers();

		let second: Promise<void> = Promise.resolve();
		act(() => {
			void result.current.changeRole('row-nadia', 'manager');
			second = result.current.changeRole('row-omar', 'manager');
		});
		await waitFor(() => expect(mockEditOrganizationTeam).toHaveBeenCalledTimes(1));
		await act(async () => {
			await Promise.resolve();
		});
		expect(mockEditOrganizationTeam).toHaveBeenCalledTimes(1);

		await act(async () => {
			answerFirst();
			await second;
		});

		const sent = mockEditOrganizationTeam.mock.calls[1][0];
		expect(sent.managerIds).toEqual(['employee-lena', 'employee-nadia', 'employee-omar']);
		expect(sent.memberIds).toEqual(['employee-lena', 'employee-nadia', 'employee-omar']);
	});

	it('leaves out a change refused while the second waited for it', async () => {
		const answerFirst = holdFirstWrite();
		const { result } = renderMembers();

		let second: Promise<void> = Promise.resolve();
		act(() => {
			void result.current.changeRole('row-nadia', 'manager');
			second = result.current.changeRole('row-omar', 'manager');
		});
		await waitFor(() => expect(mockEditOrganizationTeam).toHaveBeenCalledTimes(1));
		await act(async () => {
			answerFirst(new Error('Forbidden'));
			await second;
		});

		const sent = mockEditOrganizationTeam.mock.calls[1][0];
		expect(sent.managerIds).toEqual(['employee-lena', 'employee-omar']);
	});

	it('leaves out a change that was refused', async () => {
		mockEditOrganizationTeam.mockRejectedValueOnce(new Error('Forbidden'));
		mockEditOrganizationTeam.mockResolvedValueOnce(undefined);
		const { result } = renderMembers();

		await act(async () => {
			await result.current.changeRole('row-nadia', 'manager');
		});
		await act(async () => {
			await result.current.changeRole('row-omar', 'manager');
		});

		const second = mockEditOrganizationTeam.mock.calls[1][0];
		expect(second.managerIds).toEqual(['employee-lena', 'employee-omar']);
	});
});

/**
 * Lena makes Nadia a manager, then removes Omar before that answer comes back. The removal was sent at once, built
 * from the team as read: it carried Nadia as a plain member, and the server dropped her change.
 */
describe('a removal made while a role change is unanswered', () => {
	beforeEach(() => {
		mockEditOrganizationTeam.mockReset();
	});

	it('is sent once the role change is answered, with that change in it', async () => {
		const answerFirst = holdFirstWrite();
		const { result } = renderMembers();

		let removal: Promise<void> = Promise.resolve();
		act(() => {
			void result.current.changeRole('row-nadia', 'manager');
			removal = result.current.removeMember('row-omar');
		});
		await waitFor(() => expect(mockEditOrganizationTeam).toHaveBeenCalledTimes(1));
		await act(async () => {
			await Promise.resolve();
		});
		expect(mockEditOrganizationTeam).toHaveBeenCalledTimes(1);

		await act(async () => {
			answerFirst();
			await removal;
		});

		const sent = mockEditOrganizationTeam.mock.calls[1][0];
		expect(sent.memberIds).toEqual(['employee-lena', 'employee-nadia']);
		expect(sent.managerIds).toEqual(['employee-lena', 'employee-nadia']);
	});

	it('writes the team it was made in, though another team became active while it waited', async () => {
		const answerFirst = holdFirstWrite();
		const { result, store } = renderMembers();
		const otherTeam = { ...TEAM, id: 'team-b', name: 'Team B', members: [{ ...member('omar'), id: 'row-b-omar' }] };
		act(() => {
			store.set(organizationTeamsState, [TEAM, otherTeam] as never);
		});

		let removal: Promise<void> = Promise.resolve();
		act(() => {
			void result.current.changeRole('row-nadia', 'manager');
			removal = result.current.removeMember('row-omar');
		});
		await waitFor(() => expect(mockEditOrganizationTeam).toHaveBeenCalledTimes(1));
		act(() => {
			store.set(activeTeamIdState, 'team-b');
		});

		await act(async () => {
			answerFirst();
			await removal;
		});

		const sent = mockEditOrganizationTeam.mock.calls[1][0];
		expect(sent.id).toBe('team-a');
		expect(sent.memberIds).toEqual(['employee-lena', 'employee-nadia']);
	});

	it('does not hold up the next change when it is refused', async () => {
		mockEditOrganizationTeam.mockRejectedValueOnce(new Error('Forbidden'));
		mockEditOrganizationTeam.mockResolvedValueOnce(undefined);
		const { result } = renderMembers();

		await act(async () => {
			await expect(result.current.removeMember('row-omar')).rejects.toThrow('Forbidden');
		});
		await act(async () => {
			await result.current.changeRole('row-nadia', 'manager');
		});

		expect(mockEditOrganizationTeam).toHaveBeenCalledTimes(2);
		expect(mockEditOrganizationTeam.mock.calls[1][0].managerIds).toEqual(['employee-lena', 'employee-nadia']);
	});
});

describe('rosterWithChosenRoles', () => {
	const members = MEMBERS as unknown as TOrganizationTeamEmployee[];

	it('is the roster of the team as read when no role waits', () => {
		expect(rosterWithChosenRoles(members, {})).toEqual({
			memberIds: ['employee-lena', 'employee-nadia', 'employee-omar'],
			managerIds: ['employee-lena']
		});
	});

	it('applies every role chosen here, a manager taken back included', () => {
		expect(rosterWithChosenRoles(members, { 'row-nadia': 'manager', 'row-lena': 'member' })).toEqual({
			memberIds: ['employee-lena', 'employee-nadia', 'employee-omar'],
			managerIds: ['employee-nadia']
		});
	});

	it('skips a row the team no longer has', () => {
		expect(rosterWithChosenRoles(members, { 'row-gone': 'manager' }).managerIds).toEqual(['employee-lena']);
	});
});
