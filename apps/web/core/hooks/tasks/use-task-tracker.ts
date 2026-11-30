'use client';

import { useAtomValue } from 'jotai';
import { useUserQuery } from '@/core/hooks/queries/user-user.query';
import { liveEntriesOf } from '@/core/lib/utils/live-task-entries';
import { ownRunTaskIdOf, trackerOfTask, type TTaskTracker } from '@/core/lib/utils/task-delete';
import { activeTeamState, activeTeamTaskState } from '@/core/stores';
import { timerStatusState } from '@/core/stores/timer/timer';

/**
 * Who is tracking time on the task right now: the person's own timer, whatever team its task belongs to, then the
 * active team's presence.
 */
export function useTaskTracker(taskId: string): TTaskTracker | null {
	const activeTeam = useAtomValue(activeTeamState);
	const activeTeamTask = useAtomValue(activeTeamTaskState);
	const timerStatus = useAtomValue(timerStatusState);
	const { data: user } = useUserQuery();

	const members = activeTeam?.members ?? [];
	const isRunning = Boolean(timerStatus?.running);
	const ownRunTaskId = ownRunTaskIdOf(isRunning, timerStatus?.lastLog?.taskId, activeTeamTask?.id);
	const userId = user?.id;
	let ownMemberId: string | undefined;
	if (userId) {
		ownMemberId = members.find((member) => member.employee?.userId === userId)?.id;
	}
	return trackerOfTask(taskId, liveEntriesOf(members), ownMemberId, ownRunTaskId);
}
