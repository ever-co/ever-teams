'use client';

import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { DropdownMenuItem, DropdownMenuSeparator } from '@/core/components/common/dropdown-menu';
import { Trash } from '@/core/components/icons';
import { useCanDeleteTasks } from '@/core/hooks/tasks/use-can-delete-tasks';
import { useTaskTracker } from '@/core/hooks/tasks/use-task-tracker';
import type { TTaskTracker } from '@/core/lib/utils/task-delete';
import type { TTask } from '@/core/types/schemas/task/task.schema';

type TTranslate = ReturnType<typeof useTranslations>;

function refusalOf(t: TTranslate, tracker: TTaskTracker): string {
	if (tracker.kind === 'you') {
		return t('taskTrash.TRACKED_BY_YOU');
	}
	if (!tracker.name) {
		return t('taskTrash.TRACKED_BY_TEAMMATE');
	}
	return t('taskTrash.TRACKED_BY', { name: tracker.name });
}

/**
 * The last entry of a task menu, for the people who may delete tasks. A task someone is tracking time on is refused
 * with the reason, and nothing is deleted.
 */
export function TaskDeleteMenuItem({ task, onDelete }: Readonly<{ task: TTask; onDelete: (task: TTask) => void }>) {
	const t = useTranslations();
	const canDelete = useCanDeleteTasks();
	const tracker = useTaskTracker(task.id);

	if (!canDelete) {
		return null;
	}

	const handleClick = () => {
		if (tracker) {
			toast.error(refusalOf(t, tracker));
			return;
		}
		onDelete(task);
	};

	return (
		<>
			<DropdownMenuSeparator />
			<DropdownMenuItem variant="destructive" onClick={handleClick}>
				<Trash />
				{t('common.DELETE')}
			</DropdownMenuItem>
		</>
	);
}
