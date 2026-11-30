import { atom } from 'jotai';
import { ILocalTimerStatus } from '@/core/types/interfaces/timer/timer-status';
import { ITimerStatus, ITimerStatusReceipt } from '@/core/types/interfaces/timer/timer-status';

export const timerStatusState = atom<ITimerStatus | null>(null);

export const timerStatusFetchingState = atom<boolean>(false);

/**
 * The start requests on their way to Gauzy (#5204): the timer status says stopped until one lands, so the team menu
 * refuses to open another organization while this is above zero, as the started timer would be out of sight there. A
 * count, not a flag: a start that lands and ends its bookkeeping must not clear a later start still unanswered. A
 * break's start and end count too (#5216), until they settle.
 */
export const timerStartsInFlightState = atom<number>(0);

export const timeCounterState = atom<number>(0);

export const timerSecondsState = atom<number>(0);

export const timeCounterIntervalState = atom<number>(0);

export const localTimerStatusState = atom<ILocalTimerStatus | null>(null);

/**
 * The task the timer runs on, or is starting on: the local status says so before the start request is sent, the
 * server status once the run began, whichever device started it. Null while no timer runs.
 */
export const timerTaskIdState = atom<string | null>((get) => {
	const localStatus = get(localTimerStatusState);
	if (localStatus?.running && localStatus.lastTaskId) {
		return localStatus.lastTaskId;
	}
	const status = get(timerStatusState);
	if (status?.running && status.lastLog?.taskId) {
		return status.lastLog.taskId;
	}
	return null;
});

/** The time log of the run going on, as the server status names it. Null while no run goes on, or until a start lands. */
export const runningLogIdState = atom<string | null>((get) => {
	const status = get(timerStatusState);
	if (!status?.running) {
		return null;
	}
	return status.lastLog?.id ?? null;
});

/**
 * The time log of the run that went on when the person last picked a task in this tab. While a run goes on, every
 * browser of the person shows its task (#5696); during the run this names, the tab keeps the task they picked instead.
 */
export const taskPickedDuringRunState = atom<string | null>(null);

/** Whether the person picked a task in this tab during the run going on: the tab keeps that task until the run ends. */
export const keepsTaskPickedDuringRunState = atom<boolean>((get) => {
	const runLogId = get(runningLogIdState);
	if (runLogId === null) {
		return false;
	}
	return get(taskPickedDuringRunState) === runLogId;
});

// When the shell received the current status: a running status duration counts the running log up to then
export const timerStatusReceiptState = atom<ITimerStatusReceipt>({ status: null, receivedAt: 0 });
