import { runInThisContext } from 'node:vm';
import {
	buildTeamTasksGroups,
	DEFAULT_TEAM_TASKS_VIEW,
	dueDateBucketOf,
	NONE_VALUE,
	type TeamTasksLookups,
	type TeamTasksViewSettings
} from './team-tasks-view';
import { viewSettingsFromStorage } from './team-tasks-view-storage';
import type { TTask } from '@/core/types/schemas/task/task.schema';
import type { TTaskStatus } from '@/core/types/schemas';

// Wednesday 10 June 2026, mid-afternoon in the machine's own zone.
const NOW = new Date(2026, 5, 10, 15, 30).getTime();

/**
 * Runs `body` with the clock in `zone`, as a browser there would be. Jest hands each test file a copy of
 * process.env, where TZ changes nothing: the zone is set on the real process, reached through node:vm.
 */
function inZone<T>(zone: string, body: () => T): T {
	const host = runInThisContext('process') as NodeJS.Process;
	const previous = host.env.TZ;
	const current = Intl.DateTimeFormat().resolvedOptions().timeZone;
	host.env.TZ = zone;
	try {
		return body();
	} finally {
		// Deleting TZ does not reset the clock's zone: set the one before first.
		host.env.TZ = previous ?? current;
		if (previous === undefined) delete host.env.TZ;
	}
}

const DONE = { id: 'done', name: 'Done', isDone: true } as unknown as TTaskStatus;
const TODO = { id: 'todo', name: 'Todo', isTodo: true } as unknown as TTaskStatus;

const task = (id: string, dueDate?: string | null, taskStatusId?: string) =>
	({ id, dueDate, taskStatusId, createdAt: '2026-01-01' }) as unknown as TTask;
const idsOf = (tasks: { id: string }[]) => tasks.map((item) => item.id);

const lookups: TeamTasksLookups = { statuses: [TODO, DONE], projectNames: new Map(), memberNames: new Map() };
const byDueDate: TeamTasksViewSettings = { ...DEFAULT_TEAM_TASKS_VIEW, grouping: 'dueDate', ordering: 'number' };

describe('the due-date group of a task', () => {
	it.each([
		['2026-06-09', 'overdue'],
		['2026-01-01', 'overdue'],
		['2026-06-10', 'today'],
		['2026-06-11', 'tomorrow'],
		['2026-06-12', 'week'],
		['2026-06-17', 'week'],
		['2026-06-18', 'later'],
		['2027-01-01', 'later']
	])('puts the day %s in %s', (day, bucket) => {
		expect(dueDateBucketOf(day, false, NOW)).toBe(bucket);
	});

	it('reads a due date stored at midnight UTC as the day it names, in any zone', () => {
		expect(dueDateBucketOf(new Date(Date.UTC(2026, 5, 10)), false, NOW)).toBe('today');
		expect(dueDateBucketOf('2026-06-11T00:00:00.000Z', false, NOW)).toBe('tomorrow');
	});

	it('has none for a task without a due date, or one that cannot be read', () => {
		expect(dueDateBucketOf(null, false, NOW)).toBeNull();
		expect(dueDateBucketOf(undefined, false, NOW)).toBeNull();
		expect(dueDateBucketOf('', false, NOW)).toBeNull();
		expect(dueDateBucketOf('not a date', false, NOW)).toBeNull();
	});

	it('never calls a finished task overdue: it is earlier, and keeps its place when due today or later', () => {
		expect(dueDateBucketOf('2026-06-09', true, NOW)).toBe('earlier');
		expect(dueDateBucketOf('2026-06-10', true, NOW)).toBe('today');
		expect(dueDateBucketOf('2026-06-20', true, NOW)).toBe('later');
	});
});

describe('the due-date group of a task, for a reader in another zone', () => {
	it('switches the clock’s zone for real (the cases below would hold in one zone)', () => {
		expect(inZone('America/Los_Angeles', () => new Date(2026, 5, 10).getTimezoneOffset())).toBe(420);
		expect(inZone('Pacific/Kiritimati', () => new Date(2026, 5, 10).getTimezoneOffset())).toBe(-840);
	});

	it.each(['Pacific/Pago_Pago', 'America/Los_Angeles', 'UTC', 'Asia/Tokyo', 'Pacific/Kiritimati'])(
		'reads a due date stored at midnight UTC as the day it names in %s, early and late in the day',
		(zone) => {
			inZone(zone, () => {
				for (const hour of [0, 23]) {
					const now = new Date(2026, 5, 10, hour, 30).getTime();
					const at = `${zone} ${hour}:30`;
					expect(`${at} ${dueDateBucketOf('2026-06-09T00:00:00.000Z', false, now)}`).toBe(`${at} overdue`);
					expect(`${at} ${dueDateBucketOf('2026-06-10T00:00:00.000Z', false, now)}`).toBe(`${at} today`);
					expect(`${at} ${dueDateBucketOf('2026-06-11T00:00:00.000Z', false, now)}`).toBe(`${at} tomorrow`);
					expect(`${at} ${dueDateBucketOf('2026-06-17T00:00:00.000Z', false, now)}`).toBe(`${at} week`);
					expect(`${at} ${dueDateBucketOf('2026-06-18T00:00:00.000Z', false, now)}`).toBe(`${at} later`);
				}
			});
		}
	);

	it('counts whole days across a daylight-saving change', () => {
		inZone('America/New_York', () => {
			// The clocks go forward on Sunday 8 March 2026 and back on Sunday 1 November 2026.
			const beforeSpring = new Date(2026, 2, 7, 23, 30).getTime();
			expect(dueDateBucketOf('2026-03-14', false, beforeSpring)).toBe('week');
			expect(dueDateBucketOf('2026-03-15', false, beforeSpring)).toBe('later');
			const beforeAutumn = new Date(2026, 9, 31, 0, 30).getTime();
			expect(dueDateBucketOf('2026-11-07T00:00:00.000Z', false, beforeAutumn)).toBe('week');
			expect(dueDateBucketOf('2026-11-08T00:00:00.000Z', false, beforeAutumn)).toBe('later');
		});
	});
});

describe('grouping the team tasks by due date', () => {
	it('lists the tasks by how far off they are due, the ones without a due date last', () => {
		const tasks = [
			task('none'),
			task('later', '2026-07-01'),
			task('today', '2026-06-10'),
			task('late', '2026-06-01'),
			task('week', '2026-06-14'),
			task('tomorrow', '2026-06-11')
		];
		const groups = buildTeamTasksGroups(tasks, byDueDate, lookups, [], null, NOW);
		expect(groups.map((group) => group.value)).toEqual([
			'overdue',
			'today',
			'tomorrow',
			'week',
			'later',
			NONE_VALUE
		]);
		expect(groups.map((group) => group.key)).toEqual([
			'dueDate:overdue',
			'dueDate:today',
			'dueDate:tomorrow',
			'dueDate:week',
			'dueDate:later',
			`dueDate:${NONE_VALUE}`
		]);
		expect(groups.map((group) => idsOf(group.tasks))).toEqual([
			['late'],
			['today'],
			['tomorrow'],
			['week'],
			['later'],
			['none']
		]);
	});

	it('keeps a task in exactly one group', () => {
		const tasks = [task('a', '2026-06-10'), task('b', '2026-06-10'), task('c')];
		const groups = buildTeamTasksGroups(tasks, byDueDate, lookups, [], null, NOW);
		const listed = groups.flatMap((group) => idsOf(group.tasks));
		expect(listed.sort()).toEqual(['a', 'b', 'c']);
	});

	it('puts a finished task past its day under earlier, apart from the overdue ones', () => {
		const tasks = [task('open', '2026-06-01', 'todo'), task('finished', '2026-06-01', 'done')];
		const groups = buildTeamTasksGroups(tasks, byDueDate, lookups, [], null, NOW);
		expect(groups.map((group) => group.value)).toEqual(['overdue', 'earlier']);
		expect(idsOf(groups[0].tasks)).toEqual(['open']);
		expect(idsOf(groups[1].tasks)).toEqual(['finished']);
	});

	it('keeps the view ordering inside a group', () => {
		const tasks = [
			{ ...task('b', '2026-06-10'), number: 2 },
			{ ...task('a', '2026-06-10'), number: 1 }
		] as unknown as TTask[];
		const groups = buildTeamTasksGroups(tasks, byDueDate, lookups, [], null, NOW);
		expect(idsOf(groups[0].tasks)).toEqual(['a', 'b']);
	});

	it('shows the empty groups on request, but never an empty group of tasks without a due date', () => {
		const shown = { ...byDueDate, showsEmptyGroups: true };
		const groups = buildTeamTasksGroups([task('a', '2026-06-10')], shown, lookups, [], null, NOW);
		expect(groups.map((group) => group.value)).toEqual([
			'overdue',
			'earlier',
			'today',
			'tomorrow',
			'week',
			'later'
		]);
	});

	it('moves a task to another group when the day changes', () => {
		const tasks = [task('a', '2026-06-11')];
		const tomorrow = buildTeamTasksGroups(tasks, byDueDate, lookups, [], null, NOW);
		const nextDay = buildTeamTasksGroups(tasks, byDueDate, lookups, [], null, NOW + 24 * 60 * 60 * 1000);
		expect(tomorrow[0].value).toBe('tomorrow');
		expect(nextDay[0].value).toBe('today');
	});

	it('leaves the other groupings alone', () => {
		const tasks = [task('a', '2026-06-10'), task('b')];
		const ungrouped = { ...DEFAULT_TEAM_TASKS_VIEW, grouping: 'none' as const, ordering: 'number' as const };
		const groups = buildTeamTasksGroups(tasks, ungrouped, lookups, [], null, NOW);
		expect(groups).toHaveLength(1);
		expect(groups[0].grouping).toBe('none');
	});
});

describe('a stored due-date grouping', () => {
	it('is kept when read back', () => {
		expect(viewSettingsFromStorage({ grouping: 'dueDate' }).grouping).toBe('dueDate');
	});

	it.each(['status', 'priority', 'assignee', 'project', 'issueType', 'label', 'none'])('keeps %s', (grouping) => {
		expect(viewSettingsFromStorage({ grouping }).grouping).toBe(grouping);
	});

	it('still falls back on the default for an unknown grouping', () => {
		expect(viewSettingsFromStorage({ grouping: 'duedate' }).grouping).toBe(DEFAULT_TEAM_TASKS_VIEW.grouping);
	});
});
