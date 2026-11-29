// cspell:ignore subsecond
import {
	formatOverlapDuration,
	hasUnreadableInterval,
	isRemovedWhole,
	overlapSummaryOf,
	periodsOverlapEachOther,
	type OverlapCandidateLog
} from './time-log-overlap';

const at = (time: string) => new Date(`2026-11-10T${time}:00.000Z`);
const period = (start: string, end: string) => ({ start: at(start), end: at(end) });
const NOW = at('23:00');
const WHOLE_TRACKED_ENTRY = 38 * 60;

const trackedLog: OverlapCandidateLog = {
	id: 'tracked',
	startedAt: '2026-11-10T18:42:00.000Z',
	stoppedAt: '2026-11-10T19:20:00.000Z',
	isRunning: false,
	task: { title: 'Fix the login page' },
	project: { name: 'Website' }
};

describe('overlapSummaryOf', () => {
	it('counts a tracked entry the new entry covers entirely', () => {
		const summary = overlapSummaryOf({ periods: [period('18:30', '19:30')], logs: [trackedLog], now: NOW });

		expect(summary.totalSeconds).toBe(WHOLE_TRACKED_ENTRY);
		expect(summary.entries).toHaveLength(1);
		expect(summary.entries[0]).toMatchObject({
			id: 'tracked',
			start: at('18:42'),
			end: at('19:20'),
			removedSeconds: WHOLE_TRACKED_ENTRY,
			isRunning: false,
			taskTitle: 'Fix the login page',
			projectName: 'Website'
		});
	});

	it('a 1h 54m entry overlapped for 37 minutes counts only those 37 minutes', () => {
		const longLog: OverlapCandidateLog = {
			id: 'long',
			startedAt: '2026-11-10T12:53:00.000Z',
			stoppedAt: '2026-11-10T14:47:00.000Z'
		};
		const summary = overlapSummaryOf({ periods: [period('12:30', '13:30')], logs: [longLog], now: NOW });

		expect(summary.entries[0].removedSeconds).toBe(37 * 60);
		expect(summary.totalSeconds).toBe(37 * 60);
		expect(formatOverlapDuration(summary.totalSeconds)).toBe('37m');
	});

	it('counts only the shared time when the new entry overlaps its start', () => {
		const summary = overlapSummaryOf({ periods: [period('18:30', '18:50')], logs: [trackedLog], now: NOW });

		expect(summary.totalSeconds).toBe(8 * 60);
	});

	it('counts only the shared time when the new entry overlaps its end', () => {
		const summary = overlapSummaryOf({ periods: [period('19:00', '20:00')], logs: [trackedLog], now: NOW });

		expect(summary.totalSeconds).toBe(20 * 60);
	});

	it('counts only the cut-out interval when the new entry sits in its middle', () => {
		const summary = overlapSummaryOf({ periods: [period('18:50', '19:00')], logs: [trackedLog], now: NOW });

		expect(summary.totalSeconds).toBe(10 * 60);
	});

	it('ignores an entry that only touches the new period', () => {
		const endsWhereItStarts = overlapSummaryOf({
			periods: [period('19:20', '20:00')],
			logs: [trackedLog],
			now: NOW
		});
		const startsWhereItEnds = overlapSummaryOf({
			periods: [period('18:00', '18:42')],
			logs: [trackedLog],
			now: NOW
		});

		expect(endsWhereItStarts.totalSeconds).toBe(0);
		expect(endsWhereItStarts.entries).toEqual([]);
		expect(startsWhereItEnds.entries).toEqual([]);
	});

	it('ignores reversed and empty periods', () => {
		const summary = overlapSummaryOf({
			periods: [period('19:30', '18:30'), period('19:00', '19:00')],
			logs: [trackedLog],
			now: NOW
		});

		expect(summary.entries).toEqual([]);
	});

	it('leaves the edited entry out', () => {
		const otherLog: OverlapCandidateLog = {
			id: 'other',
			startedAt: '2026-11-10T19:10:00.000Z',
			stoppedAt: '2026-11-10T19:40:00.000Z'
		};
		const summary = overlapSummaryOf({
			periods: [period('18:30', '19:30')],
			logs: [trackedLog, otherLog],
			ignoredLogId: 'tracked',
			now: NOW
		});

		expect(summary.entries.map((entry) => entry.id)).toEqual(['other']);
		expect(summary.totalSeconds).toBe(20 * 60);
	});

	it('flags a running timer without counting its time', () => {
		const runningLog: OverlapCandidateLog = {
			id: 'running',
			startedAt: '2026-11-10T22:00:00.000Z',
			stoppedAt: '2026-11-10T22:10:00.000Z',
			isRunning: true
		};
		const summary = overlapSummaryOf({ periods: [period('22:45', '23:30')], logs: [runningLog], now: NOW });

		expect(summary.totalSeconds).toBe(0);
		expect(summary.entries[0].removedSeconds).toBe(0);
		expect(summary.entries[0].isRunning).toBe(true);
		expect(summary.entries[0].end).toEqual(NOW);
	});

	it('flags a running timer with no stored end', () => {
		const runningLog: OverlapCandidateLog = {
			id: 'running',
			startedAt: '2026-11-10T22:30:00.000Z',
			stoppedAt: null,
			isRunning: true
		};
		const summary = overlapSummaryOf({ periods: [period('22:00', '23:30')], logs: [runningLog], now: NOW });

		expect(summary.totalSeconds).toBe(0);
		expect(summary.entries[0].end).toEqual(NOW);
	});

	it('adds disjoint intersections across every period and deduplicates log IDs', () => {
		const morningLog: OverlapCandidateLog = {
			id: 'morning',
			startedAt: '2026-11-10T09:00:00.000Z',
			stoppedAt: '2026-11-10T09:30:00.000Z'
		};
		const summary = overlapSummaryOf({
			periods: [period('09:10', '09:20'), period('18:30', '19:00'), period('19:10', '19:30')],
			logs: [trackedLog, morningLog, trackedLog],
			now: NOW
		});

		expect(summary.entries.map((entry) => entry.id)).toEqual(['morning', 'tracked']);
		expect(summary.entries[0].removedSeconds).toBe(10 * 60);
		expect(summary.entries[1].removedSeconds).toBe(28 * 60);
		expect(summary.totalSeconds).toBe(38 * 60);
	});

	it('reproduces #5720: 41 seconds from the first entry plus 19 from the second, not their whole durations', () => {
		const logs: OverlapCandidateLog[] = [
			{ id: 'first', startedAt: '2026-11-10T08:00:41Z', stoppedAt: '2026-11-10T08:01:41Z' },
			{ id: 'second', startedAt: '2026-11-10T08:02:41Z', stoppedAt: '2026-11-10T08:03:42Z' }
		];
		const summary = overlapSummaryOf({ periods: [period('08:01', '08:03')], logs, now: NOW });

		expect(summary.entries.map((entry) => entry.removedSeconds)).toEqual([41, 19]);
		expect(summary.totalSeconds).toBe(60);
		expect(formatOverlapDuration(summary.totalSeconds)).toBe('1m');
	});

	it('unions overlapping, contained, repeated and adjacent periods without counting their shared time twice', () => {
		const summary = overlapSummaryOf({
			periods: [
				period('19:00', '19:10'),
				period('18:45', '19:00'),
				period('18:50', '19:05'),
				period('18:50', '18:55'),
				period('18:45', '19:00')
			],
			logs: [trackedLog, trackedLog],
			now: NOW
		});

		expect(summary.entries).toHaveLength(1);
		expect(summary.totalSeconds).toBe(25 * 60);
	});

	it('counts the entire entry exactly once when the period matches its boundaries', () => {
		const summary = overlapSummaryOf({
			periods: [period('18:42', '19:20')],
			logs: [trackedLog, trackedLog],
			now: NOW
		});

		expect(summary.entries).toHaveLength(1);
		expect(summary.totalSeconds).toBe(WHOLE_TRACKED_ENTRY);
	});

	it('keeps fractional seconds across disjoint intersections until formatting', () => {
		const summary = overlapSummaryOf({
			periods: [
				{ start: new Date('2026-11-10T18:50:00.000Z'), end: new Date('2026-11-10T18:50:00.600Z') },
				{ start: new Date('2026-11-10T18:51:00.000Z'), end: new Date('2026-11-10T18:51:00.600Z') }
			],
			logs: [trackedLog],
			now: NOW
		});

		expect(summary.totalSeconds).toBe(1.2);
	});

	it('formats the total without rounding each fractional overlap up', () => {
		const summary = overlapSummaryOf({
			periods: [period('08:00', '08:02')],
			logs: [
				{ id: 'first', startedAt: '2026-11-10T08:00:00Z', stoppedAt: '2026-11-10T08:00:44.600Z' },
				{ id: 'second', startedAt: '2026-11-10T08:01:00Z', stoppedAt: '2026-11-10T08:01:44.600Z' }
			],
			now: NOW
		});

		expect(summary.entries.map((entry) => entry.removedSeconds)).toEqual([44.6, 44.6]);
		expect(summary.totalSeconds).toBe(89.2);
		expect(formatOverlapDuration(summary.totalSeconds)).toBe('1m');
	});

	it('sums exact milliseconds before rounding the total for display', () => {
		const summary = overlapSummaryOf({
			periods: [period('08:00', '08:04')],
			logs: [
				{ id: 'first', startedAt: '2026-11-10T08:00:00Z', stoppedAt: '2026-11-10T08:00:00.014Z' },
				{ id: 'second', startedAt: '2026-11-10T08:01:00Z', stoppedAt: '2026-11-10T08:02:04.118Z' },
				{ id: 'third', startedAt: '2026-11-10T08:03:00Z', stoppedAt: '2026-11-10T08:03:25.868Z' }
			],
			now: NOW
		});

		expect(summary.totalSeconds).toBe(90);
		expect(formatOverlapDuration(summary.totalSeconds)).toBe('2m');
	});

	it('keeps a subsecond conflict identifiable without rounding its duration to zero', () => {
		const summary = overlapSummaryOf({
			periods: [{ start: at('18:50'), end: new Date('2026-11-10T18:50:00.400Z') }],
			logs: [trackedLog],
			now: NOW
		});

		expect(summary.entries).toHaveLength(1);
		expect(summary.entries[0].removedSeconds).toBe(0.4);
		expect(summary.totalSeconds).toBe(0.4);
	});

	it('skips an entry without a readable start', () => {
		const brokenLog: OverlapCandidateLog = { id: 'broken', startedAt: null, stoppedAt: '2026-11-10T19:00:00.000Z' };
		const summary = overlapSummaryOf({ periods: [period('18:30', '19:30')], logs: [brokenLog], now: NOW });

		expect(summary.entries).toEqual([]);
	});

	it('reads missing task and project as null', () => {
		const bareLog: OverlapCandidateLog = {
			id: 'bare',
			startedAt: '2026-11-10T18:42:00.000Z',
			stoppedAt: '2026-11-10T19:20:00.000Z',
			task: null
		};
		const summary = overlapSummaryOf({ periods: [period('18:30', '19:30')], logs: [bareLog], now: NOW });

		expect(summary.entries[0].taskTitle).toBeNull();
		expect(summary.entries[0].projectName).toBeNull();
	});
});

describe('isRemovedWhole', () => {
	const only = (periods: ReturnType<typeof period>[], log: OverlapCandidateLog) =>
		overlapSummaryOf({ periods, logs: [log], now: NOW }).entries[0];

	it('is true for a stopped entry the new time covers end to end', () => {
		expect(isRemovedWhole(only([period('18:00', '20:00')], trackedLog))).toBe(true);
		// the bounds may coincide
		expect(isRemovedWhole(only([period('18:42', '19:20')], trackedLog))).toBe(true);
	});

	it('is true when two periods together cover the entry', () => {
		expect(isRemovedWhole(only([period('18:00', '19:00'), period('19:00', '20:00')], trackedLog))).toBe(true);
	});

	it('is true when less than a second of the entry is left, which the API counts as nothing', () => {
		const log = { ...trackedLog, stoppedAt: '2026-11-10T19:20:00.400Z' };
		expect(isRemovedWhole(only([period('18:00', '19:20')], log))).toBe(true);
	});

	it('is false for an entry the new time covers only in part', () => {
		expect(isRemovedWhole(only([period('19:00', '20:00')], trackedLog))).toBe(false);
		expect(isRemovedWhole(only([period('18:50', '19:00')], trackedLog))).toBe(false);
		const log = { ...trackedLog, stoppedAt: '2026-11-10T19:20:01.000Z' };
		expect(isRemovedWhole(only([period('18:00', '19:20')], log))).toBe(false);
	});

	it('is false for a running entry, which the guard never saves over', () => {
		const running = { ...trackedLog, stoppedAt: null, isRunning: true };
		expect(isRemovedWhole(only([period('18:00', '23:30')], running))).toBe(false);
	});
});

describe('hasUnreadableInterval', () => {
	it('reads a stopped entry with a start and an end, and a running entry with a start alone', () => {
		const runningLog: OverlapCandidateLog = {
			id: 'running',
			startedAt: '2026-11-10T22:30:00.000Z',
			isRunning: true
		};

		expect(hasUnreadableInterval(trackedLog)).toBe(false);
		expect(hasUnreadableInterval(runningLog)).toBe(false);
	});

	it('cannot read an entry without a start, or with a start that is not a date', () => {
		expect(hasUnreadableInterval({ id: 'a', startedAt: null, stoppedAt: '2026-11-10T19:00:00.000Z' })).toBe(true);
		expect(hasUnreadableInterval({ id: 'b', startedAt: 'soon', stoppedAt: '2026-11-10T19:00:00.000Z' })).toBe(true);
	});

	it('cannot read a stopped entry without an end', () => {
		expect(hasUnreadableInterval({ id: 'c', startedAt: '2026-11-10T18:42:00.000Z', stoppedAt: null })).toBe(true);
		expect(hasUnreadableInterval({ id: 'd', startedAt: '2026-11-10T18:42:00.000Z', isRunning: false })).toBe(true);
	});
});

describe('periodsOverlapEachOther', () => {
	it('finds two periods that share time, in any order', () => {
		expect(periodsOverlapEachOther([period('09:00', '10:00'), period('09:30', '11:00')])).toBe(true);
		expect(
			periodsOverlapEachOther([period('14:00', '15:00'), period('09:00', '10:00'), period('09:15', '09:45')])
		).toBe(true);
	});

	it('passes periods apart or only touching, and a single period', () => {
		expect(periodsOverlapEachOther([period('09:00', '10:00'), period('10:00', '11:00')])).toBe(false);
		expect(periodsOverlapEachOther([period('14:00', '15:00'), period('09:00', '10:00')])).toBe(false);
		expect(periodsOverlapEachOther([period('09:00', '10:00')])).toBe(false);
	});

	it('passes the same hours on two different days', () => {
		const nextDay = { start: new Date('2026-11-11T09:00:00.000Z'), end: new Date('2026-11-11T10:00:00.000Z') };

		expect(periodsOverlapEachOther([period('09:00', '10:00'), nextDay])).toBe(false);
	});
});

describe('formatOverlapDuration', () => {
	it('writes minutes alone under an hour', () => {
		expect(formatOverlapDuration(37 * 60)).toBe('37m');
	});

	it('writes whole hours without minutes', () => {
		expect(formatOverlapDuration(2 * 3600)).toBe('2h');
	});

	it('writes hours and minutes', () => {
		expect(formatOverlapDuration(3600 + 5 * 60)).toBe('1h 5m');
	});

	it('shows short overlaps in seconds, including positive subsecond values', () => {
		expect(formatOverlapDuration(41)).toBe('41s');
		expect(formatOverlapDuration(19)).toBe('19s');
		expect(formatOverlapDuration(0.4)).toBe('0.4s');
		expect(formatOverlapDuration(59.999)).toBe('59.999s');
		expect(formatOverlapDuration(60)).toBe('1m');
	});

	it('rounds only at the displayed minute boundary, keeping fractional seconds', () => {
		expect(formatOverlapDuration(89.9)).toBe('1m');
		expect(formatOverlapDuration(90)).toBe('2m');
	});
});
