'use client';

import { RefObject, useEffect, useState } from 'react';
import { ETaskStatusName } from '@/core/types/generics/enums/task';
import { TTaskStatus } from '@/core/types/schemas/task/task-status.schema';
import { useTaskStatusesQuery } from './use-task-statuses-query';

type TStatusNaming = Pick<TTaskStatus, 'name' | 'value'>;

/**
 * The status a new task starts in. A create form opened for one of the team's statuses (a Kanban column names it, by
 * name or by value) starts in that status; one opened for a standard status before the team's statuses are read
 * starts in it too; any other starts open.
 */
export function defaultNewTaskStatus(openedFor: string | undefined, statuses: readonly TStatusNaming[]): string {
	const teamStatus = openedFor
		? statuses.find((status) => status.name === openedFor || status.value === openedFor)
		: undefined;
	if (teamStatus) {
		return teamStatus.value || teamStatus.name || ETaskStatusName.OPEN;
	}
	const standardStatus = Object.values(ETaskStatusName).find((status) => status === openedFor);
	return standardStatus ?? ETaskStatusName.OPEN;
}

/**
 * The status the create form shows and the task is created in: the default one (see `defaultNewTaskStatus`) until the
 * user picks another. It is written into `taskStatusRef`, the ref the task input creates the task from.
 */
export function useNewTaskStatus(openedFor: string | undefined, taskStatusRef?: RefObject<string | null>) {
	const { taskStatuses } = useTaskStatusesQuery();
	const [picked, setPicked] = useState<string | null>(null);
	const status = picked ?? defaultNewTaskStatus(openedFor, taskStatuses);

	useEffect(() => {
		if (taskStatusRef) {
			taskStatusRef.current = status;
		}
	}, [taskStatusRef, status]);

	return { status, setStatus: setPicked };
}
