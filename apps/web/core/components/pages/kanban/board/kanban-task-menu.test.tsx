/** @jest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import type { TTask } from '@/core/types/schemas/task/task.schema';

jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/core/components/common/dropdown-menu', () => {
	const { createContext, useContext } = jest.requireActual('react');
	const OpenMenu = createContext(() => undefined);
	const Passthrough = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
	return {
		DropdownMenu: ({
			children,
			onOpenChange
		}: {
			children: React.ReactNode;
			onOpenChange: (open: boolean) => void;
		}) => <OpenMenu.Provider value={() => onOpenChange(true)}>{children}</OpenMenu.Provider>,
		DropdownMenuTrigger: ({ children }: { children: React.ReactNode }) => {
			const open = useContext(OpenMenu);
			return <div onClick={open}>{children}</div>;
		},
		DropdownMenuContent: Passthrough,
		DropdownMenuItem: Passthrough,
		DropdownMenuCheckboxItem: Passthrough,
		DropdownMenuSeparator: () => null,
		DropdownMenuSub: Passthrough,
		DropdownMenuSubContent: Passthrough,
		DropdownMenuSubTrigger: Passthrough
	};
});
jest.mock('@/core/components/duplicated-components/_button', () => ({
	Button: ({ children, ...props }: { children: React.ReactNode }) => (
		<button type="button" {...props}>
			{children}
		</button>
	)
}));
jest.mock('@/core/components/icons', () => new Proxy({}, { get: () => () => null }));
jest.mock('@/core/components/tasks/task-property-icon', () => ({ TaskPropertyIcon: () => null }));
jest.mock('@/core/components/features/daily-plan/create-daily-plan-form-modal', () => ({
	CreateDailyPlanFormModal: () => null
}));
jest.mock('@/core/hooks', () => ({
	useTeamMemberMutations: () => ({ assignTask: jest.fn(), unassignTask: jest.fn() })
}));
jest.mock('@/core/hooks/tasks/use-task-menu-actions', () => ({
	useTaskMenuActions: () => ({ copyTaskLink: jest.fn(), copyTaskId: jest.fn(), makeCopy: jest.fn() })
}));
jest.mock('@/core/hooks/daily-plans/use-plan-task-for-day', () => ({
	usePlanTaskForDay: () => ({ planTaskForDay: jest.fn() })
}));
jest.mock('@/core/hooks/queries/user-user.query', () => ({
	useUserQuery: () => ({ data: { employeeId: 'employee-1' } })
}));
jest.mock('./kanban-board-context', () => ({
	useKanbanBoardContext: () => ({ statuses: [], moveTask: jest.fn() }),
	useKanbanBoardMembers: () => ({ currentMember: null, teamMembers: [] })
}));
jest.mock('@/core/components/tasks/task-assignee-items', () => ({
	isTaskAssignee: () => false,
	TaskAssigneeMenuItem: () => null
}));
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

import { KanbanTaskMenu } from './kanban-task-menu';

const TASK = { id: 'task-1', title: 'Fix the invoice export' } as TTask;

/** Diane opens the "..." menu of a Kanban card and deletes its duplicate (#5624). */
describe('the menu of a Kanban card', () => {
	it('ends with Delete, which starts the delete of that card', () => {
		render(<KanbanTaskMenu task={TASK} onRename={jest.fn()} />);
		expect(screen.queryByRole('dialog')).toBeNull();

		fireEvent.click(screen.getByRole('button', { name: 'common.MORE_OPTIONS' }));
		fireEvent.click(screen.getByText('delete task-1'));

		expect(screen.getByRole('dialog', { name: 'deleting task-1' })).toBeTruthy();
	});

	it('lets the card go back to rest once the delete is over', () => {
		render(<KanbanTaskMenu task={TASK} onRename={jest.fn()} />);
		fireEvent.click(screen.getByRole('button', { name: 'common.MORE_OPTIONS' }));
		fireEvent.click(screen.getByText('delete task-1'));

		fireEvent.click(screen.getByText('done'));

		expect(screen.queryByRole('dialog')).toBeNull();
	});
});
