import { ETimerStatus } from '@/core/types/generics/enums/timer';
import type { TOrganizationTeamEmployee } from '@/core/types/schemas';
import { liveEntriesWithOwnOf } from './live-task-entries';

const MARIE = {
	id: 'member-marie',
	activeTaskId: 'task-1',
	timerStatus: ETimerStatus.RUNNING,
	employee: { userId: 'user-marie', fullName: 'Marie Laurent', isTrackingTime: true }
} as unknown as TOrganizationTeamEmployee;
// A member the team answered without employee data
const BARE = { id: 'member-bare', timerStatus: ETimerStatus.IDLE } as unknown as TOrganizationTeamEmployee;

describe("who tracks which task, with the signed-in person's own run", () => {
	it('adds the own run of the signed-in member', () => {
		const paul = { ...BARE, id: 'member-paul', employee: { userId: 'user-paul', fullName: 'Paul Okafor' } };

		const entries = liveEntriesWithOwnOf([MARIE, paul as TOrganizationTeamEmployee], 'task-2', 'user-paul');

		expect(entries.map((entry) => [entry.taskId, entry.person.id])).toEqual([
			['task-1', 'member-marie'],
			['task-2', 'member-paul']
		]);
	});

	it('gives no member the own run while the signed-in person is not known yet', () => {
		const entries = liveEntriesWithOwnOf([MARIE, BARE], 'task-2', undefined);

		expect(entries.map((entry) => entry.person.id)).toEqual(['member-marie']);
	});
});
