import { ETimerStatus } from '@/core/types/generics/enums/timer';
import type { TOrganizationTeamEmployee } from '@/core/types/schemas';
import { liveEntriesWithOwnOf } from './live-task-entries';
import { canDeleteTasks, ownRunTaskIdOf, trackerOfTask } from './task-delete';

function member(
	id: string,
	userId: string,
	fullName: string,
	tracking?: { taskId: string }
): TOrganizationTeamEmployee {
	let timerStatus = ETimerStatus.IDLE;
	if (tracking) {
		timerStatus = ETimerStatus.RUNNING;
	}
	return {
		id,
		activeTaskId: tracking?.taskId ?? null,
		timerStatus,
		employee: { userId, fullName, isTrackingTime: Boolean(tracking), user: { name: fullName } }
	} as unknown as TOrganizationTeamEmployee;
}

describe('the task of your own run', () => {
	it('is the task its time log names, else the active task', () => {
		expect(ownRunTaskIdOf(true, 'task-logged', 'task-active')).toBe('task-logged');
		expect(ownRunTaskIdOf(true, undefined, 'task-active')).toBe('task-active');
	});

	it('is none while the timer is stopped', () => {
		expect(ownRunTaskIdOf(false, 'task-logged', 'task-active')).toBeNull();
	});
});

describe('who may delete a task', () => {
	it.each([['ORG_TASK_EDIT'], ['ORG_TASK_DELETE'], ['ALL_ORG_EDIT']])('anyone holding %s', (permission) => {
		expect(canDeleteTasks(['TIME_TRACKER', permission])).toBe(true);
	});

	it('nobody who may only view or add tasks', () => {
		expect(canDeleteTasks(['ORG_TASK_VIEW', 'ORG_TASK_ADD', 'TIME_TRACKER'])).toBe(false);
		expect(canDeleteTasks([])).toBe(false);
	});
});

/** Marie tracks time on "Fix the invoice export"; Paul opens its menu and asks to delete it. */
describe('who is tracking time on the task', () => {
	const marie = member('member-marie', 'user-marie', 'Marie Laurent', { taskId: 'task-1' });
	const paul = member('member-paul', 'user-paul', 'Paul Okafor');

	it('names the teammate tracking it', () => {
		const entries = liveEntriesWithOwnOf([marie, paul], null, 'user-paul');

		expect(trackerOfTask('task-1', entries, 'member-paul')).toEqual({ kind: 'member', name: 'Marie Laurent' });
	});

	it('is you when your own timer runs on it, before the team presence shows it', () => {
		const entries = liveEntriesWithOwnOf([marie, paul], 'task-2', 'user-paul');

		expect(trackerOfTask('task-2', entries, 'member-paul')).toEqual({ kind: 'you' });
	});

	it('is you when your own timer runs on it, though the presence still shows you on another task', () => {
		const paulOnOldTask = member('member-paul', 'user-paul', 'Paul Okafor', { taskId: 'task-1' });
		const entries = liveEntriesWithOwnOf([paulOnOldTask], null, 'user-paul');

		expect(trackerOfTask('task-2', entries, 'member-paul', 'task-2')).toEqual({ kind: 'you' });
	});

	it('is you when your own timer runs on a task of another team, which no presence shows', () => {
		expect(trackerOfTask('task-other-team', [], undefined, 'task-other-team')).toEqual({ kind: 'you' });
	});

	it('is nobody when nobody tracks that task', () => {
		const entries = liveEntriesWithOwnOf([marie, paul], null, 'user-paul');

		expect(trackerOfTask('task-3', entries, 'member-paul')).toBeNull();
	});

	it('is a teammate with no name when the team gives none', () => {
		const nameless = member('member-x', 'user-x', '', { taskId: 'task-1' });
		const entries = liveEntriesWithOwnOf([nameless], null, 'user-paul');

		expect(trackerOfTask('task-1', entries, undefined)).toEqual({ kind: 'member', name: '' });
	});
});
