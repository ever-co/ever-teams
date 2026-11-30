import type { TTask } from '@/core/types/schemas/task/task.schema';
import type { TOrganizationTeam } from '@/core/types/schemas/team/organization-team.schema';

/** The team whose people and projects a task page offers: the active team when the task belongs to it, else the task's own. */
export function teamOfTask(
	task: Pick<TTask, 'teams'> | undefined,
	activeTeam: TOrganizationTeam | null,
	teams: readonly TOrganizationTeam[]
): TOrganizationTeam | null {
	const taskTeamIds = (task?.teams ?? []).map((team) => team.id);
	const hasNoTeam = taskTeamIds.length === 0;
	if (hasNoTeam) {
		return activeTeam;
	}
	const isInActiveTeam = activeTeam !== null && taskTeamIds.includes(activeTeam.id);
	if (isInActiveTeam) {
		return activeTeam;
	}
	const ownTeam = teams.find((team) => taskTeamIds.includes(team.id));
	return ownTeam ?? activeTeam;
}
