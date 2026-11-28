// cspell:ignore slotless subsecond
import { durationPartsOf } from '@/core/lib/utils/dashboard-figures';

const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;

export interface TimePeriod {
	start: Date;
	end: Date;
}

/** A time log as the conflict lookup returns it: only what the warning reads. */
export interface OverlapCandidateLog {
	id: string;
	startedAt?: string | null;
	stoppedAt?: string | null;
	isRunning?: boolean | null;
	task?: { title?: string | null } | null;
	project?: { name?: string | null } | null;
}

export interface OverlappedEntry {
	id: string;
	start: Date;
	end: Date;
	isRunning: boolean;
	/** Shared seconds, including fractions, counted once; a running entry cannot be removed. */
	removedSeconds: number;
	taskTitle: string | null;
	projectName: string | null;
}

export interface OverlapSummary {
	totalSeconds: number;
	entries: OverlappedEntry[];
}

export interface OverlapSummaryInput {
	periods: ReadonlyArray<TimePeriod>;
	logs: ReadonlyArray<OverlapCandidateLog>;
	/** The entry being edited: saving it never removes its own time. */
	ignoredLogId?: string | null;
	now: Date;
}

function parsedDateOf(value: string | null | undefined): Date | null {
	if (!value) {
		return null;
	}
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) {
		return null;
	}
	return date;
}

/** A running log has no final end: use now to identify conflicts, not to count removable time. */
function endOfLog(log: OverlapCandidateLog, start: Date, now: Date): Date {
	const stoppedAt = parsedDateOf(log.stoppedAt);
	const isRunning = log.isRunning === true;
	if (!isRunning) {
		return stoppedAt ?? start;
	}
	if (stoppedAt && stoppedAt.getTime() > now.getTime()) {
		return stoppedAt;
	}
	return now;
}

/**
 * Whether the lookup returned an entry whose time cannot be read: no start, or stopped without an end. The API
 * may alter such an entry, but the warning could neither place nor count it, so the check must not pass it by.
 */
export function hasUnreadableInterval(log: OverlapCandidateLog): boolean {
	if (!parsedDateOf(log.startedAt)) {
		return true;
	}
	const isRunning = log.isRunning === true;
	if (isRunning) {
		return false;
	}
	return !parsedDateOf(log.stoppedAt);
}

/** As in the API's own lookup, an entry that only touches the period, end to start, is not overlapped. */
export function sharesTimeWith(period: TimePeriod, start: Date, end: Date): boolean {
	const sharedStart = Math.max(period.start.getTime(), start.getTime());
	const sharedEnd = Math.min(period.end.getTime(), end.getTime());
	return sharedEnd > sharedStart;
}

/**
 * Whether two periods saved together share time. Saving the second would cut shared time from the first,
 * and the lookup cannot warn about it: neither is recorded yet when it asks.
 */
export function periodsOverlapEachOther(periods: ReadonlyArray<TimePeriod>): boolean {
	return periods.some((period, index) =>
		periods.slice(index + 1).some((other) => sharesTimeWith(period, other.start, other.end))
	);
}

function overlappedEntryOf(log: OverlapCandidateLog, periods: ReadonlyArray<TimePeriod>, now: Date) {
	const start = parsedDateOf(log.startedAt);
	if (!start) {
		return null;
	}
	const end = endOfLog(log, start, now);
	const intersections = periods
		.map((period) => ({
			start: Math.max(period.start.getTime(), start.getTime()),
			end: Math.min(period.end.getTime(), end.getTime())
		}))
		.filter((interval) => interval.end > interval.start)
		.sort((first, second) => first.start - second.start);
	if (intersections.length === 0) {
		return null;
	}
	// Only add the part not already counted by an earlier interval (including contained or repeated periods).
	let removedMs = 0;
	let countedUntil = start.getTime();
	for (const interval of intersections) {
		removedMs += Math.max(0, interval.end - Math.max(interval.start, countedUntil));
		countedUntil = Math.max(countedUntil, interval.end);
	}
	const entry: OverlappedEntry = {
		id: log.id,
		start,
		end,
		isRunning: log.isRunning === true,
		// Keep running conflicts in the summary so the existing guard refuses them, never offers a save.
		removedSeconds: log.isRunning === true ? 0 : removedMs / MS_PER_SECOND,
		taskTitle: log.task?.title ?? null,
		projectName: log.project?.name ?? null
	};
	return entry;
}

/**
 * Whether saving deletes the entry itself, not only part of it. The API deletes a stopped entry the new time covers
 * end to end, and one left with less than a second (it counts the remaining duration in whole seconds). A running
 * entry never counts: the guard refuses to save over it.
 */
export function isRemovedWhole(entry: OverlappedEntry): boolean {
	if (entry.isRunning) {
		return false;
	}
	const wholeMs = entry.end.getTime() - entry.start.getTime();
	const sharedMs = Math.round(entry.removedSeconds * MS_PER_SECOND);
	return wholeMs - sharedMs < MS_PER_SECOND;
}

/**
 * Shared time across the submitted periods. Normally the API cuts this time from stopped, slot-backed entries,
 * keeping the rest (splitting when necessary). This is not a cleanup preview: slotless entries can be kept, and
 * a cut can delete a subsecond or slotless remainder. Count the union once per log ID, whichever lookup returned
 * it. Running entries remain identifiable so the guard can refuse the save; they are not counted as removed.
 */
export function overlapSummaryOf({ periods, logs, ignoredLogId, now }: OverlapSummaryInput): OverlapSummary {
	const seenLogIds = new Set<string>();
	const entries: OverlappedEntry[] = [];
	for (const log of logs) {
		const isIgnored = Boolean(ignoredLogId) && log.id === ignoredLogId;
		const isRepeated = seenLogIds.has(log.id);
		if (isIgnored || isRepeated) {
			continue;
		}
		seenLogIds.add(log.id);
		const entry = overlappedEntryOf(log, periods, now);
		if (entry) {
			entries.push(entry);
		}
	}
	entries.sort((first, second) => first.start.getTime() - second.start.getTime());
	// Sum integer milliseconds before converting to seconds to avoid floating-point errors at minute boundaries.
	let totalMs = 0;
	for (const entry of entries) {
		totalMs += Math.round(entry.removedSeconds * MS_PER_SECOND);
	}
	return { totalSeconds: totalMs / MS_PER_SECOND, entries };
}

/** Keep the usual hour/minute display, but show seconds for short overlaps instead of calling each one a minute. */
export function formatOverlapDuration(seconds: number): string {
	if (seconds < SECONDS_PER_MINUTE) {
		return `${Math.round(seconds * MS_PER_SECOND) / MS_PER_SECOND}s`;
	}
	const wholeMinutes = Math.round(seconds / SECONDS_PER_MINUTE);
	const { hours, minutes } = durationPartsOf(wholeMinutes * SECONDS_PER_MINUTE);
	if (hours === 0) {
		return `${minutes}m`;
	}
	if (minutes === 0) {
		return `${hours}h`;
	}
	return `${hours}h ${minutes}m`;
}
