/** @jest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import type { TTask } from '@/core/types/schemas/task/task.schema';

jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
jest.mock('jotai', () => ({ useAtomValue: () => ({ members: [] }) }));
jest.mock('@/core/stores', () => ({ activeTeamState: {} }));
jest.mock('@/core/components/common/dropdown-menu', () => {
	const Passthrough = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
	return {
		DropdownMenu: Passthrough,
		DropdownMenuContent: Passthrough,
		DropdownMenuItem: Passthrough,
		DropdownMenuSeparator: () => null,
		DropdownMenuShortcut: () => null
	};
});
jest.mock('@/core/components/icons', () => new Proxy({}, { get: () => () => null }));
jest.mock('@/core/components/tasks/task-property-icon', () => ({ TaskPropertyPlaceholderIcon: () => null }));
jest.mock('@/core/components/tasks/task-assignee-items', () => ({ isTaskAssignee: () => false }));
jest.mock('@/core/hooks', () => ({
	useTeamMemberMutations: () => ({ assignTask: jest.fn(), unassignTask: jest.fn() })
}));
jest.mock('@/core/hooks/tasks/use-favorites-task', () => ({
	useFavoriteTasks: () => ({ toggleFavoriteTask: jest.fn(), isFavoriteTask: () => false })
}));
jest.mock('@/core/hooks/daily-plans/use-plan-task-for-day', () => ({
	usePlanTaskForDay: () => ({ planTaskForDay: jest.fn() })
}));
jest.mock('@/core/hooks/tasks/use-task-menu-actions', () => ({
	useTaskMenuActions: () => ({ copyTaskLink: jest.fn(), copyTaskId: jest.fn(), makeCopy: jest.fn() })
}));
jest.mock('@/core/hooks/queries/user-user.query', () => ({ useUserQuery: () => ({ data: { id: 'user-1' } }) }));
jest.mock('@/core/components/tasks/delete/task-delete-menu-item', () => ({
	TaskDeleteMenuItem: ({ task, onDelete }: { task: TTask; onDelete: (task: TTask) => void }) => (
		<button type="button" onClick={() => onDelete(task)}>
			delete {task.id}
		</button>
	)
}));
jest.mock('@/core/components/tasks/delete/task-delete-flow', () => ({
	TaskDeleteFlow: ({ task, onClose }: { task: TTask; onClose: () => void }) => (
		<div role="dialog" aria-label={`deleting ${task.id}`}>
			<button type="button" onClick={onClose}>
				done
			</button>
		</div>
	)
}));

import { TeamTaskMenu } from './team-task-menu';

const TASK = { id: 'task-1', title: 'Fix the invoice export' } as TTask;

function renderMenu(isOpen: boolean) {
	return render(
		<TeamTaskMenu
			target={null}
			isOpen={isOpen}
			task={TASK}
			fallbackStatusId={undefined}
			onOpenChange={jest.fn()}
			onClosed={jest.fn()}
			onOpenTask={jest.fn()}
			onEdit={jest.fn()}
			onPlanSomeDay={jest.fn()}
		/>
	);
}

/** Diane right-clicks a row of the task list and deletes it (#5624). */
describe('the action menu of the task list', () => {
	it('ends with Delete, which starts the delete of that row', () => {
		renderMenu(true);

		fireEvent.click(screen.getByText('delete task-1'));

		expect(screen.getByRole('dialog', { name: 'deleting task-1' })).toBeTruthy();
	});

	it('keeps the delete going once the menu closed behind it, until it is over', () => {
		const { rerender } = renderMenu(true);
		fireEvent.click(screen.getByText('delete task-1'));

		rerender(
			<TeamTaskMenu
				target={null}
				isOpen={false}
				task={TASK}
				fallbackStatusId={undefined}
				onOpenChange={jest.fn()}
				onClosed={jest.fn()}
				onOpenTask={jest.fn()}
				onEdit={jest.fn()}
				onPlanSomeDay={jest.fn()}
			/>
		);
		expect(screen.getByRole('dialog', { name: 'deleting task-1' })).toBeTruthy();

		fireEvent.click(screen.getByText('done'));
		expect(screen.queryByRole('dialog')).toBeNull();
	});
});
