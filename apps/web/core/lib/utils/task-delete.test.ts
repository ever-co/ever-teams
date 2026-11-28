import { ETimerStatus } from '@/core/types/generics/enums/timer';
import type { TOrganizationTeamEmployee } from '@/core/types/schemas';
import { liveEntriesWithOwnOf } from './live-task-entries';
import { canDeleteTasks, trackerOfTask } from './task-delete';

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
