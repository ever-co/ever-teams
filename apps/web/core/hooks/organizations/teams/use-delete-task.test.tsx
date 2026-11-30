/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createStore, Provider } from 'jotai';
import type { PropsWithChildren } from 'react';

import { activeTeamTaskState, leftActiveTaskIdState } from '@/core/stores';
import type { TTask } from '@/core/types/schemas/task/task.schema';

jest.mock('@/core/lib/helpers/index', () => ({
	...jest.requireActual('@/core/lib/helpers/index'),
	setActiveTaskIdCookie: jest.fn()
}));
const mockDeleteTask = jest.fn();
const mockDeleteEmployeeFromTasks = jest.fn();

jest.mock('@/core/services/client/api', () => ({
	taskService: {
		deleteTask: (...args: unknown[]) => mockDeleteTask(...args),
		deleteEmployeeFromTasks: (...args: unknown[]) => mockDeleteEmployeeFromTasks(...args)
	}
}));
jest.mock('./use-invalidate-team-tasks', () => ({
	useInvalidateTeamTasks: () => ({ invalidateTeamTasksData: jest.fn() })
}));

import { useDeleteTask } from './use-delete-task';

/**
 * #5119: the timer stops only when the person switches to another task or leaves the active one on purpose, never when
 * the app empties the active task by itself. Leaving one's active task marks it as left for the timer.
 */
/** #5624: the menu that deletes a task tells the person why it failed; the app adds no generic message on top. */
describe('useDeleteTask.deleteTask', () => {
	it('leaves the message of a failed delete to its caller', async () => {
		mockDeleteTask.mockRejectedValue(new Error('Forbidden'));
		const queryClient = new QueryClient();
		const wrapper = ({ children }: PropsWithChildren) => (
			<QueryClientProvider client={queryClient}>
				<Provider store={createStore()}>{children}</Provider>
			</QueryClientProvider>
		);
		jest.spyOn(console, 'error').mockImplementation(() => undefined);
		const { result } = renderHook(() => useDeleteTask(), { wrapper });

		await act(async () => {
			await expect(result.current.deleteTask({ id: 'task-a' } as TTask)).rejects.toThrow('Forbidden');
		});

		const [mutation] = queryClient.getMutationCache().getAll();
		expect(mockDeleteTask).toHaveBeenCalledWith('task-a');
		expect(mutation.meta?.handlesOwnError).toBe(true);
	});
});

/** On All teams, a row's menu acts on that member's own team, which need not be the active one. */
describe('useDeleteTask.deleteEmployeeFromTasks', () => {
	function renderDeleteTask() {
		const queryClient = new QueryClient();
		const wrapper = ({ children }: PropsWithChildren) => (
			<QueryClientProvider client={queryClient}>
				<Provider store={createStore()}>{children}</Provider>
			</QueryClientProvider>
		);
		return renderHook(() => useDeleteTask(), { wrapper });
	}

	beforeEach(() => {
		mockDeleteEmployeeFromTasks.mockReset();
		mockDeleteEmployeeFromTasks.mockResolvedValue({});
	});

	it('takes the person off the tasks of the team it is given', async () => {
		const { result } = renderDeleteTask();

		await act(async () => {
			await result.current.deleteEmployeeFromTasks('employee-1', 'team-other');
		});

		expect(mockDeleteEmployeeFromTasks).toHaveBeenCalledWith('employee-1', 'team-other');
	});

	it('leaves the team to the service when it is given none', async () => {
		const { result } = renderDeleteTask();

		await act(async () => {
			await result.current.deleteEmployeeFromTasks('employee-1');
		});

		expect(mockDeleteEmployeeFromTasks).toHaveBeenCalledWith('employee-1', undefined);
	});
});

describe('useDeleteTask.unassignAuthActiveTask', () => {
	it('empties the active task and marks it as left, so a timer running on it stops', () => {
		const store = createStore();
		store.set(activeTeamTaskState, { id: 'task-a' } as unknown as TTask);
		const queryClient = new QueryClient();
		const wrapper = ({ children }: PropsWithChildren) => (
			<QueryClientProvider client={queryClient}>
				<Provider store={store}>{children}</Provider>
			</QueryClientProvider>
		);
		const { result } = renderHook(() => useDeleteTask(), { wrapper });

		act(() => result.current.unassignAuthActiveTask());

		expect(store.get(activeTeamTaskState)).toBeNull();
		expect(store.get(leftActiveTaskIdState)).toBe('task-a');
	});
});
