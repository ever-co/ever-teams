import type { LiveEntry } from './live-task-entries';

/** The permissions the platform's delete of a task accepts: whoever may edit a task may delete it. */
export const TASK_DELETE_PERMISSIONS = ['ALL_ORG_EDIT', 'ORG_TASK_DELETE', 'ORG_TASK_EDIT'] as const;

export function canDeleteTasks(myPermissions: readonly string[]): boolean {
	return TASK_DELETE_PERMISSIONS.some((permission) => myPermissions.includes(permission));
}

/** Who keeps a task from being deleted now: the signed-in person, or a teammate (named when the team gives a name). */
export type TTaskTracker = Readonly<{ kind: 'you' }> | Readonly<{ kind: 'member'; name: string }>;

/**
 * Who is tracking time on the task right now, the signed-in member first. A task someone tracks is not deleted: the
 * running timer would be left on a task that is gone.
 */
export function trackerOfTask(
	taskId: string,
	liveEntries: readonly LiveEntry[],
	ownMemberId: string | undefined
): TTaskTracker | null {
	const onTask = liveEntries.filter((entry) => entry.taskId === taskId);
	if (onTask.length === 0) {
		return null;
	}
	const hasOwnMember = Boolean(ownMemberId);
	const isYou = hasOwnMember && onTask.some((entry) => entry.person.id === ownMemberId);
	if (isYou) {
		return { kind: 'you' };
	}
	return { kind: 'member', name: onTask[0].person.name.trim() };
}
