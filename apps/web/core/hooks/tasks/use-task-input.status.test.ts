/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

const mockCreateTask = jest.fn();

jest.mock('@/core/stores', () => ({
	activeTeamTaskState: 'active-team-task',
	memberActiveTaskIdState: 'member-active-task-id',
	teamTasksPagesLoadingState: 'team-tasks-pages-loading'
}));
jest.mock('jotai', () => ({
	useAtomValue: (atom: string) => (atom === 'team-tasks-pages-loading' ? false : null)
}));
jest.mock('../common', () => ({
	useModal: () => ({ isOpen: false, openModal: jest.fn(), closeModal: jest.fn() }),
	useSyncRef: jest.requireActual('@/core/hooks/common/use-sync-ref').useSyncRef
}));
jest.mock('../organizations', () => ({
	useTeamTasksQuery: () => ({ tasks: [], tasksFetching: false, tasksComplete: true }),
	useSetActiveTask: () => ({ setActiveTask: jest.fn() }),
	useCreateTask: () => ({ createTask: mockCreateTask, createLoading: false }),
	useUpdateTask: () => ({ updateTask: jest.fn(), updateLoading: false })
}));
jest.mock('../auth', () => ({
	useAuthenticateUser: () => ({ user: { isEmailVerified: true, employee: { id: 'employee-1' } } })
}));
jest.mock('../auth/use-email-verification-status', () => ({
	useIsEmailVerificationSatisfied: () => true
}));
// The platform's own rows come first, then the team's: a list can hold both for the same status (#5682)
jest.mock('./use-task-statuses-query', () => ({
	useTaskStatusesQuery: () => ({
		taskStatuses: [
			{ id: 'platform-open', name: 'open', value: 'open', organizationTeamId: null },
			{ id: 'platform-progress', name: 'in-progress', value: 'in-progress', organizationTeamId: null },
			{ id: 'status-open', name: 'open', value: 'open', organizationTeamId: 'team-1' },
			{ id: 'status-progress', name: 'in-progress', value: 'in-progress', organizationTeamId: 'team-1' },
			{ id: 'status-qa', name: 'QA review', value: 'qa-review', organizationTeamId: 'team-1' }
		]
	})
}));

import { useTaskInput } from './use-task-input';

/** Creates a task named "Ship the page" in `status`, as the create form leaves it in the hook's status ref. */
async function createIn(status: string | null) {
	const view = renderHook(() => useTaskInput());
	act(() => view.result.current.setQuery('Ship the page'));
	view.result.current.taskStatus.current = status;
	await act(async () => {
		await view.result.current.handleTaskCreation();
	});
	return mockCreateTask.mock.calls[0][0];
}

describe('useTaskInput, the status a task is created in', () => {
	beforeEach(() => {
		mockCreateTask.mockReset();
		mockCreateTask.mockResolvedValue({ items: [] });
	});

	it('names the status the form picked by its value, a custom one included', async () => {
		expect(await createIn('qa-review')).toEqual(
			expect.objectContaining({ taskStatusId: 'status-qa', status: 'qa-review' })
		);
	});

	it('still finds a status named as the form used to pass it', async () => {
		expect(await createIn('QA review')).toEqual(expect.objectContaining({ taskStatusId: 'status-qa' }));
	});

	it("creates the task in the team's own row of the picked status, not the platform's", async () => {
		expect(await createIn('in-progress')).toEqual(
			expect.objectContaining({ taskStatusId: 'status-progress', status: 'in-progress' })
		);
	});

	it("creates the task in the team's open status when no status was picked", async () => {
		expect(await createIn(null)).toEqual(expect.objectContaining({ taskStatusId: 'status-open' }));
	});

	it("creates the task in the team's open status when the form picked open", async () => {
		expect(await createIn('open')).toEqual(expect.objectContaining({ taskStatusId: 'status-open' }));
	});
});
