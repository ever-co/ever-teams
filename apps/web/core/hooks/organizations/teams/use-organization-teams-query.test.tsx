/** @jest-environment jsdom */

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Provider, createStore } from 'jotai';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';

import {
	activeTeamState,
	activeTeamIdState,
	isTeamMemberJustDeletedState,
	isTeamMemberState,
	organizationTeamsState
} from '@/core/stores';
import { queryKeys } from '@/core/query/keys';
import { LAST_WORKSPACE_AND_TEAM } from '@/core/constants/config/constants';
import { forgetTeamJustCreated, noteTeamJustCreated } from '@/core/lib/auth/just-created-team';

let mockUserId = 'user-a';

jest.mock('@/core/constants/config/constants', () => ({
	...jest.requireActual('@/core/constants/config/constants'),
	LAST_WORKSPACE_AND_TEAM: 'last-workspace-and-team'
}));
jest.mock('@/core/lib/helpers/cookies', () => ({
	ACCESS_TOKEN_REFRESHED_EVENT: 'ever-teams:access-token-refreshed',
	getAccessTokenCookie: () => 'token-a',
	getActiveTeamIdCookie: () => '',
	setActiveProjectIdCookie: jest.fn(),
	setActiveTeamIdCookie: jest.fn(),
	setOrganizationIdCookie: jest.fn()
}));
jest.mock('@/core/hooks/queries/user-user.query', () => ({
	useUserQuery: () => ({
		data: {
			id: mockUserId,
			tenantId: 'tenant-a',
			employee: { tenantId: 'tenant-a', organizationId: 'organization-a' }
		}
	})
}));
jest.mock('@/core/services/client/api/organizations/teams', () => ({
	organizationTeamService: {
		getOrganizationTeams: jest.fn(async () => ({ data: { items: [], total: 0 } })),
		getOrganizationTeam: jest.fn(async (id: string) => ({
			data: {
				id,
				name: 'Team A',
				organizationId: 'organization-a',
				tenantId: 'tenant-a',
				members: [],
				projects: []
			}
		}))
	}
}));
jest.mock('../../common/use-first-load', () => ({
	useFirstLoad: () => ({ firstLoadData: jest.fn() })
}));
jest.mock('../../common/use-sync-ref', () => {
	const React = require('react') as typeof import('react');
	return {
		useSyncRef: <T,>(value: T) => {
			const ref = React.useRef(value);
			ref.current = value;
			return ref;
		}
	};
});
jest.mock('./use-teams-state', () => ({
	useTeamsState: () => ({ setTeamsUpdate: jest.fn() }),
	useSetTeamsUpdate: () => jest.fn()
}));
jest.mock('@/core/lib/auth/token-organization', () => ({ syncTokenOrganization: jest.fn(async () => false) }));
jest.mock('../../users/use-settings', () => ({ useSettings: () => ({ updateAvatar: jest.fn() }) }));

import { useOrganizationTeamsQuery } from './use-organization-teams-query';
import { useScopeTransitionGuard } from '../../../components/layouts/app/use-scope-transition-guard';
const mockGetOrganizationTeams = jest.mocked(
	(jest.requireMock('@/core/services/client/api/organizations/teams') as any).organizationTeamService
		.getOrganizationTeams
);

describe('scoped organization-team ownership', () => {
	beforeEach(() => {
		jest.clearAllMocks();
		mockUserId = 'user-a';
	});

	it('marks a cold empty response as no-team on its first hydration', async () => {
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		const store = createStore();
		store.set(organizationTeamsState, []);
		store.set(activeTeamIdState, '');
		store.set(isTeamMemberState, true);
		store.set(isTeamMemberJustDeletedState, false);
		const wrapper = ({ children }: PropsWithChildren) => (
			<QueryClientProvider client={client}>
				<Provider store={store}>{children}</Provider>
			</QueryClientProvider>
		);

		const view = renderHook(
			() => {
				const owner = useOrganizationTeamsQuery({
					scope: {
						tenantId: 'tenant-a',
						organizationId: 'organization-a',
						userId: 'user-a',
						accessToken: 'token-a'
					}
				});
				useOrganizationTeamsQuery();
				return owner;
			},
			{ wrapper }
		);

		await waitFor(() => expect(mockGetOrganizationTeams).toHaveBeenCalledTimes(1));
		await waitFor(() => expect(store.get(isTeamMemberState)).toBe(false));
		expect(store.get(isTeamMemberJustDeletedState)).toBe(true);

		await act(async () => {
			client.setQueryData(queryKeys.organizationTeams.listByScope('tenant-a', 'organization-a', 'user-a'), {
				data: {
					items: [
						{
							id: 'team-a',
							name: 'Team A',
							organizationId: 'organization-a',
							tenantId: 'tenant-a',
							members: [],
							projects: []
						}
					],
					total: 1
				}
			});
		});

		await waitFor(() => expect(view.result.current.teams).toHaveLength(1));
		await waitFor(() => expect(store.get(isTeamMemberState)).toBe(true));
		expect(store.get(isTeamMemberJustDeletedState)).toBe(false);
	});

	it('drops user-owned team members across a same-organization credential switch', async () => {
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		const store = createStore();
		const listTeam = {
			id: 'team-a',
			name: 'Team A',
			organizationId: 'organization-a',
			tenantId: 'tenant-a',
			members: [],
			projects: []
		};
		store.set(organizationTeamsState, [
			{
				...listTeam,
				members: [{ id: 'member-user-a', employeeId: 'employee-a' } as any]
			} as any
		]);
		store.set(activeTeamIdState, 'team-a');

		let resolveUserB: ((response: { data: { items: (typeof listTeam)[]; total: number } }) => void) | undefined;
		const userBResponse = new Promise<{ data: { items: (typeof listTeam)[]; total: number } }>((resolve) => {
			resolveUserB = resolve;
		});
		mockGetOrganizationTeams.mockImplementation(({ scope }: any) =>
			scope.userId === 'user-a' ? Promise.resolve({ data: { items: [listTeam], total: 1 } }) : userBResponse
		);

		const wrapper = ({ children }: PropsWithChildren) => (
			<QueryClientProvider client={client}>
				<Provider store={store}>{children}</Provider>
			</QueryClientProvider>
		);
		const view = renderHook(
			({ userId }: { userId: string }) => {
				mockUserId = userId;
				const scope = {
					tenantId: 'tenant-a',
					organizationId: 'organization-a',
					teamId: 'team-a',
					userId,
					accessToken: `token-${userId}`
				};
				const owner = useOrganizationTeamsQuery({ scope });
				useScopeTransitionGuard(scope, true);
				return owner;
			},
			{ wrapper, initialProps: { userId: 'user-a' } }
		);

		await waitFor(() => expect(view.result.current.teams[0]?.members?.[0]?.id).toBe('member-user-a'));

		view.rerender({ userId: 'user-b' });

		expect(store.get(organizationTeamsState)).toEqual([]);
		expect(store.get(activeTeamIdState)).toBeNull();
		expect(store.get(activeTeamState)).toBeNull();

		await act(async () => {
			resolveUserB?.({ data: { items: [listTeam], total: 1 } });
		});

		await waitFor(() => expect(view.result.current.teams).toHaveLength(1));
		expect(view.result.current.teams[0]?.members).toEqual([]);
		expect(JSON.stringify(store.get(organizationTeamsState))).not.toContain('member-user-a');
	});

	it.each([
		["a member's new rate", { billRateValue: 40 }, { billRateValue: 55 }],
		[
			"a member's new workspace role",
			{ user: { id: 'user-ana', roleId: 'role-employee' } },
			{ user: { id: 'user-ana', roleId: 'role-admin' } }
		]
	])('shows %s once the team is read again, though the team itself did not change', async (_label, before, after) => {
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		const store = createStore();
		const teamWithEmployee = (employee: Record<string, unknown>) => ({
			id: 'team-a',
			name: 'Team A',
			organizationId: 'organization-a',
			tenantId: 'tenant-a',
			updatedAt: '2026-11-05T08:00:00.000Z',
			members: [{ id: 'member-ana', employeeId: 'employee-ana', employee: { id: 'employee-ana', ...employee } }],
			projects: []
		});
		mockGetOrganizationTeams.mockResolvedValue({ data: { items: [teamWithEmployee(before)], total: 1 } });
		const wrapper = ({ children }: PropsWithChildren) => (
			<QueryClientProvider client={client}>
				<Provider store={store}>{children}</Provider>
			</QueryClientProvider>
		);
		const scope = {
			tenantId: 'tenant-a',
			organizationId: 'organization-a',
			userId: 'user-a',
			accessToken: 'token-a'
		};
		const view = renderHook(() => useOrganizationTeamsQuery({ scope }), { wrapper });
		const employeeOfAna = () => view.result.current.teams[0]?.members?.[0]?.employee;

		await waitFor(() => expect(employeeOfAna()).toMatchObject(before));

		await act(async () => {
			client.setQueryData(queryKeys.organizationTeams.listByScope('tenant-a', 'organization-a', 'user-a'), {
				data: { items: [teamWithEmployee(after)], total: 1 }
			});
		});

		await waitFor(() => expect(employeeOfAna()).toMatchObject(after));
	});
});

describe('the active project cookie when the team is chosen', () => {
	const mockSetActiveProjectIdCookie = jest.mocked(
		(jest.requireMock('@/core/lib/helpers/cookies') as { setActiveProjectIdCookie: jest.Mock })
			.setActiveProjectIdCookie
	);

	beforeEach(() => {
		jest.clearAllMocks();
		mockUserId = 'user-a';
	});

	it.each([
		['the default project the team names', 'project-b', 'project-b'],
		['the first project when the team names none', undefined, 'project-a']
	])('keeps %s', async (_label, defaultProjectId, expectedProjectId) => {
		mockGetOrganizationTeams.mockResolvedValueOnce({
			data: {
				items: [
					{
						id: 'team-a',
						name: 'Team A',
						organizationId: 'organization-a',
						tenantId: 'tenant-a',
						members: [],
						defaultProjectId,
						projects: [{ id: 'project-a' }, { id: 'project-b' }]
					}
				],
				total: 1
			}
		} as never);
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		const store = createStore();
		store.set(organizationTeamsState, []);
		store.set(activeTeamIdState, '');
		const wrapper = ({ children }: PropsWithChildren) => (
			<QueryClientProvider client={client}>
				<Provider store={store}>{children}</Provider>
			</QueryClientProvider>
		);

		renderHook(
			() =>
				useOrganizationTeamsQuery({
					scope: {
						tenantId: 'tenant-a',
						organizationId: 'organization-a',
						userId: 'user-a',
						accessToken: 'token-a'
					}
				}),
			{ wrapper }
		);

		await waitFor(() => expect(mockSetActiveProjectIdCookie).toHaveBeenCalled());
		const cookieProjectIds = mockSetActiveProjectIdCookie.mock.calls.map(([projectId]) => projectId);
		expect(new Set(cookieProjectIds)).toEqual(new Set([expectedProjectId]));
	});

	it('follows a default project another manager changes, as soon as the team list brings it', async () => {
		const listTeam = {
			id: 'team-a',
			name: 'Team A',
			organizationId: 'organization-a',
			tenantId: 'tenant-a',
			members: [],
			defaultProjectId: 'project-a',
			projects: [{ id: 'project-a' }, { id: 'project-b' }]
		};
		mockGetOrganizationTeams.mockResolvedValueOnce({ data: { items: [listTeam], total: 1 } } as never);
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		const store = createStore();
		store.set(organizationTeamsState, []);
		store.set(activeTeamIdState, '');
		const wrapper = ({ children }: PropsWithChildren) => (
			<QueryClientProvider client={client}>
				<Provider store={store}>{children}</Provider>
			</QueryClientProvider>
		);
		renderHook(
			() =>
				useOrganizationTeamsQuery({
					scope: {
						tenantId: 'tenant-a',
						organizationId: 'organization-a',
						userId: 'user-a',
						accessToken: 'token-a'
					}
				}),
			{ wrapper }
		);
		await waitFor(() => expect(store.get(activeTeamState)?.defaultProjectId).toBe('project-a'));
		mockSetActiveProjectIdCookie.mockClear();

		await act(async () => {
			client.setQueryData(queryKeys.organizationTeams.listByScope('tenant-a', 'organization-a', 'user-a'), {
				data: { items: [{ ...listTeam, defaultProjectId: 'project-b' }], total: 1 }
			});
		});

		await waitFor(() => expect(store.get(activeTeamState)?.defaultProjectId).toBe('project-b'));
		expect(mockSetActiveProjectIdCookie).toHaveBeenCalledWith('project-b');
	});
});

/**
 * A team switch writes the team to local storage for this browser's next start. A browser that refuses its storage
 * (full, blocked) made that write throw after the cookies and the session's token had moved to the new team, and before
 * the tab's active team followed them (Greptile on #5345).
 */
describe('the team switch when the browser refuses its storage', () => {
	const mockCookieModule = jest.requireMock('@/core/lib/helpers/cookies') as {
		setActiveTeamIdCookie: jest.Mock;
		setOrganizationIdCookie: jest.Mock;
	};
	const mockSyncTokenOrganization = jest.mocked(
		(jest.requireMock('@/core/lib/auth/token-organization') as { syncTokenOrganization: jest.Mock })
			.syncTokenOrganization
	);
	const teamB = {
		id: 'team-b',
		name: 'Team B',
		organizationId: 'organization-b',
		tenantId: 'tenant-a',
		members: [],
		projects: []
	};

	beforeEach(() => {
		jest.clearAllMocks();
		mockUserId = 'user-a';
		window.localStorage.clear();
	});

	afterEach(() => jest.restoreAllMocks());

	const scopeA = { tenantId: 'tenant-a', organizationId: 'organization-a', userId: 'user-a', accessToken: 'token-a' };

	/** The tab opens with no team yet; the team list brings team B only, which the tab then switches to. */
	function renderTeams() {
		const store = createStore();
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		mockGetOrganizationTeams.mockResolvedValueOnce({ data: { items: [teamB], total: 1 } } as never);
		store.set(activeTeamIdState, '');
		store.set(organizationTeamsState, []);
		renderHook(() => useOrganizationTeamsQuery({ scope: scopeA }), {
			wrapper: ({ children }: PropsWithChildren) => (
				<Provider store={store}>
					<QueryClientProvider client={client}>{children}</QueryClientProvider>
				</Provider>
			)
		});
		return store;
	}

	it('switches the cookies, the session and the active team, and keeps the team for the next start', async () => {
		const store = renderTeams();

		await waitFor(() => expect(store.get(activeTeamIdState)).toBe('team-b'));
		expect(mockCookieModule.setActiveTeamIdCookie).toHaveBeenCalledWith('team-b');
		expect(mockCookieModule.setOrganizationIdCookie).toHaveBeenCalledWith('organization-b');
		expect(mockSyncTokenOrganization).toHaveBeenCalledWith('organization-b');
		expect(window.localStorage.getItem(LAST_WORKSPACE_AND_TEAM)).toBe('team-b');
	});

	it.each([
		[
			'full',
			() =>
				jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
					throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
				})
		],
		[
			'blocked',
			() =>
				jest.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
					throw new DOMException('Access is denied for this document.', 'SecurityError');
				})
		]
	])('still finishes the switch when the storage is %s', async (_label, refuseStorage) => {
		refuseStorage();
		const store = renderTeams();

		// The cookies, the session and the tab's active team all move to team B: none is left on the old team
		await waitFor(() => expect(store.get(activeTeamIdState)).toBe('team-b'));
		expect(mockCookieModule.setActiveTeamIdCookie).toHaveBeenCalledWith('team-b');
		expect(mockCookieModule.setOrganizationIdCookie).toHaveBeenCalledWith('organization-b');
		expect(mockSyncTokenOrganization).toHaveBeenCalledWith('organization-b');
	});
});

/**
 * Kofi creates Juniper Hall from the team menu while on Cedar Room (#5686). The team list cached before the creation
 * does not hold Juniper Hall yet; read then, it put Cedar Room back and saved it as his last team.
 */
describe('a team just created, missing from a list read before its creation', () => {
	const CEDAR_ROOM = {
		id: 'team-cedar',
		name: 'Cedar Room',
		organizationId: 'organization-a',
		tenantId: 'tenant-a',
		members: [],
		projects: []
	};

	const JUNIPER_HALL = { ...CEDAR_ROOM, id: 'team-juniper', name: 'Juniper Hall' };

	function renderShellOwner(activeTeamId: string, knownTeams: (typeof CEDAR_ROOM)[] = []) {
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		const store = createStore();
		store.set(organizationTeamsState, knownTeams);
		store.set(activeTeamIdState, activeTeamId);
		store.set(isTeamMemberState, true);
		store.set(isTeamMemberJustDeletedState, false);
		const wrapper = ({ children }: PropsWithChildren) => (
			<QueryClientProvider client={client}>
				<Provider store={store}>{children}</Provider>
			</QueryClientProvider>
		);
		const view = renderHook(
			() =>
				useOrganizationTeamsQuery({
					scope: {
						tenantId: 'tenant-a',
						organizationId: 'organization-a',
						userId: 'user-a',
						accessToken: 'token-a'
					}
				}),
			{ wrapper }
		);
		return { store, view };
	}

	beforeEach(() => {
		jest.clearAllMocks();
		mockUserId = 'user-a';
		forgetTeamJustCreated();
		mockGetOrganizationTeams.mockImplementation(async () => ({ data: { items: [CEDAR_ROOM], total: 1 } }));
	});

	afterEach(() => {
		forgetTeamJustCreated();
		mockGetOrganizationTeams.mockImplementation(async () => ({ data: { items: [], total: 0 } }));
	});

	it('keeps the new team active', async () => {
		noteTeamJustCreated('team-juniper');
		const { store, view } = renderShellOwner('team-juniper');

		await waitFor(() => expect(view.result.current.teams).toHaveLength(1));

		expect(store.get(activeTeamIdState)).toBe('team-juniper');
	});

	it("keeps the new team's record, so the bar still names it, until a list holds it", async () => {
		noteTeamJustCreated('team-juniper');
		const { store } = renderShellOwner('team-juniper', [CEDAR_ROOM, JUNIPER_HALL]);

		await waitFor(() => expect(mockGetOrganizationTeams).toHaveBeenCalled());
		await act(async () => undefined);

		expect(store.get(organizationTeamsState).map((team) => team.id)).toContain('team-juniper');
		expect(store.get(activeTeamState)?.id).toBe('team-juniper');
	});

	it('keeps a first team active when the list read before it was empty', async () => {
		mockGetOrganizationTeams.mockImplementation(async () => ({ data: { items: [], total: 0 } }));
		noteTeamJustCreated('team-juniper');
		const { store } = renderShellOwner('team-juniper', [JUNIPER_HALL]);

		await waitFor(() => expect(mockGetOrganizationTeams).toHaveBeenCalled());
		await act(async () => undefined);

		expect(store.get(activeTeamIdState)).toBe('team-juniper');
		expect(store.get(isTeamMemberState)).toBe(true);
		expect(store.get(isTeamMemberJustDeletedState)).toBe(false);
	});

	it('keeps a team created while a reload read the list', async () => {
		noteTeamJustCreated('team-juniper');
		const { store, view } = renderShellOwner('team-juniper', [CEDAR_ROOM, JUNIPER_HALL]);

		await act(async () => {
			await view.result.current.loadTeamsData();
		});

		expect(store.get(activeTeamIdState)).toBe('team-juniper');
		expect(store.get(isTeamMemberJustDeletedState)).toBe(false);
	});

	it('still moves to a listed team when the active one is gone and was not created here (#5120)', async () => {
		const { store } = renderShellOwner('team-gone');

		await waitFor(() => expect(store.get(activeTeamIdState)).toBe('team-cedar'));
	});
});
