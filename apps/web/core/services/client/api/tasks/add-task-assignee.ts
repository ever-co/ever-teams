import { errorStatusOf } from '@/core/lib/utils/error-feedback';
import type { TOrganizationTeamEmployee } from '@/core/types/schemas';
import type { TTask } from '@/core/types/schemas/task/task.schema';
import { taskService } from './task.service';

/** The session itself was refused: writing the whole list would be refused the same way. */
const SESSION_REFUSED = 401;

/**
 * Adds one team member to a task's assignees. Through the platform's own call, two people adding the same task to
 * their plans at the same time both stay assigned. A platform without that call (404), or one that does not let
 * this person add that one through it, gets the whole member list written as before, which the right to edit a
 * task may still allow.
 */
export async function addTaskAssignee(taskId: string, member: TOrganizationTeamEmployee): Promise<void> {
	const employeeId = member.employeeId;
	if (!employeeId) {
		await addTaskAssigneeByMemberList(taskId, member);
		return;
	}
	try {
		await taskService.addTaskMember(taskId, employeeId);
		return;
	} catch (error) {
		if (errorStatusOf(error) === SESSION_REFUSED) {
			throw error;
		}
	}
	await addTaskAssigneeByMemberList(taskId, member);
}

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
