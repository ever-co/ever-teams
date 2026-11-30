'use client';

import { useCallback, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useLocalStorageState } from '@/core/hooks/common/use-local-storage-state';
import { useWorkspaceWeekPeriod } from '@/core/hooks/common/use-workspace-week-period';
import { useWorkspaceWeekStart } from '@/core/hooks/common/use-workspace-week-start';
import { getOrganizationIdCookie } from '@/core/lib/helpers/cookies';
import { type Period, periodOfPreset, type WeekStart } from '@/core/lib/utils/dashboard-period';
import {
	BUDGET_FILTERS_STORAGE_KEY,
	BUDGET_PROJECT_PARAM,
	budgetFiguresOf,
	budgetFiltersFromStorage,
	budgetPeriodFromStorage,
	budgetScopeFromStorage,
	budgetFiltersOfLink,
	budgetGroupsOf,
	budgetLanesOf,
	budgetTotalsOf,
	EMPTY_BUDGET_FILTERS,
	filteredBudgetRowsOf,
	hasBudgetFilters,
	portfolioMetersOf,
	projectNamesByIdOf,
	sameOrganizationStoredOf,
	storedBudgetPeriodOf,
	unbudgetedRowsOf,
	type BudgetFilterField,
	type BudgetFilters,
	type BudgetScope,
	type StoredBudgetFilters
} from '@/core/lib/utils/dashboards/project-budget';
import { useProjectBudgetRows } from './use-project-budget-rows';

export type { ProjectBudgetShown } from '@/core/lib/utils/dashboards/project-budget';

function uniqueValuesOf<T extends string>(values: ReadonlyArray<T>): T[] {
	return [...new Set(values)];
}

function linkedFiltersOf(linkedProjectId: string | null | undefined): BudgetFilters | null {
	const hasLink = Boolean(linkedProjectId?.trim());
	if (!hasLink) {
		return null;
	}
	return budgetFiltersOfLink(linkedProjectId);
}

export function useProjectBudgetReport({
	unnamedLabel,
	hiddenLabel
}: Readonly<{ unnamedLabel: string; hiddenLabel?: string }>) {
	const searchParams = useSearchParams();
	const linkedProjectId = searchParams?.get(BUDGET_PROJECT_PARAM);

	const organizationId = getOrganizationIdCookie();
	const [storedFilters, setStoredFilters] = useLocalStorageState<unknown>(BUDGET_FILTERS_STORAGE_KEY, null);
	const weekStart = useWorkspaceWeekStart();

	// The scope and the period last used in this organization (#3179); the period follows the workspace's week start
	const [scope, setScopeState] = useState<BudgetScope>(
		() => budgetScopeFromStorage(storedFilters, organizationId) ?? 'whole'
	);
	const [storedAtOpen] = useState(() => storedFilters);
	const defaultPeriodOf = useCallback(
		(start: WeekStart) =>
			budgetPeriodFromStorage(storedAtOpen, organizationId, start) ?? periodOfPreset('thisMonth', start),
		[organizationId, storedAtOpen]
	);
	const [period, setPeriodState] = useWorkspaceWeekPeriod(defaultPeriodOf);
	// A link to one project opens on it; otherwise the report opens on the filters last used in this organization
	const [pickedFilters, setPickedFilters] = useState<BudgetFilters | null>(() => linkedFiltersOf(linkedProjectId));
	const savedFilters = useMemo(
		() => budgetFiltersFromStorage(storedFilters, organizationId),
		[organizationId, storedFilters]
	);
	const filters = pickedFilters ?? savedFilters;

	const budgets = useProjectBudgetRows({
		scope,
		period,
		unnamedLabel,
		hiddenLabel,
		followsLiveTime: true,
		isEnabled: true
	});
	const { shown, organizationProjects } = budgets;

	const allRows = shown?.rows;
	const visibleRows = useMemo(() => filteredBudgetRowsOf(allRows ?? [], filters), [allRows, filters]);
	const groups = useMemo(() => budgetGroupsOf(visibleRows), [visibleRows]);
	const totals = useMemo(() => budgetTotalsOf(visibleRows), [visibleRows]);
	const figures = useMemo(() => budgetFiguresOf(visibleRows, totals), [totals, visibleRows]);
	const lanes = useMemo(() => budgetLanesOf(groups), [groups]);
	const hasBoardRows = useMemo(() => lanes.some((lane) => lane.rows.length > 0), [lanes]);
	const unbudgetedRows = useMemo(() => unbudgetedRowsOf(groups), [groups]);
	const portfolio = useMemo(() => portfolioMetersOf(visibleRows, totals), [totals, visibleRows]);
	const projectNames = useMemo(() => projectNamesByIdOf(organizationProjects), [organizationProjects]);

	const filterOptions = useMemo(() => {
		const rows = allRows ?? [];
		return {
			projects: rows.map((row) => row.project),
			budgetTypes: uniqueValuesOf(rows.map((row) => row.budgetType)),
			risks: uniqueValuesOf(rows.map((row) => row.risk))
		};
	}, [allRows]);

	const hasBudgetedProject = useMemo(() => {
		const rows = allRows ?? [];
		return rows.some((row) => row.hasBudget);
	}, [allRows]);

	const isFiltered = hasBudgetFilters(filters);

	const saveSettings = useCallback(
		(change: Omit<StoredBudgetFilters, 'organizationId'>) => {
			if (!organizationId) {
				return;
			}
			setStoredFilters((previous: unknown) => {
				const saved = sameOrganizationStoredOf(previous, organizationId);
				const next: StoredBudgetFilters = { ...saved, ...change, organizationId };
				return next;
			});
		},
		[organizationId, setStoredFilters]
	);

	const applyFilters = useCallback(
		(next: BudgetFilters) => {
			setPickedFilters(next);
			saveSettings({ filters: next });
		},
		[saveSettings]
	);

	const setScope = useCallback(
		(next: BudgetScope) => {
			setScopeState(next);
			saveSettings({ scope: next });
		},
		[saveSettings]
	);

	const setPeriod = useCallback(
		(next: Period) => {
			setPeriodState(next);
			saveSettings({ period: storedBudgetPeriodOf(next, weekStart) });
		},
		[saveSettings, setPeriodState, weekStart]
	);

	const setFilter = useCallback(
		(field: BudgetFilterField, values: string[]) => {
			applyFilters({ ...filters, [field]: values });
		},
		[applyFilters, filters]
	);

	const removeFilter = useCallback(
		(field: BudgetFilterField, value: string) => {
			const remaining = filters[field].filter((picked) => picked !== value);
			applyFilters({ ...filters, [field]: remaining });
		},
		[applyFilters, filters]
	);

	const clearFilters = useCallback(() => applyFilters(EMPTY_BUDGET_FILTERS), [applyFilters]);

	return {
		scope,
		setScope,
		period,
		setPeriod,
		requestPeriod: budgets.requestPeriod,
		filters,
		setFilter,
		removeFilter,
		clearFilters,
		isFiltered,
		filterOptions,
		projectNames,
		shown,
		visibleRows,
		groups,
		totals,
		figures,
		lanes,
		hasBoardRows,
		unbudgetedRows,
		portfolio,
		hasBudgetedProject,
		isLoading: budgets.isLoading,
		isUpdating: budgets.isUpdating,
		showsError: budgets.showsError,
		showsProjectsError: budgets.showsProjectsError,
		refetch: budgets.refetch,
		refetchProjects: budgets.refetchProjects
	};
}

export type ProjectBudgetReportState = ReturnType<typeof useProjectBudgetReport>;
