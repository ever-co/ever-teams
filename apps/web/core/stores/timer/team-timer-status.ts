import { atom } from 'jotai';
import { ITimerStatus } from '@/core/types/interfaces/timer/timer-status';
import { isTimerTaskOfTeam } from '@/core/lib/utils/task.utils';
import { activeTeamIdState } from '../teams/organization-team';
import { activeTeamTaskState, teamTasksState } from '../teams/team-tasks';
import { timerStatusState } from './timer';

/**
 * The timer status as `useTimerApi` exposes it (`filteredTimerStatus`): a timer running for another team reads as
 * stopped. Components that only display the status read this atom instead of mounting a whole timer API each.
 *
 * A run is the active team's when its log names that team, whatever project its task is in: the team's task list
 * follows its default project only, and after a reload no active task holds a task of another project (#5122). A log
 * that names no team is the team's when its task is one of the team's listed tasks or the active task.
 */
export const teamTimerStatusState = atom<ITimerStatus | null>((get) => {
	const timerStatus = get(timerStatusState);
	if (!timerStatus) {
		return null;
	}
	if (!timerStatus.running) {
		return timerStatus;
	}
	// The team the log names decides first, with or without a task
	const runTeamId = timerStatus.lastLog?.organizationTeamId;
	if (runTeamId) {
		return runTeamId === get(activeTeamIdState) ? timerStatus : { ...timerStatus, running: false };
	}
	const currentTaskId = timerStatus.lastLog?.taskId;
	if (!currentTaskId) {
		return timerStatus;
	}
	if (isTimerTaskOfTeam(currentTaskId, get(teamTasksState), get(activeTeamTaskState))) {
		return timerStatus;
	}
	return { ...timerStatus, running: false };
});

/** The person's run whose entry names another of their teams than the active one: its team, and its task if any. */
export interface RunOfAnotherTeam {
	teamId: string;
	taskId: string | null;
}

/**
 * The run the active team's timer reads as stopped because its entry names another team (#5731). The timer shows it
 * apart, with its task and team, so its Stop still reaches it. Null while no such run goes on.
 */
export const runOfAnotherTeamState = atom<RunOfAnotherTeam | null>((get) => {
	const timerStatus = get(timerStatusState);
	const runTeamId = timerStatus?.lastLog?.organizationTeamId;
	if (!timerStatus?.running || !runTeamId) {
		return null;
	}
	if (runTeamId === get(activeTeamIdState)) {
		return null;
	}
	return { teamId: runTeamId, taskId: timerStatus.lastLog?.taskId ?? null };
});
