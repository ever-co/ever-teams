'use client';

import {
	getActiveTaskIdCookie,
	getActiveUserTaskCookie,
	setActiveTaskIdCookie,
	setActiveUserTaskCookie
} from '@/core/lib/helpers/index';
import { getValidActiveTask, isHeldTeamTask, memberTaskIdOf } from '@/core/lib/utils/task.utils';
import { logErrorInDev } from '@/core/lib/helpers/error-message';
import {
	activeTeamState,
	activeTeamTaskState,
	keepsTaskPickedDuringRunState,
	localTimerStatusState,
	memberActiveTaskIdState,
	runningLogIdState,
	taskPickedDuringRunState,
	tasksByTeamState,
	teamTasksCompleteState,
	teamTasksState,
	timerStatusState,
	timerTaskIdState
} from '@/core/stores';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAtomValue, useSetAtom, useStore } from 'jotai';
import isEqual from 'lodash/isEqual';
import { useUpdateEmployeeActiveTask } from './use-organization-teams-employee';
import { useConditionalUpdateEffect } from '../../common/use-has-mounted';
import { useSyncRef } from '../../common/use-sync-ref';
import { TOrganizationTeamEmployee } from '@/core/types/schemas';
import { TTask } from '@/core/types/schemas/task/task.schema';
import { useUserQuery } from '../../queries/user-user.query';

type ActiveUserTaskCookieValue = { taskId: string; userId: string };

const NO_ACTIVE_USER_TASK: ActiveUserTaskCookieValue = { taskId: '', userId: '' };

function activeUserTaskCookieValue(task: TTask | null, userId: string | undefined): ActiveUserTaskCookieValue {
	const taskId = task?.id;
	if (taskId && userId) {
		return { taskId, userId };
	}
	return NO_ACTIVE_USER_TASK;
}

// The server sync effect runs in every mounted instance on each team or task list update, so a cookie that already
// holds the value is not written again: each write is serialized and goes through the browser's cookie store.
function syncActiveTaskIdCookie(taskId: string) {
	const isUnchanged = getActiveTaskIdCookie() === taskId;
	if (isUnchanged) {
		return;
	}
	setActiveTaskIdCookie(taskId);
}

function syncActiveUserTaskCookie(value: ActiveUserTaskCookieValue) {
	const current = getActiveUserTaskCookie();
	const isSameTask = current?.taskId === value.taskId;
	const isSameUser = current?.userId === value.userId;
	const isUnchanged = isSameTask && isSameUser;
	if (isUnchanged) {
		return;
	}
	setActiveUserTaskCookie(value);
}

type JotaiStore = ReturnType<typeof useStore>;

// A task list write rebuilds the task objects: an active task whose data did not change keeps its object, so the
// readers of the active task do not re-render after every task list refresh.
function setActiveTeamTaskIfChanged(store: JotaiStore, task: TTask | null) {
	const current = store.get(activeTeamTaskState);
	const isUnchanged = isEqual(current, task);
	if (isUnchanged) {
		return;
	}
	store.set(activeTeamTaskState, task);
}

// The local status says running from the start request on, the server status once the run began
function isTimerRunning(store: JotaiStore): boolean {
	const isStarting = store.get(localTimerStatusState)?.running === true;
	const isRunning = store.get(timerStatusState)?.running === true;
	return isStarting || isRunning;
}

// A run the server status puts in another team than this tab's
function isRunOfAnotherTeam(store: JotaiStore, teamId: string | undefined): boolean {
	const status = store.get(timerStatusState);
	const runTeamId = status?.lastLog?.organizationTeamId;
	if (!status?.running || !runTeamId) {
		return false;
	}
	return runTeamId !== teamId;
}

/**
 * The task of the run going on, as this team's list holds it: every browser of the person shows it while the run goes
 * on, whatever task the browser picked before (#5696). Not once the person picked a task in this tab during that run,
 * and not for a run of another team or on a task the list leaves out.
 */
function runTaskToFollow(store: JotaiStore, tasks: TTask[], teamId: string | undefined): TTask | null {
	const runTaskId = store.get(timerTaskIdState);
	if (!runTaskId) {
		return null;
	}
	const keepsPickedTask = store.get(keepsTaskPickedDuringRunState);
	if (keepsPickedTask || isRunOfAnotherTeam(store, teamId)) {
		return null;
	}
	return getValidActiveTask(tasks, runTaskId, teamId);
}

/**
 * Makes the run's task this tab's active task, when the tab follows the run. Both cookies keep it, as the server sync
 * does, so the tab still shows it once the run ends instead of going back to an older pick at its next list read.
 */
function followRunTask(
	store: JotaiStore,
	tasks: TTask[],
	teamId: string | undefined,
	userId: string | undefined
): boolean {
	const runTask = runTaskToFollow(store, tasks, teamId);
	if (!runTask) {
		return false;
	}
	setActiveTeamTaskIfChanged(store, runTask);
	syncActiveTaskIdCookie(runTask.id);
	syncActiveUserTaskCookie(activeUserTaskCookieValue(runTask, userId));
	return true;
}

/**
 * setActiveTask and its local guard, without the server sync effects. The team, the tasks and the member's active
 * task id are read when the call runs, so the component holding it does not re-render on their refreshes.
 */
function useActiveTaskSetter() {
	const store = useStore();
	const { updateOrganizationTeamEmployeeActiveTask } = useUpdateEmployeeActiveTask();
	const { data: authUser } = useUserQuery();
	const authUserRef = useSyncRef(authUser);
	const setActiveTeamTask = useSetAtom(activeTeamTaskState);
	const [isUpdatingActiveTask, setIsUpdatingActiveTask] = useState(false);

	// Track expected task ID to prevent stale server data from overwriting local selection.
	const expectedActiveTaskIdRef = useRef<string | null>(null);

	const setActiveUserTaskCookieCb = useCallback(
		(task: TTask | null) => {
			setActiveUserTaskCookie(activeUserTaskCookieValue(task, authUserRef.current?.id));
		},
		[authUserRef]
	);

	/**
	 * Change active task with server synchronization
	 */
	const setActiveTask = useCallback(
		async (task: TTask | null) => {
			// Set flag to prevent race conditions with server sync
			setIsUpdatingActiveTask(true);

			try {
				const previousTask = store.get(activeTeamTaskState);
				const previousTaskId = getActiveTaskIdCookie();
				// A task picked while a run goes on stays this tab's task until that run ends (#5696)
				store.set(taskPickedDuringRunState, store.get(runningLogIdState));

				// Set expected task ID BEFORE updating state/cookies.
				expectedActiveTaskIdRef.current = task?.id || null;

				setActiveTaskIdCookie(task?.id || '');
				setActiveTeamTask(task);
				setActiveUserTaskCookieCb(task);

				if (task) {
					/**
					 * Sync active task to server for multi-device support.
					 * Retry up to 3 times because activeTeam.members may not be loaded yet on first render.
					 */
					const MAX_RETRIES = 3;
					const RETRY_DELAY_MS = 500;

					try {
						let success = false;

						for (let attempt = 1; attempt <= MAX_RETRIES && !success; attempt++) {
							const activeTeam = store.get(activeTeamState);
							const currentEmployeeDetails = activeTeam?.members?.find(
								(member: TOrganizationTeamEmployee) =>
									member.employeeId === authUserRef.current?.employee?.id
							);

							if (currentEmployeeDetails?.id) {
								await updateOrganizationTeamEmployeeActiveTask(currentEmployeeDetails.id, {
									organizationId: task.organizationId,
									activeTaskId: task.id,
									organizationTeamId: activeTeam?.id,
									tenantId: activeTeam?.tenantId ?? ''
								});
								success = true;
							} else if (attempt < MAX_RETRIES) {
								await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
							}
						}

						if (!success) {
							logErrorInDev(
								'[setActiveTask] Failed to sync after retries - members may not be loaded',
								null
							);

							// Rollback on retry exhaustion
							expectedActiveTaskIdRef.current = previousTaskId || null;
							setActiveTaskIdCookie(previousTaskId || '');
							setActiveTeamTask(previousTask);
							setActiveUserTaskCookieCb(previousTask);
						}

						if (success) {
							// The sync effect clears the expectation once the server echoes this id. This is only
							// the fallback, and it is not awaited because the timer start waits for this function.
							setTimeout(() => {
								if (expectedActiveTaskIdRef.current === task.id) {
									expectedActiveTaskIdRef.current = null;
								}
							}, 600);
						}
					} catch (error) {
						// useUpdateEmployeeActiveTask already told the user
						logErrorInDev('[setActiveTask] API call failed:', error);

						// Rollback: restore previous state
						expectedActiveTaskIdRef.current = previousTaskId || null;
						setActiveTaskIdCookie(previousTaskId || '');
						setActiveTeamTask(previousTask);
						setActiveUserTaskCookieCb(previousTask);
					}
				}
			} finally {
				setIsUpdatingActiveTask(false);
			}
		},
		[store, setActiveTeamTask, setActiveUserTaskCookieCb, updateOrganizationTeamEmployeeActiveTask, authUserRef]
	);

	return {
		setActiveTask,
		isUpdatingActiveTask,
		expectedActiveTaskIdRef,
		authUserRef,
		authUserId: authUser?.id,
		store
	};
}

/**
 * Sets the active task, for components rendered once per member or task. The server sync effects of
 * useTeamTasksState run in the shell's own instance (the timer owner in InitState, mounted on every page), so this
 * hook does not repeat them and does not re-render its component on team or task list refreshes.
 */
export function useSetActiveTask() {
	const { setActiveTask, isUpdatingActiveTask } = useActiveTaskSetter();
	return { setActiveTask, isUpdatingActiveTask };
}

/**
 * Hook for team tasks state management (active task operations).
 *
 * This hook provides:
 * - Set active task with server sync
 * - Race condition protection
 * - Cookie management
 * - Multi-device synchronization
 *
 * @returns Object containing:
 * - `setActiveTask` - Function to set and sync active task
 * - `setAllTasks` - Function to update all tasks in state
 * - `isUpdatingActiveTask` - Flag indicating active task update in progress
 * - `activeTeamTask` - Currently active task
 */
export function useTeamTasksState() {
	const { setActiveTask, isUpdatingActiveTask, expectedActiveTaskIdRef, authUserRef, authUserId, store } =
		useActiveTaskSetter();

	const setAllTasks = useSetAtom(teamTasksState);
	const tasks = useAtomValue(tasksByTeamState);
	const tasksComplete = useAtomValue(teamTasksCompleteState);
	const memberActiveTaskId = useAtomValue(memberActiveTaskIdState);
	const activeTeam = useAtomValue(activeTeamState);
	const activeTeamTask = useAtomValue(activeTeamTaskState);
	const activeTeamTaskRef = useSyncRef(activeTeamTask);
	// The member's own task on the server, read from the team: the one the task bar and their card show
	const memberTaskId = useMemo(() => {
		const member = activeTeam?.members?.find((teamMember) => teamMember.employee?.userId === authUserId);
		return memberTaskIdOf(member);
	}, [activeTeam?.members, authUserId]);

	// Sync active task from server (multi-device sync)
	useConditionalUpdateEffect(
		() => {
			if (isUpdatingActiveTask) {
				return;
			}

			if (expectedActiveTaskIdRef.current) {
				if (memberActiveTaskId === expectedActiveTaskIdRef.current) {
					expectedActiveTaskIdRef.current = null;
				}
				return;
			}

			const memberActiveTask = getValidActiveTask(tasks, memberActiveTaskId, activeTeam?.id);
			if (memberActiveTask) {
				setActiveTeamTaskIfChanged(store, memberActiveTask);
				// Both cookies follow the atom here too, as in setActiveTask: the server guards and the fallback
				// routes read the task id one, and the hydration effect below prefers the user one, so leaving
				// either behind brings the old task back on the next task-list refresh.
				syncActiveTaskIdCookie(memberActiveTask.id);
				syncActiveUserTaskCookie(activeUserTaskCookieValue(memberActiveTask, authUserRef.current?.id));
			} else if (memberActiveTaskId && activeTeam?.id && tasksComplete) {
				const keepsHeldTask = isHeldTeamTask(
					activeTeamTaskRef.current,
					memberActiveTaskId,
					activeTeam.id,
					store.get(timerTaskIdState),
					memberActiveTaskId
				);
				if (!keepsHeldTask) {
					setActiveTeamTaskIfChanged(store, null);
					syncActiveTaskIdCookie('');
					syncActiveUserTaskCookie(NO_ACTIVE_USER_TASK);
				}
			}
		},
		[activeTeam, tasks, tasksComplete, memberActiveTaskId, isUpdatingActiveTask],
		true
	);

	// The run's task reaches this tab with the timer status, often after the task list: the active task follows it then
	const runTaskId = useAtomValue(timerTaskIdState);
	const keepsTaskPickedDuringRun = useAtomValue(keepsTaskPickedDuringRunState);
	// Another run on the same task, as one of another team replaced by one of this team, is followed too
	const runLogId = useAtomValue(runningLogIdState);
	useEffect(() => {
		if (isUpdatingActiveTask) {
			return;
		}
		followRunTask(store, tasks, activeTeam?.id, authUserRef.current?.id);
	}, [
		runTaskId,
		runLogId,
		keepsTaskPickedDuringRun,
		tasks,
		activeTeam?.id,
		isUpdatingActiveTask,
		store,
		authUserRef
	]);

	// Get the active task from cookie and put on global store
	useConditionalUpdateEffect(
		() => {
			// While a run goes on, the tab shows the run's task, also over a task it picked before the run (#5696)
			if (followRunTask(store, tasks, activeTeam?.id, authUserRef.current?.id)) {
				return;
			}
			// The task cookies are shared by every tab, and another tab may have picked another task. While a timer
			// runs, a tab that holds an active task keeps it and only takes the list's newer copy of it, so a pick
			// made in another tab never stops the timer here (#5120). A tab without an active task still takes one.
			const heldTask = activeTeamTaskRef.current;
			if (heldTask && isTimerRunning(store)) {
				const listedCopy = getValidActiveTask(tasks, heldTask.id, activeTeam?.id);
				if (listedCopy) {
					setActiveTeamTaskIfChanged(store, listedCopy);
				}
				return;
			}
			const active_user_task = getActiveUserTaskCookie();
			const active_taskid =
				active_user_task?.userId === authUserRef.current?.id
					? active_user_task?.taskId
					: getActiveTaskIdCookie() || '';

			const validTask = getValidActiveTask(tasks, active_taskid, activeTeam?.id);
			if (validTask) {
				setActiveTeamTaskIfChanged(store, validTask);
				return;
			}
			// The task chosen on this device wins while the timer holds it outside the loaded list, or while a later
			// page may still bring it. A task read from a daily plan comes without its teams: it is held while the
			// timer runs on it or is starting on it (the start itself rewrites the list), or once the member's record
			// in the team names it, which the save of the chosen task brings back before the start (#5119).
			const timerTaskId = store.get(timerTaskIdState);
			const keepsChosenTask = isHeldTeamTask(
				activeTeamTaskRef.current,
				active_taskid,
				activeTeam?.id,
				timerTaskId,
				memberTaskId
			);
			if (active_taskid && (keepsChosenTask || !tasksComplete)) {
				return;
			}
			// No task of this team was chosen on this device, or the chosen one is gone: the timer takes the member's own
			// task, the one the task bar shows (only a task they are assigned to, as there), and the cookies keep it
			const userId = authUserRef.current?.id;
			const memberTask = getValidActiveTask(tasks, memberTaskId, activeTeam?.id);
			const isAssignedToMember = !!memberTask?.members?.some((member) => member.userId === userId);
			if (memberTask && isAssignedToMember) {
				setActiveTeamTaskIfChanged(store, memberTask);
				syncActiveTaskIdCookie(memberTask.id);
				syncActiveUserTaskCookie(activeUserTaskCookieValue(memberTask, userId));
				return;
			}
			// The member's own task is held only outside the loaded list: a listed one they are not assigned to is dropped
			const keepsHeldTask =
				keepsChosenTask ||
				(!memberTask &&
					isHeldTeamTask(activeTeamTaskRef.current, memberTaskId, activeTeam?.id, timerTaskId, memberTaskId));
			if (tasksComplete && !keepsHeldTask) {
				setActiveTeamTaskIfChanged(store, null);
			}
		},
		[tasks, tasksComplete, authUserRef, activeTeam?.id, memberTaskId],
		Boolean(activeTeamTask)
	);

	return {
		setActiveTask,
		setAllTasks,
		isUpdatingActiveTask,
		activeTeamTask
	};
}
