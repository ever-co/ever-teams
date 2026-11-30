/** @jest-environment jsdom */

/**
 * #3157, Reports > Manual time edits filtered by task: the share of tracked time is read for the picked tasks, asked
 * of Gauzy by id. Time without a task cannot be asked for on its own, so picking No task says so instead of a share.
 */
import type { DailyReportRow } from '@/core/lib/utils/daily-report-figures';
import { EMPTY_EDITS_FILTERS } from '@/core/lib/utils/dashboards/manual-time-edits';
import { NO_TASK_VALUE } from '@/core/lib/utils/dashboards/timesheets';
import { trackedShareOf, trackedTaskIdsOf } from './use-manual-time-edits-report';

const TRACKED_ROWS = [{ projectId: 'project-web', seconds: 7200 } as DailyReportRow];

function shareOf(tasks: string[]) {
	return trackedShareOf({
		manualSeconds: 1800,
		dailyRows: TRACKED_ROWS,
		filters: { ...EMPTY_EDITS_FILTERS, tasks },
		isDailyReady: true,
		isDailyError: false
	});
}

describe('the share of tracked time filtered by task', () => {
	it('asks Gauzy for the picked tasks by id, in a stable order, leaving No task out', () => {
		expect(trackedTaskIdsOf(['task-web', NO_TASK_VALUE, 'task-api'])).toEqual(['task-api', 'task-web']);
		expect(trackedTaskIdsOf([])).toEqual([]);
	});

	it('gives the share of the tracked time read for the picked tasks', () => {
		expect(shareOf(['task-web'])).toEqual({ status: 'ready', percent: 25, trackedSeconds: 7200 });
	});

	it('says time without a task is not counted apart once No task is picked', () => {
		expect(shareOf([NO_TASK_VALUE])).toEqual({ status: 'no-task-filter' });
		expect(shareOf(['task-web', NO_TASK_VALUE])).toEqual({ status: 'no-task-filter' });
	});
});
