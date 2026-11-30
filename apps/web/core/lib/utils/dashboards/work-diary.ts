import { PRIVATE_PROJECTS_KEY } from '@/core/lib/utils/project-visibility';
import {
	addDays,
	addMinutes,
	differenceInCalendarDays,
	eachDayOfInterval,
	endOfWeek,
	startOfDay,
	startOfWeek
} from 'date-fns';
import type { CalendarEntry } from '@/core/lib/utils/calendar-view';
import { clampedDayOfPeriod, type Period, type WeekStart } from '@/core/lib/utils/dashboard-period';
import type { TTimeSlotsData } from '@/core/types/schemas/timer/time-slot.schema';
import { entryNotesOf } from '@/core/lib/utils/timer/timer-notes';
import type { ITimeLog } from '@/core/types/interfaces/timer/time-log/time-log';
import { localDayKeyOf } from '@/core/lib/utils/dashboard-export';
import { dayKeyOfInstantIn, dayOfInstantIn } from '@/core/lib/utils/zoned-time';
import { startOfLog, TIMESHEET_WEEK_START } from './timesheets';

const SLOT_MINUTES = 10;
const SLOTS_PER_HOUR = 6;
const DAYS_PER_WEEK = 7;
/** A period up to two weeks shows every day; a longer one shows the week of the day on screen. */
const MAX_STRIP_DAYS = 14;

export interface DiaryShot {
	id: string;
	thumbUrl: string;
	fullUrl: string;
	recordedAt: Date | null;
}

export interface DiarySlot {
	id: string;
	start: Date;
	end: Date;
	seconds: number;
	/** Null when the slot has no activity figure, which a browser timer never records. */
	activityPercent: number | null;
	shots: DiaryShot[];
}

export interface DiaryHour {
	hour: number;
	seconds: number;
	/** Six places, one per ten minutes; null where nothing was tracked. */
	positions: Array<DiarySlot | null>;
}

export interface DiaryDay {
	hours: DiaryHour[];
	seconds: number;
	slotCount: number;
	shotCount: number;
	activityPercent: number | null;
}

function validDateOf(value: unknown): Date | null {
	const isDateLike = typeof value === 'string' || value instanceof Date;
	if (!isDateLike) {
		return null;
	}
	const date = new Date(value);
	const isInvalid = Number.isNaN(date.getTime());
	if (isInvalid) {
		return null;
	}
	return date;
}

function textOf(value: unknown) {
	if (typeof value !== 'string') {
		return '';
	}
	return value.trim();
}

function firstTextOf(...values: unknown[]) {
	for (const value of values) {
		const text = textOf(value);
		if (text) {
			return text;
		}
	}
	return '';
}

/** Gauzy types the slot's screenshots loosely: only the ones with an image address are kept. */
function shotOf(raw: unknown): DiaryShot | null {
	const isRecord = typeof raw === 'object' && raw !== null;
	if (!isRecord) {
		return null;
	}
	const record = raw as Record<string, unknown>;
	const thumbUrl = firstTextOf(record.thumbUrl, record.fullUrl, record.fileUrl);
	if (!thumbUrl) {
		return null;
	}
	const fullUrl = firstTextOf(record.fullUrl, record.fileUrl, record.thumbUrl);
	const id = firstTextOf(record.id, thumbUrl);
	return { id, thumbUrl, fullUrl, recordedAt: validDateOf(record.recordedAt) };
}

function shotsOf(slot: TTimeSlotsData): DiaryShot[] {
	const shots: DiaryShot[] = [];
	for (const raw of slot.screenshots ?? []) {
		const shot = shotOf(raw);
		if (shot) {
			shots.push(shot);
		}
	}
	return shots;
}

function activityPercentOf(slot: TTimeSlotsData) {
	const percent = Number(slot.percentage);
	const isRecorded = Number.isFinite(percent) && percent > 0;
	if (!isRecorded) {
		return null;
	}
	return Math.min(percent, 100);
}

export function diarySlotOf(slot: TTimeSlotsData): DiarySlot | null {
	const start = validDateOf(slot.startedAt);
	if (!start) {
		return null;
	}
	let end = validDateOf(slot.stoppedAt);
	end ??= addMinutes(start, SLOT_MINUTES);
	const reported = Number(slot.duration) || 0;
	return {
		id: slot.id,
		start,
		end,
		seconds: Math.max(reported, 0),
		activityPercent: activityPercentOf(slot),
		shots: shotsOf(slot)
	};
}

function weightedActivityOf(slots: ReadonlyArray<DiarySlot>) {
	let weightedSum = 0;
	let weight = 0;
	for (const slot of slots) {
		if (slot.activityPercent === null) {
			continue;
		}
		const slotWeight = Math.max(slot.seconds, 1);
		weightedSum += slot.activityPercent * slotWeight;
		weight += slotWeight;
	}
	if (weight === 0) {
		return null;
	}
	return weightedSum / weight;
}

/**
 * The instant the hour of the browser's clock an instant falls in started at, counted back by the minutes the clock
 * shows rather than set on it: when the browser's clocks go back, both showings of the repeated hour read alike, and
 * setting the clock to the hour would give the second the first one's start.
 */
function hourStartOf(instant: Date): number {
	const intoHour = (instant.getMinutes() * 60 + instant.getSeconds()) * 1000 + instant.getMilliseconds();
	return instant.getTime() - intoHour;
}

/**
 * The day's ten-minute slots, hour by hour in the order they came, each hour with its six places so the grid lines up
 * by the minute. The day is the one of `zone` (the profile's, #5725), the browser's without one; the hours keep the
 * browser's clock, as every time on the page does.
 */
export function diaryDayOf(timeSlots: ReadonlyArray<TTimeSlotsData>, day: Date, zone: string | null = null): DiaryDay {
	const dayKey = localDayKeyOf(day);
	const slots: DiarySlot[] = [];
	for (const raw of timeSlots) {
		const slot = diarySlotOf(raw);
		if (!slot) {
			continue;
		}
		const isOfDay = dayKeyOfInstantIn(slot.start, zone) === dayKey;
		if (isOfDay) {
			slots.push(slot);
		}
	}
	slots.sort((first, second) => first.start.getTime() - second.start.getTime());
	// By the hour each slot was worked in: a day of 25 hours, the profile's or the browser's, shows one hour of the
	// browser's clock twice, and each keeps its own row
	const byHour = new Map<number, DiaryHour>();
	let seconds = 0;
	let shotCount = 0;
	for (const slot of slots) {
		const hourStart = hourStartOf(slot.start);
		const hour = slot.start.getHours();
		const minutes = slot.start.getMinutes();
		const positionIndex = Math.floor(minutes / SLOT_MINUTES);
		const entry = byHour.get(hourStart) ?? {
			hour,
			seconds: 0,
			positions: Array.from({ length: SLOTS_PER_HOUR }, () => null)
		};
		entry.positions[positionIndex] = slot;
		entry.seconds += slot.seconds;
		byHour.set(hourStart, entry);
		seconds += slot.seconds;
		shotCount += slot.shots.length;
	}
	// The slots are sorted, so the hours come in the order they were worked: past midnight on the browser's clock
	// when the profile's day starts on the browser's evening
	const hours = [...byHour.values()];
	return { hours, seconds, slotCount: slots.length, shotCount, activityPercent: weightedActivityOf(slots) };
}

/** The days the strip shows: the whole period up to two weeks, otherwise the week of the day on screen. */
export function diaryStripDaysOf(period: Period, day: Date, weekStartsOn: WeekStart = TIMESHEET_WEEK_START): Date[] {
	const first = startOfDay(period.from);
	const last = startOfDay(period.to);
	const length = differenceInCalendarDays(last, first) + 1;
	const isShort = length <= MAX_STRIP_DAYS;
	if (isShort) {
		return eachDayOfInterval({ start: first, end: last });
	}
	const weekStart = startOfWeek(day, { weekStartsOn });
	const weekEnd = endOfWeek(day, { weekStartsOn });
	const start = clampedDayOfPeriod(weekStart, period);
	const end = clampedDayOfPeriod(weekEnd, period);
	return eachDayOfInterval({ start, end });
}

export function hasLongStripOf(period: Period) {
	const length = differenceInCalendarDays(period.to, period.from) + 1;
	return length > MAX_STRIP_DAYS;
}

export function shiftedDiaryWeekOf(day: Date, direction: 1 | -1, period: Period) {
	const step = DAYS_PER_WEEK * direction;
	const shifted = addDays(day, step);
	return clampedDayOfPeriod(shifted, period);
}

/** The latest day the logs hold (in `zone`, the browser's without one), at midnight: where a member's diary opens. */
export function latestLogDayOf(logs: ReadonlyArray<ITimeLog>, zone: string | null = null): Date | null {
	let latest: Date | null = null;
	for (const log of logs) {
		const start = startOfLog(log);
		if (!start) {
			continue;
		}
		const isLater = !latest || start.getTime() > latest.getTime();
		if (isLater) {
			latest = start;
		}
	}
	if (!latest) {
		return null;
	}
	return dayOfInstantIn(latest, zone);
}

/** The days the member tracked time on, by day key in `zone` (the browser's without one), from the timesheet's logs. */
export function trackedDayKeysOf(logs: ReadonlyArray<ITimeLog>, employeeId: string | null, zone: string | null = null) {
	const keys = new Set<string>();
	if (!employeeId) {
		return keys;
	}
	for (const log of logs) {
		const isMember = log.employeeId === employeeId;
		if (!isMember) {
			continue;
		}
		const start = startOfLog(log);
		if (start) {
			keys.add(dayKeyOfInstantIn(start, zone));
		}
	}
	return keys;
}

/** The furthest back the Work diary page steps: its day strip moves a week at a time, its day picker to any day. */
export const DIARY_HISTORY_START = new Date(2000, 0, 1);

const DAY_PARAM = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * The day a Work diary link names in its `date` parameter (`YYYY-MM-DD`, a local day), at midnight: today when the
 * parameter is missing, not a real day (`2026-02-31`) or after today.
 */
export function diaryDayOfParam(value: string | null | undefined, now: Date): Date {
	const today = startOfDay(now);
	const match = DAY_PARAM.exec(value ?? '');
	if (!match) {
		return today;
	}
	const [, yearText, monthText, dayText] = match;
	const day = new Date(Number(yearText), Number(monthText) - 1, Number(dayText));
	const isRealDay = localDayKeyOf(day) === value;
	if (!isRealDay) {
		return today;
	}
	const isAhead = day.getTime() > today.getTime();
	if (isAhead) {
		return today;
	}
	if (day.getTime() < DIARY_HISTORY_START.getTime()) {
		return DIARY_HISTORY_START;
	}
	return day;
}

export type DiaryView = 'day' | 'week';

/** The view a Work diary link names in its `view` parameter: the week sheet for `week`, the day for anything else. */
export function diaryViewOfParam(value: string | null | undefined): DiaryView {
	if (value === 'week') {
		return 'week';
	}
	return 'day';
}

/** One task of a Work diary day: its time that day, its project, and one of its logs, for its title and link. */
export interface DiaryTask {
	key: string;
	log: ITimeLog;
	seconds: number;
	projectName: string | null;
	projectColor: string | null;
	/** Its project is one the API keeps from the reader (CORE-27): named as a private project. */
	isProjectHidden?: boolean;
	isRunning: boolean;
	/** The time tracked without a task: listed with the tasks, but not one of them. */
	isUntasked: boolean;
	/** The notes of the task's entries that day, each once, in the order the entries come. */
	notes: string[];
}

function notesListOf(log: ITimeLog): string[] {
	const notes = entryNotesOf(log);
	if (!notes) {
		return [];
	}
	return [notes];
}

function addEntryNotes(task: DiaryTask, log: ITimeLog) {
	const notes = entryNotesOf(log);
	if (!notes) {
		return;
	}
	if (task.notes.includes(notes)) {
		return;
	}
	task.notes.push(notes);
}

const NO_TASK_KEY = 'no-task';

// Tasks of projects the reader may see keep the shape they had before the API could keep a project from them
function hiddenProjectFlagOf(entry: CalendarEntry): Pick<DiaryTask, 'isProjectHidden'> {
	if (entry.projectKey !== PRIVATE_PROJECTS_KEY) {
		return {};
	}
	return { isProjectHidden: true };
}

/** The tasks a day's entries went to, longest first; the time tracked without a task comes as one more row. */
export function diaryTasksOf(entries: ReadonlyArray<CalendarEntry>): DiaryTask[] {
	const byKey = new Map<string, DiaryTask>();
	for (const entry of entries) {
		// A break is no work on the task it paused (#5216): the day lists it apart
		if (entry.isBreak) {
			continue;
		}
		const taskId = entry.log.task?.id ?? entry.log.taskId ?? null;
		const key = taskId ?? NO_TASK_KEY;
		const existing = byKey.get(key);
		if (!existing) {
			byKey.set(key, {
				key,
				log: entry.log,
				seconds: entry.daySeconds,
				projectName: entry.projectName,
				projectColor: entry.projectColor,
				...hiddenProjectFlagOf(entry),
				isRunning: entry.isRunning,
				isUntasked: taskId === null,
				notes: notesListOf(entry.log)
			});
			continue;
		}
		existing.seconds += entry.daySeconds;
		addEntryNotes(existing, entry.log);
		existing.isRunning = existing.isRunning || entry.isRunning;
		// The row names and links its task through this log: a later log of the task that carries its title wins
		const hasTitle = Boolean(existing.log.task?.title);
		if (!hasTitle && entry.log.task?.title) {
			existing.log = entry.log;
		}
		// The row names the first project its entries name, a hidden one by its lock, and that one only
		const namesProject = existing.projectName != null || existing.isProjectHidden === true;
		if (!namesProject) {
			existing.projectName = entry.projectName;
			Object.assign(existing, hiddenProjectFlagOf(entry));
		}
		existing.projectColor ??= entry.projectColor;
	}
	return [...byKey.values()].sort((first, second) => second.seconds - first.seconds);
}

/** How many tasks the day's time went to: the time tracked without a task is not one. */
export function diaryTaskCountOf(tasks: ReadonlyArray<DiaryTask>): number {
	return tasks.filter((task) => !task.isUntasked).length;
}
