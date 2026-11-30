'use client';

import { useAtomValue } from 'jotai';
import { selectAtom } from 'jotai/utils';
import { activeTeamState } from '@/core/stores';
import type { TOrganizationTeamEmployee } from '@/core/types/schemas';
import type { TTask } from '@/core/types/schemas/task/task.schema';
import { type I_TeamMemberMutationsHook, useTeamMemberMutations } from './use-team-member-mutations';

const NO_TASKS: TTask[] = [];

// The active team's id alone: a refresh of its members or tasks does not re-render every row
const activeTeamIdAtom = selectAtom(activeTeamState, (team) => team?.id ?? null);

/**
 * The task mutations of a row that may belong to a team other than the active one (All teams). The assign list is the
 * active team's tasks (`tasksByTeamState`): on another team's row it would put that team's member on a task of the
 * active team, so such a row has nothing to assign. Unassigning stays: it acts on the member's own active task.
 */
export function useRowTeamMemberMutations(member: TOrganizationTeamEmployee | undefined): I_TeamMemberMutationsHook {
	const mutations = useTeamMemberMutations(member);
	const activeTeamId = useAtomValue(activeTeamIdAtom);
	const teamId = member?.organizationTeamId;
	const isOtherTeamRow = Boolean(teamId) && teamId !== activeTeamId;
	if (!isOtherTeamRow) {
		return mutations;
	}
	return { ...mutations, memberUnassignTasks: NO_TASKS };
}
