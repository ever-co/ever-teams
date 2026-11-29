/** @jest-environment jsdom */

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Provider, createStore } from 'jotai';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { activeTeamIdState, organizationTeamsState } from '@/core/stores';

const mockEditOrganizationTeam = jest.fn();
const mockDeleteEmployeeFromTasks = jest.fn();

jest.mock('next-intl', () => ({
	useTranslations: () => (key: string, values?: Record<string, string>) => `${key}:${values?.name ?? ''}`
}));
jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock('@/core/hooks/queries/user-user.query', () => ({
	useUserQuery: () => ({ data: { id: 'user-lead', role: { name: 'ADMIN' } } })
}));
jest.mock('@/core/hooks/roles/use-my-role-permissions-query', () => ({
	useMyRolePermissionsQuery: () => ({ myPermissions: ['ORG_EMPLOYEES_VIEW', 'ORG_EMPLOYEES_EDIT'], isSuccess: true })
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
	useDeleteTask: () => ({ deleteEmployeeFromTasks: mockDeleteEmployeeFromTasks })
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

import { useTeamMembersSettings } from './use-team-members-settings';

type Roster = { memberIds: string[]; managerIds: string[] };

function member(key: string, managerIds: readonly string[]) {
	return {
		id: `row-${key}`,
		employeeId: `employee-${key}`,
		isManager: managerIds.includes(key),
		employee: {
			id: `employee-${key}`,
			userId: `user-${key}`,
			fullName: `Member ${key}`,
			user: { id: `user-${key}` }
		}
	};
}

const KEYS = ['lead', 'ana', 'bo', 'cy'];

/** The team as the server keeps it with these managers: what a team write's answer puts in the store. */
function teamWith(managers: readonly string[], keys: readonly string[] = KEYS) {
	return {
		id: 'team-a',
		name: 'Team A',
		organizationId: 'organization-1',
		tenantId: 'tenant-1',
		members: keys.map((key) => member(key, managers))
	};
}

function deferred() {
	let resolve: () => void = () => undefined;
	let reject: (error: unknown) => void = () => undefined;
	const promise = new Promise<void>((done, fail) => {
		resolve = () => done();
		reject = fail;
	});
	return { promise, resolve, reject };
}

function renderMembers() {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	const store = createStore();
	store.set(organizationTeamsState, [teamWith(['lead'])] as never);
	store.set(activeTeamIdState, 'team-a');
	const wrapper = ({ children }: PropsWithChildren) => (
		<QueryClientProvider client={client}>
			<Provider store={store}>{children}</Provider>
		</QueryClientProvider>
	);
	const view = renderHook(() => useTeamMembersSettings(), { wrapper });
	/** The answer of a team write, as `useEditOrganizationTeam` applies it: the team the server now holds. */
	const answer = (team: ReturnType<typeof teamWith>) => store.set(organizationTeamsState, [team] as never);
	return { view, answer };
}

const sentRoster = (call: number) => mockEditOrganizationTeam.mock.calls[call][0] as Roster;

beforeEach(() => {
	jest.clearAllMocks();
	mockDeleteEmployeeFromTasks.mockResolvedValue(undefined);
});

/** A second change made before the first write's answer arrives must not undo the first (lane-c test 15). */
describe('team roster writes from the members settings', () => {
	it('sends the second role change after the first answer, with the first change in it', async () => {
		const { view, answer } = renderMembers();
		const first = deferred();
		const second = deferred();
		mockEditOrganizationTeam.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);

		let firstChange: Promise<void> = Promise.resolve();
		let secondChange: Promise<void> = Promise.resolve();
		act(() => {
			firstChange = view.result.current.changeRole('row-ana', 'manager');
			secondChange = view.result.current.changeRole('row-cy', 'manager');
		});

		await waitFor(() => expect(mockEditOrganizationTeam).toHaveBeenCalledTimes(1));
		expect(sentRoster(0).managerIds).toEqual(['employee-lead', 'employee-ana']);
		// both rows say "Manager" at once, while the second write waits
		expect(view.result.current.rows.find((row) => row.id === 'row-cy')?.role).toBe('manager');
		expect(view.result.current.rows.find((row) => row.id === 'row-cy')?.isRolePending).toBe(true);

		await act(async () => {
			answer(teamWith(['lead', 'ana']));
			first.resolve();
			await firstChange;
		});
		await waitFor(() => expect(mockEditOrganizationTeam).toHaveBeenCalledTimes(2));
		expect(sentRoster(1).managerIds).toEqual(['employee-lead', 'employee-ana', 'employee-cy']);
		expect(sentRoster(1).memberIds).toEqual(KEYS.map((key) => `employee-${key}`));

		await act(async () => {
			answer(teamWith(['lead', 'ana', 'cy']));
			second.resolve();
			await secondChange;
		});
		expect(mockEditOrganizationTeam).toHaveBeenCalledTimes(2);
	});

	it('runs the next write after a refused one, from the team as it still is', async () => {
		const { view } = renderMembers();
		const first = deferred();
		mockEditOrganizationTeam.mockReturnValueOnce(first.promise).mockResolvedValueOnce(undefined);
		jest.spyOn(console, 'error').mockImplementation(() => undefined);

		let firstChange: Promise<void> = Promise.resolve();
		let secondChange: Promise<void> = Promise.resolve();
		act(() => {
			firstChange = view.result.current.changeRole('row-ana', 'manager');
			secondChange = view.result.current.changeRole('row-cy', 'manager');
		});
		await waitFor(() => expect(mockEditOrganizationTeam).toHaveBeenCalledTimes(1));

		await act(async () => {
			first.reject(new Error('Refused'));
			await firstChange;
			await secondChange;
		});
		expect(mockEditOrganizationTeam).toHaveBeenCalledTimes(2);
		expect(sentRoster(1).managerIds).toEqual(['employee-lead', 'employee-cy']);
		expect(view.result.current.rows.find((row) => row.id === 'row-ana')?.role).toBe('member');
	});

	it('removes a member after a role change in flight, keeping that change', async () => {
		const { view, answer } = renderMembers();
		const first = deferred();
		mockEditOrganizationTeam.mockReturnValueOnce(first.promise).mockResolvedValueOnce(undefined);

		let roleChange: Promise<void> = Promise.resolve();
		let removal: Promise<void> = Promise.resolve();
		act(() => {
			roleChange = view.result.current.changeRole('row-ana', 'manager');
			removal = view.result.current.removeMember('row-bo');
		});
		await waitFor(() => expect(mockEditOrganizationTeam).toHaveBeenCalledTimes(1));

		await act(async () => {
			answer(teamWith(['lead', 'ana']));
			first.resolve();
			await roleChange;
			await removal;
		});
		expect(mockEditOrganizationTeam).toHaveBeenCalledTimes(2);
		expect(sentRoster(1)).toEqual(
			expect.objectContaining({
				memberIds: ['employee-lead', 'employee-ana', 'employee-cy'],
				managerIds: ['employee-lead', 'employee-ana']
			})
		);
	});
});
