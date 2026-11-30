'use client';

import { useCallback, useState } from 'react';
import type { PropertyFilterCategory } from '@/core/components/tasks/property-filter-menu';

function pickedNamesOf<F extends string>(
	category: PropertyFilterCategory<F> | undefined,
	values: ReadonlyArray<string>
): Record<string, string> {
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
 * The names of the values picked in a report's filter menu, kept for their chips once the menu no longer lists them:
 * a project of another scope, a task of another period. `handleChange` wraps the menu's change handler.
 */
export function usePickedOptionNames<F extends string>(
	categories: ReadonlyArray<PropertyFilterCategory<F>>,
	onChange: (field: F, values: string[]) => void
) {
	const [knownNames, setKnownNames] = useState<Record<string, string>>({});

	const handleChange = useCallback(
		(field: F, values: string[]) => {
			const category = categories.find((candidate) => candidate.field === field);
			const pickedNames = pickedNamesOf(category, values);
			setKnownNames((current) => ({ ...current, ...pickedNames }));
			onChange(field, values);
		},
		[categories, onChange]
	);

	return { knownNames, handleChange };
}
