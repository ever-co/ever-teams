/**
 * @jest-environment <rootDir>/test/environments/jsdom-west-of-utc.ts
 *
 * The weekly timesheet files each entry under a `YYYY-Www` key. In New York the clock changes twice in 2026 (forward on
 * 8 March, back on 1 November), so a day count made of elapsed hours is an hour off after the first change and these
 * cases fail. A UTC host (CI) has no such change, and a test file cannot set `TZ` itself: the environment does.
 * Weeks start on Sunday and week 1 holds 1 January (a Thursday in 2026).
 */
import type { ITimeLog } from '@/core/types/interfaces/timer/time-log/time-log';
import { getWeekYearKey, groupByWeek } from './timesheet-grouping';

describe('getWeekYearKey in a zone with summer time', () => {
	it('runs in a zone where the clock moves', () => {
		const offsetInJanuary = new Date(2026, 0, 1).getTimezoneOffset();
		const offsetInJuly = new Date(2026, 6, 1).getTimezoneOffset();
		expect(offsetInJanuary).not.toBe(offsetInJuly);
	});

	it('files the first hour of a Sunday under the new week, after the clock went forward', () => {
		expect(getWeekYearKey(new Date(2026, 2, 14, 23, 30))).toBe('2026-W11');
		expect(getWeekYearKey(new Date(2026, 2, 15, 0, 30))).toBe('2026-W12');
		expect(getWeekYearKey(new Date(2026, 2, 15, 12, 0))).toBe('2026-W12');
	});

	it('files the first hour of a Sunday under the new week on the day the clock goes back', () => {
		expect(getWeekYearKey(new Date(2026, 10, 1, 0, 30))).toBe('2026-W45');
		expect(getWeekYearKey(new Date(2026, 9, 31, 23, 30))).toBe('2026-W44');
	});

	it('keeps the weeks of the winter months, and of the year edges, as they were', () => {
		expect(getWeekYearKey(new Date(2026, 0, 1, 0, 0))).toBe('2026-W01');
		expect(getWeekYearKey(new Date(2026, 0, 3, 23, 30))).toBe('2026-W01');
		expect(getWeekYearKey(new Date(2026, 0, 4, 0, 30))).toBe('2026-W02');
		expect(getWeekYearKey(new Date(2026, 10, 8, 0, 30))).toBe('2026-W46');
		expect(getWeekYearKey(new Date(2026, 11, 31, 23, 59))).toBe('2026-W53');
	});
});

describe('groupByWeek in a zone with summer time', () => {
	const log = (id: string, createdAt: Date) =>
		({
			id,
			timesheetId: `timesheet-${id}`,
			timesheet: { id: `timesheet-${id}`, createdAt: createdAt.toISOString() }
		}) as unknown as ITimeLog;

	it('puts an entry made just after midnight on a Sunday in that Sunday’s week', () => {
		const groups = groupByWeek([log('a', new Date(2026, 2, 14, 23, 30)), log('b', new Date(2026, 2, 15, 0, 30))]);

		expect(groups.map((group) => group.date)).toEqual(['2026-W12', '2026-W11']);
		expect(groups[0].tasks.map((task) => task.id)).toEqual(['b']);
		expect(groups[1].tasks.map((task) => task.id)).toEqual(['a']);
	});
});
