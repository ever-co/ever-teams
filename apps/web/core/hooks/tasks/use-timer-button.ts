// core/hooks/task-card/useTimerButton.ts
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStartStopTimerHandler } from '@/core/hooks/activities/use-start-stop-timer-handler';
import { useSetActiveTask } from '@/core/hooks/organizations/teams/use-team-tasks-state';
import { useTimerActions } from '@/core/hooks/timer';
import { ALREADY_TRACKING_TOAST_ID, type TimerStartOutcome } from '@/core/hooks/timer/use-timer-api';
import { useTimerOptimisticUI } from '@/core/hooks/activities/use-timer-optimistic-ui';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import { TTask } from '@/core/types/schemas/task/task.schema';
import { activeTeamRequiresPlanState, activeTeamTaskState, timerStatusState } from '@/core/stores';
import { runOfAnotherTeamState, teamTimerStatusState } from '@/core/stores/timer/team-timer-status';
import { useAtomValue, useStore } from 'jotai';
import { canTrackTask } from '@/core/lib/helpers/timer-policy';

// Custom hook to extract TimerButtonCall business logic
export function useTimerButtonLogic({ task }: { task: TTask }) {
	const [loading, setLoading] = useState(false);
	const timerStatus = useAtomValue(timerStatusState);
	const activeTeamTask = useAtomValue(activeTeamTaskState);
	// The status the page shows is read at the click: this hook runs once per task card
	const store = useStore();
	// PERF: this hook runs once PER TASK CARD. useTimerView() composes all three timer layers, and Layer 3
	// (useTimerUi) SUBSCRIBES to the ticking atoms (timeCounterState & co). Exactly one interval exists
	// app-wide — init-state.tsx owns it, because useTimerUi's effects are gated on a `firstLoad` that only
	// that instance ever flips — but every subscriber re-renders on its writes, i.e. 20x/second per card
	// while a timer runs, plus a wasted time-format computation each time. None of the five values below
	// come from Layer 3; they are all Layer 1 (useTimerApi). useTimerActions is the codebase's own
	// Layers-1+2 hook for exactly this case (its docblock: "No 50ms ticking interval").
	const { canTrack, canRunTimer, startTimer, stopTimer, hasPlan, getTimerStatus } = useTimerActions();
	const disabled = !canRunTimer;
	const { setActiveTask } = useSetActiveTask();
	const t = useTranslations();

	// Use optimistic UI hook for timer button feedback
	const { optimisticRunning, handleStop } = useTimerOptimisticUI({
		onStop: stopTimer
	});

	const activeTaskStatus = useMemo(
		() => (activeTeamTask?.id === task.id ? timerStatus : undefined),
		[activeTeamTask?.id, task.id, timerStatus]
	);

	// The team's plan rule alone: this hook runs once per task card, which should not re-render on team refreshes
	const requirePlan = useAtomValue(activeTeamRequiresPlanState);
	const isPlanRequired = Boolean(requirePlan);
	const canTrackThisTask = canTrackTask(canTrack, isPlanRequired, hasPlan, task.id);

	// A closed task does not start: checked at the click, and again when a start that waited for the timer read goes
	const warnWhenTaskClosed = useCallback(() => {
		const isClosed = task.status === 'closed';
		if (isClosed) {
			toast.warning(t('timer.TASK_CLOSED'), {
				id: 'timer-task-closed',
				description: t('toasts.timer.TASK_CLOSED_HINT')
			});
		}
		return isClosed;
	}, [task.status, t]);

	// The card's switch: the run this tab shows is stopped first, then the task starts
	const stopThenStart = useCallback(async () => {
		if (warnWhenTaskClosed()) {
			return;
		}
		if (timerStatus?.running) {
			// A run this page does not show, as one of another team of the person, is never ended by a task's Start:
			// the Start is refused, as the timer's own is (#5731, #5117)
			const isRunShown = store.get(teamTimerStatusState)?.running === true;
			if (!isRunShown) {
				toast.warning(t('timer.ALREADY_TRACKING_MESSAGE'), { id: ALREADY_TRACKING_TOAST_ID });
				return;
			}
			setLoading(true);
			try {
				// Use optimistic UI hook to handle stop with immediate feedback
				// If stop fails, this will throw and we won't continue to start
				await handleStop();
			} catch (error) {
				// Stop failed - don't continue to start a new timer
				// This prevents backend state inconsistency when stop fails
				// The stop mutation already showed why
				setLoading(false);
				console.error('Failed to stop timer before starting new one:', error);
				return;
			} finally {
				setLoading(false);
			}
		}

		// Await setActiveTask to prevent race condition with startTimer
		// Both setActiveTask and startTimer call updateOrganizationTeamEmployeeActiveTask
		// Without await, they run concurrently and cause 403 errors
		await setActiveTask(task);

		// Show immediate feedback to user
		const toastId = toast.loading(t('timer.STARTING_TIMER'), {
			description: task.title || undefined
		});

		try {
			// Note: The old code called updateOrganizationTeamEmployee directly here, but this was removed because:
			// 1. startTimer() already calls updateOrganizationTeamEmployeeActiveTask internally
			// 2. Calling it twice caused race conditions and 403 errors
			// 3. The startTimer function properly handles all necessary updates
			// Therefore, we only call startTimer() to avoid duplicate API calls and race conditions

			// NOTE_FIX: Pass task explicitly to startTimer to avoid race conditions
			// Between setActiveTask and startTimer, activeTeamTask might change due to useEffects or React Query refetches
			// Passing the task explicitly ensures startTimer uses the correct task
			const outcome: TimerStartOutcome = await startTimer(task);
			if (outcome !== 'started') {
				// startTimer already showed why nothing started
				toast.dismiss(toastId);
				return;
			}

			window.scrollTo({ top: 0, behavior: 'smooth' });
			toast.success(t('toasts.timer.STARTED'), { id: toastId });
		} catch (error) {
			// startTimer already shows the failure toast, so only the loading one is left to clear
			toast.dismiss(toastId);
			console.error('Failed to start timer:', error);
		}
	}, [task, timerStatus?.running, setActiveTask, startTimer, handleStop, t, warnWhenTaskClosed, store]);

	// Set while a start waits for this tab's first read of the timer: settles that start once the switch has run
	const queuedStartDone = useRef<(() => void) | null>(null);
	const isStatusRead = timerStatus !== null;

	useEffect(() => {
		const done = queuedStartDone.current;
		if (!done || !isStatusRead) {
			return;
		}
		queuedStartDone.current = null;
		setLoading(false);
		void stopThenStart().finally(done);
	}, [isStatusRead, stopThenStart]);

	// A start still waiting for that read when this Start goes away (its page left, or a newer Continue took its place)
	// is given up: nothing starts, and its caller settles, so Continue drops the notes it handed instead of leaving
	// them to a later start of the task
	useEffect(
		() => () => {
			const done = queuedStartDone.current;
			queuedStartDone.current = null;
			done?.();
		},
		[]
	);

	const startTimerWithTask = useCallback(async () => {
		if (warnWhenTaskClosed()) {
			return;
		}
		if (isStatusRead) {
			await stopThenStart();
			return;
		}

		// The page has not read the timer yet: a run it does not show would not be stopped first, the start would take
		// it for another device's and be refused, and the task change would then stop it, leaving nothing running
		// (#5684). The start goes once the timer is read, and settles when it has: a caller may wait for it (Continue
		// keeps the entry's notes until then).
		const switched = new Promise<void>((resolve) => {
			queuedStartDone.current = resolve;
		});
		setLoading(true);
		// The read, unless the start settles first: this Start went away, or another read of the timer let it switch
		const read = await Promise.race([
			Promise.resolve(getTimerStatus()).catch(() => undefined),
			switched.then(() => undefined)
		]);
		// No status came back: the start goes as before, and its own checks read the timer
		const hasNoStatus = !read?.data;
		const isStillQueued = queuedStartDone.current !== null;
		if (isStillQueued && hasNoStatus) {
			queuedStartDone.current = null;
			setLoading(false);
			await stopThenStart();
			return;
		}
		await switched;
	}, [warnWhenTaskClosed, isStatusRead, stopThenStart, getTimerStatus]);

	const { modals, startStopTimerHandler } = useStartStopTimerHandler({ startTimer, stopTimer });

	// The active task's own button. Over the person's run in another of their teams it is the red Stop, and it ends that
	// run, as the home timer's Stop does (#5731). The timer's handler refuses that stop: the timer shows such a run as
	// stopped and offers Start, which must not end it.
	const pressActiveTaskButton = useCallback(() => {
		const isRunOfAnotherTeam = activeTaskStatus?.running === true && store.get(runOfAnotherTeamState) !== null;
		if (!isRunOfAnotherTeam) {
			startStopTimerHandler();
			return;
		}
		// The stop shows why it failed; this only keeps the rejection from going unhandled
		handleStop().catch(() => undefined);
	}, [activeTaskStatus?.running, store, startStopTimerHandler, handleStop]);

	return {
		loading,
		activeTaskStatus,
		optimisticRunning,
		requirePlan,
		startTimerWithTask,
		modals,
		startStopTimerHandler,
		pressActiveTaskButton,
		canTrack: canTrackThisTask,
		disabled,
		hasPlan,
		activeTeamTask,
		startTimer,
		stopTimer,
		t
	};
}
