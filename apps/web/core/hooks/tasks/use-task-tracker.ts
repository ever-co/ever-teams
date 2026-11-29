'use client';

import { useAtomValue } from 'jotai';
import { useUserQuery } from '@/core/hooks/queries/user-user.query';
import { liveEntriesWithOwnOf, ownLiveTaskId } from '@/core/lib/utils/live-task-entries';
import { trackerOfTask, type TTaskTracker } from '@/core/lib/utils/task-delete';
import { activeTeamState, activeTeamTaskState } from '@/core/stores';
import { teamTimerStatusState } from '@/core/stores/timer/team-timer-status';

/** Who is tracking time on the task right now, as the active team shows it and the person's own timer runs. */
export function useTaskTracker(taskId: string): TTaskTracker | null {
	const activeTeam = useAtomValue(activeTeamState);
	const activeTeamTask = useAtomValue(activeTeamTaskState);
	const timerStatus = useAtomValue(teamTimerStatusState);
	const { data: user } = useUserQuery();

	const members = activeTeam?.members;
	const ownLiveTask = ownLiveTaskId(Boolean(timerStatus?.running), activeTeamTask?.id ?? null);
	const liveEntries = liveEntriesWithOwnOf(members, ownLiveTask, user?.id);
	const ownMember = (members ?? []).find((member) => member.employee?.userId === user?.id);
	return trackerOfTask(taskId, liveEntries, ownMember?.id);
}
