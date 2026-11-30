/** @jest-environment jsdom */

/**
 * A report's Tasks filter lists each task its entries point to once, by title, and "No task" last when an entry has
 * none. A task whose title the report does not have shows by its id rather than disappearing.
 */
import { NO_TASK_VALUE } from '@/core/lib/utils/dashboards/timesheets';
import type { ITimeLog } from '@/core/types/interfaces/timer/time-log/time-log';
import { taskChoiceOfLog, taskFilterOptionsOf } from './task-filter-options';

function namesOf(options: ReturnType<typeof taskFilterOptionsOf>) {
	return options.map((option) => [option.value, option.name]);
}

describe('the Tasks filter options of a report', () => {
	it('lists each task once by title, then No task', () => {
		const options = taskFilterOptionsOf(
			[
				{ value: 'task-web', title: 'Website copy', issueType: 'Task' },
				{ value: NO_TASK_VALUE, title: null, issueType: null },
				{ value: 'task-api', title: 'API review', issueType: 'Bug' },
				{ value: 'task-web', title: 'Website copy', issueType: 'Task' }
			],
			'No task'
		);

		expect(namesOf(options)).toEqual([
			['task-api', 'API review'],
			['task-web', 'Website copy'],
			[NO_TASK_VALUE, 'No task']
		]);
	});

	it('names a task without a title by its id, and offers no No task when every entry has one', () => {
		const options = taskFilterOptionsOf(
			[{ value: 'task-gone', title: undefined, issueType: undefined }],
			'No task'
		);

		expect(namesOf(options)).toEqual([['task-gone', 'task-gone']]);
	});

	it("reads a time log's task, or No task when it has none", () => {
		const withTask = { id: 'log-1', taskId: 'task-web', task: { title: 'Website copy', issueType: 'Task' } };
		const withoutTask = { id: 'log-2' };

		expect(taskChoiceOfLog(withTask as unknown as ITimeLog)).toEqual({
			value: 'task-web',
			title: 'Website copy',
			issueType: 'Task'
		});
		expect(taskChoiceOfLog(withoutTask as unknown as ITimeLog).value).toBe(NO_TASK_VALUE);
	});
});
