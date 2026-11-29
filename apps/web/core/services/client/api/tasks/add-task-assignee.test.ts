import type { TOrganizationTeamEmployee } from '@/core/types/schemas';
import type { TTask } from '@/core/types/schemas/task/task.schema';
import { addTaskAssignee, addTaskAssigneeByMemberList } from './add-task-assignee';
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

function refusal(status: number) {
	return Object.assign(new Error('refused'), { status });
}

/**
 * Marie and Paul add "Fix the invoice export" to their plans in the same second (#5771). Each one is added on its own,
 * so neither write puts back a list that misses the other.
 */
describe('adding an assignee to a task', () => {
	afterEach(() => jest.restoreAllMocks());

	it("adds her alone through the platform's own call, without writing the list", async () => {
		const addMember = jest.spyOn(taskService, 'addTaskMember').mockResolvedValue(undefined);
		const update = jest.spyOn(taskService, 'updateTask');

		await addTaskAssignee('task-1', MARIE);

		expect(addMember).toHaveBeenCalledWith('task-1', 'employee-marie');
		expect(update).not.toHaveBeenCalled();
	});

	it.each([
		['a platform without the call', 404],
		['a platform that does not let this person add her through it', 403],
		['a platform that refuses the request', 400]
	])('writes the list as before with %s', async (_case, status) => {
		jest.spyOn(taskService, 'addTaskMember').mockRejectedValue(refusal(status));
		jest.spyOn(taskService, 'getTaskById').mockResolvedValue(taskWith([PAUL_ON_TASK]));
		const update = jest.spyOn(taskService, 'updateTask').mockResolvedValue({} as never);

		await addTaskAssignee('task-1', MARIE);

		expect(update.mock.calls[0][0].data.members).toEqual([PAUL_ON_TASK, MARIE]);
	});

	it('writes nothing once the session itself is refused', async () => {
		jest.spyOn(taskService, 'addTaskMember').mockRejectedValue(refusal(401));
		const update = jest.spyOn(taskService, 'updateTask');

		await expect(addTaskAssignee('task-1', MARIE)).rejects.toMatchObject({ status: 401 });
		expect(update).not.toHaveBeenCalled();
	});
});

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
