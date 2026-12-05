/**
 * @jest-environment jsdom
 */
/**
 * Nothing on the "add member / invite" path is refused or disabled because of the member count.
 *
 * A workspace far over its licence (500 members, a licence for 25), with that answer already in the cache
 * and the route ready to repeat it: whoever may invite is still offered the action, and the invitation is
 * still sent, as it is in a workspace without any licence answer. The invite path does not even ask.
 * (`test/architecture/licence-suggests-only.test.ts` proves the same by reading the sources.)
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { parseLicenceSummary } from '@/core/lib/licence/licence-suggestions';
import { queryKeys } from '@/core/query/keys';

const mockInviteByEmails = jest.fn();
const mockUser = {
	id: 'user-1',
	tenantId: 'tenant-1',
	role: { name: 'ADMIN' },
	employee: { organizationId: 'organization-1' }
};
let mockActiveTeam: Record<string, unknown> | null = null;

jest.mock('@/core/services/client/api/organizations/teams/invites', () => ({
	inviteService: {
		inviteByEmails: (...args: unknown[]) => mockInviteByEmails(...args),
		resendTeamInvitations: jest.fn()
	}
}));
jest.mock('@/core/lib/helpers/cookies', () => ({
	getActiveTeamIdCookie: () => 'team-1'
}));
jest.mock('@/core/hooks/queries/user-user.query', () => ({
	useUserQuery: () => ({ data: mockUser })
}));
jest.mock('@/core/hooks/invitations/use-invitation-invalidation', () => ({
	useInvitationInvalidation: () => ({ invalidateTeamInvitations: jest.fn() })
}));
jest.mock('@/core/hooks/roles/use-my-role-permissions-query', () => ({
	useMyRolePermissionsQuery: () => ({ myPermissions: [] })
}));
jest.mock('jotai', () => ({
	useAtomValue: () => mockActiveTeam,
	useSetAtom: () => jest.fn()
}));
jest.mock('@/core/stores', () => ({
	activeTeamState: Symbol('active-team'),
	isTeamManagerState: Symbol('is-team-manager')
}));

import { useCanInviteToActiveTeam } from '@/core/hooks/invitations/use-can-invite-to-active-team';
import { useSendTeamInvitation } from '@/core/hooks/invitations/use-send-team-invitation';

/** 500 members on a licence for 25. */
const FAR_OVER = {
	selfHosted: true,
	connectAvailable: true,
	connected: true,
	licence: { ids: [], planCode: 'team', tier: 'team', status: 'valid' },
	members: { used: 500, employees: 480, agents: 20, covered: 25 },
	state: 'over',
	notice: { kind: 'over_licence', members: 500, covered: 25, extra: 475 },
	pricing: { includedMembers: 25, additionalMemberMonthlyUsd: 5 },
	links: { connect: '', addMembers: 'https://app.ever.co/billing', pricing: 'https://ever.team/pricing' }
};

const ORIGINAL_FETCH = global.fetch;
let fetchMock: jest.Mock;
let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
	return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
	mockInviteByEmails.mockReset();
	mockInviteByEmails.mockResolvedValue({ items: [], total: 1 });
	mockActiveTeam = {
		id: 'team-1',
		createdByUserId: 'someone-else',
		members: [{ employee: { userId: 'user-1' }, isManager: true }]
	};
	client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
	// The answer is known to the app, and the route would say it again to anyone who asked
	client.setQueryData(queryKeys.licence.summary('tenant-1', 'user-1'), parseLicenceSummary(FAR_OVER));
	fetchMock = jest.fn(async () => new Response(JSON.stringify(FAR_OVER), { status: 200 }));
	global.fetch = fetchMock as unknown as typeof fetch;
});

afterEach(() => {
	global.fetch = ORIGINAL_FETCH;
});

describe('a workspace far over its licence', () => {
	it('still offers the invite action to whoever may invite', () => {
		const { result } = renderHook(() => useCanInviteToActiveTeam(), { wrapper });

		expect(result.current).toBe(true);
	});

	it('still sends the invitation, for one person or for many at once', async () => {
		const { result } = renderHook(() => useSendTeamInvitation(), { wrapper });
		const many = Array.from({ length: 40 }, (_, index) => `person-${index}@acme.test`);

		await act(async () => {
			await result.current.inviteUsers(['new@acme.test']);
			await result.current.inviteUsers(many, 'role-1', { isTeamManager: true });
		});

		expect(mockInviteByEmails).toHaveBeenCalledTimes(2);
		expect(mockInviteByEmails).toHaveBeenNthCalledWith(1, {
			emails: ['new@acme.test'],
			organizationId: 'organization-1',
			teamId: 'team-1',
			roleId: undefined,
			isTeamManager: undefined
		});
		expect(mockInviteByEmails.mock.calls[1][0].emails).toHaveLength(40);
	});

	it('is not even asked about on the way: inviting reads no licence answer', async () => {
		const can = renderHook(() => useCanInviteToActiveTeam(), { wrapper });
		const send = renderHook(() => useSendTeamInvitation(), { wrapper });

		await act(async () => {
			await send.result.current.inviteUsers(['new@acme.test']);
		});

		expect(can.result.current).toBe(true);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('invites exactly as a workspace with no licence answer does', async () => {
		const over = renderHook(() => useSendTeamInvitation(), { wrapper });
		await act(async () => {
			await over.result.current.inviteUsers(['new@acme.test'], 'role-1');
		});
		const sentWhenOver = mockInviteByEmails.mock.calls[0];

		mockInviteByEmails.mockClear();
		client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
		const plain = renderHook(() => useSendTeamInvitation(), { wrapper });
		const canPlain = renderHook(() => useCanInviteToActiveTeam(), { wrapper });
		await act(async () => {
			await plain.result.current.inviteUsers(['new@acme.test'], 'role-1');
		});

		expect(mockInviteByEmails.mock.calls[0]).toEqual(sentWhenOver);
		expect(canPlain.result.current).toBe(true);
	});
});
