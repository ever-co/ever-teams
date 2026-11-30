'use client';

import { useAtom, useAtomValue, useStore } from 'jotai';
import isEqual from 'lodash/isEqual';
import { useTranslations, type DottedLanguageObjectStringPaths } from 'next-intl';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { toast } from 'sonner';

import {
	STOP_TIMER_DEBOUNCE_MS,
	STOP_TIMER_EFFECT_DEBOUNCE_MS,
	SYNC_TIMER_INTERVAL
} from '@/core/constants/config/constants';
import { findTimerPlans } from '@/core/lib/helpers/daily-plan-day';
import { logErrorInDev } from '@/core/lib/helpers/error-message';
import { shouldRetryQuery } from '@/core/lib/helpers/retry-utils';
import { canRunTimerForState } from '@/core/lib/helpers/timer-policy';
import { taskOnStartProject, timerStartProjectId } from '@/core/lib/helpers/team-default-project';
import { errorReasonKeyOf } from '@/core/lib/utils/error-feedback';
import { isSessionEnding } from '@/core/lib/auth/handle-unauthorized';
import {
	isNothingToStopRefusal,
	isDailyPlanRequiredRefusal,
	isTrackingOffRefusal,
	requiredTrackingFieldsMessageKeyOf,
	requiredTrackingFieldsOf
} from '@/core/lib/helpers/timer-errors';
import { notesToSendAtStart, notesToSendAtStop, timerNotesAfterStart } from '@/core/lib/utils/timer/timer-notes';
import { forgetSavedStop, saveStop } from '@/core/lib/utils/timer/saved-stop';
import { rememberHeartbeat } from '@/core/lib/utils/timer/unfollowed-time';
import { notesForStartOf } from '@/core/lib/utils/timer/timer-start-notes';
import { startTaskOf } from '@/core/lib/utils/timer/timer-start-task';
import { labelSavesLanded, statusKeepingSavedLabels } from '@/core/lib/utils/timer-status-labels';
import { queryKeys } from '@/core/query/keys';
import { timerService } from '@/core/services/client/api/timers';
import {
	activeTeamIdState,
	activeTeamState,
	activeTeamTaskState,
	detailedTaskState,
	leftActiveTaskIdState,
	localTimerStatusState,
	organizationOpeningState,
	timerNotesState,
	timerLabelsState,
	timerStartsInFlightState,
	timerStatusFetchingState,
	timerStatusState,
	workspaceOpeningState
} from '@/core/stores';
import { teamTasksState } from '@/core/stores/teams/team-tasks';
import { teamTimerStatusState } from '@/core/stores/timer/team-timer-status';
import { timerLabelsSavedState } from '@/core/stores/timer/timer-labels';
import { ETaskStatusName } from '@/core/types/generics/enums/task';
import { ETimeLogSource } from '@/core/types/generics/enums/timer';
import { ILocalTimerStatus, ITimerStatus } from '@/core/types/interfaces/timer/timer-status';
import { TDailyPlan } from '@/core/types/schemas/task/daily-plan.schema';
import { TTask } from '@/core/types/schemas/task/task.schema';
import { TUser } from '@/core/types/schemas/user/user.schema';
import type { TOrganizationTeam } from '@/core/types/schemas';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useAuthenticateUser } from '../auth/use-authenticate-user';
import { useIsEmailVerificationSatisfied } from '../auth/use-email-verification-status';
import { useQueryCall } from '../common/use-query';
import { useSyncRef } from '../common/use-sync-ref';
import { useMyDailyPlans } from '../daily-plans/use-my-daily-plans';
import { useOrganizationEmployeeTeams } from '../organizations/teams/use-organization-teams-employee';
import { useTeamTasksState } from '../organizations/teams/use-team-tasks-state';
import { useUpdateTask } from '../organizations/teams/use-update-task';
import { useTaskStatusesQuery } from '../tasks/use-task-statuses-query';
import type { ApiRequestScope } from '@/core/services/client/api-request-scope';
import { useScopeGuard } from '../bootstrap/use-scope-guard';
import {
	isUnfollowedTimeUnsettled,
	useStopStaleTeamsTimer,
	whenUnfollowedTimeIsSettled
} from './use-stale-timer-guard';
import {
	holdStartGuard,
	isTimerCommandMarkCurrent,
	pendingTimerStart,
	pendingTimerStartTaskId,
	releaseStartGuard,
	timerCommandMark,
	trackTimerCommand,
	type TimerStartOutcome
} from './timer-command-guard';
import { useStopNotesWarning } from './use-stop-notes-warning';
import { useResolveTimerBillable } from './use-timer-billable';
import { takePendingTimerStartNotes } from './use-timer-start-notes';

// ==================== TYPES ====================

export interface UseTimerApiParams {
	/** Function to update local timer status (from useTimerStorage) */
	updateLocalTimerStatus: (status: ILocalTimerStatus) => void;
	/** Whether the initial data load has completed */
	firstLoad: boolean;
	/** Controls the scoped status and plan observers. */
	enabled?: boolean;
	scope?: ApiRequestScope;
	statusEnabled?: boolean;
	statusRefetchInterval?: number | false;
	plansEnabled?: boolean;
	plansRefetchInterval?: number | false;
	manageRuntime?: boolean;
}

export interface UseTimerApiReturn {
	/** Filtered timer status (only shows the current team's timer, see `teamTimerStatusState`) */
	timerStatus: ITimerStatus | null;
	/** Whether the timer status is currently being fetched */
	timerStatusFetching: boolean;
	/** Whether the initial query is loading */
	loading: boolean;
	/** Fetch the latest timer status from the server */
	getTimerStatus: (deepCheck?: boolean) => Promise<any> | undefined;
	/** Start the timer (optionally with an explicit task). Resolves to a `TimerStartOutcome`. */
	startTimer: (explicitTask?: TTask) => Promise<any> | undefined;
	/** Stop the timer (with debounce protection) */
	stopTimer: () => Promise<any> | void;
	/** Toggle the timer for a specific task */
	toggleTimer: (taskId: string, updateStore?: boolean) => Promise<any>;
	/** Sync the timer with the server */
	syncTimer: () => Promise<any> | undefined;
	/** Whether the sync timer mutation is pending */
	syncTimerLoading: boolean;
	/** Today's daily plan (if any) */
	hasPlan: TDailyPlan | undefined;
	/** Tomorrow's daily plan (if any) */
	hasPlanForTomorrow: TDailyPlan | undefined;
	/** Whether the timer can run (email verified + valid task) */
	canRunTimer: boolean;
	/** Whether the user can track time (plan requirement check) */
	canTrack: boolean;
	/** Whether the plan is verified (has work time + estimated tasks) */
	isPlanVerified: boolean | undefined;
	/** The currently active team task */
	activeTeamTask: TTask | null;
	/** Unfiltered status used only by the single runtime owner. */
	rawTimerRunning: boolean;
	/** Critical observer readiness. */
	statusResolved: boolean;
	plansResolved: boolean;
}

// The guards every timer command shares live in timer-command-guard.ts; these are the names other files import
export type { TimerStartOutcome } from './timer-command-guard';
export { pendingTimerStart, startUnderTimerGuard, trackTimerCommand } from './timer-command-guard';

/** Shared by every place that refuses a start because time is tracked elsewhere, so repeated tries replace it. */
export const ALREADY_TRACKING_TOAST_ID = 'timer-already-tracking';

const TRACKING_DISABLED_TOAST_ID = 'timer-tracking-disabled';

// The team data may be older than the user read: only the team switch it states is trusted, not a missing one
function isTrackingTurnedOff(user: TUser | null | undefined, team: TOrganizationTeam | null | undefined): boolean {
	const isEmployeeTrackingOff = user?.employee?.isTrackingEnabled === false;
	const member = team?.members?.find((candidate) => candidate.employee?.userId === user?.id);
	const isTeamTrackingOff = member?.isTrackingEnabled === false;
	return isEmployeeTrackingOff || isTeamTrackingOff;
}

const AUTOMATIC_STOP_TOAST_ID = 'timer-automatic-stop';

// ==================== SHARED REQUEST GUARDS ====================

// The stop guard: module scope, as the start guard (timer-command-guard.ts). Held until its request lands.
let pendingStopTimer: Promise<void> | null = null;
/** Track last stopTimer call to prevent duplicate calls within short time window */
let lastStopTimerTimestamp = 0;

function releaseStopGuard(request: Promise<void>) {
	if (pendingStopTimer === request) pendingStopTimer = null;
}

type RunGoingOn = { status: ITimerStatus; inDayStatus: boolean };

/**
 * The status of a run that goes on for the employee, read afresh, or null when none does. The day's status of a Gauzy
 * older than its past-midnight fix leaves out a run started before midnight, which the employee's last log, whatever
 * its day, still shows: that log is then put in the day's status, and `inDayStatus` is false.
 */
async function readRunGoingOn(employeeId: string): Promise<RunGoingOn | null> {
	const { data: status } = await timerService.getTimerStatus();
	if (status?.running) return { status, inDayStatus: true };
	const { data: lastLogs } = await timerService.getLastTimerLog(employeeId);
	const lastLog = lastLogs?.[0]?.lastLog;
	return lastLog?.isRunning ? { status: { ...status, running: true, lastLog }, inDayStatus: false } : null;
}

/**
 * How the check of a tracking flag this tab's status does not show ended: the start refused, the flag cleared by a stop,
 * or no run for that stop to end.
 */
type TrackingFlagCheck = 'refused' | 'cleared' | 'no-run';

/**
 * Stops to clear a tracking flag that no run backs (#5121). The API answers 406 when no run is left to stop: the flag
 * backs no run then, whatever a later read of the user still says (#5684).
 */
async function clearTrackingFlag(source: ETimeLogSource): Promise<TrackingFlagCheck> {
	try {
		await timerService.stopTimer({ source });
		return 'cleared';
	} catch (error) {
		if (isNothingToStopRefusal(error)) {
			return 'no-run';
		}
		throw error;
	}
}

/**
 * Tell the user about an automatic stop once its request has settled, so a
 * failed stop never reads as "timer stopped" while the server keeps tracking.
 */
function notifyAutomaticStop(stopRequest: Promise<unknown> | void, title: string) {
	Promise.resolve(stopRequest)
		.then(() => {
			toast.info(title, { id: AUTOMATIC_STOP_TOAST_ID });
		})
		.catch((error) => {
			// The stop mutation already showed the translated TIMER_STOP_FAILED toast
			logErrorInDev('Automatic timer stop failed', error);
		});
}

// ==================== HOOK ====================

/**
 * Layer 1: Core Data & Mutations — "The Brain"
 *
 * Manages all server communication, business logic, and side effects
 * for the timer system.
 *
 * Responsibilities:
 * - React Query queries (getTimerStatus) and mutations (start/stop/toggle/sync)
 * - Business callbacks: startTimer, stopTimer, toggleTimer, syncTimer
 * - Debounce protection for stopTimer (prevents 406 duplicate errors)
 * - Side effects: team change → stop timer, task change → stop timer, sync interval
 * - Derived state: hasPlan, canTrack, canRunTimer, isPlanVerified, filteredTimerStatus
 * - Query invalidation after start/stop for real-time UI updates
 *
 * This hook does NOT manage:
 * - localStorage persistence (→ useTimerStorage)
 * - High-frequency ticking / animation (→ useTimerUi)
 */
export function useTimerApi({
	updateLocalTimerStatus,
	firstLoad,
	enabled = true,
	scope,
	statusEnabled = false,
	statusRefetchInterval = false,
	plansEnabled = true,
	plansRefetchInterval = false,
	manageRuntime = true
}: UseTimerApiParams): UseTimerApiReturn {
	const pathname = usePathname();
	const queryClient = useQueryClient();
	const t = useTranslations();
	// The notes are read when a start or a stop runs: no timer instance re-renders while they are typed
	const store = useStore();

	// ==================== ATOMS ====================

	const activeTeam = useAtomValue(activeTeamState);
	const activeTeamTask = useAtomValue(activeTeamTaskState);
	const isWorkspaceOpeningRef = useSyncRef(useAtomValue(workspaceOpeningState));
	const isOrganizationOpeningRef = useSyncRef(useAtomValue(organizationOpeningState));
	const { taskStatuses } = useTaskStatusesQuery({ enabled });
	const detailedTask = useAtomValue(detailedTaskState);
	const activeTeamId = useAtomValue(activeTeamIdState);
	const [timerStatusFetching, setTimerStatusFetching] = useAtom(timerStatusFetchingState);
	const [timerStatus, setTimerStatus] = useAtom(timerStatusState);
	// What the timers show: the status filtered to the active team, the one every component that displays it reads
	const filteredTimerStatus = useAtomValue(teamTimerStatusState);
	const localTimerStatus = useAtomValue(localTimerStatusState);

	// ==================== REFS ====================

	const timerStatusRef = useSyncRef(timerStatus);
	const activeTeamRef = useSyncRef(activeTeam);
	const localTimerStatusRef = useSyncRef(localTimerStatus);
	const taskId = useSyncRef(activeTeamTask?.id);
	const activeTeamTaskRef = useSyncRef(activeTeamTask);
	const lastActiveTeamId = useRef<string | null>(null);
	const lastActiveTeam = useRef<typeof activeTeam | null>(null);
	const lastActiveTaskId = useRef<string | null>(null);
	const lastActiveTask = useRef<TTask | null>(null);

	// ==================== EXTERNAL HOOKS ====================

	const { updateTask } = useUpdateTask();
	const { setActiveTask, isUpdatingActiveTask } = useTeamTasksState();
	const { updateOrganizationTeamEmployeeActiveTask } = useOrganizationEmployeeTeams();
	const { user, $user, refreshUserData } = useAuthenticateUser();
	const meetsEmailVerification = useIsEmailVerificationSatisfied(user);
	const stopStaleTeamsTimer = useStopStaleTeamsTimer();
	const resolveTimerBillable = useResolveTimerBillable();
	const warnWhenStopLostNotes = useStopNotesWarning();
	const { myDailyPlans, isSuccess: plansResolved } = useMyDailyPlans({
		enabled: enabled && plansEnabled,
		...(statusEnabled && scope ? { scope, refetchInterval: plansRefetchInterval } : {})
	});

	// ==================== QUERIES & MUTATIONS ====================

	const statusKey = statusEnabled
		? queryKeys.timer.statusByScope(scope?.tenantId, scope?.organizationId, scope?.teamId, scope?.userId)
		: queryKeys.timer.timer(activeTeamId);
	const isCurrentScope = useScopeGuard(statusKey, statusEnabled && enabled);
	const scopedStatusReady = !!(
		scope?.tenantId &&
		scope.organizationId &&
		scope.teamId &&
		scope.userId &&
		scope.accessToken
	);
	const scopedStatusQuery = useQuery({
		queryKey: statusKey,
		// The label saves landed when the read was asked: labels saved on the run after it are kept over its own (#5368)
		queryFn: async ({ signal }) => {
			const labelSavesSeen = labelSavesLanded();
			const response = await timerService.getTimerStatus({ scope: scope!, signal });
			return { ...response, labelSavesSeen };
		},
		enabled: statusEnabled && enabled && scopedStatusReady,
		refetchInterval: statusEnabled ? statusRefetchInterval : false,
		refetchIntervalInBackground: false,
		// Opts back in to the reconnect refetch the app default turns off: after any outage the timer resyncs
		// (it may have been stopped or started elsewhere meanwhile), also in a background tab or without auto refresh
		refetchOnReconnect: 'always'
	});
	const {
		queryCall,
		loading: fallbackLoading,
		loadingRef
	} = useQueryCall(async () =>
		queryClient.fetchQuery({
			queryKey: queryKeys.timer.timer(activeTeamId),
			queryFn: async () => {
				const labelSavesSeen = labelSavesLanded();
				const response = await timerService.getTimerStatus();
				return { ...response, labelSavesSeen };
			}
		})
	);
	const loading = statusEnabled ? scopedStatusQuery.isLoading : fallbackLoading;

	useEffect(() => {
		const read = scopedStatusQuery.data;
		const nextStatus = statusKeepingSavedLabels(
			read?.data,
			store.get(timerLabelsSavedState),
			read?.labelSavesSeen ?? 0
		);
		if (statusEnabled && nextStatus && isCurrentScope() && !isEqual(timerStatusRef.current, nextStatus)) {
			setTimerStatus(nextStatus);
		}
	}, [isCurrentScope, scopedStatusQuery.data, setTimerStatus, statusEnabled, store, timerStatusRef]);

	const startTimerMutation = useMutation({
		mutationFn: async ({
			taskId,
			projectId,
			organizationTeamId,
			isBillable,
			description,
			labelIds
		}: {
			taskId: string;
			projectId?: string | null;
			organizationTeamId?: string;
			isBillable: boolean;
			description?: string;
			labelIds?: string[];
		}) => {
			return await timerService.startTimer({
				taskId,
				projectId,
				organizationTeamId,
				isBillable,
				description,
				labelIds
			});
		},
		// runStartTimer shows the translated TIMER_START_FAILED toast; this keeps the raw global
		// "Mutation Error" toast from showing a second one
		onError: () => undefined
	});

	const toggleTimerMutation = useMutation({
		mutationFn: async (taskId: string) => {
			return await timerService.toggleTimer({ taskId });
		}
	});

	const stopTimerMutation = useMutation({
		mutationFn: async ({
			source,
			description,
			taskId
		}: {
			source: ETimeLogSource;
			description?: string;
			taskId?: string;
		}) => {
			try {
				return await timerService.stopTimer({ source, description, taskId });
			} catch (error) {
				// 406 means Gauzy has no running timer left: a previous attempt whose response was lost,
				// or another device, already stopped it. Report the real status instead of a failure.
				if (isNothingToStopRefusal(error)) {
					return { ...(await timerService.getTimerStatus()), alreadyStopped: true };
				}
				// The proxy route turns Gauzy's 406 into a 500: the stop only failed if the timer still runs.
				const status = await timerService.getTimerStatus().catch(() => null);
				if (status?.data?.running === false) return { ...status, alreadyStopped: true };
				throw error;
			}
		},
		// The stop is not idempotent: only a network error or a 5xx gets one retry, never a timeout or a 4xx
		retry: shouldRetryQuery,
		// Replaces the generic global mutation toast, which showed the raw error message
		onError: (error) => {
			const reasonKey = errorReasonKeyOf(error) as DottedLanguageObjectStringPaths;
			toast.error(t('toasts.timer.STOP_FAILED'), { id: 'timer-stop-failed', description: t(reasonKey) });
		}
	});

	const syncTimerMutation = useMutation({
		mutationFn: async (data: { source: ETimeLogSource; user?: TUser | null; timeLogId?: string }) => {
			return await timerService.syncTimer({ source: data.source, user: data.user, timeLogId: data.timeLogId });
		},
		onError: (error: any) => {
			if (error?.response?.status !== 401) {
				console.error('[Timer] Sync timer failed:', error);
			}
		},
		retry: (failureCount, error: any) => {
			if (error?.response?.status === 401) {
				return false;
			}
			return failureCount < 2;
		}
	});

	// ==================== DERIVED STATE ====================

	const { hasPlan, hasPlanForTomorrow } = useMemo(() => findTimerPlans(myDailyPlans?.items), [myDailyPlans?.items]);

	const requirePlan = activeTeam?.requirePlanToTrack;

	const canTrack = useMemo(() => {
		if (requirePlan && !hasPlan) return false;
		return true;
	}, [requirePlan, hasPlan]);

	const isPlanVerified = useMemo(
		() =>
			requirePlan
				? hasPlan &&
					hasPlan?.workTimePlanned > 0 &&
					!!hasPlan?.tasks?.every((task) => task.estimate && task.estimate > 0)
				: true,
		[requirePlan, hasPlan]
	);

	const canRunTimer = useMemo(
		() =>
			canRunTimerForState({
				isEmailVerified: meetsEmailVerification,
				hasActiveTask: !!activeTeamTask,
				isActiveTaskClosed: activeTeamTask?.status === ETaskStatusName.CLOSED,
				isTimerRunning: !!timerStatus?.running,
				isRunShown: !!filteredTimerStatus?.running,
				timerSource: timerStatus?.lastLog?.source
			}),
		[
			meetsEmailVerification,
			activeTeamTask,
			timerStatus?.running,
			filteredTimerStatus?.running,
			timerStatus?.lastLog?.source
		]
	);

	// ==================== CALLBACKS ====================

	const getTimerStatus = useCallback(
		(deepCheck?: boolean) => {
			if ((statusEnabled ? scopedStatusQuery.isFetching : loadingRef.current) || !user?.tenantId) {
				return;
			}
			const request = statusEnabled ? scopedStatusQuery.refetch().then((result) => result.data) : queryCall();
			return request.then((res) => {
				const readStatus = statusKeepingSavedLabels(
					res?.data,
					store.get(timerLabelsSavedState),
					res?.labelSavesSeen ?? 0
				);
				if (readStatus && (!statusEnabled || isCurrentScope()) && !isEqual(timerStatus, readStatus)) {
					setTimerStatus((t: ITimerStatus | null) => {
						if (deepCheck) {
							return readStatus.running !== t?.running ? readStatus : t;
						}
						return readStatus;
					});
				}
				return res;
			});
		},
		[
			isCurrentScope,
			loadingRef,
			queryCall,
			scopedStatusQuery,
			setTimerStatus,
			statusEnabled,
			store,
			timerStatus,
			user?.tenantId
		]
	);

	// Depend on the STABLE mutateAsync functions, never on the mutation result objects: those objects are
	// recreated on every state change (idle → pending → success), which made every callback below new on
	// each transition and re-ran the effects that depend on them (stopTimer → team/task-change effects).
	const toggleTimerMutate = toggleTimerMutation.mutateAsync;
	const toggleTimer = useCallback(
		(taskIdParam: string, updateStore = true) => {
			return trackTimerCommand(toggleTimerMutate(taskIdParam)).then((res) => {
				if (
					updateStore &&
					(!statusEnabled || isCurrentScope()) &&
					res.data &&
					!isEqual(timerStatus, res.data)
				) {
					setTimerStatus(res.data);
				}
				return res;
			});
		},
		[isCurrentScope, statusEnabled, timerStatus, toggleTimerMutate, setTimerStatus]
	);

	const syncTimerMutate = syncTimerMutation.mutateAsync;
	const syncTimerPending = syncTimerMutation.isPending;
	const syncTimer = useCallback(() => {
		if (syncTimerPending) {
			return;
		}
		// The app did not follow this run for a while (the computer slept, the browser paused the tab): a heartbeat
		// would put that time in the run before the person has said what becomes of it (#5123)
		if (isUnfollowedTimeUnsettled()) {
			return;
		}
		// No status update from a sync that starts while a command is pending, e.g. a slow stop from another instance
		const commandSeq = timerCommandMark();
		// Labels saved on the run once the heartbeat is sent are kept over the ones its answer brings (#5368)
		const labelSavesSeen = labelSavesLanded();
		return syncTimerMutate({
			source: timerStatus?.lastLog?.source || ETimeLogSource.TEAMS,
			user: $user.current,
			timeLogId: timerStatus?.lastLog?.id
		}).then((res) => {
			// A hidden tab, or one without auto refresh, never refetches the status: this is how its heartbeat
			// learns that the timer was stopped elsewhere. The proxy route answers null when its status read fails.
			const status = statusKeepingSavedLabels(res?.data, store.get(timerLabelsSavedState), labelSavesSeen);
			// The browser remembers the heartbeat it sent: the time without one is counted from it (unfollowed-time.ts)
			rememberHeartbeat(status?.lastLog);
			if (
				typeof status?.running === 'boolean' &&
				isTimerCommandMarkCurrent(commandSeq) &&
				(!statusEnabled || isCurrentScope()) &&
				!isEqual(timerStatusRef.current, status)
			) {
				setTimerStatus(status);
			}
			return res;
		});
	}, [
		isCurrentScope,
		setTimerStatus,
		statusEnabled,
		store,
		syncTimerMutate,
		syncTimerPending,
		timerStatus,
		timerStatusRef
	]);

	// ==================== START TIMER ====================

	const startTimerMutate = startTimerMutation.mutateAsync;

	/**
	 * Reads afresh whether a run goes on for the employee. One that does goes on in another tab or device: it is kept
	 * and shown here, and the start is refused. A failed read refuses the start too: Gauzy's start stops any run it
	 * finds. Resolves to 'none' when no run goes on.
	 */
	const keepRunGoingOn = useCallback(
		async (employeeId: string): Promise<'refused' | 'none'> => {
			const commandSeq = timerCommandMark();
			// Labels saved on the run while the read is on its way are kept over the ones it brings (#5368)
			const labelSavesSeen = labelSavesLanded();
			let runGoingOn: RunGoingOn | null;
			try {
				runGoingOn = await readRunGoingOn(employeeId);
			} catch (error) {
				// Whether a run goes on elsewhere is unknown here, and a start sent anyway would stop it
				const reasonKey = errorReasonKeyOf(error) as DottedLanguageObjectStringPaths;
				toast.error(t('toasts.timer.START_FAILED'), { id: 'timer-start-failed', description: t(reasonKey) });
				logErrorInDev('[startTimer] Timer status read failed:', error);
				return 'refused';
			}
			if (!runGoingOn) {
				return 'none';
			}
			toast.warning(t('timer.ALREADY_TRACKING_MESSAGE'), { id: ALREADY_TRACKING_TOAST_ID });
			// Shown now, so this tab's Stop reaches the run: a default instance never reads its status again. Not after
			// a command sent meanwhile, which the read may predate.
			const runStatus = statusKeepingSavedLabels(
				runGoingOn.status,
				store.get(timerLabelsSavedState),
				labelSavesSeen
			);
			if (
				isTimerCommandMarkCurrent(commandSeq) &&
				(!statusEnabled || isCurrentScope()) &&
				!isEqual(timerStatusRef.current, runStatus)
			) {
				setTimerStatus(runStatus);
			}
			// The status queries catch up too, unless the day's status leaves the run out: read again, it would show
			// the run stopped
			if (runGoingOn.inDayStatus) {
				void queryClient.invalidateQueries({ queryKey: queryKeys.timer.all });
			}
			return 'refused';
		},
		[isCurrentScope, queryClient, setTimerStatus, statusEnabled, store, t, timerStatusRef]
	);

	/**
	 * The tracking flag says a timer runs while this tab's status says stopped, and no run left behind by a closed tab
	 * was found. This tab's status can be out of date: up to a minute old, or read while a start elsewhere was landing.
	 * A run a fresh read finds is kept and refuses the start (keepRunGoingOn). Else the flag is stuck, and a stop clears
	 * it on the server (#5121).
	 */
	const keepRunOrClearStuckFlag = useCallback(
		async (employeeId: string): Promise<TrackingFlagCheck> => {
			const runCheck = await keepRunGoingOn(employeeId);
			if (runCheck === 'refused') {
				return 'refused';
			}
			return clearTrackingFlag(timerStatusRef.current?.lastLog?.source || ETimeLogSource.TEAMS);
		},
		[keepRunGoingOn, timerStatusRef]
	);

	// Check if the user is tracking time in another tab or device
	const canStartWithoutTrackingConflict = useCallback(async (): Promise<boolean> => {
		try {
			// Gauzy refuses the start with a 403 that reads like a role problem, so a start it would refuse is not sent
			const refuseWhenTrackingIsOff = (user: TUser | null | undefined) => {
				const isTurnedOff = isTrackingTurnedOff(user, activeTeamRef.current);
				if (isTurnedOff) {
					toast.warning(t('timer.TRACKING_DISABLED_MESSAGE'), { id: TRACKING_DISABLED_TOAST_ID });
					queryClient.invalidateQueries({ queryKey: queryKeys.organizationTeams.all });
				}
				return isTurnedOff;
			};

			const userData = await refreshUserData();
			if (refuseWhenTrackingIsOff(userData)) {
				return false;
			}
			if (userData?.employee.isTrackingTime) {
				// Cross-check with timer status to detect desync
				// (employee.isTrackingTime stuck at true while timer is actually stopped)
				const timerRunning = timerStatusRef.current?.running;

				if (timerRunning) {
					// Timer is genuinely running — block as expected
					toast.warning(t('timer.ALREADY_TRACKING_MESSAGE'), { id: ALREADY_TRACKING_TOAST_ID });
					return false;
				}

				// Desync detected: isTrackingTime=true but timer not running
				// Force a stop call to reset the employee flag on the server
				logErrorInDev(
					'startTimer',
					'Desync detected: employee.isTrackingTime=true but timer not running. Auto-healing...'
				);
				try {
					// A TEAMS timer left behind by a closed tab is credited up to its last heartbeat, not now
					const stoppedStale = await stopStaleTeamsTimer(userData.employee.id);
					// Else a run going on in another tab or device is kept, and only a stuck flag is cleared (#5121)
					let flagCheck: TrackingFlagCheck = 'cleared';
					if (!stoppedStale) {
						flagCheck = await keepRunOrClearStuckFlag(userData.employee.id);
					}
					if (flagCheck === 'refused') {
						return false;
					}
					// Refresh user data to confirm the flag was reset
					const refreshed = await refreshUserData();
					if (refuseWhenTrackingIsOff(refreshed)) {
						return false;
					}
					const isFlagStillOn = Boolean(refreshed?.employee.isTrackingTime);
					const hasNoRun = flagCheck === 'no-run';
					if (isFlagStillOn && !hasNoRun) {
						// Flag still stuck after stop — cannot auto-heal, block with toast
						toast.warning(t('timer.ALREADY_TRACKING_MESSAGE'), { id: ALREADY_TRACKING_TOAST_ID });
						return false;
					}
					// The API had no run to stop, yet the read still says tracking: it can predate this tab's own stop, or
					// another device may have started a run since. Only a run read afresh refuses the start (#5684)
					if (isFlagStillOn) {
						const runCheck = await keepRunGoingOn(userData.employee.id);
						if (runCheck === 'refused') {
							return false;
						}
					}
				} catch (healError) {
					// A read that failed tells nothing about a run on another tab or device, and Gauzy's start stops
					// every running log of the employee: the start is refused, as a failed status read refuses it
					logErrorInDev('[startTimer] Auto-heal check failed:', healError);
					const reasonKey = errorReasonKeyOf(healError) as DottedLanguageObjectStringPaths;
					toast.error(t('toasts.timer.START_FAILED'), {
						id: 'timer-start-failed',
						description: t(reasonKey)
					});
					return false;
				}
			}
			return true;
		} catch (error) {
			const reasonKey = errorReasonKeyOf(error) as DottedLanguageObjectStringPaths;
			toast.error(t('toasts.timer.START_FAILED'), { id: 'timer-start-failed', description: t(reasonKey) });
			logErrorInDev('Failed to verify tracking status', error);
			return false;
		}
	}, [
		activeTeamRef,
		keepRunGoingOn,
		keepRunOrClearStuckFlag,
		queryClient,
		refreshUserData,
		stopStaleTeamsTimer,
		t,
		timerStatusRef
	]);

	/**
	 * A new workspace (#5025), or another organization of this one (#5204), is opening: says so and tells the start to
	 * stop.
	 */
	const warnIfWorkspaceOpening = useCallback((): boolean => {
		if (isOrganizationOpeningRef.current) {
			toast.warning(t('toasts.timer.ORGANIZATION_OPENING'), { id: 'timer-organization-opening' });
			return true;
		}
		if (!isWorkspaceOpeningRef.current) return false;
		toast.warning(t('toasts.timer.WORKSPACE_OPENING'), { id: 'timer-workspace-opening' });
		return true;
	}, [isOrganizationOpeningRef, isWorkspaceOpeningRef, t]);

	const runStartTimer = useCallback(
		async (explicitTask?: TTask, onRequestLanded?: () => void): Promise<TimerStartOutcome> => {
			// The notes of a continued entry are taken as the start is asked, before the awaits below: the daily plan
			// dialog that asks for it closes at once, and its closing gives up notes still waiting (#5131)
			const pendingNotes = takePendingTimerStartNotes(store);
			// A new workspace is opening: its answer switches the session, and this timer would keep running in the
			// workspace left behind, out of sight (#5025)
			if (warnIfWorkspaceOpening()) {
				return 'blocked';
			}
			// Before the first await: a team switch during the tracking check or the project read drops the start
			const teamIdAtStart = activeTeamRef.current?.id;
			const isClearToStart = await canStartWithoutTrackingConflict();
			if (!isClearToStart) {
				return 'blocked';
			}

			// NOTE_FIX: Use explicit task if provided to avoid race conditions with taskId.current.
			// On a task page that page's task becomes the active one, so it is also the one to start.
			const { pageTask, taskToUse } = startTaskOf(
				explicitTask,
				pathname,
				detailedTask,
				activeTeamTaskRef.current
			);
			const taskIdToUse = taskToUse?.id;
			const projectIdToUse = timerStartProjectId(taskToUse, activeTeamRef.current);

			if (pageTask) setActiveTask(pageTask);

			if (!taskIdToUse) {
				toast.warning(t('toasts.timer.NO_TASK'), { id: 'timer-no-task' });
				return 'blocked';
			}

			const taskOnItsStartProject = taskOnStartProject(taskToUse, activeTeamRef.current);
			let isBillableToUse: boolean;
			try {
				isBillableToUse = await resolveTimerBillable(taskOnItsStartProject);
			} catch (error) {
				// The task's project could not be read: a start without it would record billable time as non-billable
				const reasonKey = errorReasonKeyOf(error) as DottedLanguageObjectStringPaths;
				toast.error(t('toasts.timer.START_FAILED'), { id: 'timer-start-failed', description: t(reasonKey) });
				return 'blocked';
			}
			// The person switched task or team while the project was read: the start they asked for no longer applies
			const isTaskStillChosen =
				Boolean(explicitTask) || Boolean(pageTask) || activeTeamTaskRef.current?.id === taskIdToUse;
			const isSameTeam = activeTeamRef.current?.id === teamIdAtStart;
			// Or a new workspace began opening during the checks above: the start would land in the workspace it leaves
			if (!isTaskStillChosen || !isSameTeam || warnIfWorkspaceOpening()) {
				return 'blocked';
			}
			// Asked again after the awaits above: a workspace may have started opening meanwhile (#5025)
			if (isWorkspaceOpeningRef.current) {
				toast.warning(t('toasts.timer.WORKSPACE_OPENING'), { id: 'timer-workspace-opening' });
				return 'blocked';
			}

			updateLocalTimerStatus({
				lastTaskId: taskIdToUse,
				runnedDateTime: Date.now(),
				running: true
			});

			if (!statusEnabled || isCurrentScope()) setTimerStatusFetching(true);
			// The notes of an entry continued from a report go with the start of its task, ahead of a draft typed in the
			// timer, and become the timer's notes once it runs (#5131 with #5113)
			const continuedNotes = notesForStartOf(pendingNotes, taskIdToUse);
			const notesToUse = continuedNotes ?? notesToSendAtStart(store.get(timerNotesState));
			// Until Gauzy answers, the status still says stopped: the team menu reads this instead (#5204)
			store.set(timerStartsInFlightState, (count) => count + 1);
			// The labels picked for this start: the entry's own from now on, so the next start begins without any
			const labelIdsToUse = store.get(timerLabelsState);
			const startRequest = startTimerMutate({
				taskId: taskIdToUse,
				projectId: projectIdToUse,
				// This tab's team: the team cookie is shared by every tab and may name another tab's team (#5120)
				organizationTeamId: teamIdAtStart,
				isBillable: isBillableToUse,
				description: notesToUse,
				labelIds: labelIdsToUse
			});
			const promise = trackTimerCommand(startRequest).then(async (res) => {
				res.data &&
					(!statusEnabled || isCurrentScope()) &&
					!isEqual(timerStatus, res.data) &&
					setTimerStatus(res.data);
				onRequestLanded?.();
				// The browser remembers the run it started, with the end the API gives it: until a heartbeat moves that end,
				// the start is where the app last followed it, and a tab closed before then is treated as any closed tab
				// (#5695). A run of a client that sends no heartbeat is never remembered here, so its age still proves nothing.
				rememberHeartbeat(res.data?.lastLog);
				// The run's first heartbeat goes now rather than a minute later, so every browser of the person reads it as
				// followed from its first seconds on (#5695). The start set the heartbeat's reference: it counts the
				// seconds since. A failure is logged by the heartbeat, and the next one goes with the interval. None while the
				// time the app did not follow is still to be settled, as for any heartbeat (#5123): the page may have
				// slept while the start was on its way.
				if (res.data?.running && !isUnfollowedTimeUnsettled()) {
					// Remembered as sent now: its answer may come back after a sleep
					const sentAt = Date.now();
					syncTimerMutate({
						source: ETimeLogSource.TEAMS,
						user: $user.current,
						timeLogId: res.data.lastLog?.id
					})
						.then((answer) => rememberHeartbeat(answer?.data?.lastLog, sentAt))
						.catch(() => undefined);
				}
				// The labels this start sent are the running entry's now; one picked while it was on its way stays picked
				store.set(timerLabelsState, (current) => current.filter((id) => !labelIdsToUse.includes(id)));
				// Notes typed before this start are the notes of the entry it created, and of no entry found running later.
				// Not once the member changed team meanwhile: the draft this start sent was dropped then, and the notes
				// typed since are for the next team's start. The team is read from the store, as the card that asked for
				// this start may be gone with the team left behind.
				const isStillTeamOfStart = store.get(activeTeamState)?.id === teamIdAtStart;
				if (isStillTeamOfStart) {
					store.set(timerNotesState, (notes) => {
						// Continued notes replace a draft: tied to the entry, the draft would overwrite them at the stop
						const notesSent =
							continuedNotes === undefined ? notes : { text: continuedNotes, timeLogId: null };
						const notesAfterStart = timerNotesAfterStart(notesSent, res.data, notesToUse);
						return notesAfterStart === notesSent ? notes : notesAfterStart;
					});
				}

				// Save active task via API when timer starts
				// Skip if we're on /task/ page because setActiveTask already does it
				// Wrapped in its own try/catch so a failure here doesn't propagate
				// to the outer .catch() that resets the timer state
				if (activeTeamId && taskIdToUse && user && !pathname?.startsWith('/task/')) {
					try {
						const currentMember = activeTeam?.members?.find((m) => m.employee?.userId === user.id);

						if (currentMember?.id) {
							await updateOrganizationTeamEmployeeActiveTask(currentMember.id, {
								organizationId: activeTeam?.organizationId,
								activeTaskId: taskIdToUse,
								organizationTeamId: activeTeam?.id,
								tenantId: activeTeam?.tenantId ?? ''
							});
						}
					} catch (error) {
						// useUpdateEmployeeActiveTask already told the user
						logErrorInDev('[Timer] Failed to update active task:', error);
					}
				}

				// Invalidate timer query for current team
				if (activeTeamId) {
					queryClient.invalidateQueries({
						queryKey: queryKeys.timer.all
					});
				}

				// Invalidate team-related queries to update member stats in real-time
				queryClient.invalidateQueries({
					queryKey: queryKeys.organizationTeams.all
				});

				return 'started' as const;
			});

			promise
				.catch((error) => {
					// Roll back the optimistic start, also when no active task was set (explicit or page task)
					updateLocalTimerStatus({
						lastTaskId: taskIdToUse ?? taskId.current ?? null,
						runnedDateTime: 0,
						running: false
					});
					logErrorInDev('startTimer', error);
					if (isTrackingOffRefusal(error)) {
						toast.warning(t('timer.TRACKING_DISABLED_MESSAGE'), { id: TRACKING_DISABLED_TOAST_ID });
						queryClient.invalidateQueries({ queryKey: queryKeys.organizationTeams.all });
						return;
					}
					if (isDailyPlanRequiredRefusal(error)) {
						toast.error(t('toasts.timer.START_FAILED'), {
							id: 'timer-start-failed',
							description: t('timer.DAILY_PLAN_REQUIRED_MESSAGE')
						});
						// The page may still show a plan that is gone: it is read again
						queryClient.invalidateQueries({ queryKey: queryKeys.dailyPlans.all });
						return;
					}
					const requiredFields = requiredTrackingFieldsOf(error);
					if (requiredFields) {
						const messageKey = requiredTrackingFieldsMessageKeyOf(requiredFields);
						toast.error(t('toasts.timer.START_FAILED'), {
							id: 'timer-start-failed',
							description: t(messageKey)
						});
						return;
					}
					const reasonKey = errorReasonKeyOf(error) as DottedLanguageObjectStringPaths;
					toast.error(t('toasts.timer.START_FAILED'), {
						id: 'timer-start-failed',
						description: t(reasonKey)
					});
				})
				.finally(() => {
					store.set(timerStartsInFlightState, (count) => Math.max(0, count - 1));
					if (!statusEnabled || isCurrentScope()) setTimerStatusFetching(false);
				});
			const moveTaskToInProgress = () => {
				if (!taskToUse) {
					return;
				}
				// The task as the list holds it now: what was saved on it while the start was on its way is kept
				const listedTask = store.get(teamTasksState).find((task) => task.id === taskToUse.id);
				const currentTask = listedTask ?? taskToUse;
				if (currentTask.status === ETaskStatusName.IN_PROGRESS) {
					return;
				}
				const selectedStatus = taskStatuses.find(
					(s) => s.name === ETaskStatusName.IN_PROGRESS && s.value === ETaskStatusName.IN_PROGRESS
				);
				const taskStatusId = selectedStatus?.id;
				updateTask({
					...currentTask,
					taskStatusId: taskStatusId ?? currentTask.taskStatusId,
					status: ETaskStatusName.IN_PROGRESS
				});
			};
			// The task moves to In Progress once the timer runs: a start that fails leaves its status as it was (#5683)
			const leaveTaskAsItWas = () => undefined;
			promise.then(moveTaskToInProgress, leaveTaskAsItWas);

			// Update Current user's active task to sync across multiple devices
			// Only execute this block on /task/ page to avoid redundancy
			if (taskToUse && pathname?.startsWith('/task/')) {
				const currentEmployeeDetails = activeTeam?.members?.find(
					(member) => member.employeeId === user?.employee?.id
				);
				if (currentEmployeeDetails && currentEmployeeDetails.id) {
					updateOrganizationTeamEmployeeActiveTask(currentEmployeeDetails.id, {
						organizationId: taskToUse.organizationId,
						activeTaskId: taskToUse.id,
						organizationTeamId: activeTeam?.id,
						tenantId: activeTeam?.tenantId ?? ''
					}).catch((error) => {
						// useUpdateEmployeeActiveTask already told the user
						logErrorInDev('[Timer] Failed to update active task (fire-and-forget):', error);
					});
				}
			}

			return promise;
		},
		[
			pathname,
			setActiveTask,
			detailedTask,
			taskId,
			updateLocalTimerStatus,
			setTimerStatusFetching,
			startTimerMutate,
			activeTeamTaskRef,
			activeTeamRef,
			timerStatus,
			setTimerStatus,
			taskStatuses,
			updateTask,
			activeTeam?.organizationId,
			activeTeam?.members,
			activeTeam?.id,
			activeTeam?.tenantId,
			user?.employee?.id,
			updateOrganizationTeamEmployeeActiveTask,
			t,
			canStartWithoutTrackingConflict,
			resolveTimerBillable,
			queryClient,
			activeTeamId,
			isCurrentScope,
			statusEnabled,
			warnIfWorkspaceOpening,
			store,
			syncTimerMutate,
			$user
		]
	);

	// Set before refreshUserData so its round trip is covered too: a call made while a start is running waits
	// for that start instead of sending a second POST /timer/start.
	const startTimer = useCallback(
		(explicitTask?: TTask) => {
			const pendingStart = pendingTimerStart();
			if (pendingStart) {
				// No task named, or the same one: the start in flight is the one asked for
				if (!explicitTask || explicitTask.id === pendingTimerStartTaskId()) return pendingStart;
				// Another task: fail, so the caller does not report the first task's start as its own
				toast.warning(t('toasts.timer.START_IN_PROGRESS'), { id: 'timer-start-in-progress' });
				return Promise.reject(new Error('A timer start for another task is already in progress'));
			}

			const request: Promise<TimerStartOutcome> = runStartTimer(explicitTask, () =>
				releaseStartGuard(request)
			).finally(() => releaseStartGuard(request));
			// The task runStartTimer will start: explicit, else the page's task on /task/*, else the active one
			holdStartGuard(
				request,
				explicitTask?.id ??
					(pathname?.startsWith('/task/') ? detailedTask?.id : undefined) ??
					activeTeamTaskRef.current?.id ??
					null
			);
			return request;
		},
		[runStartTimer, activeTeamTaskRef, pathname, detailedTask, t]
	);

	// ==================== STOP TIMER ====================

	const stopTimerMutate = stopTimerMutation.mutateAsync;
	const stopTimerNow = useCallback(() => {
		const previousLocalTimerStatus = localTimerStatusRef.current;
		updateLocalTimerStatus({
			lastTaskId: taskId.current || null,
			runnedDateTime: 0,
			running: false
		});

		// Use timerStatusRef instead of timerStatus to avoid closure issues
		if (!timerStatusRef.current?.running) {
			return Promise.resolve();
		}

		// The status stays "running" until the stop response lands, so a second stop sent meanwhile gets a 406
		if (pendingStopTimer) {
			return pendingStopTimer;
		}

		// Prevent duplicate stopTimer calls within 500ms
		// PRIMARY defense against race conditions causing 406 errors
		const timeSinceLastStop = Date.now() - lastStopTimerTimestamp;
		if (timeSinceLastStop < STOP_TIMER_DEBOUNCE_MS) {
			console.warn(`[stopTimer] Debounced duplicate call (${timeSinceLastStop}ms since last stop)`);
			return Promise.resolve();
		}

		// Update timestamp BEFORE calling the API to prevent race conditions
		lastStopTimerTimestamp = Date.now();

		// Sync the last few seconds of work before stopping
		// Placed after debounce check to avoid wasteful duplicate sync calls
		syncTimer();

		if (!statusEnabled || isCurrentScope()) setTimerStatusFetching(true);
		const runningLog = timerStatusRef.current?.lastLog;
		const notesAtStop = notesToSendAtStop(store.get(timerNotesState), runningLog);
		// Kept in the browser until the API answers: a stop refused because the session ended leaves with the page
		// for the sign-in page, and nothing else would remember that the person asked to stop, or when
		const employeeId = user?.employee?.id;
		if (runningLog?.id && employeeId) {
			saveStop({
				employeeId,
				timeLogId: runningLog.id,
				source: runningLog.source || ETimeLogSource.TEAMS,
				pressedAt: new Date(lastStopTimerTimestamp).toISOString()
			});
		}
		// Tracked after the sync above, so that sync's status read can never put a running timer back
		const request: Promise<void> = trackTimerCommand(
			// The run's own task: this browser may have picked another one before the run started elsewhere (#5696)
			stopTimerMutate({
				source: runningLog?.source || ETimeLogSource.TEAMS,
				description: notesAtStop,
				taskId: runningLog?.taskId ?? undefined
			})
		)
			.catch((error) => {
				// The session goes on: the timer does too, and the person asks again. Only a stop the session's end
				// took with it stays kept.
				// Only the stop kept for this run: with no run known, forgetting would drop another run's kept stop
				if (!isSessionEnding() && runningLog?.id) {
					forgetSavedStop(runningLog.id);
				}
				// The last known server status still says running: undo the optimistic stop so the clock agrees
				// with it, and refetch the status in case the stop landed after all. Only a running snapshot is put
				// back: a stop sent while another one was pending captured that one's optimistic running:false.
				if (
					previousLocalTimerStatus?.running &&
					timerStatusRef.current?.running &&
					(!statusEnabled || isCurrentScope())
				) {
					updateLocalTimerStatus(previousLocalTimerStatus);
				}
				queryClient.invalidateQueries({ queryKey: queryKeys.timer.all });
				throw error;
			})
			.then(async (res) => {
				// Answered: the run is stopped, or was already. A stop with no run known never forgets the stop kept for
				// another run (another person's, whose session ended in this browser)
				if (runningLog?.id) {
					forgetSavedStop(runningLog.id);
				}
				res.data &&
					(!statusEnabled || isCurrentScope()) &&
					!isEqual(timerStatus, res.data) &&
					setTimerStatus(res.data);
				releaseStopGuard(request);

				// The API may not apply notes sent with a stop: the member is told instead of finding them gone later.
				// Not awaited: the check may read the stopped entry again, and the stop does not wait for it.
				void warnWhenStopLostNotes({
					sentNotes: notesAtStop,
					notesAtAnswer: notesToSendAtStop(store.get(timerNotesState), runningLog),
					stoppedLogId: runningLog?.id,
					answeredLog: res.data?.lastLog,
					employeeId: user?.employee?.id
				});

				// Clear active task via API when timer stops. Skipped when the timer was already stopped: a team
				// switch can send two stops, and the one answered 406 may already carry the new team. Skipped too for a
				// run whose entry names another team: this team's task is not that run's, and stays picked (#5731)
				const stoppedRunTeamId = runningLog?.organizationTeamId;
				const wasRunOfAnotherTeam = !!stoppedRunTeamId && stoppedRunTeamId !== activeTeamId;
				if (activeTeamId && user && !('alreadyStopped' in res) && !wasRunOfAnotherTeam) {
					const currentMember = activeTeam?.members?.find((m) => m.employee?.userId === user.id);

					if (currentMember?.id) {
						// The timer is stopped by now: failing to clear the active task must not make the stop
						// look failed to its callers (a task card would then refuse to start the next task)
						try {
							await updateOrganizationTeamEmployeeActiveTask(currentMember.id, {
								organizationId: activeTeam?.organizationId,
								activeTaskId: null,
								organizationTeamId: activeTeam?.id,
								tenantId: activeTeam?.tenantId ?? ''
							});
						} catch (error) {
							logErrorInDev('[Timer] Failed to clear the active task after stop:', error);
						}
					}
				}

				// Invalidate timer query for current team
				if (activeTeamId) {
					queryClient.invalidateQueries({
						queryKey: queryKeys.timer.all
					});
				}

				// Invalidate team-related queries to update member stats in real-time
				queryClient.invalidateQueries({
					queryKey: queryKeys.organizationTeams.all
				});
				// The stopped log now counts in the reports and the timesheet
				queryClient.invalidateQueries({ queryKey: queryKeys.activities.all });
				queryClient.invalidateQueries({ queryKey: queryKeys.timesheet.all });
				if (activeTeamId) {
					queryClient.invalidateQueries({
						queryKey: queryKeys.organizationTeams.detail(activeTeamId)
					});
				}
			})
			.finally(() => {
				if (!statusEnabled || isCurrentScope()) setTimerStatusFetching(false);
				releaseStopGuard(request);
			});
		// onError already told the user. Most callers fire and forget the stop, so the rejection must not go
		// unhandled; callers that await it (stop then start) still receive it.
		request.catch(() => undefined);
		pendingStopTimer = request;
		return request;
	}, [
		timerStatus,
		setTimerStatus,
		stopTimerMutate,
		taskId,
		updateLocalTimerStatus,
		queryClient,
		activeTeamId,
		timerStatusRef,
		localTimerStatusRef,
		user,
		activeTeam,
		updateOrganizationTeamEmployeeActiveTask,
		syncTimer,
		isCurrentScope,
		statusEnabled,
		setTimerStatusFetching,
		store,
		warnWhenStopLostNotes
	]);

	// What becomes of the time the app did not follow is settled first (#5123): sent at once, the stop would end the
	// run at the present, with that time in it. When the run is stopped at its last heartbeat there, the stop that
	// waited has nothing left to end.
	const stopTimerNowRef = useSyncRef(stopTimerNow);
	const stopTimer = useCallback((): Promise<void> => {
		const settled = whenUnfollowedTimeIsSettled();
		if (!settled) {
			return stopTimerNow();
		}
		return settled.then((wasStoppedThere) => (wasStoppedThere ? undefined : stopTimerNowRef.current()));
	}, [stopTimerNow, stopTimerNowRef]);

	// ==================== SIDE EFFECTS ====================

	// Loading states
	useEffect(() => {
		if (firstLoad && statusEnabled && isCurrentScope()) {
			setTimerStatusFetching(loading);
		}
	}, [loading, firstLoad, isCurrentScope, setTimerStatusFetching, statusEnabled]);

	// Sync timer interval (every 60s while running)
	useEffect(() => {
		let syncTimerInterval: NodeJS.Timeout;
		if (manageRuntime && timerStatus?.running && firstLoad) {
			syncTimerInterval = setInterval(() => {
				syncTimer();
			}, SYNC_TIMER_INTERVAL);
		}
		return () => {
			if (syncTimerInterval) clearInterval(syncTimerInterval);
		};
	}, [syncTimer, timerStatus, firstLoad, manageRuntime]);

	// If active team changes then stop the timer and reinitialize
	useEffect(() => {
		if (lastActiveTeamId.current !== null && activeTeamId !== lastActiveTeamId.current && firstLoad) {
			// Stop timer if it's running from TEAMS source
			if (timerStatusRef.current?.running) {
				if (timerStatusRef.current.lastLog?.source === ETimeLogSource.TEAMS) {
					const timeSinceLastStop = Date.now() - lastStopTimerTimestamp;
					if (timeSinceLastStop > STOP_TIMER_EFFECT_DEBOUNCE_MS) {
						notifyAutomaticStop(stopTimer(), t('toasts.timer.STOPPED_TEAM_SWITCH'));
					}
				}
			}

			// Save active task for the previous team via API
			const previousTeamId = lastActiveTeamId.current;
			const previousTeam = lastActiveTeam.current;
			const previousTask = lastActiveTask.current;
			if (previousTeamId && previousTeam && previousTask && user) {
				const currentMember = previousTeam.members?.find((m) => m.employee?.userId === user.id);

				if (currentMember?.id && previousTask.id) {
					updateOrganizationTeamEmployeeActiveTask(currentMember.id, {
						organizationId: previousTeam.organizationId,
						activeTaskId: previousTask.id,
						organizationTeamId: previousTeam.id,
						tenantId: previousTeam.tenantId ?? ''
					}).catch((error) => {
						// useUpdateEmployeeActiveTask already told the user
						logErrorInDev('Failed to save active task on team switch:', error);
					});
				}
			}

			// Reinitialize the timer state for the new team
			setTimerStatus(null);

			// Invalidate the React Query cache to force a refetch for the new team
			queryClient.invalidateQueries({
				queryKey: queryKeys.timer.all
			});

			// Invalidate organization teams to reload totalTodayTasks and totalWorkedTasks
			queryClient.invalidateQueries({
				queryKey: queryKeys.organizationTeams.all
			});
		}

		if (activeTeamId) {
			lastActiveTeamId.current = activeTeamId;
			lastActiveTeam.current = activeTeam;
		}
	}, [
		firstLoad,
		activeTeamId,
		activeTeam,
		stopTimer,
		timerStatusRef,
		setTimerStatus,
		queryClient,
		user,
		updateOrganizationTeamEmployeeActiveTask,
		t
	]);

	// Track active task changes separately to keep lastActiveTask.current in sync
	useEffect(() => {
		if (activeTeamTask) {
			lastActiveTask.current = activeTeamTask;
		}
	}, [activeTeamTask]);

	// If active task changes then stop the timer
	useEffect(() => {
		// FIX: Skip if we're manually updating the active task to prevent race conditions
		if (isUpdatingActiveTask) {
			return;
		}

		const currentTaskId = activeTeamTask?.id;
		// Only a switch from one task to another stops the timer, or the person leaving the active task on purpose
		// (leaving the task, closing it). An active task the app emptied (a task that left the loaded list, a save
		// rolled back) is neither, and the last task stays the one to compare with, so a later run of this effect does
		// not stop the timer either (#5119)
		const isTaskSwitch =
			!!currentTaskId && lastActiveTaskId.current !== null && currentTaskId !== lastActiveTaskId.current;
		// Taking the task the run is on is no switch away from it: every browser of the person shows that task while
		// the run goes on, also one that showed another task until the run reached it (#5696)
		const isRunTask = !!currentTaskId && currentTaskId === timerStatusRef.current?.lastLog?.taskId;
		const isSwitchAwayFromRun = isTaskSwitch && !isRunTask;
		const leftTaskId = store.get(leftActiveTaskIdState);
		const isTaskLeft = !currentTaskId && leftTaskId !== null && leftTaskId === lastActiveTaskId.current;
		// The owner clears the mark once it has seen that task left, or another task taken
		const isLeftMarkSeen = leftTaskId !== null && (isTaskLeft || (!!currentTaskId && currentTaskId !== leftTaskId));
		if (isLeftMarkSeen && firstLoad) {
			store.set(leftActiveTaskIdState, null);
		}

		if ((isSwitchAwayFromRun || isTaskLeft) && timerStatusRef.current?.running && firstLoad) {
			// If timer is started at some other source keep the timer running...
			// If timer is started in the browser Stop the timer on Task Change
			// A run whose entry names another team is not this page's run: a task picked here never switches away from
			// it, and it is stopped only by its own Stop (#5731)
			const runTeamId = timerStatusRef.current.lastLog?.organizationTeamId;
			const isRunOfAnotherTeam = !!runTeamId && runTeamId !== activeTeamRef.current?.id;
			const isTeamsRun = timerStatusRef.current.lastLog?.source === ETimeLogSource.TEAMS;
			if (isTeamsRun && !isRunOfAnotherTeam) {
				const timeSinceLastStop = Date.now() - lastStopTimerTimestamp;
				if (timeSinceLastStop > STOP_TIMER_EFFECT_DEBOUNCE_MS) {
					notifyAutomaticStop(stopTimer(), t('toasts.timer.STOPPED_TASK_SWITCH'));
				}
			}
		}

		if (currentTaskId) {
			lastActiveTaskId.current = currentTaskId;
		}
	}, [firstLoad, activeTeamTask?.id, stopTimer, timerStatusRef, isUpdatingActiveTask, t, store, activeTeamRef]);

	// ==================== RETURN ====================

	return {
		timerStatus: filteredTimerStatus,
		timerStatusFetching,
		loading,
		getTimerStatus,
		startTimer,
		stopTimer,
		toggleTimer,
		syncTimer,
		syncTimerLoading: syncTimerMutation.isPending,
		hasPlan,
		hasPlanForTomorrow,
		canRunTimer,
		canTrack,
		isPlanVerified,
		activeTeamTask,
		rawTimerRunning: timerStatus?.running === true,
		statusResolved: statusEnabled ? scopedStatusQuery.isSuccess && isCurrentScope() : firstLoad,
		plansResolved
	};
}
