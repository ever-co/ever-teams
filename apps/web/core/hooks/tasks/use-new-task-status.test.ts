/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

const mockStatuses: { current: Array<{ id: string; name: string; value: string }> } = { current: [] };
jest.mock('./use-task-statuses-query', () => ({
	useTaskStatusesQuery: () => ({ taskStatuses: mockStatuses.current })
}));

import { defaultNewTaskStatus, useNewTaskStatus } from './use-new-task-status';

const OPEN = { id: 'status-open', name: 'open', value: 'open' };
const IN_PROGRESS = { id: 'status-progress', name: 'in-progress', value: 'in-progress' };
const QA = { id: 'status-qa', name: 'QA review', value: 'qa-review' };

describe('defaultNewTaskStatus', () => {
	it("starts in the team's status the form was opened for, by its name or its value", () => {
		expect(defaultNewTaskStatus('QA review', [OPEN, QA])).toBe('qa-review');
		expect(defaultNewTaskStatus('qa-review', [OPEN, QA])).toBe('qa-review');
		expect(defaultNewTaskStatus('in-progress', [OPEN, IN_PROGRESS])).toBe('in-progress');
	});

	it("starts in a standard status before the team's statuses are read", () => {
		expect(defaultNewTaskStatus('in-progress', [])).toBe('in-progress');
	});

	it('starts open when the form was opened for no status', () => {
		expect(defaultNewTaskStatus('Create Task', [OPEN, QA])).toBe('open');
		expect(defaultNewTaskStatus(undefined, [OPEN])).toBe('open');
		expect(defaultNewTaskStatus('', [])).toBe('open');
	});
});

describe('useNewTaskStatus', () => {
	beforeEach(() => {
		mockStatuses.current = [];
	});

	it("writes the status into the task input's ref, and follows the team's statuses once they are read", () => {
		const taskStatus = { current: null as string | null };
		const view = renderHook(() => useNewTaskStatus('QA review', taskStatus));

		expect(view.result.current.status).toBe('open');
		expect(taskStatus.current).toBe('open');

		mockStatuses.current = [OPEN, QA];
		view.rerender();

		expect(view.result.current.status).toBe('qa-review');
		expect(taskStatus.current).toBe('qa-review');
	});

	it('keeps the status the user picked', () => {
		mockStatuses.current = [OPEN, IN_PROGRESS, QA];
		const taskStatus = { current: null as string | null };
		const view = renderHook(() => useNewTaskStatus('in-progress', taskStatus));
		expect(taskStatus.current).toBe('in-progress');

		act(() => view.result.current.setStatus('qa-review'));

		expect(view.result.current.status).toBe('qa-review');
		expect(taskStatus.current).toBe('qa-review');
	});
});
