/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { createStore, Provider } from 'jotai';
import { currentOrganizationState } from '@/core/stores/user/user-organizations';
import { EProjectBudgetType } from '@/core/types/generics/enums/project';
import { periodOfPreset } from '@/core/lib/utils/dashboard-period';
import { useProjectBudgetReport } from './use-project-budget-report';

const mockGetProjectBudgetReport = jest.fn();
const mockSearchParams = jest.fn();

const mockProjects = [
	{ id: 'p-1', name: 'Website', budgetType: EProjectBudgetType.HOURS, budget: 80 },
	{ id: 'p-2', name: 'Mobile app', budgetType: EProjectBudgetType.HOURS, budget: 10 },
	{ id: 'p-3', name: 'Archive' }
];

jest.mock('next/navigation', () => ({
	useSearchParams: () => mockSearchParams()
}));
jest.mock('@/core/services/client/api/timesheets/time-log-report.service', () => ({
	timeLogReportService: { getProjectBudgetReport: (...args: unknown[]) => mockGetProjectBudgetReport(...args) }
}));
jest.mock('@/core/hooks/organizations/projects/use-organization-projects-query', () => ({
	useOrganizationProjectsQuery: () => ({
		organizationProjects: mockProjects,
		getOrganizationProjectsLoading: false,
		isOrganizationProjectsError: false,
		refetchOrganizationProjects: () => undefined
	})
}));
jest.mock('@/core/lib/helpers/cookies', () => ({
	getTenantIdCookie: () => 'tenant-1',
	getOrganizationIdCookie: () => 'organization-1'
}));
jest.mock('@/core/lib/helpers/date-and-time', () => ({ getDefaultTimezone: () => 'UTC' }));

function reportOf(id: string, name: string, budget: number, spent: number) {
	return {
		project: { id, name },
		budgetType: EProjectBudgetType.HOURS,
		budget,
		spent,
		remainingBudget: 0,
		spentPercentage: 0
	};
}

const REPORTS = [reportOf('p-1', 'Website', 80, 40), reportOf('p-2', 'Mobile app', 10, 12.5)];

function renderReport(query: string) {
	mockSearchParams.mockReturnValue(new URLSearchParams(query));
	mockGetProjectBudgetReport.mockResolvedValue(REPORTS);
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	const store = createStore();
	store.set(currentOrganizationState, { currency: 'USD' } as never);
	const wrapper = ({ children }: PropsWithChildren) => (
		<Provider store={store}>
			<QueryClientProvider client={client}>{children}</QueryClientProvider>
		</Provider>
	);
	return renderHook(() => useProjectBudgetReport({ unnamedLabel: 'Unnamed' }), { wrapper });
}

function shownIdsOf(rows: ReadonlyArray<{ project: { id: string } }>) {
	return rows.map((row) => row.project.id);
}

const STORAGE_KEY = 'ever-teams-project-budget-filters';

describe('useProjectBudgetReport', () => {
	beforeEach(() => window.localStorage.clear());

	it('shows every project the report or a budget gives a row to, from one read', async () => {
		const { result } = renderReport('');

		await waitFor(() => expect(result.current.isLoading).toBe(false));

		expect(result.current.isFiltered).toBe(false);
		expect(shownIdsOf(result.current.visibleRows)).toEqual(['p-1', 'p-2']);
		expect(result.current.figures.overCount).toBe(1);
		expect(mockGetProjectBudgetReport).toHaveBeenCalledTimes(1);
	});

	it('narrows the rows to the projects picked in its filter, and shows them all again once cleared', async () => {
		const { result } = renderReport('');
		await waitFor(() => expect(result.current.isLoading).toBe(false));

		act(() => result.current.setFilter('projects', ['p-2']));
		expect(shownIdsOf(result.current.visibleRows)).toEqual(['p-2']);

		act(() => result.current.clearFilters());
		expect(shownIdsOf(result.current.visibleRows)).toEqual(['p-1', 'p-2']);
	});

	it('opens filtered on the project its address names', async () => {
		const { result } = renderReport('project=p-2');

		await waitFor(() => expect(result.current.isLoading).toBe(false));

		expect(result.current.filters.projects).toEqual(['p-2']);
		expect(result.current.isFiltered).toBe(true);
		expect(shownIdsOf(result.current.visibleRows)).toEqual(['p-2']);
		expect(result.current.figures.overCount).toBe(1);
	});

	it('shows every project again once that filter is cleared', async () => {
		const { result } = renderReport('project=p-2');
		await waitFor(() => expect(result.current.isLoading).toBe(false));

		act(() => result.current.clearFilters());

		expect(result.current.isFiltered).toBe(false);
		expect(shownIdsOf(result.current.visibleRows)).toEqual(['p-1', 'p-2']);
	});

	it('names every project of the organisation, for the chip of a project without a line', async () => {
		const { result } = renderReport('project=p-3');

		await waitFor(() => expect(result.current.isLoading).toBe(false));

		expect(result.current.visibleRows).toEqual([]);
		expect(result.current.projectNames).toEqual({ 'p-1': 'Website', 'p-2': 'Mobile app', 'p-3': 'Archive' });
	});

	it('opens on the filters last used in this organization (#3179)', async () => {
		const first = renderReport('');
		await waitFor(() => expect(first.result.current.isLoading).toBe(false));
		act(() => first.result.current.setFilter('projects', ['p-2']));
		first.unmount();

		const { result } = renderReport('');
		await waitFor(() => expect(result.current.isLoading).toBe(false));

		expect(result.current.filters.projects).toEqual(['p-2']);
		expect(shownIdsOf(result.current.visibleRows)).toEqual(['p-2']);
	});

	it('opens on every project after its filters were cleared', async () => {
		const first = renderReport('');
		await waitFor(() => expect(first.result.current.isLoading).toBe(false));
		act(() => first.result.current.setFilter('projects', ['p-2']));
		act(() => first.result.current.clearFilters());
		first.unmount();

		const { result } = renderReport('');
		await waitFor(() => expect(result.current.isLoading).toBe(false));

		expect(result.current.isFiltered).toBe(false);
		expect(shownIdsOf(result.current.visibleRows)).toEqual(['p-1', 'p-2']);
	});

	it('opens on the project a link names, over the saved filters, and keeps those saved', async () => {
		const saved = {
			organizationId: 'organization-1',
			filters: { projects: ['p-1'], budgetTypes: [], statuses: [] }
		};
		window.localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));

		const { result } = renderReport('project=p-2');
		await waitFor(() => expect(result.current.isLoading).toBe(false));

		expect(result.current.filters.projects).toEqual(['p-2']);
		expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null')).toEqual(saved);
	});

	it('ignores the filters saved in another organization', async () => {
		const saved = {
			organizationId: 'organization-2',
			filters: { projects: ['p-1'], budgetTypes: [], statuses: [] }
		};
		window.localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));

		const { result } = renderReport('');
		await waitFor(() => expect(result.current.isLoading).toBe(false));

		expect(result.current.isFiltered).toBe(false);
	});

	it('opens on the scope and the period last used, and keeps its saved filters (#3179)', async () => {
		const lastMonth = periodOfPreset('lastMonth', 1);
		const first = renderReport('');
		await waitFor(() => expect(first.result.current.isLoading).toBe(false));
		act(() => first.result.current.setFilter('projects', ['p-2']));
		act(() => first.result.current.setScope('period'));
		act(() => first.result.current.setPeriod(lastMonth));
		first.unmount();

		const { result } = renderReport('');
		await waitFor(() => expect(result.current.isLoading).toBe(false));

		expect(result.current.scope).toBe('period');
		expect(result.current.period).toEqual(lastMonth);
		expect(result.current.filters.projects).toEqual(['p-2']);
	});
});
