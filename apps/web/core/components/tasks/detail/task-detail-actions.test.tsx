/** @jest-environment jsdom */

import { act, fireEvent, render, screen } from '@testing-library/react';
import type { TTask } from '@/core/types/schemas/task/task.schema';

let mockFinishDelete: () => void = () => undefined;

jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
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
		DropdownMenuTrigger: ({ children, ...props }: { children: React.ReactNode }) => {
			const open = useContext(OpenMenu);
			return (
				<button type="button" {...props} onClick={open}>
					{children}
				</button>
			);
		},
		DropdownMenuContent: Passthrough,
		DropdownMenuItem: Passthrough,
		DropdownMenuSeparator: () => null
	};
});
jest.mock('@/core/components/common/tooltip', () => {
	const Passthrough = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
	return { Tooltip: Passthrough, TooltipContent: Passthrough, TooltipTrigger: Passthrough };
});
jest.mock('@/core/components/icons', () => new Proxy({}, { get: () => () => null }));
jest.mock('@/core/components/features/daily-plan/create-daily-plan-form-modal', () => ({
	CreateDailyPlanFormModal: () => null
}));
jest.mock('@/core/components/pages/chat/send-task-to-chat-dialog', () => ({ SendTaskToChatDialog: () => null }));
jest.mock('@/core/components/tasks/task-card', () => ({
	TaskCardTimerButton: () => null,
	TaskTimerController: () => null
}));
jest.mock('@/core/hooks/daily-plans/use-plan-task-for-day', () => ({
	usePlanTaskForDay: () => ({ planTaskForDay: jest.fn() })
}));
jest.mock('@/core/hooks/queries/user-user.query', () => ({ useUserQuery: () => ({ data: { id: 'user-1' } }) }));
jest.mock('@/core/hooks/tasks/use-favorites-task', () => ({
	useFavoriteTasks: () => ({ toggleFavoriteTask: jest.fn(), isFavoriteTask: () => false })
}));
jest.mock('@/core/hooks/tasks/use-task-menu-actions', () => ({
	useTaskMenuActions: () => ({
		copyText: jest.fn(),
		copyTaskLink: jest.fn(),
		copyTaskId: jest.fn(),
		makeCopy: jest.fn()
	})
}));
jest.mock('@/core/hooks/tasks/use-task-pager-keys', () => ({ useTaskPagerKeys: () => undefined }));
jest.mock('@/core/hooks/tasks/use-task-self-assignment', () => ({
	useTaskSelfAssignment: () => ({
		currentMember: null,
		isAssignedToMe: false,
		assignMe: jest.fn(),
		unassignMe: jest.fn()
	})
}));
jest.mock('@/core/hooks/tasks/use-task-statuses-query', () => ({ useTaskStatusesQuery: () => ({ taskStatuses: [] }) }));
jest.mock('@/core/lib/utils/chat-enabled', () => ({ isChatEnabled: () => false }));
jest.mock('./task-picker-menu', () => ({ taskNumberOf: () => '#1' }));
jest.mock('@/core/components/tasks/delete/task-delete-menu-item', () => ({
	TaskDeleteMenuItem: ({ task, onDelete }: { task: TTask; onDelete: (task: TTask) => void }) => (
		<button type="button" onClick={() => onDelete(task)}>
			delete {task.id}
		</button>
	)
}));
jest.mock('@/core/components/tasks/delete/task-delete-flow', () => ({
	TaskDeleteFlow: ({ task, onClose, onDeleted }: { task: TTask; onClose: () => void; onDeleted?: () => void }) => {
		// What the flow does when its delete is through, kept to be called after the host has changed
		mockFinishDelete = () => {
			onDeleted?.();
			onClose();
		};
		return (
			<div role="dialog" aria-label={`deleting ${task.id}`}>
				<button
					type="button"
					onClick={() => {
						onDeleted?.();
						onClose();
					}}
				>
					deleted
				</button>
			</div>
		);
	}
}));

import { TaskDetailActionsMenu } from './task-detail-actions';

const TASK = { id: 'task-1', title: 'Fix the invoice export' } as TTask;

/** Diane opens "Fix the invoice export" in its page, or in the drawer, and deletes it there (#5624). */
describe('the menu of the task page and the task drawer', () => {
	it('ends with Delete, which starts the delete of the task shown', () => {
		render(<TaskDetailActionsMenu task={TASK} />);

		fireEvent.click(screen.getByRole('button', { name: 'common.MORE_OPTIONS' }));
		fireEvent.click(screen.getByText('delete task-1'));

		expect(screen.getByRole('dialog', { name: 'deleting task-1' })).toBeTruthy();
	});

	it('hands the deleted task back to its host, which leaves it', () => {
		const onDeleted = jest.fn();
		render(<TaskDetailActionsMenu task={TASK} onDeleted={onDeleted} />);
		fireEvent.click(screen.getByRole('button', { name: 'common.MORE_OPTIONS' }));
		fireEvent.click(screen.getByText('delete task-1'));

		fireEvent.click(screen.getByText('deleted'));

		expect(onDeleted).toHaveBeenCalledTimes(1);
		expect(screen.queryByRole('dialog')).toBeNull();
	});

	it('stays on the task the person moved to while the delete was on its way', () => {
		const onDeleted = jest.fn();
		const { rerender } = render(<TaskDetailActionsMenu task={TASK} onDeleted={onDeleted} />);
		fireEvent.click(screen.getByRole('button', { name: 'common.MORE_OPTIONS' }));
		fireEvent.click(screen.getByText('delete task-1'));

		rerender(
			<TaskDetailActionsMenu
				task={{ id: 'task-2', title: 'Write the release notes' } as TTask}
				onDeleted={onDeleted}
			/>
		);
		act(() => mockFinishDelete());

		expect(onDeleted).not.toHaveBeenCalled();
	});

	it('goes nowhere once the host is gone', () => {
		const onDeleted = jest.fn();
		const { unmount } = render(<TaskDetailActionsMenu task={TASK} onDeleted={onDeleted} />);
		fireEvent.click(screen.getByRole('button', { name: 'common.MORE_OPTIONS' }));
		fireEvent.click(screen.getByText('delete task-1'));

		unmount();
		mockFinishDelete();

		expect(onDeleted).not.toHaveBeenCalled();
	});
});
