/** @jest-environment jsdom */

/**
 * The chips under a report's toolbar name each applied filter by its menu category ("Members: Ana"); a chip's button
 * removes that one filter, and Clear filters removes them all. A report with no filter shows no row.
 */
import { fireEvent, render, screen } from '@testing-library/react';

import type { PropertyFilterCategory } from '@/core/components/tasks/property-filter-menu';
import { AppliedPropertyFilters } from './applied-property-filters';

jest.mock('next-intl', () => ({
	useTranslations: () => (key: string, values?: Record<string, string>) => {
		if (key === 'dashboard.timesheets.REMOVE_FILTER') {
			return `Remove ${values?.value}`;
		}
		if (key === 'common.CLEAR_FILTERS') {
			return 'Clear filters';
		}
		return key;
	}
}));

type Field = 'members' | 'projects';

const CATEGORIES: PropertyFilterCategory<Field>[] = [
	{ field: 'members', label: 'Members', options: [{ value: 'employee-ana', name: 'Ana Silva' }] },
	{ field: 'projects', label: 'Projects', options: [{ value: 'project-web', name: 'Website' }] }
];

describe('the applied filters of a report', () => {
	it('names each applied filter by its category, in the order of the menu', () => {
		render(
			<AppliedPropertyFilters
				categories={CATEGORIES}
				selection={{ projects: ['project-web'], members: ['employee-ana'] }}
				onRemove={jest.fn()}
				onClear={jest.fn()}
			/>
		);

		const chips = screen
			.getAllByRole('button', { name: /^Remove / })
			.map((button) => button.parentElement?.textContent);

		expect(chips).toEqual(['Members:Ana Silva', 'Projects:Website']);
	});

	it('removes one filter from its chip, and all of them from Clear filters', () => {
		const onRemove = jest.fn();
		const onClear = jest.fn();
		render(
			<AppliedPropertyFilters
				categories={CATEGORIES}
				selection={{ members: ['employee-ana'], projects: ['project-web'] }}
				onRemove={onRemove}
				onClear={onClear}
			/>
		);

		fireEvent.click(screen.getByRole('button', { name: 'Remove Website' }));
		fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));

		expect(onRemove).toHaveBeenCalledWith('projects', 'project-web');
		expect(onClear).toHaveBeenCalledTimes(1);
	});

	it('shows a value the menu no longer lists by its id rather than dropping it', () => {
		render(
			<AppliedPropertyFilters
				categories={CATEGORIES}
				selection={{ projects: ['project-gone'] }}
				onRemove={jest.fn()}
				onClear={jest.fn()}
			/>
		);

		expect(screen.getByRole('button', { name: 'Remove project-gone' })).toBeTruthy();
	});

	it('names a value the menu no longer lists from the names the report knows', () => {
		render(
			<AppliedPropertyFilters
				categories={CATEGORIES}
				selection={{ projects: ['project-gone'] }}
				knownNames={{ 'project-gone': 'Archived site' }}
				onRemove={jest.fn()}
				onClear={jest.fn()}
			/>
		);

		expect(screen.getByRole('button', { name: 'Remove Archived site' })).toBeTruthy();
	});

	it("labels the remove buttons with the report's own wording when it has one", () => {
		render(
			<AppliedPropertyFilters
				categories={CATEGORIES}
				selection={{ members: ['employee-ana'] }}
				removeLabelOf={(name) => `Drop ${name}`}
				onRemove={jest.fn()}
				onClear={jest.fn()}
			/>
		);

		expect(screen.getByRole('button', { name: 'Drop Ana Silva' })).toBeTruthy();
	});

	it('draws nothing while no filter applies', () => {
		const { container } = render(
			<AppliedPropertyFilters
				categories={CATEGORIES}
				selection={{ members: [], projects: [] }}
				onRemove={jest.fn()}
				onClear={jest.fn()}
			/>
		);

		expect(container.firstChild).toBeNull();
	});
});
