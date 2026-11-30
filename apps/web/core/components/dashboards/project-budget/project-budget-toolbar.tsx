'use client';

import { type ReactNode, useCallback, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { SegmentedControl } from '@/core/components/common/segmented-control';
import { AppliedPropertyFilters } from '@/core/components/dashboards/kit/applied-property-filters';
import { Clock, DollarCircle, Folder, StatusCircle, Wallet } from '@/core/components/icons';
import {
	PropertyFilterMenu,
	type PropertyFilterCategory,
	type PropertyFilterOption
} from '@/core/components/tasks/property-filter-menu';
import { EProjectBudgetType } from '@/core/types/generics/enums/project';
import {
	BUDGET_RISKS,
	type BudgetFilterField,
	type BudgetFilters,
	type BudgetProject,
	type BudgetRisk,
	type BudgetScope
} from '@/core/lib/utils/dashboards/project-budget';
import { ProjectMark, riskLabelKeyOf, RiskDot, typeTextOf } from './budget-cells';

type Translate = ReturnType<typeof useTranslations>;

export function BudgetScopeControl({
	scope,
	onScopeChange
}: Readonly<{ scope: BudgetScope; onScopeChange: (scope: BudgetScope) => void }>) {
	const t = useTranslations();
	const items = [
		{ value: 'whole' as const, label: t('dashboard.projectBudget.SCOPE_WHOLE') },
		{ value: 'period' as const, label: t('dashboard.projectBudget.SCOPE_PERIOD') }
	];
	return (
		<SegmentedControl<BudgetScope>
			items={items}
			value={scope}
			onValueChange={onScopeChange}
			ariaLabel={t('dashboard.projectBudget.SCOPE_LABEL')}
		/>
	);
}

export interface BudgetFilterOptions {
	projects: ReadonlyArray<BudgetProject>;
	budgetTypes: ReadonlyArray<EProjectBudgetType>;
	risks: ReadonlyArray<BudgetRisk>;
}

function byName(first: PropertyFilterOption, second: PropertyFilterOption) {
	const firstName = first.name ?? '';
	const secondName = second.name ?? '';
	return firstName.localeCompare(secondName);
}

function projectOptionsOf(projects: ReadonlyArray<BudgetProject>): PropertyFilterOption[] {
	const options = projects.map((project) => ({
		value: project.id,
		name: project.name,
		icon: <ProjectMark project={project} className="size-4" />
	}));
	options.sort(byName);
	return options;
}

function budgetTypeIconOf(budgetType: EProjectBudgetType): ReactNode {
	if (budgetType === EProjectBudgetType.HOURS) {
		return <Clock />;
	}
	return <DollarCircle />;
}

const BUDGET_TYPE_ORDER: ReadonlyArray<EProjectBudgetType> = [EProjectBudgetType.HOURS, EProjectBudgetType.COST];

function budgetTypeOptionsOf(budgetTypes: ReadonlyArray<EProjectBudgetType>, t: Translate): PropertyFilterOption[] {
	const present = BUDGET_TYPE_ORDER.filter((budgetType) => budgetTypes.includes(budgetType));
	return present.map((budgetType) => ({
		value: budgetType,
		name: typeTextOf({ budgetType, currency: null }, t),
		icon: budgetTypeIconOf(budgetType)
	}));
}

function riskOptionsOf(risks: ReadonlyArray<BudgetRisk>, scope: BudgetScope, t: Translate): PropertyFilterOption[] {
	const present = BUDGET_RISKS.filter((risk) => risks.includes(risk));
	return present.map((risk) => ({
		value: risk,
		name: t(riskLabelKeyOf(risk, scope)),
		icon: (
			<span className="flex size-4 items-center justify-center">
				<RiskDot risk={risk} />
			</span>
		)
	}));
}

function useBudgetFilterCategories(options: BudgetFilterOptions, scope: BudgetScope) {
	const t = useTranslations();
	return useMemo<PropertyFilterCategory<BudgetFilterField>[]>(
		() => [
			{
				field: 'projects',
				keepsCase: true,
				icon: <Folder />,
				label: t('dashboard.projectBudget.FILTER_PROJECTS'),
				options: projectOptionsOf(options.projects)
			},
			{
				field: 'budgetTypes',
				keepsCase: true,
				icon: <Wallet />,
				label: t('dashboard.projectBudget.FILTER_BUDGET_TYPE'),
				options: budgetTypeOptionsOf(options.budgetTypes, t)
			},
			{
				field: 'statuses',
				keepsCase: true,
				icon: <StatusCircle />,
				label: t('dashboard.projectBudget.FILTER_STATUS'),
				options: riskOptionsOf(options.risks, scope, t)
			}
		],
		[options, scope, t]
	);
}

function pickedNamesOf(category: PropertyFilterCategory<BudgetFilterField> | undefined, values: string[]) {
	const pickedNames: Record<string, string> = {};
	for (const option of category?.options ?? []) {
		const isPicked = values.includes(option.value);
		if (isPicked) {
			pickedNames[option.value] = option.name ?? option.value;
		}
	}
	return pickedNames;
}

/**
 * The filter menu and the chips of what it applies. Filters narrow the loaded projects on the page, so picking one
 * is instant; a project picked in one scope keeps its name on its chip in a scope where it has no row, and so does
 * the project a link to the report names (`projectNames`: every project of the organisation by id).
 */
export function useBudgetFilterControls({
	filters,
	options,
	projectNames,
	scope,
	onChange,
	onRemove,
	onClear
}: Readonly<{
	filters: BudgetFilters;
	options: BudgetFilterOptions;
	projectNames: Readonly<Record<string, string>>;
	scope: BudgetScope;
	onChange: (field: BudgetFilterField, values: string[]) => void;
	onRemove: (field: BudgetFilterField, value: string) => void;
	onClear: () => void;
}>) {
	const t = useTranslations();
	const categories = useBudgetFilterCategories(options, scope);
	const [knownNames, setKnownNames] = useState<Record<string, string>>({});

	const handleChange = useCallback(
		(field: BudgetFilterField, values: string[]) => {
			const category = categories.find((candidate) => candidate.field === field);
			const pickedNames = pickedNamesOf(category, values);
			setKnownNames((current) => ({ ...current, ...pickedNames }));
			onChange(field, values);
		},
		[categories, onChange]
	);

	const chipNames = useMemo(() => ({ ...projectNames, ...knownNames }), [knownNames, projectNames]);
	const removeLabelOf = useCallback(
		(name: string) => t('dashboard.projectBudget.REMOVE_FILTER', { value: name }),
		[t]
	);

	const menu = (
		<PropertyFilterMenu categories={categories} selection={filters} onChange={handleChange} onClear={onClear} />
	);

	const chips = (
		<AppliedPropertyFilters
			categories={categories}
			selection={filters}
			knownNames={chipNames}
			removeLabelOf={removeLabelOf}
			onRemove={onRemove}
			onClear={onClear}
		/>
	);

	return { menu, chips };
}
