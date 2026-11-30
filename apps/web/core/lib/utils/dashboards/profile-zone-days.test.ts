/** @jest-environment <rootDir>/test/environments/jsdom-west-of-utc.ts */
import { calendarDaysOf, calendarEntriesOf } from '@/core/lib/utils/calendar-view';
import { daysOfPeriod, type Period } from '@/core/lib/utils/dashboard-period';
import { localDayKeyOf } from '@/core/lib/utils/dashboard-export';
import { ETimesheetStatus } from '@/core/types/generics/enums/timesheet';
import type { ITimeLog } from '@/core/types/interfaces/timer/time-log/time-log';
import type { TTimeSlotsData } from '@/core/types/schemas/timer/time-slot.schema';
import { myWeekDaysOf, myWeekEntriesOf } from './my-week';
import { approvedDayKeysOf, dayBoundsOf, placementOf } from './timesheet-sheet-edit';
import { timesheetExportRowsOf } from './timesheet-export';
import { groupLogsByWorkDay, relativeDayOf, sheetDaysOf, weekSheetOf } from './timesheets';
import { diaryDayOf, latestLogDayOf, trackedDayKeysOf } from './work-diary';

/**
 * Marta's profile is in Tokyo, her laptop in New York (this file's browser zone). On Sunday 22 November 2026, Tokyo
 * time, she logs 44 minutes from 10:39 and 6 minutes from 16:03: Saturday 20:39 and Sunday 02:03 in New York.
 */
const TOKYO = 'Asia/Tokyo';
const ME = 'employee-marta';
const MINUTE = 60;

/** Monday 16 to Sunday 22 November 2026, as the pages hold a week: the browser's midnights of those dates. */
const WEEK: Period = { from: new Date(2026, 10, 16), to: new Date(2026, 10, 22, 23, 59, 59, 999) };
const SATURDAY = '2026-11-21';
const SUNDAY = '2026-11-22';
/** Sunday noon in Tokyo, still Saturday 22:00 in New York. */
const NOW = new Date('2026-11-22T03:00:00.000Z');

function logOf(id: string, startedAt: string, stoppedAt: string, extra: Partial<ITimeLog> = {}): ITimeLog {
	const seconds = (new Date(stoppedAt).getTime() - new Date(startedAt).getTime()) / 1000;
	return {
		id,
		employeeId: ME,
		startedAt,
		stoppedAt,
		duration: seconds,
		isRunning: false,
		...extra
	} as unknown as ITimeLog;
}

const MORNING_START = '2026-11-22T01:39:00.000Z';
const MORNING_END = '2026-11-22T02:23:00.000Z';
const MORNING = logOf('morning', MORNING_START, MORNING_END);
const AFTERNOON = logOf('afternoon', '2026-11-22T07:03:00.000Z', '2026-11-22T07:09:00.000Z');
const SUNDAY_LOGS = [MORNING, AFTERNOON];

function slotOf(id: string, startedAt: string): TTimeSlotsData {
	return { id, startedAt, duration: 600, overall: 50, screenshots: [] } as unknown as TTimeSlotsData;
}

describe("a profile's zone puts each entry on its day there, whatever the browser's zone (#5725)", () => {
	it('runs in a New York browser, where her Tokyo Sunday starts on Saturday', () => {
		expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('America/New_York');
		expect(localDayKeyOf(new Date(MORNING_START))).toBe(SATURDAY);
	});

	it('Timesheets: the list, the sheet columns and their totals put the 50 minutes on Sunday', () => {
		const days = groupLogsByWorkDay(SUNDAY_LOGS, TOKYO);
		expect(days.map((day) => [day.key, day.totalSeconds])).toEqual([[SUNDAY, 50 * MINUTE]]);

		const columns = sheetDaysOf(WEEK, SUNDAY_LOGS, NOW, TOKYO);
		expect(columns.map((day) => day.key)).toEqual(daysOfPeriod(WEEK).map(localDayKeyOf));
		expect(columns.find((day) => day.isToday)?.key).toBe(SUNDAY);

		const sheet = weekSheetOf(SUNDAY_LOGS, TOKYO);
		expect(sheet.dayTotals.get(SUNDAY)).toBe(50 * MINUTE);
		expect(sheet.dayTotals.has(SATURDAY)).toBe(false);
		expect(sheet.totalSeconds).toBe(50 * MINUTE);

		const rows = timesheetExportRowsOf(SUNDAY_LOGS, '', TOKYO);
		expect(rows.map((row) => row.dayKey)).toEqual([SUNDAY, SUNDAY]);
	});

	it('Timesheets: Sunday is named today, and Saturday yesterday', () => {
		expect(relativeDayOf(new Date(2026, 10, 22), NOW, TOKYO)).toBe('today');
		expect(relativeDayOf(new Date(2026, 10, 21), NOW, TOKYO)).toBe('yesterday');
		expect(relativeDayOf(new Date(2026, 10, 21), NOW)).toBe('today');
	});

	it("Timesheets: time typed in a Sunday cell lands at 09:00 on her Sunday, inside that day's bounds", () => {
		const sunday = new Date(2026, 10, 22);
		const bounds = dayBoundsOf(sunday, TOKYO);
		expect(bounds.start.toISOString()).toBe('2026-11-21T15:00:00.000Z');
		expect(bounds.end.toISOString()).toBe('2026-11-22T15:00:00.000Z');

		const pieces = placementOf(60 * MINUTE, [bounds], sunday, TOKYO);
		expect(pieces?.map((piece) => piece.start.toISOString())).toEqual(['2026-11-22T00:00:00.000Z']);
	});

	it('Timesheets: an approved Sunday locks the Sunday column', () => {
		const timesheet = { status: ETimesheetStatus.APPROVED } as ITimeLog['timesheet'];
		const approved = logOf('approved', MORNING_START, MORNING_END, { timesheet });
		expect(approvedDayKeysOf([approved], TOKYO)).toEqual(new Set([SUNDAY]));
	});

	it('My week: the Sunday bar holds the 50 minutes', () => {
		const entries = myWeekEntriesOf(SUNDAY_LOGS, WEEK, ME, NOW, TOKYO);
		expect(entries.map((entry) => entry.dayKey)).toEqual([SUNDAY, SUNDAY]);

		const days = myWeekDaysOf(WEEK, entries, new Date(2026, 10, 22));
		const secondsByDay = Object.fromEntries(days.map((day) => [day.key, day.seconds]));
		expect(secondsByDay[SUNDAY]).toBe(50 * MINUTE);
		expect(secondsByDay[SATURDAY]).toBe(0);
	});

	it("Work diary: the day's screenshots are those of her Sunday, in the order they were taken", () => {
		const slots = [slotOf('evening', '2026-11-22T01:40:00.000Z'), slotOf('night', '2026-11-22T07:00:00.000Z')];
		const diary = diaryDayOf(slots, new Date(2026, 10, 22), TOKYO);
		expect(diary.slotCount).toBe(2);
		// The hours keep the browser's clock: 20:00 on its Saturday, then 2:00 on its Sunday
		expect(diary.hours.map((hour) => hour.hour)).toEqual([20, 2]);
		expect(diaryDayOf(slots, new Date(2026, 10, 21), TOKYO).slotCount).toBe(0);
	});

	it('Work diary: keeps both screenshots of an hour the clocks show twice on a 25-hour profile day', () => {
		// Berlin's clocks go back on 25 October 2026, a day of 25 hours there, while New York's stay: this browser
		// shows 18:10 at its start (24 October) and at its end (25 October)
		const slots = [slotOf('first', '2026-10-24T22:10:00.000Z'), slotOf('second', '2026-10-25T22:10:00.000Z')];
		const day = diaryDayOf(slots, new Date(2026, 9, 25), 'Europe/Berlin');
		const shown = day.hours.flatMap((hour) => hour.positions.filter((slot) => slot !== null));
		expect(day.slotCount).toBe(2);
		expect(day.hours.map((hour) => hour.hour)).toEqual([18, 18]);
		expect(shown.map((slot) => slot?.id)).toEqual(['first', 'second']);
	});

	it("Work diary: keeps both screenshots of the hour this browser's own clocks show twice", () => {
		// New York's clocks go back on 1 November 2026: 01:10 shows at 05:10 UTC, then again at 06:10 UTC
		const slots = [slotOf('first', '2026-11-01T05:10:00.000Z'), slotOf('second', '2026-11-01T06:10:00.000Z')];
		for (const zone of [null, 'America/New_York']) {
			const day = diaryDayOf(slots, new Date(2026, 10, 1), zone);
			const shown = day.hours.flatMap((hour) => hour.positions.filter((slot) => slot !== null));
			expect(day.hours.map((hour) => hour.hour)).toEqual([1, 1]);
			expect(shown.map((slot) => slot?.id)).toEqual(['first', 'second']);
		}
	});

	it('Work diary: her Sunday is the day she tracked time on, and the one a member opens on', () => {
		expect(trackedDayKeysOf(SUNDAY_LOGS, ME, TOKYO)).toEqual(new Set([SUNDAY]));
		expect(localDayKeyOf(latestLogDayOf([MORNING], TOKYO) ?? new Date(0))).toBe(SUNDAY);
	});

	it("Work diary: the week strip and the day's tasks count the 50 minutes on Sunday", () => {
		const entries = calendarEntriesOf(SUNDAY_LOGS, WEEK, ME, NOW, TOKYO);
		const days = calendarDaysOf(WEEK, entries, new Map());
		const sunday = days.find((day) => day.key === SUNDAY);
		const saturday = days.find((day) => day.key === SATURDAY);
		expect(sunday?.trackedSeconds).toBe(50 * MINUTE);
		expect(sunday?.entries.map((entry) => entry.id)).toEqual(['morning', 'afternoon']);
		expect(saturday?.trackedSeconds).toBe(0);
	});

	it("puts one entry on the same day on all three pages, and a Los Angeles evening on that profile's Saturday", () => {
		const losAngeles = 'America/Los_Angeles';
		// 23:50 on Saturday to 00:06 on Sunday in Los Angeles: Sunday 02:50 to 03:06 in New York
		const lateRun = logOf('late', '2026-11-22T07:50:00.000Z', '2026-11-22T08:06:00.000Z');
		const timesheetDay = groupLogsByWorkDay([lateRun], losAngeles)[0]?.key;
		const myWeekDay = myWeekEntriesOf([lateRun], WEEK, ME, NOW, losAngeles)[0]?.dayKey;
		const diaryEntries = calendarEntriesOf([lateRun], WEEK, ME, NOW, losAngeles);
		expect(timesheetDay).toBe(SATURDAY);
		expect(myWeekDay).toBe(SATURDAY);
		// The diary splits a run at midnight, the profile's midnight: 10 minutes on Saturday, 6 on Sunday
		expect(diaryEntries.map((entry) => [entry.dayKey, entry.daySeconds])).toEqual([
			[SATURDAY, 10 * MINUTE],
			[SUNDAY, 6 * MINUTE]
		]);
	});

	it('Work diary: counts on the last shown day only its part of an entry that runs past it', () => {
		// 23:50 Sunday to 00:06 Monday in Tokyo, the week shown ending on that Sunday
		const pastTokyoMidnight = logOf('late', '2026-11-22T14:50:00.000Z', '2026-11-22T15:06:00.000Z');
		const inTokyo = calendarEntriesOf([pastTokyoMidnight], WEEK, ME, NOW, TOKYO);
		expect(inTokyo.map((entry) => [entry.dayKey, entry.daySeconds, entry.durationSeconds])).toEqual([
			[SUNDAY, 10 * MINUTE, 16 * MINUTE]
		]);
		// The same run on the browser's own days: 23:50 Sunday to 00:06 Monday in New York
		const pastBrowserMidnight = logOf('late', '2026-11-23T04:50:00.000Z', '2026-11-23T05:06:00.000Z');
		const inBrowser = calendarEntriesOf([pastBrowserMidnight], WEEK, ME, NOW);
		expect(inBrowser.map((entry) => [entry.dayKey, entry.daySeconds])).toEqual([[SUNDAY, 10 * MINUTE]]);
	});

	it("keeps the browser's days for a profile without a zone, as before", () => {
		const days = groupLogsByWorkDay(SUNDAY_LOGS);
		expect(days.map((day) => [day.key, day.totalSeconds])).toEqual([
			[SUNDAY, 6 * MINUTE],
			[SATURDAY, 44 * MINUTE]
		]);
		const entries = calendarEntriesOf(SUNDAY_LOGS, WEEK, ME, NOW);
		expect(entries.map((entry) => entry.dayKey)).toEqual([SATURDAY, SUNDAY]);
	});
});
