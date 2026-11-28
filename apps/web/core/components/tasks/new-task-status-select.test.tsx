/** @jest-environment jsdom */

import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';

type TMockStatus = { id: string; name: string; realName: string; value: string; bgColor: string | null };
let mockStatusValues: Record<string, TMockStatus> = {};

jest.mock('next-intl', () => ({
	useTranslations: () => (key: string, values?: Record<string, unknown>) => {
		const shown = Object.values(values ?? {});
		return shown.length ? `${key}:${shown.map(String).join(',')}` : key;
	}
}));
jest.mock('@/core/hooks/tasks/use-task-status', () => ({
	...jest.requireActual('@/core/hooks/tasks/use-task-status'),
	useTaskStatusValue: () => mockStatusValues
}));
// The hooks indexes load the whole app; the modules under test take only these from them.
jest.mock('@/core/hooks/common', () => ({
	useCallbackRef: jest.requireActual('@/core/hooks/common/use-callback-ref').useCallbackRef,
	useSyncRef: jest.requireActual('@/core/hooks/common/use-sync-ref').useSyncRef
}));
jest.mock('@/core/hooks', () => ({}));
jest.mock('@/core/stores', () => ({ tasksByTeamState: 'tasks-by-team' }));
jest.mock('@/core/components/tasks/task-property-icon', () => ({
	TaskPropertyIcon: () => <span aria-hidden="true" />,
	TaskPropertyPlaceholderIcon: () => <span aria-hidden="true" />
}));
jest.mock('@/core/components/tasks/task-property-menu', () => ({
	TaskPropertyMenu: ({
		options,
		onSelect,
		isSelected,
		triggerLabel,
		children
	}: {
		options: Array<{ key: string; value: string; label: string }>;
		onSelect: (value: string) => void;
		isSelected: (value: string) => boolean;
		triggerLabel: string;
		children: React.ReactNode;
	}) => (
		<div role="group" aria-label={triggerLabel}>
			<span data-testid="trigger">{children}</span>
			{options.map((option) => (
				<button
					key={option.key}
					type="button"
					aria-pressed={isSelected(option.value)}
					onClick={() => onSelect(option.value)}
				>
					{option.label}
				</button>
			))}
		</div>
	)
}));

import { NewTaskStatusSelect } from './new-task-status-select';

const TEAM_STATUSES: Record<string, TMockStatus> = {
	open: { id: 'status-open', name: 'open', realName: 'open', value: 'open', bgColor: '#d6e4f9' },
	'in-progress': {
		id: 'status-progress',
		name: 'in progress',
		realName: 'in progress',
		value: 'in-progress',
		bgColor: '#ece8fc'
	},
	'qa-review': { id: 'status-qa', name: 'QA review', realName: 'QA review', value: 'qa-review', bgColor: null }
};

describe('NewTaskStatusSelect', () => {
	beforeEach(() => {
		mockStatusValues = { ...TEAM_STATUSES };
	});

	it('shows the status the task will be created in, and names it as the status', () => {
		render(<NewTaskStatusSelect value="in-progress" onChange={jest.fn()} />);

		const status = screen.getByRole('group', { name: 'modals.createTask.statusPicked:in progress' });
		expect(within(status).getByTestId('trigger').textContent).toContain('in progress');
	});

	it("lists the team's statuses, marks the current one, and reports the value of the one picked", () => {
		const onChange = jest.fn();
		render(<NewTaskStatusSelect value="in-progress" onChange={onChange} />);
		const status = screen.getByRole('group', { name: 'modals.createTask.statusPicked:in progress' });

		expect(within(status).getByRole('button', { name: 'open' }).getAttribute('aria-pressed')).toBe('false');
		expect(within(status).getByRole('button', { name: 'in progress' }).getAttribute('aria-pressed')).toBe('true');

		fireEvent.click(within(status).getByRole('button', { name: 'QA review' }));

		expect(onChange).toHaveBeenCalledWith('qa-review');
	});

	it("shows the status placeholder until the team's statuses are read", () => {
		mockStatusValues = {};
		render(<NewTaskStatusSelect value="open" onChange={jest.fn()} />);

		const status = screen.getByRole('group', { name: 'taskMenus.fields.status' });
		expect(within(status).getByTestId('trigger').textContent).toContain('taskMenus.fields.status');
		expect(within(status).queryAllByRole('button')).toHaveLength(0);
	});
});
