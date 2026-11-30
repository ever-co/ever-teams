/** @jest-environment jsdom */

/**
 * A report's chips name each picked value; once the menu stops listing a value (another period, another scope), the
 * name it had when it was picked stays known.
 */
import { act, renderHook } from '@testing-library/react';
import type { PropertyFilterCategory } from '@/core/components/tasks/property-filter-menu';
import { usePickedOptionNames } from './use-picked-option-names';

type Field = 'tasks' | 'projects';

const THIS_WEEK: PropertyFilterCategory<Field>[] = [
	{ field: 'tasks', label: 'Tasks', options: [{ value: 'task-web', name: 'Website copy' }] },
	{ field: 'projects', label: 'Projects', options: [{ value: 'project-web', name: 'Website' }] }
];

const LAST_WEEK: PropertyFilterCategory<Field>[] = [
	{ field: 'tasks', label: 'Tasks', options: [] },
	{ field: 'projects', label: 'Projects', options: [] }
];

describe('usePickedOptionNames', () => {
	it('passes each change on, and keeps the names picked after the menu stops listing them', () => {
		const onChange = jest.fn();
		const { result, rerender } = renderHook(({ categories }) => usePickedOptionNames(categories, onChange), {
			initialProps: { categories: THIS_WEEK }
		});

		act(() => result.current.handleChange('tasks', ['task-web']));
		rerender({ categories: LAST_WEEK });

		expect(onChange).toHaveBeenCalledWith('tasks', ['task-web']);
		expect(result.current.knownNames).toEqual({ 'task-web': 'Website copy' });
	});

	it('keeps nothing for a value its menu did not list', () => {
		const { result } = renderHook(() => usePickedOptionNames(THIS_WEEK, jest.fn()));

		act(() => result.current.handleChange('projects', ['project-gone']));

		expect(result.current.knownNames).toEqual({});
	});
});
