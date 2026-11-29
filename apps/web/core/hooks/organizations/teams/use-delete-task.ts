'use client';

import { setActiveTaskIdCookie } from '@/core/lib/helpers/index';
import { logErrorInDev } from '@/core/lib/helpers/error-message';
import { taskService } from '@/core/services/client/api';
import { activeTeamTaskState, leftActiveTaskIdState } from '@/core/stores';
import { useCallback } from 'react';
import { useSetAtom, useStore } from 'jotai';
import { useMutation } from '@tanstack/react-query';
import { TTask } from '@/core/types/schemas/task/task.schema';
import { useInvalidateTeamTasks } from './use-invalidate-team-tasks';

/**
 * Hook for deleting team tasks (DELETE operations only).
 *
 * This hook provides:
 * - Task deletion mutation
 * - Employee removal from tasks
 * - Unassign active task helper
 * - Loading states
 * - Automatic cache invalidation
 *
 * @returns Object containing:
 * - `deleteTask` - Function to delete a task
 * - `deleteLoading` - Delete mutation pending state
 * - `deleteEmployeeFromTasks` - Function to remove employee from all tasks
 * - `deleteEmployeeFromTasksLoading` - Employee removal pending state
 * - `unassignAuthActiveTask` - Function to unassign current user's active task
 */
export function useDeleteTask() {
	const store = useStore();
	const setActiveTeamTask = useSetAtom(activeTeamTaskState);

	const { invalidateTeamTasksData } = useInvalidateTeamTasks();

	// Delete task mutation. The task menus say themselves why a delete failed: no second, generic message
	const deleteTaskMutation = useMutation({
		mutationFn: async (taskId: string) => {
			return await taskService.deleteTask(taskId);
		},
		meta: { handlesOwnError: true },
		onSuccess: () => {
			invalidateTeamTasksData();
		}
	});

	// Delete employee from tasks mutation
	const deleteEmployeeFromTasksMutation = useMutation({
		mutationFn: async ({ employeeId, organizationTeamId }: { employeeId: string; organizationTeamId?: string }) => {
			return await taskService.deleteEmployeeFromTasks(employeeId, organizationTeamId);
		},
		onSuccess: () => {
			invalidateTeamTasksData();
		}
	});

	// Depend on the STABLE mutateAsync, never on the mutation result object (recreated on every state change).
	const deleteTaskMutateAsync = deleteTaskMutation.mutateAsync;
	const deleteTask = useCallback(
		async (task: TTask) => {
			try {
				return await deleteTaskMutateAsync(task.id);
			} catch (error) {
				console.error('Error deleting task:', error);
				throw error;
			}
		},
		[deleteTaskMutateAsync]
	);

	const deleteEmployeeFromTasksMutateAsync = deleteEmployeeFromTasksMutation.mutateAsync;
	const deleteEmployeeFromTasks = useCallback(
		/** Takes the member off their tasks in `organizationTeamId`, the active team when it is not given. */
		async (employeeId: string, organizationTeamId?: string) => {
			try {
				await deleteEmployeeFromTasksMutateAsync({ employeeId, organizationTeamId });
			} catch (error) {
				logErrorInDev('Error deleting employee from tasks:', error);
				throw error;
			}
		},
		[deleteEmployeeFromTasksMutateAsync]
	);

	const unassignAuthActiveTask = useCallback(() => {
		// The person leaves their active task: a timer running on it stops, as on a switch to another task
		store.set(leftActiveTaskIdState, store.get(activeTeamTaskState)?.id ?? null);
		setActiveTaskIdCookie('');
		setActiveTeamTask(null);
	}, [setActiveTeamTask, store]);

	return {
		deleteTask,
		deleteLoading: deleteTaskMutation.isPending,
		deleteEmployeeFromTasks,
		deleteEmployeeFromTasksLoading: deleteEmployeeFromTasksMutation.isPending,
		unassignAuthActiveTask
	};
}
