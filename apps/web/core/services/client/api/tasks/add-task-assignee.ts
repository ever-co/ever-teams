import type { TOrganizationTeamEmployee } from '@/core/types/schemas';
import type { TTask } from '@/core/types/schemas/task/task.schema';
import { taskService } from './task.service';

/**
 * Adds one team member to a task's assignees by writing the task's whole member list: PUT /tasks/:id replaces the
 * whole task, so the payload is built from a fresh read. The cached copy can predate a teammate's edit and would send
 * the old values back, and the task is read by its id, so one the list has not loaded yet is assigned too (#5714).
 */
export async function addTaskAssigneeByMemberList(taskId: string, member: TOrganizationTeamEmployee): Promise<void> {
	const freshTask = await taskService.getTaskById(taskId);
	// Add the member to the task members (deduplicate by userId for idempotence)
	const existingMembers = freshTask.members ?? [];
	const memberExists = existingMembers.some(
		(existing) => existing.id === member.employeeId || existing.userId === member.user?.id
	);
	if (memberExists) {
		return;
	}
	// A team member stands in for its employee: the update normalizes it to the employee the task keeps
	const updatedMembers = [...existingMembers, member] as unknown as TTask['members'];
	await taskService.updateTask({
		taskId: freshTask.id,
		data: { ...freshTask, members: updatedMembers }
	});
}
