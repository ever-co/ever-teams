jest.mock('@/core/lib/helpers/cookies', () => ({
	...jest.requireActual('@/core/lib/helpers/cookies'),
	getActiveTeamIdCookie: () => 'team-active'
}));

import { taskService } from './task.service';

describe('taskService.deleteEmployeeFromTasks', () => {
	afterEach(() => jest.restoreAllMocks());

	it('takes the person off the tasks of the team it names', async () => {
		const remove = jest.spyOn(taskService, 'delete').mockResolvedValue({ data: {} } as never);

		await taskService.deleteEmployeeFromTasks('employee-1', 'team-other');

		expect(remove.mock.calls[0][0]).toBe('/tasks/employee/employee-1?organizationTeamId=team-other');
	});

	it('acts on the active team when it names none, as before', async () => {
		const remove = jest.spyOn(taskService, 'delete').mockResolvedValue({ data: {} } as never);

		await taskService.deleteEmployeeFromTasks('employee-1');

		expect(remove.mock.calls[0][0]).toBe('/tasks/employee/employee-1?organizationTeamId=team-active');
	});
});
