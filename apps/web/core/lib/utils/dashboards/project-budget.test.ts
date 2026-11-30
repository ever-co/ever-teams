import { EProjectBudgetType } from '@/core/types/generics/enums/project';
import { periodOfPreset } from '@/core/lib/utils/dashboard-period';
import type { TOrganizationProject } from '@/core/types/schemas';
import type { TProjectBudgetReport } from '@/core/types/schemas/timer/time-log-reports.schema';
import {
	BUDGET_PROJECT_PARAM,
	costNoteKeyOf,
	budgetFiltersFromStorage,
	budgetFiltersOfLink,
	budgetPeriodFromStorage,
	budgetScopeFromStorage,
	storedBudgetPeriodOf,
	budgetRowsOf,
	EMPTY_BUDGET_FILTERS,
	filteredBudgetRowsOf,
	projectBudgetPathOf,
	projectNamesByIdOf
} from './project-budget';

function projectOf(id: string, overrides: Partial<TOrganizationProject> = {}): TOrganizationProject {
	return { id, name: id, public: null, owner: null, code: null, ...overrides };
}

function reportOf(id: string, budgetType: EProjectBudgetType, budget: number, spent: number): TProjectBudgetReport {
	return { project: { id, name: id }, budgetType, budget, spent, remainingBudget: 0, spentPercentage: 0 };
}

function rowsOf(reports: TProjectBudgetReport[], projects: TOrganizationProject[]) {
	return budgetRowsOf({ reports, projects, organizationCurrency: 'EUR', unnamedLabel: 'Unnamed' });
}

describe('projectBudgetPathOf', () => {
	it('names the project in the address of the report', () => {
		expect(projectBudgetPathOf('p-1')).toBe('/reports/project-budget?project=p-1');
	});

	it('keeps an id with reserved characters as one value', () => {
		const path = projectBudgetPathOf('a&b=c');
		const query = path.split('?')[1];
		const params = new URLSearchParams(query);

		expect(params.get(BUDGET_PROJECT_PARAM)).toBe('a&b=c');
	});
});

describe('budgetFiltersOfLink', () => {
	it('filters the report on the project its link names', () => {
		expect(budgetFiltersOfLink('p-1')).toEqual({ projects: ['p-1'], budgetTypes: [], statuses: [] });
		expect(budgetFiltersOfLink('  p-1  ').projects).toEqual(['p-1']);
	});

	it('applies no filter when the link names no project', () => {
		expect(budgetFiltersOfLink(null)).toBe(EMPTY_BUDGET_FILTERS);
		expect(budgetFiltersOfLink(undefined)).toBe(EMPTY_BUDGET_FILTERS);
		expect(budgetFiltersOfLink('   ')).toBe(EMPTY_BUDGET_FILTERS);
	});

	it('leaves the project of the link alone on the report', () => {
		const rows = rowsOf(
			[reportOf('p-1', EProjectBudgetType.HOURS, 80, 40), reportOf('p-2', EProjectBudgetType.HOURS, 10, 2)],
			[]
		);
		const shown = filteredBudgetRowsOf(rows, budgetFiltersOfLink('p-2'));

		expect(shown.map((row) => row.project.id)).toEqual(['p-2']);
	});
});

describe('projectNamesByIdOf', () => {
	it('names the projects that have a name', () => {
		const names = projectNamesByIdOf([projectOf('p-1', { name: 'Website' }), projectOf('p-2', { name: '  ' })]);

		expect(names).toEqual({ 'p-1': 'Website' });
	});
});

describe('budgetRowsOf', () => {
	it('states the time of an hours project in hours, against its budget', () => {
		const [row] = rowsOf([reportOf('p-1', EProjectBudgetType.HOURS, 80, 60)], []);

		expect(row.budgetType).toBe(EProjectBudgetType.HOURS);
		expect(row.currency).toBeNull();
		expect(row.hasBudget).toBe(true);
		expect(row.hasTime).toBe(true);
		expect(row.share).toBe(75);
		expect(row.remaining).toBe(20);
		expect(row.verdict).toBe('within');
	});

	it('marks a project past its budget and counts what it is over by', () => {
		const [row] = rowsOf([reportOf('p-1', EProjectBudgetType.HOURS, 10, 12.5)], []);

		expect(row.verdict).toBe('over');
		expect(row.risk).toBe('over');
		expect(row.remaining).toBe(-2.5);
	});

	it('states a cost in the currency of the project, else of the organisation', () => {
		const projects = [projectOf('p-1', { currency: 'USD' }), projectOf('p-2')];
		const rows = rowsOf(
			[
				reportOf('p-1', EProjectBudgetType.COST, 4000, 1000),
				reportOf('p-2', EProjectBudgetType.COST, 4000, 1000)
			],
			projects
		);

		expect(rows.map((row) => row.currency)).toEqual(['USD', 'EUR']);
	});

	it('keeps a tracked project without a budget, with nothing to measure against', () => {
		const [row] = rowsOf([reportOf('p-1', EProjectBudgetType.HOURS, 0, 3)], []);

		expect(row.hasBudget).toBe(false);
		expect(row.risk).toBe('noBudget');
		expect(row.spent).toBe(3);
	});

	it('adds a budgeted project nobody tracked on, and leaves out one with neither time nor budget', () => {
		const projects = [projectOf('idle', { budgetType: EProjectBudgetType.HOURS, budget: 20 }), projectOf('bare')];
		const rows = rowsOf([], projects);

		expect(rows).toHaveLength(1);
		expect(rows[0].project.id).toBe('idle');
		expect(rows[0].hasTime).toBe(false);
		expect(rows[0].risk).toBe('noTime');
		expect(rows[0].spent).toBe(0);
	});
});

describe('costNoteKeyOf', () => {
	it('says a cost is each entry at its own rate where time keeps its rate (#5212), else at the current rate', () => {
		expect(costNoteKeyOf('keepsItsRate')).toBe('dashboard.projectBudget.COST_NOTE_STORED_RATES');
		expect(costNoteKeyOf('takesNewRate')).toBe('dashboard.projectBudget.COST_NOTE');
		expect(costNoteKeyOf(null)).toBe('dashboard.projectBudget.COST_NOTE');
	});
});

describe('budgetFiltersFromStorage', () => {
	it('gives back the filters an earlier visit saved in the same organization', () => {
		const stored = {
			organizationId: 'org-1',
			filters: { projects: ['p-1', 'p-2'], budgetTypes: [EProjectBudgetType.COST], statuses: ['over'] }
		};

		expect(budgetFiltersFromStorage(stored, 'org-1')).toEqual({
			projects: ['p-1', 'p-2'],
			budgetTypes: [EProjectBudgetType.COST],
			statuses: ['over']
		});
	});

	it("ignores filters saved in another organization, whose projects this one's report does not have", () => {
		const stored = { organizationId: 'org-2', filters: { projects: ['p-9'], budgetTypes: [], statuses: [] } };

		expect(budgetFiltersFromStorage(stored, 'org-1')).toEqual(EMPTY_BUDGET_FILTERS);
		expect(budgetFiltersFromStorage(stored, undefined)).toEqual(EMPTY_BUDGET_FILTERS);
	});

	it('drops what the report no longer knows, and anything that is not a saved filter', () => {
		const stored = {
			organizationId: 'org-1',
			filters: {
				projects: ['p-1', '', 7, 'p-1'],
				budgetTypes: ['days', EProjectBudgetType.HOURS],
				statuses: 'over'
			}
		};

		expect(budgetFiltersFromStorage(stored, 'org-1')).toEqual({
			projects: ['p-1'],
			budgetTypes: [EProjectBudgetType.HOURS],
			statuses: []
		});
		expect(budgetFiltersFromStorage('{broken', 'org-1')).toEqual(EMPTY_BUDGET_FILTERS);
		expect(budgetFiltersFromStorage({ organizationId: 'org-1', filters: null }, 'org-1')).toEqual(
			EMPTY_BUDGET_FILTERS
		);
	});
});

describe('the scope and period an earlier visit saved (#3179)', () => {
	const MONDAY = 1;
	const NOW = new Date(2026, 10, 30, 12, 0);

	it('gives back the scope saved in the same organization, and nothing from another one', () => {
		const stored = { organizationId: 'org-1', scope: 'period' };

		expect(budgetScopeFromStorage(stored, 'org-1')).toBe('period');
		expect(budgetScopeFromStorage(stored, 'org-2')).toBeNull();
		expect(budgetScopeFromStorage({ organizationId: 'org-1', scope: 'forever' }, 'org-1')).toBeNull();
	});

	it('keeps a preset as its name, so it moves with the calendar, and a custom range as its days', () => {
		const lastMonth = periodOfPreset('lastMonth', MONDAY, NOW);
		const custom = { from: new Date(2026, 10, 3), to: new Date(2026, 10, 12, 23, 59, 59, 999) };

		expect(storedBudgetPeriodOf(lastMonth, MONDAY, NOW)).toEqual({ preset: 'lastMonth' });
		expect(storedBudgetPeriodOf(custom, MONDAY, NOW)).toEqual({ from: '2026-11-03', to: '2026-11-12' });
	});

	it('reads a saved preset from today, and a saved range as whole days', () => {
		const january = new Date(2027, 0, 15, 9, 0);
		const preset = { organizationId: 'org-1', period: { preset: 'lastMonth' } };
		const range = { organizationId: 'org-1', period: { from: '2026-11-03', to: '2026-11-12' } };

		expect(budgetPeriodFromStorage(preset, 'org-1', MONDAY, january)).toEqual(
			periodOfPreset('lastMonth', MONDAY, january)
		);
		expect(budgetPeriodFromStorage(range, 'org-1', MONDAY)).toEqual({
			from: new Date(2026, 10, 3),
			to: new Date(2026, 10, 12, 23, 59, 59, 999)
		});
	});

	it('reads nothing from a period it cannot use', () => {
		const backwards = { organizationId: 'org-1', period: { from: '2026-11-12', to: '2026-11-03' } };
		const unknown = { organizationId: 'org-1', period: { preset: 'nextYear' } };
		const elsewhere = { organizationId: 'org-2', period: { preset: 'lastMonth' } };

		expect(budgetPeriodFromStorage(backwards, 'org-1', MONDAY)).toBeNull();
		expect(budgetPeriodFromStorage(unknown, 'org-1', MONDAY)).toBeNull();
		expect(budgetPeriodFromStorage(elsewhere, 'org-1', MONDAY)).toBeNull();
		expect(budgetPeriodFromStorage({ organizationId: 'org-1' }, 'org-1', MONDAY)).toBeNull();
	});
});
