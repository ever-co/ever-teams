/** @jest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import type { TTaskTracker } from '@/core/lib/utils/task-delete';
import type { TTask } from '@/core/types/schemas/task/task.schema';

const mockToastError = jest.fn();
let mockPermissions: string[] = [];
let mockTracker: TTaskTracker | null = null;

jest.mock('next-intl', () => ({
	useTranslations: () => (key: string, values?: Record<string, string>) => {
		if (!values) {
			return key;
		}
		return `${key} ${JSON.stringify(values)}`;
	}
}));
jest.mock('sonner', () => ({ toast: { error: (...args: unknown[]) => mockToastError(...args) } }));
jest.mock('@/core/components/common/dropdown-menu', () => ({
	DropdownMenuItem: ({ children, onClick }: { children: React.ReactNode; onClick: () => void }) => (
		<button type="button" onClick={onClick}>
			{children}
		</button>
	),
	DropdownMenuSeparator: () => null
}));
jest.mock('@/core/components/icons', () => ({ Trash: () => null }));
jest.mock('@/core/hooks/roles/use-my-role-permissions-query', () => ({
	useMyRolePermissionsQuery: () => ({ myPermissions: mockPermissions })
}));
jest.mock('@/core/hooks/tasks/use-task-tracker', () => ({ useTaskTracker: () => mockTracker }));

import { TaskDeleteMenuItem } from './task-delete-menu-item';

const TASK = { id: 'task-1', title: 'Fix the invoice export' } as TTask;

function renderItem() {
	const onDelete = jest.fn();
	render(<TaskDeleteMenuItem task={TASK} onDelete={onDelete} />);
	return { onDelete };
}

/** Paul opens the menu of "Fix the invoice export" (#5624). */
describe('the Delete entry of a task menu', () => {
	beforeEach(() => {
		jest.clearAllMocks();
		mockPermissions = ['ORG_TASK_EDIT'];
		mockTracker = null;
	});

	it('is not there for a role that may not edit tasks', () => {
		mockPermissions = ['ORG_TASK_VIEW', 'ORG_TASK_ADD'];
		renderItem();

		expect(screen.queryByText('common.DELETE')).toBeNull();
	});

	it('starts the delete for a role that may edit tasks', () => {
		const { onDelete } = renderItem();

		fireEvent.click(screen.getByText('common.DELETE'));

		expect(onDelete).toHaveBeenCalledWith(TASK);
		expect(mockToastError).not.toHaveBeenCalled();
	});

	it('refuses, naming her, while Marie tracks time on the task', () => {
		mockTracker = { kind: 'member', name: 'Marie Laurent' };
		const { onDelete } = renderItem();

		fireEvent.click(screen.getByText('common.DELETE'));

		expect(onDelete).not.toHaveBeenCalled();
		expect(mockToastError).toHaveBeenCalledWith('taskTrash.TRACKED_BY {"name":"Marie Laurent"}');
	});

	it('refuses while Paul tracks time on it himself', () => {
		mockTracker = { kind: 'you' };
		const { onDelete } = renderItem();

		fireEvent.click(screen.getByText('common.DELETE'));

		expect(onDelete).not.toHaveBeenCalled();
		expect(mockToastError).toHaveBeenCalledWith('taskTrash.TRACKED_BY_YOU');
	});

	it('refuses with a teammate unnamed when the team gives no name', () => {
		mockTracker = { kind: 'member', name: '' };
		renderItem();

		fireEvent.click(screen.getByText('common.DELETE'));

		expect(mockToastError).toHaveBeenCalledWith('taskTrash.TRACKED_BY_TEAMMATE');
	});
});
