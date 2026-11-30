import { useMemo } from 'react';
import { useAtomValue } from 'jotai';
import { teamOfTask } from '@/core/lib/utils/task-team';
import { activeTeamState, organizationTeamsState } from '@/core/stores';
import type { TTask } from '@/core/types/schemas/task/task.schema';

export function useTaskTeam(task: Pick<TTask, 'teams'> | undefined) {
	const activeTeam = useAtomValue(activeTeamState);
	const teams = useAtomValue(organizationTeamsState);
	return useMemo(() => teamOfTask(task, activeTeam, teams), [task, activeTeam, teams]);
}
