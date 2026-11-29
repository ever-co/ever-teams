jest.mock('@/core/lib/helpers/cookies', () => ({
	...jest.requireActual('@/core/lib/helpers/cookies'),
	getOrganizationIdCookie: () => 'organization-1'
}));

import { taskService } from './task.service';

describe('taskService.addTaskMember', () => {
	afterEach(() => jest.restoreAllMocks());

	it('asks the platform to add that one person to the task, in the organization of the session', async () => {
		const put = jest.spyOn(taskService, 'put').mockResolvedValue({ data: undefined } as never);

		await taskService.addTaskMember('task-1', 'employee-1');

		expect(put).toHaveBeenCalledTimes(1);
		expect(put.mock.calls[0][0]).toBe('/tasks/task-1/members/employee-1?organizationId=organization-1');
	});

	it('keeps each id one path segment', async () => {
		const put = jest.spyOn(taskService, 'put').mockResolvedValue({ data: undefined } as never);

		await taskService.addTaskMember('../tasks', 'a/b');

		expect(put.mock.calls[0][0]).toBe('/tasks/..%2Ftasks/members/a%2Fb?organizationId=organization-1');
	});

	it('lets a refusal of the platform reach its caller', async () => {
		jest.spyOn(taskService, 'put').mockRejectedValue(Object.assign(new Error('Not Found'), { status: 404 }));

		await expect(taskService.addTaskMember('task-1', 'employee-1')).rejects.toMatchObject({ status: 404 });
	});
});
