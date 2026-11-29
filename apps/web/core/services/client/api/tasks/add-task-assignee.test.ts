import type { TOrganizationTeamEmployee } from '@/core/types/schemas';
import type { TTask } from '@/core/types/schemas/task/task.schema';
import { addTaskAssigneeByMemberList } from './add-task-assignee';
import { taskService } from './task.service';

const MARIE = {
	id: 'team-member-marie',
	employeeId: 'employee-marie',
	user: { id: 'user-marie' }
} as unknown as TOrganizationTeamEmployee;
const PAUL_ON_TASK = { id: 'employee-paul', userId: 'user-paul' };

function taskWith(members: unknown[]): TTask {
	return { id: 'task-1', title: 'Fix the invoice export', members } as unknown as TTask;
}

/** Marie adds "Fix the invoice export" to her plan for today, and becomes one of its assignees. */
describe('adding an assignee by writing the member list', () => {
	afterEach(() => jest.restoreAllMocks());

	it('writes the list as read just now, with her added', async () => {
		jest.spyOn(taskService, 'getTaskById').mockResolvedValue(taskWith([PAUL_ON_TASK]));
		const update = jest.spyOn(taskService, 'updateTask').mockResolvedValue({} as never);

		await addTaskAssigneeByMemberList('task-1', MARIE);

		const written = update.mock.calls[0][0].data.members as unknown[];
		expect(written).toEqual([PAUL_ON_TASK, MARIE]);
	});

	it('writes nothing when she is on the task already', async () => {
		jest.spyOn(taskService, 'getTaskById').mockResolvedValue(taskWith([{ id: 'employee-marie' }]));
		const update = jest.spyOn(taskService, 'updateTask').mockResolvedValue({} as never);

		await addTaskAssigneeByMemberList('task-1', MARIE);

		expect(update).not.toHaveBeenCalled();
	});
});
