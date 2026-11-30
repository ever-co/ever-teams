'use client';

import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { type DottedLanguageObjectStringPaths, useTranslations } from 'next-intl';
import { useStore } from 'jotai';
import { toast } from 'sonner';
import { AlertDialogConfirmation } from '@/core/components/common/alert-dialog-confirmation';
import { useDeleteTask } from '@/core/hooks/organizations/teams/use-delete-task';
import { useTaskTracker } from '@/core/hooks/tasks/use-task-tracker';
import { isTaskTrashEnabled } from '@/core/lib/utils/comments-trash-flags';
import { errorReasonKeyOf } from '@/core/lib/utils/error-feedback';
import { taskTrashService } from '@/core/services/client/api/tasks/task-trash.service';
import { activeTeamTaskState } from '@/core/stores';
import type { TTask } from '@/core/types/schemas/task/task.schema';
import { refusalOf } from './task-delete-refusal';

const TRASH_PAGE = '/team/tasks/trash';

type TPhase = 'deciding' | 'confirming' | 'deleting';

/** Whether a delete moves the task to the trash. Throws when the platform gives no clear answer. */
async function deletesToTrash(): Promise<boolean> {
	if (!isTaskTrashEnabled()) {
		return false;
	}
	return taskTrashService.isAvailable();
}

/**
 * Deletes one task, mounted once its menu's Delete was chosen. With the trash, the task moves there at once and the
 * toast leads to it; without it, a confirmation names the task and says it cannot be undone.
 */
export function TaskDeleteFlow({
	task,
	onClose,
	onDeleted
}: Readonly<{ task: TTask; onClose: () => void; onDeleted?: () => void }>) {
	const t = useTranslations();
	const router = useRouter();
	const { deleteTask, unassignAuthActiveTask } = useDeleteTask();
	const store = useStore();
	// The task this flow deletes: a host that hands it another one while it runs (a second Delete in a shared
	// menu) changes nothing, so the refusal and the delete always look at the same task
	const [target] = useState(task);
	const tracker = useTaskTracker(target.id);
	const [phase, setPhase] = useState<TPhase>('deciding');
	const [isAsking, setIsAsking] = useState(false);
	const hasStarted = useRef(false);
	// Set at once: the click that confirms also closes the dialog, before the state of this render changes
	const isDeletingRef = useRef(false);
	// The latest render's answer: the trash path deletes after awaiting the trash check, from the render that began it
	const trackerRef = useRef(tracker);

	useEffect(() => {
		trackerRef.current = tracker;
	});
	const title = target.title ?? '';

	const showFailure = (error: unknown) => {
		const reasonKey = errorReasonKeyOf(error) as DottedLanguageObjectStringPaths;
		toast.error(t('taskTrash.DELETE_FAILED'), { description: t(reasonKey) });
	};

	const announce = (toTrash: boolean) => {
		if (!toTrash) {
			toast.success(t('taskTrash.DELETED_FOREVER', { title }));
			return;
		}
		toast.success(t('taskTrash.MOVED_TO_TRASH', { title }), {
			action: { label: t('taskTrash.OPEN_TRASH'), onClick: () => router.push(TRASH_PAGE) }
		});
	};

	const runDelete = async (toTrash: boolean) => {
		// Someone may have started a timer on it since the menu was opened, or while the confirmation was up
		const trackerNow = trackerRef.current;
		if (trackerNow) {
			toast.error(refusalOf(t, trackerNow));
			onClose();
			return;
		}
		isDeletingRef.current = true;
		setPhase('deleting');
		try {
			await deleteTask(target);
		} catch (error) {
			showFailure(error);
			onClose();
			return;
		}
		// The active task as it is now: the person may have switched to another one while the delete was on its way
		const wasActiveTask = store.get(activeTeamTaskState)?.id === target.id;
		if (wasActiveTask) {
			unassignAuthActiveTask();
		}
		announce(toTrash);
		onDeleted?.();
		onClose();
	};

	const decide = useEffectEvent(async () => {
		let toTrash: boolean;
		try {
			toTrash = await deletesToTrash();
		} catch (error) {
			showFailure(error);
			onClose();
			return;
		}
		if (toTrash) {
			await runDelete(true);
			return;
		}
		setIsAsking(true);
		setPhase('confirming');
	});

	useEffect(() => {
		if (hasStarted.current) {
			return;
		}
		hasStarted.current = true;
		void decide();
	}, []);

	const isDeleting = phase === 'deleting';
	const cancel = () => {
		if (isDeletingRef.current) {
			return;
		}
		onClose();
	};

	return (
		<AlertDialogConfirmation
			isOpen={isAsking}
			onOpenChange={(open) => {
				if (!open) {
					cancel();
				}
			}}
			title={t('taskTrash.DELETE_FOREVER_TITLE')}
			description={t('taskTrash.DELETE_FOREVER_TEXT', { title })}
			confirmText={t('taskTrash.DELETE_FOREVER')}
			cancelText={t('common.CANCEL')}
			loading={isDeleting}
			onConfirm={() => {
				if (!isDeletingRef.current) {
					void runDelete(false);
				}
			}}
			onCancel={cancel}
		/>
	);
}
