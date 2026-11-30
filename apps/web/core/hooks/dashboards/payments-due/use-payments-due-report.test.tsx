/** @jest-environment jsdom */

/**
 * Reports > Payments due keeps the previous result on screen while a new filter is read. Until the new answer comes,
 * the page is told the rows it shows belong to the previous selection, so an export cannot hold them under the new
 * filter.
 */
import type { PropsWithChildren } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { createStore, Provider } from 'jotai';
import { organizationTeamsState } from '@/core/stores/teams/organization-team';
import { currentOrganizationState } from '@/core/stores/user/user-organizations';
import { usePaymentsDueReport } from './use-payments-due-report';

const mockGetOwedAmountReport = jest.fn();

jest.mock('@/core/services/client/api/timesheets/time-log-report.service', () => ({
	timeLogReportService: { getOwedAmountReport: (...args: unknown[]) => mockGetOwedAmountReport(...args) }
}));
jest.mock('@/core/hooks/roles/use-my-role-permissions-query', () => ({
	useMyRolePermissionsQuery: () => ({ myPermissions: [] })
}));
jest.mock('@/core/hooks/organizations/rates/use-rates', () => ({
	useEmployeePayRates: () => ({ rates: new Map(), pendingIds: new Set() })
}));
jest.mock('@/core/hooks/common/use-workspace-locale', () => ({ useWorkspaceLocale: () => 'en' }));
jest.mock('@/core/hooks/common/use-workspace-week-start', () => ({ useWorkspaceWeekStart: () => 1 }));
jest.mock('@/core/lib/helpers/cookies', () => ({
	getTenantIdCookie: () => 'tenant-1',
	getOrganizationIdCookie: () => 'organization-1'
}));
jest.mock('@/core/lib/helpers/date-and-time', () => ({ getDefaultTimezone: () => 'UTC' }));

const TEAM = { id: 'team-1', name: 'Design', members: [{ employeeId: 'employee-ana', employee: { fullName: 'Ana' } }] };

function renderReport() {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	const store = createStore();
	store.set(organizationTeamsState, [TEAM] as never);
	store.set(currentOrganizationState, { currency: 'USD' } as never);
	const wrapper = ({ children }: PropsWithChildren) => (
		<Provider store={store}>
			<QueryClientProvider client={client}>{children}</QueryClientProvider>
		</Provider>
	);
	return renderHook(() => usePaymentsDueReport({ unnamedLabel: 'Unnamed' }), { wrapper });
}

describe('usePaymentsDueReport while a new filter is read', () => {
	it('says the rows on screen belong to the previous selection until the filtered answer comes', async () => {
		let answerFiltered: (days: unknown[]) => void = () => undefined;
		mockGetOwedAmountReport.mockResolvedValueOnce([]);
		mockGetOwedAmountReport.mockReturnValueOnce(
			new Promise((resolve) => {
				answerFiltered = resolve;
			})
		);

		const { result } = renderReport();
		await waitFor(() => expect(result.current.isLoading).toBe(false));
		expect(result.current.showsPreviousSelection).toBe(false);

		act(() => result.current.setFilter('projects', ['project-web']));
		await waitFor(() => expect(mockGetOwedAmountReport).toHaveBeenCalledTimes(2));

		expect(mockGetOwedAmountReport.mock.calls[1][0].projectIds).toEqual(['project-web']);
		expect(result.current.showsPreviousSelection).toBe(true);

		await act(async () => answerFiltered([]));
		await waitFor(() => expect(result.current.showsPreviousSelection).toBe(false));
	});
});
