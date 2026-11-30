'use client';

import { useTranslations } from 'next-intl';
import { X } from '@/core/components/icons';
import type {
	PropertyFilterCategory,
	PropertyFilterOption,
	PropertyFilterSelection
} from '@/core/components/tasks/property-filter-menu';

interface AppliedFilter<F extends string> {
	field: F;
	value: string;
	fieldLabel: string;
	name: string;
	icon: PropertyFilterOption['icon'];
}

function appliedFiltersOf<F extends string>(
	selection: PropertyFilterSelection<F>,
	categories: ReadonlyArray<PropertyFilterCategory<F>>,
	knownNames: Readonly<Record<string, string>>
): AppliedFilter<F>[] {
	const applied: AppliedFilter<F>[] = [];
	for (const category of categories) {
		for (const value of selection[category.field] ?? []) {
			const option = category.options.find((candidate) => candidate.value === value);
			const name = option?.name ?? knownNames[value] ?? value;
			applied.push({ field: category.field, value, fieldLabel: category.label, name, icon: option?.icon });
		}
	}
	return applied;
}

const NO_KNOWN_NAMES: Readonly<Record<string, string>> = {};

/**
 * A report's applied filters, one chip each under its toolbar ("Members: Ana", "Projects: Website"), named by the same
 * categories as the report's filter menu, with Clear filters at the end. Nothing is drawn while no filter applies.
 * `knownNames` names a picked value the menu no longer lists; `removeLabelOf` gives a report its own remove label.
 */
export function AppliedPropertyFilters<F extends string>({
	categories,
	selection,
	knownNames = NO_KNOWN_NAMES,
	removeLabelOf,
	onRemove,
	onClear
}: Readonly<{
	categories: ReadonlyArray<PropertyFilterCategory<F>>;
	selection: PropertyFilterSelection<F>;
	knownNames?: Readonly<Record<string, string>>;
	removeLabelOf?: (name: string) => string;
	onRemove: (field: F, value: string) => void;
	onClear: () => void;
}>) {
	const t = useTranslations();
	const applied = appliedFiltersOf(selection, categories, knownNames);
	const hasApplied = applied.length > 0;
	if (!hasApplied) {
		return null;
	}
	const defaultRemoveLabelOf = (name: string) => t('dashboard.timesheets.REMOVE_FILTER', { value: name });
	const labelOf = removeLabelOf ?? defaultRemoveLabelOf;
	return (
		<div className="flex min-w-0 flex-wrap items-center gap-1.5 pb-3">
			{applied.map((filter) => (
				<span
					key={`${filter.field}:${filter.value}`}
					className="inline-flex h-7 max-w-64 items-center gap-1.5 rounded-full bg-card pr-1 pl-2.5 text-xs hairline-ring ring-foreground/10"
				>
					<span className="shrink-0 text-muted-foreground">{filter.fieldLabel}:</span>
					{filter.icon && (
						<span className="flex size-4 shrink-0 items-center justify-center [&_svg]:size-3.5">
							{filter.icon}
						</span>
					)}
					<span className="truncate font-medium text-foreground">{filter.name}</span>
					<button
						type="button"
						aria-label={labelOf(filter.name)}
						onClick={() => onRemove(filter.field, filter.value)}
						className="flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-foreground/5 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/25"
					>
						<X className="size-3" />
					</button>
				</span>
			))}
			<button
				type="button"
				onClick={onClear}
				className="h-7 rounded-md px-2 text-xs font-medium text-muted-foreground outline-none transition-colors hover:bg-foreground/5 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/25"
			>
				{t('common.CLEAR_FILTERS')}
			</button>
		</div>
	);
}
