'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { toast } from 'sonner';

import { STALE_TIMER_THRESHOLD, SYNC_TIMER_INTERVAL } from '@/core/constants/config/constants';
import { onSignOut } from '@/core/lib/auth/sign-out-cleanups';
import { logErrorInDev } from '@/core/lib/helpers/error-message';
import { isRunningTeamsLog, isStaleTeamsTimer } from '@/core/lib/helpers/timer-policy';
import { lookAtPageClock, watchPageSleep } from '@/core/lib/utils/timer/page-sleep';
import { forgetSavedStop, parseSavedStop, storedSavedStop } from '@/core/lib/utils/timer/saved-stop';
import { isBreakLog } from '@/core/lib/utils/timer/timer-break';
import {
	announceUnfollowedTimeSettled,
	askAboutUnfollowedTime,
	decideUnfollowedTime,
	dropUnfollowedTimeQuestion,
	forgetHeartbeat,
	inOneTabAtATime,
	isRunEndSeenHere,
	isUnfollowedTimeKept,
	rememberHeartbeat,
	rememberedHeartbeat,
	UNFOLLOWED_TIME_FLOOR_MS,
	unfollowedTimeOf,
	whenPageShows
} from '@/core/lib/utils/timer/unfollowed-time';
import { queryKeys } from '@/core/query/keys';
import { ApiErrorService } from '@/core/services/client/api-error.service';
import { timerService } from '@/core/services/client/api/timers';
import { ETimeLogSource } from '@/core/types/generics/enums/timer';
import { ITimeLog } from '@/core/types/interfaces/timer/time-log/time-log';
import { TEmployee } from '@/core/types/schemas/organization/employee.schema';
import { useWorkspaceLocale } from '@/core/hooks/common/use-workspace-locale';
import { startUnderTimerGuard, trackTimerCommand } from '@/core/hooks/timer/timer-command-guard';
import { dateFormatOf } from '@/core/lib/utils/workspace-formats';
import { forgetOwedKeep, oweKeep, type OwedKeep, owedKeepNow, owedKeepsOf } from '@/core/lib/utils/timer/owed-keep';
import { whenSentTimeSlotSettled } from '@/core/lib/helpers/timer';
import { isThisTabsTurn } from '@/core/lib/utils/timer/one-tab-lease';

/**
 * Refuses a Keep's next write once another tab of the browser took over (one-tab-lease.ts): it goes on from what is
 * recorded, and a write sent here as well would count those minutes twice.
 */
function assertThisTabsTurn(): void {
	if (!isThisTabsTurn()) throw new Error('Another tab of this browser took over writing the time kept');
}

/** The employee's last log, with the present the closed-tab rule goes by. */
async function readLastLog(employeeId: string) {
	const response = await timerService.getLastTimerLog(employeeId);
	const lastLog = response.data?.[0]?.lastLog;
	// A client clock running fast would cut live timers: use the server clock when the response exposes it.
	// Without it (the Gauzy API's CORS does not expose Date in direct mode), allow 5 minutes of client skew.
	const serverDate = Date.parse(response.headers?.date ?? '');
	const serverNow = Number.isNaN(serverDate) ? null : serverDate;
	const clientNow = Date.now();
	return { lastLog, clientNow, serverNow, now: serverNow ?? clientNow - 5 * 60_000 };
}

/**
 * Why a run was stopped at its last heartbeat, as the person reads it: its tab was closed, the app could not follow
 * it (the computer slept, the browser paused the tab), or they chose not to keep the time after it.
 */
type StoppedAtHeartbeatHint = 'STALE_STOPPED_HINT' | 'UNFOLLOWED_STOPPED_HINT' | 'UNFOLLOWED_STOP_CHOSEN_HINT';

/** Stops a TEAMS run at its last heartbeat rather than now, and tells the person when it ended, and why. */
function useStopAtLastHeartbeat() {
	const t = useTranslations();
	const locale = useWorkspaceLocale();
	const queryClient = useQueryClient();

	return useCallback(
		/** @param timeLogId When given, the stop names that run and never ends another one. */
		async (lastLog: ITimeLog & { stoppedAt: Date }, hint: StoppedAtHeartbeatHint, timeLogId?: string) => {
			try {
				await timerService.stopTimer({
					source: ETimeLogSource.TEAMS,
					startedAt: lastLog.startedAt,
					stoppedAt: lastLog.stoppedAt,
					...(timeLogId ? { timeLogId } : {})
				});
			} catch (error) {
				if (!ApiErrorService.isApiError(error)) throw error;
				// 409: another run is the running one by then, which this stop may not end. The run it names ended
				if (timeLogId && error.hasHttpResponseStatus(409)) {
					runsEndedWhileUnsettled += 1;
					return;
				}
				// 406: another tab or device stopped it first.
				if (!error.hasHttpResponseStatus(406)) throw error;
			}
			runsEndedWhileUnsettled += 1;

			const stoppedAt = dateFormatOf(locale, {
				dateStyle: 'medium',
				timeStyle: 'short'
			}).format(new Date(lastLog.stoppedAt));
			toast.info(t('toasts.timer.STALE_STOPPED', { stoppedAt }), {
				id: 'timer-stale-stopped',
				description: t(`toasts.timer.${hint}`)
			});
			void queryClient.invalidateQueries({ queryKey: queryKeys.timer.all });
			void queryClient.invalidateQueries({ queryKey: queryKeys.organizationTeams.all });
		},
		[locale, queryClient, t]
	);
}

type StopAtLastHeartbeat = ReturnType<typeof useStopAtLastHeartbeat>;

/** Whether this browser saw the run with the end the API gives it: it sent that heartbeat, or started the run. */
function isLastLogEndSeenHere(lastLog: ITimeLog | null | undefined): boolean {
	if (!lastLog?.stoppedAt) {
		return false;
	}
	return isRunEndSeenHere(lastLog, new Date(lastLog.stoppedAt).getTime(), rememberedHeartbeat());
}

/**
 * Stops a TEAMS timer that a closed tab left running, at its last heartbeat rather than now, so the time
 * after the tab closed is not credited. Resolves to true when the employee's last log was such a timer.
 */
export function useStopStaleTeamsTimer() {
	const stopAtLastHeartbeat = useStopAtLastHeartbeat();

	return useCallback(
		async (employeeId: string) => {
			const { lastLog, now } = await readLastLog(employeeId);
			const isEndSeenHere = isLastLogEndSeenHere(lastLog);
			if (!isStaleTeamsTimer(lastLog, now, STALE_TIMER_THRESHOLD.value, isEndSeenHere)) return false;

			await stopAtLastHeartbeat(lastLog, 'STALE_STOPPED_HINT');
			return true;
		},
		[stopAtLastHeartbeat]
	);
}

/** Whether the log is the run, still running, with the last heartbeat it had: nothing changed it meanwhile. */
function isRunAsItWas(log: ITimeLog | null | undefined, timeLogId: string, heartbeat: number): boolean {
	return (
		isRunningTeamsLog(log) && log.id === timeLogId && new Date(log.stoppedAt ?? Number.NaN).getTime() === heartbeat
	);
}

/**
 * The stop at its last heartbeat this page owes a run, until it is applied: the person chose it, or the closed-tab
 * delay was reached. A check that runs again after that stop failed applies it rather than asking again.
 */
let owedStop: { timeLogId: string; heartbeat: number; hint: StoppedAtHeartbeatHint } | null = null;

/** What resuming an owed Keep did (resumeOwedKeep). */
type OwedKeepOutcome = 'settled' | 'waiting' | 'none';

/**
 * How far past this browser's last write a run's heartbeat may be and still be that write's: the API's clock and the
 * computer's, as a Keep measured them, are a request apart. Later, another tab or device followed the run.
 */
const OWN_WRITE_LEEWAY_MS = 30_000;

/**
 * Stops the run at its last heartbeat, as a timer command under the start guard every timer shares: a start asked
 * meanwhile waits for it, where it would otherwise end the run at the present (Gauzy's start ends whatever runs), and
 * a heartbeat's status read cannot put the run back on screen. It names the run, and reads it again first: a run
 * started meanwhile, or this one kept from another tab or device, is never ended.
 */
async function stopAtHeartbeatUnderGuard(
	stopAtLastHeartbeat: StopAtLastHeartbeat,
	employeeId: string,
	run: ITimeLog & { stoppedAt: Date },
	hint: StoppedAtHeartbeatHint
): Promise<void> {
	const heartbeat = new Date(run.stoppedAt).getTime();
	const stop = async () => {
		const latest = (await readLastLog(employeeId)).lastLog;
		if (isRunAsItWas(latest, run.id, heartbeat)) {
			await stopAtLastHeartbeat(run, hint, run.id);
			return;
		}
		// Stopped meanwhile, or another run took its place: a stop that waited has nothing left to end
		if (!isRunningTeamsLog(latest) || latest.id !== run.id) {
			runsEndedWhileUnsettled += 1;
		}
	};
	// A command that already holds the guard is not waited for: it may itself wait for this time to be settled (a break,
	// whose stop of the work waits), and neither would ever end. The stop then goes as a timer command beside it, still
	// naming its run once read again: a start landing first has ended the run, and the stop finds nothing to end
	await (startUnderTimerGuard(stop) ?? trackTimerCommand(stop()));
}

/**
 * Keeps the time the run went on without the app, as its stop at the last heartbeat goes: a timer command under the
 * start guard, which reads the run again first. Gauzy writes a slot to the employee's newest run, whatever run it
 * names, so a run stopped or kept elsewhere meanwhile, or replaced by another one, gets nothing: the time is another
 * run's to count, or already counted. Otherwise the whole time since the last heartbeat is written, in the slots of
 * the windows it spans (an ordinary heartbeat would write one interval, on the present). Resolves to whether it was.
 */
async function keepUnderGuard(employeeId: string, run: ITimeLog & { stoppedAt: Date }): Promise<boolean> {
	const heartbeat = new Date(run.stoppedAt).getTime();
	let isKept = false;
	const keep = async () => {
		const facts = await readLastLog(employeeId);
		const latest = facts.lastLog;
		if (!isRunAsItWas(latest, run.id, heartbeat)) {
			// Stopped meanwhile, or another run took its place: a stop that waited has nothing left to end
			if (!isRunningTeamsLog(latest) || latest.id !== run.id) runsEndedWhileUnsettled += 1;
			return;
		}
		// The present as near as it can be told: not the closed-tab rule's, which allows a clock running fast
		const unfollowedFor = unfollowedTimeOf(run, heartbeat, {
			now: facts.serverNow ?? facts.clientNow,
			clientNow: facts.clientNow,
			remembered: rememberedHeartbeat()
		});
		const toMs = heartbeat + Math.max(0, unfollowedFor);
		const owed: OwedKeep = {
			employeeId,
			timeLogId: run.id,
			heartbeat,
			fromMs: heartbeat,
			toMs,
			apiOffsetMs: toMs - facts.clientNow,
			writtenAtMs: toMs,
			keptAt: Date.now()
		};
		// A record of the same run and heartbeat may be another tab's, being written: it is never replaced from here
		assertThisTabsTurn();
		// Owed until all of it is written, for every tab and the next load of the page (owed-keep.ts)
		oweKeep(owed);
		await writeOwedKeep(employeeId, owed, toMs, run.startedAt);
		isKept = true;
	};
	await (startUnderTimerGuard(keep) ?? trackTimerCommand(keep()));
	return isKept;
}

/**
 * Writes a kept run's time from where its writing stands to `untilMs`, telling every tab how far it got.
 *
 * @param runStartedAt When the run started, from where its slots are read (timerService.catchUpTimeSlots).
 */
async function writeOwedKeep(
	employeeId: string,
	owed: OwedKeep,
	untilMs: number,
	runStartedAt: ITimeLog['startedAt']
): Promise<void> {
	const kept = await timerService.catchUpTimeSlots({
		source: ETimeLogSource.TEAMS,
		employeeId,
		timeLogId: owed.timeLogId,
		fromMs: owed.fromMs,
		toMs: untilMs,
		runStartedAtMs: new Date(runStartedAt ?? Number.NaN).getTime(),
		// A slot sent before without an answer may have landed: its window tells, before it is sent again
		unanswered: owed.unanswered,
		// Each write, and each record of how far they got, only while no other tab took over (one-tab-lease.ts)
		onSending: (slot) => {
			assertThisTabsTurn();
			owed.unanswered = slot;
			oweKeep(owed);
		},
		onWritten: (writtenUntilMs) => {
			assertThisTabsTurn();
			owed.fromMs = writtenUntilMs;
			owed.unanswered = undefined;
			owed.writtenAtMs = Date.now() + owed.apiOffsetMs;
			oweKeep(owed);
		}
	});
	forgetOwedKeep(owed);
	rememberHeartbeat(kept?.data?.lastLog);
}

/**
 * Writes the rest of a Keep whose writing is not over, read afresh: another tab may have written some of it, or all
 * of it, while this one waited. The run is read again first.
 *
 * - Another run is the newest: Gauzy would write the slots to it, so nothing more is written.
 * - The run was stopped: the rest of the time kept is written to it, and its end does not move.
 * - Another tab or device followed the run after this Keep's writes: the rest of the time kept is written, and the
 *   time after it is theirs. Not while the time since their last heartbeat is still to be settled (they may have
 *   closed long ago): a write moves the end of a running run to the present. It waits for that time to be settled
 *   as any is (the question, the closed-tab rule), and is written after.
 * - Else the run's heartbeat is this Keep's. When the page followed the run since (a retry, a reload a moment later),
 *   the rest is written on to the present, as a heartbeat would. When it did not, for longer than the app's ordinary
 *   pace, the run is stopped where the person last kept it, and only the time kept is written: writing to a running
 *   run moves its end to the present, which would count time nobody followed.
 *
 * Resolves `settled` when it settled the run's time (written to the present, or the run stopped), `waiting` when
 * the run's own time is to be settled first, and `none` when nothing was owed any more, or another run is the newest.
 */
async function resumeOwedKeep(
	stopAtLastHeartbeat: StopAtLastHeartbeat,
	employeeId: string,
	listed: OwedKeep
): Promise<OwedKeepOutcome> {
	if (!owedKeepNow(listed)) return 'none';
	const facts = await readLastLog(employeeId);
	// Read again once the run is read, nearest the write: another tab may have written some of it meanwhile, sent a
	// slot of it, or written all of it
	const owed = owedKeepNow(listed);
	if (!owed) return 'none';
	const latest = facts.lastLog;
	if (latest?.id !== owed.timeLogId) {
		forgetOwedKeep(owed);
		// A stop that waited has nothing left to end
		runsEndedWhileUnsettled += 1;
		return 'none';
	}
	const runStartedAt = latest?.startedAt;
	if (!isRunningTeamsLog(latest)) {
		await writeOwedKeep(employeeId, owed, owed.toMs, runStartedAt);
		return 'settled';
	}
	const readHeartbeat = new Date(latest.stoppedAt ?? Number.NaN).getTime();
	const heartbeat = Number.isNaN(readHeartbeat) ? owed.heartbeat : readHeartbeat;
	const apiNow = facts.serverNow ?? Date.now() + owed.apiOffsetMs;
	if (heartbeat > Math.max(owed.writtenAtMs, owed.toMs) + OWN_WRITE_LEEWAY_MS) {
		if (apiNow - heartbeat > UNFOLLOWED_TIME_FLOOR_MS) return 'waiting';
		await writeOwedKeep(employeeId, owed, owed.toMs, latest.startedAt);
		return 'settled';
	}
	const followedUntil = Math.max(heartbeat, owed.toMs);
	if (apiNow - followedUntil <= UNFOLLOWED_TIME_FLOOR_MS) {
		await writeOwedKeep(employeeId, owed, apiNow, latest.startedAt);
		return 'settled';
	}
	await stopAtLastHeartbeat({ ...latest, stoppedAt: new Date(followedUntil) }, 'UNFOLLOWED_STOPPED_HINT', latest.id);
	// Stopped there, unless another run took its place meanwhile, which the slots would then go to
	if ((await readLastLog(employeeId)).lastLog?.id !== owed.timeLogId) {
		forgetOwedKeep(owed);
		return 'settled';
	}
	await writeOwedKeep(employeeId, owed, owed.toMs, latest.startedAt);
	return 'settled';
}

/** What the Keeps owed to the employee's runs left: whether one settled the run's time, and whether one waits. */
interface OwedKeepsOutcome {
	isSettled: boolean;
	isWaiting: boolean;
}

/**
 * Writes the rest of every Keep owed to the employee's runs (owed-keep.ts), each as the Keep went: a timer command
 * under the start guard. Found by the employee, whatever the run's heartbeat is now: the slots written moved it.
 * The caller holds the tab lock (inOneTabAtATime).
 */
async function resumeOwedKeepsHere(
	stopAtLastHeartbeat: StopAtLastHeartbeat,
	employeeId: string
): Promise<OwedKeepsOutcome> {
	const outcomes: OwedKeepOutcome[] = [];
	// One after the other: each reads the run, which the one before may have stopped
	for (const owed of owedKeepsOf(employeeId)) {
		// A slot sent without an answer may still be landing: waited out here, not with the start guard held
		if (owed.unanswered) await whenSentTimeSlotSettled(owed.unanswered);
		const resume = async () => {
			outcomes.push(await resumeOwedKeep(stopAtLastHeartbeat, employeeId, owed));
		};
		await (startUnderTimerGuard(resume) ?? trackTimerCommand(resume()));
	}
	return { isSettled: outcomes.includes('settled'), isWaiting: outcomes.includes('waiting') };
}

/**
 * Writes the rest of every Keep owed to the employee's runs, in one tab at a time. The check does it first, whether
 * a timer runs or not (a run stopped since is still owed its slots), and once more after the run's own time is
 * settled, for a Keep that waited for it.
 */
function useResumeOwedKeeps() {
	const stopAtLastHeartbeat = useStopAtLastHeartbeat();

	return useCallback(
		async (employeeId: string): Promise<OwedKeepsOutcome> => {
			if (owedKeepsOf(employeeId).length === 0) return { isSettled: false, isWaiting: false };
			return inOneTabAtATime(() => resumeOwedKeepsHere(stopAtLastHeartbeat, employeeId));
		},
		[stopAtLastHeartbeat]
	);
}

/** What the settling of a run's time does that needs the page: the stop at the last heartbeat, and a word. */
interface SettleActions {
	stopAtLastHeartbeat: StopAtLastHeartbeat;
	/** The person kept the time of a run that changed elsewhere meanwhile: nothing was kept, and the timer reads again. */
	tellNothingKept: () => void;
}

/** Tells the person that their Keep kept nothing, the run having changed elsewhere, and has the timer read again. */
function useTellNothingKept() {
	const t = useTranslations();
	const queryClient = useQueryClient();

	return useCallback(() => {
		toast.info(t('toasts.timer.UNFOLLOWED_KEEP_CHANGED'), { id: 'timer-unfollowed-keep-changed' });
		void queryClient.invalidateQueries({ queryKey: queryKeys.timer.all });
		void queryClient.invalidateQueries({ queryKey: queryKeys.organizationTeams.all });
	}, [queryClient, t]);
}

/**
 * The stop at its last heartbeat a run is owed without asking: past the closed-tab delay, or the one the person chose
 * before that stop failed. Null when the person is to be asked.
 */
function stopOwedWithoutAsking(
	decision: 'ask' | 'stop',
	runId: string,
	heartbeat: number,
	unansweredHint: StoppedAtHeartbeatHint
): StoppedAtHeartbeatHint | null {
	if (decision === 'stop') return unansweredHint;
	if (owedStop?.timeLogId === runId && owedStop.heartbeat === heartbeat) return owedStop.hint;
	return null;
}

/**
 * Asks the person about the run's time since its last heartbeat. Resolves what to apply (`keep`, or the hint of the
 * stop at the last heartbeat), or how the settling ends without it: `settled` (the question dropped), `hidden`, or
 * `again` when another tab settled it and the run is to be read again.
 */
async function askAboutRun(
	employeeId: string,
	runId: string,
	facts: { now: number; clientNow: number },
	heartbeat: number,
	unansweredHint: StoppedAtHeartbeatHint
): Promise<StoppedAtHeartbeatHint | 'keep' | 'settled' | 'hidden' | 'again'> {
	const answer = await askAboutUnfollowedTime(
		{ employeeId, timeLogId: runId, from: new Date(heartbeat).toISOString(), until: facts.clientNow },
		STALE_TIMER_THRESHOLD.value - (facts.now - heartbeat)
	);
	switch (answer) {
		case 'hidden':
			return 'hidden';
		case 'dropped':
			return 'settled';
		case 'elsewhere':
			return 'again';
		case 'keep':
			return 'keep';
		case 'stop':
			return 'UNFOLLOWED_STOP_CHOSEN_HINT';
		default:
			// Unanswered until the closed-tab delay was reached
			return unansweredHint;
	}
}

/**
 * Applies the answer about the run's time, owed until its write goes through (owed-keep.ts, owedStop), and tells the
 * other tabs once it did.
 */
async function applyAnswer(
	actions: SettleActions,
	employeeId: string,
	run: ITimeLog & { stoppedAt: Date },
	answer: StoppedAtHeartbeatHint | 'keep'
): Promise<void> {
	const heartbeat = new Date(run.stoppedAt).getTime();
	const from = new Date(heartbeat).toISOString();
	if (answer === 'keep') {
		const isKept = await keepUnderGuard(employeeId, run);
		if (!isKept) {
			actions.tellNothingKept();
			return;
		}
		announceUnfollowedTimeSettled(run.id, from, true);
		return;
	}
	owedStop = { timeLogId: run.id, heartbeat, hint: answer };
	await stopAtHeartbeatUnderGuard(actions.stopAtLastHeartbeat, employeeId, run, answer);
	owedStop = null;
	announceUnfollowedTimeSettled(run.id, from, false);
}

/**
 * Settles the time of the run in this tab, which alone does so (inOneTabAtATime): it reads the run again, since
 * another tab may have settled it while this one waited, then asks the person, and applies the answer. Resolves
 * `hidden` when the page was hidden before they answered: the question is put again once it shows.
 */
async function settleInThisTab(
	actions: SettleActions,
	employeeId: string,
	runId: string,
	unansweredHint: StoppedAtHeartbeatHint
): Promise<'settled' | 'hidden'> {
	// A Keep another tab could not finish while this one waited is written here first, before anything is decided
	if ((await resumeOwedKeepsHere(actions.stopAtLastHeartbeat, employeeId)).isSettled) return 'settled';
	const facts = await readLastLog(employeeId);
	const { lastLog } = facts;
	if (!isRunningTeamsLog(lastLog) || lastLog.id !== runId) {
		// Stopped at its last heartbeat in another tab, or ended meanwhile: a stop that waited has nothing left to end
		runsEndedWhileUnsettled += 1;
		return 'settled';
	}
	const decision = decideUnfollowedTime({ ...facts, remembered: rememberedHeartbeat() });
	if (decision === 'follow' || !lastLog.stoppedAt) return 'settled';

	const run = lastLog as ITimeLog & { stoppedAt: Date };
	const heartbeat = new Date(run.stoppedAt).getTime();
	const owed = stopOwedWithoutAsking(decision, runId, heartbeat, unansweredHint);
	// Kept in another tab, whose write failed: the answer stands
	if (!owed && isUnfollowedTimeKept(runId, new Date(heartbeat).toISOString())) return 'settled';
	const answer = owed ?? (await askAboutRun(employeeId, runId, facts, heartbeat, unansweredHint));
	// Another tab settled it: what it did is read again
	if (answer === 'again') return settleInThisTab(actions, employeeId, runId, unansweredHint);
	if (answer === 'settled' || answer === 'hidden') return answer;

	await applyAnswer(actions, employeeId, run, answer);
	return 'settled';
}

/**
 * Settles the time the employee's run went on without a heartbeat (unfollowed-time.ts), as the app loads or as
 * the page wakes up: nothing for a moment, the stop at the last heartbeat past the closed-tab delay, and in between
 * the question to the person, whose answer is applied here.
 *
 * - They keep the time: the whole of it is written at once, from the last heartbeat, so the run ends at the present
 *   again. Not when the run changed elsewhere meanwhile: they are told that nothing was kept.
 * - They stop the run at its last heartbeat, or leave the question unanswered until the closed-tab delay is
 *   reached: the run is stopped there, if it is still as it was when the question was asked. One that went on
 *   meanwhile, kept from another device, is left alone.
 * - With several tabs open, one asks: the one the person sees, and one at a time. The others wait, then find the time
 *   settled when they read the run again.
 */
function useSettleUnfollowedTime() {
	const stopAtLastHeartbeat = useStopAtLastHeartbeat();
	const tellNothingKept = useTellNothingKept();

	return useCallback(
		/** @param wasAsleep Whether the page's scripts had stopped running, rather than the app being opened. */
		async (employeeId: string, wasAsleep: boolean) => {
			const facts = await readLastLog(employeeId);
			const { lastLog } = facts;
			const decision = decideUnfollowedTime({ ...facts, remembered: rememberedHeartbeat() });
			if (decision === 'follow' || !lastLog?.id || !lastLog.stoppedAt) return;

			const runId = lastLog.id;
			const unansweredHint = wasAsleep ? 'UNFOLLOWED_STOPPED_HINT' : 'STALE_STOPPED_HINT';
			if (decision === 'stop') {
				const run = lastLog as ITimeLog & { stoppedAt: Date };
				await inOneTabAtATime(() =>
					stopAtHeartbeatUnderGuard(stopAtLastHeartbeat, employeeId, run, unansweredHint)
				);
				announceUnfollowedTimeSettled(runId, new Date(run.stoppedAt).toISOString(), false);
				return;
			}

			const actions: SettleActions = { stopAtLastHeartbeat, tellNothingKept };
			let outcome: 'settled' | 'hidden';
			do {
				// A question is put where the person can see it: a hidden tab waits until it shows
				await whenPageShows();
				outcome = await inOneTabAtATime(() => settleInThisTab(actions, employeeId, runId, unansweredHint));
			} while (outcome === 'hidden');
		},
		[stopAtLastHeartbeat, tellNothingKept]
	);
}

/**
 * Applies the stop the employee asked for as their session ended, which the browser kept (saved-stop.ts): the run it
 * was pressed for ends at the time it was pressed, as it would have with a session that went on. Resolves to true
 * when that stop ended the run.
 *
 * It ends that run only, and only while it is still the running one. It never ends the run before its last
 * heartbeat, up to which the API has it going on (a computer clock running late would). And when the app was no
 * longer following the run as Stop was pressed (the computer had slept, the tab was frozen), the time since its last
 * heartbeat is no more counted than after a closed tab: the run is left to that rule, which ends it at the heartbeat.
 */
function useApplySavedStop() {
	const t = useTranslations();
	const locale = useWorkspaceLocale();
	const queryClient = useQueryClient();

	return useCallback(
		async (employeeId: string, isTrackingTime: boolean) => {
			const savedStop = parseSavedStop(storedSavedStop());
			// Another employee's stop stays for them: they may sign in again on this browser
			if (!savedStop || savedStop.employeeId !== employeeId) return false;
			// Nothing runs for the employee anymore: the run was stopped meanwhile
			if (!isTrackingTime) {
				forgetSavedStop(savedStop.timeLogId);
				return false;
			}

			const response = await timerService.getLastTimerLog(employeeId);
			const lastLog = response.data?.[0]?.lastLog;
			const pressedAt = Date.parse(savedStop.pressedAt);
			const isStillItsRun = !!lastLog?.isRunning && lastLog.id === savedStop.timeLogId;
			if (!isStillItsRun || isStaleTeamsTimer(lastLog, pressedAt)) {
				forgetSavedStop(savedStop.timeLogId);
				return false;
			}

			// The time Stop was pressed is the computer's. Never before the run's last heartbeat, which a clock running
			// late would give, nor after the present on the API's clock, when the answer gives it (a clock running fast)
			const lastHeartbeat = new Date(lastLog.stoppedAt ?? Number.NaN).getTime();
			const serverNow = Date.parse(response.headers?.date ?? '');
			const earliest = Number.isNaN(lastHeartbeat) ? pressedAt : lastHeartbeat;
			const latest = Number.isNaN(serverNow) ? Number.POSITIVE_INFINITY : Math.max(serverNow, earliest);
			const stoppedAt = new Date(Math.min(Math.max(pressedAt, earliest), latest)).toISOString();

			try {
				await timerService.stopTimer({
					source: savedStop.source,
					startedAt: lastLog.startedAt,
					stoppedAt,
					timeLogId: savedStop.timeLogId
				});
			} catch (error) {
				// 406: the run was stopped as this stop arrived. 409: another run is the running one by then. Neither
				// is a run this stop may end.
				if (!(ApiErrorService.isApiError(error) && error.hasHttpResponseStatus(406, 409))) throw error;
				forgetSavedStop(savedStop.timeLogId);
				return false;
			}

			forgetSavedStop(savedStop.timeLogId);
			const shownStoppedAt = dateFormatOf(locale, {
				dateStyle: 'medium',
				timeStyle: 'short'
			}).format(new Date(stoppedAt));
			toast.info(t('toasts.timer.STALE_STOPPED', { stoppedAt: shownStoppedAt }), {
				id: 'timer-saved-stop-applied',
				description: t('toasts.timer.SAVED_STOP_HINT')
			});
			void queryClient.invalidateQueries({ queryKey: queryKeys.timer.all });
			void queryClient.invalidateQueries({ queryKey: queryKeys.organizationTeams.all });
			return true;
		},
		[locale, queryClient, t]
	);
}

/**
 * The page's closed-tab checks: the employees whose check is over, and the check in flight per employee. Module
 * scope on purpose (#5118): the check runs once per page load. The timer's owner mounts again within a page (the
 * (main) layout after a page outside it), and a check made again then found the run this page kept alive stale,
 * with no heartbeat while the owner was unmounted, and stopped it as left behind by a closed tab. A run this page
 * keeps alive is never one the check sees: the heartbeat waits for the check, which does not run again.
 */
const checkedEmployees = new Set<string>();
const checksInFlight = new Map<string, Promise<void>>();
/**
 * How many runs this page found ended while their time without the app was settled: stopped at their last heartbeat,
 * here or in another tab, or ended meanwhile. A stop that waited for one has nothing left to end.
 */
let runsEndedWhileUnsettled = 0;

/**
 * The page's sleeps (#5123). When its scripts stopped running for longer than the app's ordinary pace (the computer
 * slept, the browser paused the tab), the page no longer kept the run alive, and the check runs again: this is the
 * one case in which a page checks twice. Until that check is over no heartbeat is sent, as on a page load.
 */
let sleeps = 0;
/**
 * Whether a check is due: from the page's load, from the start of each check and after each sleep, until a check
 * goes through. One that failed leaves it due: it runs again, and the heartbeat and the stops wait for it meanwhile.
 */
let isCheckDue = true;
let hasSleptSinceCheck = false;
let hasCheckedOnce = false;
let mountedGuards = 0;
let whenSettled: { promise: Promise<void>; settle: () => void } | null = null;
/** Runs at once the check a mounted guard waits to try again after a failure, when there is one. */
let retryCheckNow: (() => void) | null = null;
const sleepListeners = new Set<() => void>();

/** The moment the check that is due goes through. */
function settledPromise(): Promise<void> {
	if (!whenSettled) {
		let settle: () => void = () => undefined;
		const promise = new Promise<void>((resolve) => {
			settle = resolve;
		});
		whenSettled = { promise, settle };
	}
	return whenSettled.promise;
}

/** The stops that wait go ahead. */
function releaseWaitingStops(): void {
	whenSettled?.settle();
	whenSettled = null;
}

function onPageSlept(): void {
	sleeps += 1;
	isCheckDue = true;
	hasSleptSinceCheck = true;
	checkedEmployees.clear();
	for (const listener of [...sleepListeners]) listener();
}

function onChecked(): void {
	hasCheckedOnce = true;
	isCheckDue = false;
	hasSleptSinceCheck = false;
	releaseWaitingStops();
}

/** Whether the browser discarded this tab to free memory, and loaded it again when the person came back to it. */
function wasPageDiscarded(): boolean {
	return typeof document !== 'undefined' && (document as Document & { wasDiscarded?: boolean }).wasDiscarded === true;
}

function subscribeToSleeps(listener: () => void): () => void {
	sleepListeners.add(listener);
	return () => {
		sleepListeners.delete(listener);
	};
}

/**
 * Whether the time a run went on without the app is still to be settled, on a page that settles it (the guard is
 * mounted): a check is due, on a page load or after a sleep, and none went through yet. The sender of a heartbeat
 * asks first, and sends none meanwhile, or the heartbeat would put that time in the run before the person has said
 * what becomes of it.
 */
export function isUnfollowedTimeUnsettled(): boolean {
	lookAtPageClock();
	return mountedGuards > 0 && isCheckDue;
}

/**
 * The moment that time is settled, or null when nothing is to be settled. A stop asked meanwhile waits for it: sent
 * at once, it would end the run at the present, with that time in it. A check that fails does not settle it: the
 * stop waits for the check that goes through, and has a failed one tried again at once rather than a minute later.
 *
 * @returns Whether the run ended meanwhile (stopped at its last heartbeat, here or in another tab): the stop that
 * waited then sends nothing.
 */
export function whenUnfollowedTimeIsSettled(): Promise<boolean> | null {
	if (!isUnfollowedTimeUnsettled()) {
		return null;
	}
	const endedBefore = runsEndedWhileUnsettled;
	const settled = settledPromise();
	retryCheckNow?.();
	return settled.then(() => runsEndedWhileUnsettled !== endedBefore);
}

// The person's runs, as this page knew them, go with the session (sign-out-cleanups.ts). Nothing is left to settle
onSignOut(() => {
	checkedEmployees.clear();
	checksInFlight.clear();
	dropUnfollowedTimeQuestion();
	forgetHeartbeat();
	owedStop = null;
	isCheckDue = false;
	hasSleptSinceCheck = false;
	releaseWaitingStops();
});

/** Runs the employee's check unless this page ran it: a check in flight is shared, a failed one runs again. */
function checkOncePerPage(employeeId: string, check: () => Promise<unknown>): Promise<void> {
	const inFlight = checksInFlight.get(employeeId);
	if (inFlight) return inFlight;
	isCheckDue = true;
	const sleepsAtStart = sleeps;
	const request: Promise<void> = check()
		.then(() => {
			// A sleep during the check calls for another one: this one is not the last word
			if (checksInFlight.get(employeeId) !== request || sleeps !== sleepsAtStart) return;
			checkedEmployees.add(employeeId);
			onChecked();
		})
		.finally(() => {
			if (checksInFlight.get(employeeId) === request) checksInFlight.delete(employeeId);
		});
	checksInFlight.set(employeeId, request);
	return request;
}

/**
 * Checks once per employee and page load, when the app loads, for a TEAMS timer left running by a closed tab, after
 * the stop the employee asked for as their session ended, when the browser kept one. And once more each time the
 * page wakes up from a sleep, during which it did not follow the run (#5123). Below the closed-tab delay, the time
 * the run went on without a heartbeat is put to the person (useSettleUnfollowedTime).
 * Returns true when the check is over: the heartbeat must wait for it, or it would revive the stale timer, move the
 * end of a run past the time its stop was asked for, and keep time the person has not said they keep.
 */
export function useStaleTimerGuard(
	employee: Pick<TEmployee, 'id' | 'isTrackingTime'> | null | undefined,
	enabled: boolean
): boolean {
	const settleUnfollowedTime = useSettleUnfollowedTime();
	const applySavedStop = useApplySavedStop();
	const resumeOwedKeeps = useResumeOwedKeeps();
	const employeeId = employee?.id;
	const isTrackingTime = !!employee?.isTrackingTime;
	const pageSleeps = useSyncExternalStore(
		subscribeToSleeps,
		() => sleeps,
		() => 0
	);
	const [settled, setSettled] = useState<{ employeeId: string; sleeps: number } | null>(null);
	const [attempt, setAttempt] = useState(0);

	// The page's sleeps are watched for as long as it follows the employee's run
	useEffect(() => {
		if (!enabled || !employeeId) return;
		mountedGuards += 1;
		const stopWatching = watchPageSleep(() => onPageSlept(), UNFOLLOWED_TIME_FLOOR_MS);
		return () => {
			mountedGuards -= 1;
			stopWatching();
			// Nobody is left on this page to settle it for now: a stop that waits goes ahead. The check stays due
			if (mountedGuards === 0) {
				releaseWaitingStops();
			}
		};
	}, [enabled, employeeId]);

	useEffect(() => {
		if (!enabled || !employeeId) return;
		if (checkedEmployees.has(employeeId)) {
			setSettled({ employeeId, sleeps: pageSleeps });
			return;
		}
		let isCurrent = true;
		let retryTimer: number | undefined;
		let retry: (() => void) | undefined;
		// A tab the browser discarded and loaded again was not closed by the person: it slept
		const wasAsleep = hasSleptSinceCheck || (!hasCheckedOnce && wasPageDiscarded());
		// The stop the employee asked for comes first: the closed-tab rule would end its run at the last heartbeat.
		// An employee who is not tracking time has no run left behind
		// A Keep whose writing is not over comes next, whichever tab or load of the page owes it, and whether a timer
		// runs or not: the slots written moved the run's heartbeat, so nothing else shows the rest is missing, and the
		// closed-tab delay may be reached by now, whose stop would end the run before the time the person kept
		const check = async () => {
			const isStoppedAsAsked = await applySavedStop(employeeId, isTrackingTime);
			const owed = await resumeOwedKeeps(employeeId);
			if (!isStoppedAsAsked && isTrackingTime && !owed.isSettled) {
				await settleUnfollowedTime(employeeId, wasAsleep);
			}
			// A Keep that waited for the run's own time to be settled is written now
			if (owed.isWaiting) await resumeOwedKeeps(employeeId);
		};
		void checkOncePerPage(employeeId, check).then(
			() => {
				if (!isCurrent) return;
				// The page slept during the check: it is made again
				if (!checkedEmployees.has(employeeId)) {
					setAttempt((count) => count + 1);
					return;
				}
				setSettled({ employeeId, sleeps: pageSleeps });
			},
			(error) => {
				logErrorInDev('[Timer] Stale timer check failed, retrying:', error);
				// Releasing the heartbeat now would move a stale log's stoppedAt to the present and credit the
				// closed-tab gap, so it keeps waiting until a check goes through.
				if (!isCurrent) return;
				retry = () => {
					window.clearTimeout(retryTimer);
					if (retryCheckNow === retry) retryCheckNow = null;
					setAttempt((count) => count + 1);
				};
				retryTimer = window.setTimeout(retry, SYNC_TIMER_INTERVAL);
				// A stop that waits for this check does not wait a minute for it (whenUnfollowedTimeIsSettled)
				retryCheckNow = retry;
			}
		);
		return () => {
			isCurrent = false;
			window.clearTimeout(retryTimer);
			if (retry && retryCheckNow === retry) retryCheckNow = null;
		};
	}, [
		applySavedStop,
		attempt,
		enabled,
		employeeId,
		isTrackingTime,
		pageSleeps,
		resumeOwedKeeps,
		settleUnfollowedTime
	]);

	return !employeeId || (settled?.employeeId === employeeId && settled.sleeps === pageSleeps);
}

/**
 * The employee's last time log, whatever its day: the query of the check below. Any other reader of it (the timer
 * reminders) takes these options with the query off, so it never runs the query with a function of its own.
 */
export function lastTimerLogQuery(employeeId: string | null | undefined) {
	return {
		queryKey: queryKeys.timer.lastLog(employeeId),
		queryFn: async () => (await timerService.getLastTimerLog(employeeId!)).data?.[0]?.lastLog ?? null
	};
}

/** A TEAMS run of work: a break is never kept alive by a heartbeat, which would count it as tracked time. */
function isRunningTeamsWork(log: ITimeLog | null | undefined): boolean {
	return isRunningTeamsLog(log) && !isBreakLog(log);
}

/**
 * /timesheet/timer/status only sees logs started on the server's current day, so a timer still running past the
 * server's midnight reads as stopped there, and without its heartbeat the stale check would cut it at that midnight.
 * When the status says stopped although this tab saw the timer run or the employee is tracking time, the last log
 * (any day) tells whether a TEAMS timer still runs. It is polled only while one does, so the heartbeat stops with it.
 * A break is not one: the status says stopped during a break too, and no heartbeat goes then (#5216).
 */
export function useTimerRunningPastMidnight(
	employee: Pick<TEmployee, 'id' | 'isTrackingTime'> | null | undefined,
	statusRunning: boolean,
	enabled: boolean
): boolean {
	const employeeId = employee?.id;
	const [sawRunning, setSawRunning] = useState(statusRunning);

	useEffect(() => {
		if (statusRunning) setSawRunning(true);
	}, [statusRunning]);

	const checkLastLog = enabled && !statusRunning && !!employeeId && (sawRunning || !!employee?.isTrackingTime);
	const { data: lastLog } = useQuery({
		...lastTimerLogQuery(employeeId),
		enabled: checkLastLog,
		staleTime: 0,
		// A failed read keeps polling: a first read that fails has no data, and stopping there would end the
		// heartbeat of a timer that may still run.
		refetchInterval: (query) =>
			query.state.status === 'error' || isRunningTeamsWork(query.state.data) ? SYNC_TIMER_INTERVAL : false
	});

	return statusRunning || (checkLastLog && isRunningTeamsWork(lastLog));
}
