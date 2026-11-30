import type { useTranslations } from 'next-intl';
import type { TTaskTracker } from '@/core/lib/utils/task-delete';

type TTranslate = ReturnType<typeof useTranslations>;

/** Why a task cannot be deleted now: someone is tracking time on it. */
export function refusalOf(t: TTranslate, tracker: TTaskTracker): string {
	if (tracker.kind === 'you') {
		return t('taskTrash.TRACKED_BY_YOU');
	}
	if (!tracker.name) {
		return t('taskTrash.TRACKED_BY_TEAMMATE');
	}
	return t('taskTrash.TRACKED_BY', { name: tracker.name });
}
