/** @jest-environment jsdom */

/**
 * #3180, Reports > Project budget exports Excel beside CSV and PDF: the Excel file holds the CSV's rows and columns,
 * its figures kept as numbers a sheet can add up.
 */
import { renderHook } from '@testing-library/react';
import type { CsvColumn } from '@/core/lib/utils/dashboard-export';
import type { BudgetFigures, BudgetGroup, BudgetRow } from '@/core/lib/utils/dashboards/project-budget';
import { EProjectBudgetType } from '@/core/types/generics/enums/project';

const mockDownloadCsv = jest.fn();
const mockDownloadXlsx = jest.fn();

jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
jest.mock('@/core/hooks/common/use-workspace-locale', () => ({
	useWorkspaceLocale: () => ({ tag: 'en', dateFormat: null, numberFormat: null })
}));
jest.mock('@/core/hooks/organizations/rates/use-past-time-rule', () => ({ usePastTimeRule: () => null }));
jest.mock('@/core/lib/utils/dashboard-export', () => ({
	...jest.requireActual('@/core/lib/utils/dashboard-export'),
	downloadCsv: (...args: unknown[]) => mockDownloadCsv(...args),
	downloadXlsx: async (...args: unknown[]) => mockDownloadXlsx(...args)
}));

import { useProjectBudgetExportOptions } from './project-budget-export';

const ROW = {
	key: 'project-web',
	project: { id: 'project-web', name: 'Website' },
	budgetType: EProjectBudgetType.HOURS,
	currency: null,
	hasBudget: true,
	budget: 80,
	spent: 40,
	remaining: 40,
	share: 50,
	hasTime: true,
	risk: 'within'
} as unknown as BudgetRow;

const GROUPS: BudgetGroup[] = [{ risk: 'within', rows: [ROW] }];

const FIGURES = {
	overCount: 0,
	nearCount: 0,
	budgetedCount: 1,
	withoutBudgetCount: 0,
	hoursTotal: null,
	costTotals: [],
	hasCostRows: false
} as BudgetFigures;

const PERIOD = { from: new Date(2026, 10, 1), to: new Date(2026, 10, 30) };

async function runExport(key: string) {
	const { result } = renderHook(() =>
		useProjectBudgetExportOptions({ scope: 'period', period: PERIOD, groups: GROUPS, totals: [], figures: FIGURES })
	);
	const option = result.current.find((candidate) => candidate.key === key);
	await option?.run();
}

describe('the Project budget Excel file', () => {
	beforeEach(() => jest.clearAllMocks());

	it('is offered beside CSV and PDF', () => {
		const { result } = renderHook(() =>
			useProjectBudgetExportOptions({
				scope: 'period',
				period: PERIOD,
				groups: GROUPS,
				totals: [],
				figures: FIGURES
			})
		);

		expect(result.current.map((option) => option.key)).toEqual(['pdf', 'csv', 'xlsx']);
	});

	it("holds the CSV's rows and columns, figures as numbers, in a file named for the period", async () => {
		await runExport('csv');
		await runExport('xlsx');

		const [csvRows, csvColumns] = mockDownloadCsv.mock.calls[0];
		const [rows, columns, fileName] = mockDownloadXlsx.mock.calls[0];
		const headersOf = (list: CsvColumn<BudgetRow>[]) => list.map((column) => column.header);
		const spentColumn = (columns as CsvColumn<BudgetRow>[]).find(
			(column) => column.header === 'dashboard.projectBudget.COLUMN_SPENT'
		);
		expect(rows).toEqual(csvRows);
		expect(headersOf(columns)).toEqual(headersOf(csvColumns));
		expect(spentColumn?.valueOf(ROW)).toBe(40);
		expect(fileName).toBe('project-budget-2026-11-01-2026-11-30.xlsx');
	});
});
