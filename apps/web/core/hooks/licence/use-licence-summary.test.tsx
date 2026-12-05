/**
 * @jest-environment jsdom
 */
/**
 * Who the licence summary is asked for: a signed-in workspace administrator, never on a demo deployment.
 * For everyone else not a single request is made.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { CLOUD_LICENCE_SUMMARY, parseLicenceSummary } from '@/core/lib/licence/licence-suggestions';

const mockRead = jest.fn();
let mockUser: { id: string; tenantId: string; role?: { name: string } | null } | undefined;
let mockToken: string | null;
let mockIsDemo = false;

jest.mock('@/core/services/client/api/licence/licence-summary.service', () => ({
	licenceSummaryService: { read: (...args: unknown[]) => mockRead(...args) }
}));
jest.mock('@/core/hooks/queries/user-user.query', () => ({
	useUserQuery: () => ({ data: mockUser })
}));
jest.mock('@/core/hooks/auth/use-reactive-access-token-cookie', () => ({
	useReactiveAccessTokenCookie: () => mockToken
}));
jest.mock('@/core/constants/config/constants', () => ({
	get IS_DEMO_MODE() {
		return mockIsDemo;
	}
}));

import { useLicenceSummary } from './use-licence-summary';

const OVER = parseLicenceSummary({
	selfHosted: true,
	connectAvailable: true,
	connected: true,
	licence: { ids: [], planCode: 'team', tier: 'team', status: 'valid' },
	members: { used: 27, employees: 25, agents: 2, covered: 25 },
	state: 'over',
	notice: { kind: 'over_licence', members: 27, covered: 25, extra: 2 },
	pricing: { includedMembers: 25, additionalMemberMonthlyUsd: 5 },
	links: { connect: '', addMembers: 'https://app.ever.co/billing', pricing: 'https://ever.team/pricing' }
});

function wrapper({ children }: { children: ReactNode }) {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));

beforeEach(() => {
	mockUser = { id: 'user-1', tenantId: 'tenant-1', role: { name: 'ADMIN' } };
	mockToken = 'person-token';
	mockIsDemo = false;
	mockRead.mockReset();
	mockRead.mockResolvedValue(OVER);
});

describe('useLicenceSummary', () => {
	it.each(['ADMIN', 'SUPER_ADMIN'])(
		'asks for a workspace administrator (%s) and answers the summary',
		async (role) => {
			mockUser = { id: 'user-1', tenantId: 'tenant-1', role: { name: role } };

			const { result } = renderHook(() => useLicenceSummary(), { wrapper });

			await waitFor(() => expect(result.current).not.toBeNull());
			expect(result.current).toEqual({ userId: 'user-1', summary: OVER });
			expect(mockRead).toHaveBeenCalledTimes(1);
		}
	);

	it.each(['EMPLOYEE', 'MANAGER', 'VIEWER', 'DATA_ENTRY', 'CANDIDATE', 'INTERVIEWER'])(
		'asks nothing for a %s, and shows them nothing',
		async (role) => {
			mockUser = { id: 'user-1', tenantId: 'tenant-1', role: { name: role } };

			const { result } = renderHook(() => useLicenceSummary(), { wrapper });
			await settle();

			expect(result.current).toBeNull();
			expect(mockRead).not.toHaveBeenCalled();
		}
	);

	it('asks nothing for a person without a role', async () => {
		mockUser = { id: 'user-1', tenantId: 'tenant-1', role: null };

		const { result } = renderHook(() => useLicenceSummary(), { wrapper });
		await settle();

		expect(result.current).toBeNull();
		expect(mockRead).not.toHaveBeenCalled();
	});

	it('asks nothing while nobody is signed in', async () => {
		mockUser = undefined;
		const { result } = renderHook(() => useLicenceSummary(), { wrapper });
		await settle();
		expect(result.current).toBeNull();

		mockUser = { id: 'user-1', tenantId: 'tenant-1', role: { name: 'ADMIN' } };
		mockToken = null;
		const signedOut = renderHook(() => useLicenceSummary(), { wrapper });
		await settle();

		expect(signedOut.result.current).toBeNull();
		expect(mockRead).not.toHaveBeenCalled();
	});

	it('asks nothing on a demo deployment, even for an administrator', async () => {
		mockIsDemo = true;

		const { result } = renderHook(() => useLicenceSummary(), { wrapper });
		await settle();

		expect(result.current).toBeNull();
		expect(mockRead).not.toHaveBeenCalled();
	});

	it('answers nothing when there is nothing to show (a refusal, a network error, an API without the route)', async () => {
		mockRead.mockResolvedValue(null);

		const { result } = renderHook(() => useLicenceSummary(), { wrapper });
		await waitFor(() => expect(mockRead).toHaveBeenCalledTimes(1));
		await settle();

		expect(result.current).toBeNull();
		// Not asked again: nothing is retried
		expect(mockRead).toHaveBeenCalledTimes(1);
	});

	it('answers nothing on a deployment Ever operates', async () => {
		mockRead.mockResolvedValue(CLOUD_LICENCE_SUMMARY);

		const { result } = renderHook(() => useLicenceSummary(), { wrapper });
		await waitFor(() => expect(mockRead).toHaveBeenCalledTimes(1));
		await settle();

		expect(result.current).toBeNull();
	});
});
