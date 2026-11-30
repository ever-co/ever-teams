/** @jest-environment jsdom */

import { act, fireEvent, render, screen } from '@testing-library/react';
import type { TTask } from '@/core/types/schemas/task/task.schema';

jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
jest.mock(
	'@/core/components/common/dropdown-menu',
	() => jest.requireActual('@/test/doubles/task-menu-doubles').dropdownMenuDouble
);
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
jest.mock(
	'@/core/components/tasks/delete/task-delete-menu-item',
	() => jest.requireActual('@/test/doubles/task-menu-doubles').taskDeleteMenuItemDouble
);
jest.mock(
	'@/core/components/tasks/delete/task-delete-flow',
	() => jest.requireActual('@/test/doubles/task-menu-doubles').taskDeleteFlowDouble
);

import { finishTheDelete } from '@/test/doubles/task-menu-doubles';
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

		fireEvent.click(screen.getByText('done'));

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
		act(() => finishTheDelete());

		expect(onDeleted).not.toHaveBeenCalled();
	});

	it('goes nowhere once the host is gone', () => {
		const onDeleted = jest.fn();
		const { unmount } = render(<TaskDetailActionsMenu task={TASK} onDeleted={onDeleted} />);
		fireEvent.click(screen.getByRole('button', { name: 'common.MORE_OPTIONS' }));
		fireEvent.click(screen.getByText('delete task-1'));

		unmount();
		finishTheDelete();

		expect(onDeleted).not.toHaveBeenCalled();
	});
});
