'use client';

import { Task } from '@/core/components/icons';
import type { PropertyFilterOption } from '@/core/components/tasks/property-filter-menu';
import { TaskPropertyIcon } from '@/core/components/tasks/task-property-icon';
import { NO_TASK_VALUE, taskValueOf } from '@/core/lib/utils/dashboards/timesheets';
import type { ITimeLog } from '@/core/types/interfaces/timer/time-log/time-log';

/** The task an entry of a report points to: its filter value (`NO_TASK_VALUE` without one), title and issue type. */
export interface ReportTaskChoice {
	value: string;
	title: string | null | undefined;
	issueType: string | null | undefined;
}

export function taskChoiceOfLog(log: ITimeLog): ReportTaskChoice {
	return { value: taskValueOf(log), title: log.task?.title, issueType: log.task?.issueType };
}

function byOptionName(first: PropertyFilterOption, second: PropertyFilterOption) {
	const firstName = first.name ?? '';
	const secondName = second.name ?? '';
	return firstName.localeCompare(secondName);
}

/** A report's Tasks filter: the tasks its entries point to, by title, then "No task" when an entry has none. */
export function taskFilterOptionsOf(
	choices: ReadonlyArray<ReportTaskChoice>,
	noTaskLabel: string
): PropertyFilterOption[] {
	const byTask = new Map<string, PropertyFilterOption>();
	let hasChoiceWithoutTask = false;
	for (const choice of choices) {
		if (choice.value === NO_TASK_VALUE) {
			hasChoiceWithoutTask = true;
			continue;
		}
		if (byTask.has(choice.value)) {
			continue;
		}
		const name = choice.title ?? choice.value;
		const icon = <TaskPropertyIcon kind="issueType" name={choice.issueType} />;
		byTask.set(choice.value, { value: choice.value, name, icon });
	}
	const options = [...byTask.values()];
	options.sort(byOptionName);
	if (hasChoiceWithoutTask) {
		options.push({ value: NO_TASK_VALUE, name: noTaskLabel, icon: <Task /> });
	}
	return options;
}
