/** @jest-environment jsdom */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { TTask } from '@/core/types/schemas/task/task.schema';

const mockDeleteTask = jest.fn();
const mockUnassignAuthActiveTask = jest.fn();
const mockPush = jest.fn();
const mockToastSuccess = jest.fn();
const mockToastError = jest.fn();
const mockIsAvailable = jest.fn();
let mockTrashOn = true;
let mockActiveTask: { id: string } | null = null;
let mockTracker: { kind: 'you' } | { kind: 'member'; name: string } | null = null;
let mockTrackedTaskId: string | null = null;

jest.mock('next-intl', () => ({
	useTranslations: () => (key: string, values?: Record<string, string>) => {
		if (!values) {
			return key;
		}
		return `${key} ${JSON.stringify(values)}`;
	}
}));
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('sonner', () => ({
	toast: {
		success: (...args: unknown[]) => mockToastSuccess(...args),
		error: (...args: unknown[]) => mockToastError(...args)
	}
}));
jest.mock('jotai', () => ({ useStore: () => ({ get: () => mockActiveTask }) }));
// The tracker answers for every task, or for one task only when a case names it
jest.mock('@/core/hooks/tasks/use-task-tracker', () => ({
	useTaskTracker: (taskId: string) => {
		const isAsked = mockTrackedTaskId === null || mockTrackedTaskId === taskId;
		if (!isAsked) {
			return null;
		}
		return mockTracker;
	}
}));
jest.mock('@/core/stores', () => ({ activeTeamTaskState: {} }));
jest.mock('@/core/hooks/organizations/teams/use-delete-task', () => ({
	useDeleteTask: () => ({ deleteTask: mockDeleteTask, unassignAuthActiveTask: mockUnassignAuthActiveTask })
}));
jest.mock('@/core/lib/utils/comments-trash-flags', () => ({ isTaskTrashEnabled: () => mockTrashOn }));
jest.mock('@/core/services/client/api/tasks/task-trash.service', () => ({
	taskTrashService: { isAvailable: () => mockIsAvailable() }
}));
jest.mock('@/core/lib/utils/error-feedback', () => ({ errorReasonKeyOf: () => 'errors.FORBIDDEN' }));
jest.mock('@/core/components/common/alert-dialog-confirmation', () => ({
	AlertDialogConfirmation: (props: {
		isOpen: boolean;
		onOpenChange: (open: boolean) => void;
		title: string;
		description: string;
		confirmText: string;
		onConfirm: () => void;
		onCancel: () => void;
	}) => {
		if (!props.isOpen) {
			return null;
		}
		return (
			<div role="alertdialog" aria-label={props.title}>
				<p>{props.description}</p>
				{/* Like the dialog's own action: it confirms, then closes the dialog, in the same click */}
				<button
					type="button"
					onClick={() => {
						props.onConfirm();
						props.onOpenChange(false);
					}}
				>
					{props.confirmText}
				</button>
				<button type="button" onClick={props.onCancel}>
					cancel
				</button>
			</div>
		);
	}
}));

import { TaskDeleteFlow } from './task-delete-flow';

const TASK = { id: 'task-1', title: 'Fix the invoice export' } as TTask;

function renderFlow() {
	const onClose = jest.fn();
	const onDeleted = jest.fn();
	render(<TaskDeleteFlow task={TASK} onClose={onClose} onDeleted={onDeleted} />);
	return { onClose, onDeleted };
}

/** Diane deletes "Fix the invoice export", a duplicate, from its menu (#5624). */
describe('deleting a task from its menu', () => {
	beforeEach(() => {
		jest.clearAllMocks();
		mockTrashOn = true;
		mockActiveTask = null;
		mockTracker = null;
		mockTrackedTaskId = null;
		mockIsAvailable.mockResolvedValue(true);
		mockDeleteTask.mockResolvedValue({ affected: 1 });
	});

	it('moves it to the trash at once, and the toast leads to the trash', async () => {
		const { onClose, onDeleted } = renderFlow();

		await waitFor(() => expect(onClose).toHaveBeenCalled());

		expect(mockDeleteTask).toHaveBeenCalledWith(TASK);
		expect(screen.queryByRole('alertdialog')).toBeNull();
		const [message, options] = mockToastSuccess.mock.calls[0];
		expect(message).toBe('taskTrash.MOVED_TO_TRASH {"title":"Fix the invoice export"}');
		expect(options.action.label).toBe('taskTrash.OPEN_TRASH');
		options.action.onClick();
		expect(mockPush).toHaveBeenCalledWith('/team/tasks/trash');
		expect(onDeleted).toHaveBeenCalled();
	});

	it('asks first when the trash is off, naming the task, and deletes only once confirmed', async () => {
		mockTrashOn = false;
		renderFlow();

		const dialog = await screen.findByRole('alertdialog', { name: 'taskTrash.DELETE_FOREVER_TITLE' });
		expect(dialog.textContent).toContain('Fix the invoice export');
		expect(mockDeleteTask).not.toHaveBeenCalled();

		await act(async () => {
			fireEvent.click(screen.getByText('taskTrash.DELETE_FOREVER'));
		});

		expect(mockDeleteTask).toHaveBeenCalledWith(TASK);
		expect(mockToastSuccess).toHaveBeenCalledWith('taskTrash.DELETED_FOREVER {"title":"Fix the invoice export"}');
	});

	it('keeps the confirmation until the delete is through, though the click also closes it', async () => {
		mockTrashOn = false;
		let finishDelete: (value: unknown) => void = () => undefined;
		mockDeleteTask.mockImplementation(
			() =>
				new Promise((resolve) => {
					finishDelete = resolve;
				})
		);
		const { onClose } = renderFlow();
		await screen.findByRole('alertdialog');

		fireEvent.click(screen.getByText('taskTrash.DELETE_FOREVER'));

		expect(onClose).not.toHaveBeenCalled();
		expect(mockDeleteTask).toHaveBeenCalledTimes(1);
		await act(async () => {
			finishDelete({ affected: 1 });
		});
		expect(onClose).toHaveBeenCalledTimes(1);
	});

	it('asks first when the platform keeps no trash, though the app has it on', async () => {
		mockIsAvailable.mockResolvedValue(false);
		renderFlow();

		await screen.findByRole('alertdialog');

		expect(mockDeleteTask).not.toHaveBeenCalled();
	});

	it('deletes nothing when the confirmation is cancelled', async () => {
		mockTrashOn = false;
		const { onClose, onDeleted } = renderFlow();

		await screen.findByRole('alertdialog');
		fireEvent.click(screen.getByText('cancel'));

		expect(onClose).toHaveBeenCalled();
		expect(mockDeleteTask).not.toHaveBeenCalled();
		expect(onDeleted).not.toHaveBeenCalled();
	});

	it('says why when the delete is refused, and keeps the task where it is', async () => {
		mockDeleteTask.mockRejectedValue(new Error('Forbidden'));
		const { onClose, onDeleted } = renderFlow();

		await waitFor(() => expect(onClose).toHaveBeenCalled());

		expect(mockToastError).toHaveBeenCalledWith('taskTrash.DELETE_FAILED', { description: 'errors.FORBIDDEN' });
		expect(mockToastSuccess).not.toHaveBeenCalled();
		expect(onDeleted).not.toHaveBeenCalled();
	});

	it('deletes nothing when the platform gives no clear answer about its trash', async () => {
		mockIsAvailable.mockRejectedValue(new Error('Bad gateway'));
		const { onClose } = renderFlow();

		await waitFor(() => expect(onClose).toHaveBeenCalled());

		expect(mockDeleteTask).not.toHaveBeenCalled();
		expect(mockToastError).toHaveBeenCalledWith('taskTrash.DELETE_FAILED', { description: 'errors.FORBIDDEN' });
	});

	it('leaves the person without an active task when it was theirs', async () => {
		mockActiveTask = { id: 'task-1' };
		const { onClose } = renderFlow();

		await waitFor(() => expect(onClose).toHaveBeenCalled());

		expect(mockUnassignAuthActiveTask).toHaveBeenCalled();
	});

	it('reads the active task once the delete is through, not when it started', async () => {
		mockActiveTask = { id: 'task-2' };
		mockDeleteTask.mockImplementation(async () => {
			mockActiveTask = { id: 'task-1' };
			return { affected: 1 };
		});
		const { onClose } = renderFlow();

		await waitFor(() => expect(onClose).toHaveBeenCalled());

		expect(mockUnassignAuthActiveTask).toHaveBeenCalled();
	});

	it('refuses, naming her, when Marie started tracking it while the confirmation was up', async () => {
		mockTrashOn = false;
		const { rerender } = render(<TaskDeleteFlow task={TASK} onClose={jest.fn()} />);
		await screen.findByRole('alertdialog');

		mockTracker = { kind: 'member', name: 'Marie Laurent' };
		rerender(<TaskDeleteFlow task={TASK} onClose={jest.fn()} />);
		await act(async () => {
			fireEvent.click(screen.getByText('taskTrash.DELETE_FOREVER'));
		});

		expect(mockDeleteTask).not.toHaveBeenCalled();
		expect(mockToastError).toHaveBeenCalledWith('taskTrash.TRACKED_BY {"name":"Marie Laurent"}');
	});

	it('refuses, naming her, when Marie started tracking it while the trash check was on its way', async () => {
		let answerTrashCheck: (available: boolean) => void = () => undefined;
		mockIsAvailable.mockImplementation(
			() =>
				new Promise((resolve) => {
					answerTrashCheck = resolve;
				})
		);
		const onClose = jest.fn();
		const { rerender } = render(<TaskDeleteFlow task={TASK} onClose={onClose} />);

		mockTracker = { kind: 'member', name: 'Marie Laurent' };
		rerender(<TaskDeleteFlow task={TASK} onClose={onClose} />);
		await act(async () => {
			answerTrashCheck(true);
		});

		expect(mockDeleteTask).not.toHaveBeenCalled();
		expect(mockToastError).toHaveBeenCalledWith('taskTrash.TRACKED_BY {"name":"Marie Laurent"}');
		expect(onClose).toHaveBeenCalled();
	});

	it('checks the task it deletes, though the host handed it another one while the trash check ran', async () => {
		let answerTrashCheck: (available: boolean) => void = () => undefined;
		mockIsAvailable.mockImplementation(
			() =>
				new Promise((resolve) => {
					answerTrashCheck = resolve;
				})
		);
		const onClose = jest.fn();
		const { rerender } = render(<TaskDeleteFlow task={TASK} onClose={onClose} />);

		mockTrackedTaskId = 'task-1';
		mockTracker = { kind: 'member', name: 'Marie Laurent' };
		rerender(
			<TaskDeleteFlow task={{ id: 'task-2', title: 'Write the release notes' } as TTask} onClose={onClose} />
		);
		await act(async () => {
			answerTrashCheck(true);
		});

		expect(mockDeleteTask).not.toHaveBeenCalled();
		expect(mockToastError).toHaveBeenCalledWith('taskTrash.TRACKED_BY {"name":"Marie Laurent"}');
	});

	it('keeps the active task when another one was deleted', async () => {
		mockActiveTask = { id: 'task-2' };
		const { onClose } = renderFlow();

		await waitFor(() => expect(onClose).toHaveBeenCalled());

		expect(mockUnassignAuthActiveTask).not.toHaveBeenCalled();
	});
});
