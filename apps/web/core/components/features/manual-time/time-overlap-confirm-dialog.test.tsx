/** @jest-environment jsdom */

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import type { TimeOverlapGuard } from '@/core/hooks/timesheet/use-time-overlap-guard';
import { overlapSummaryOf, type OverlappedEntry } from '@/core/lib/utils/time-log-overlap';
import { TimeOverlapCheckError, TimeOverlapConfirmDialog } from './time-overlap-confirm-dialog';

type MockConsequence = { key: string; text: React.ReactNode };

type MockConfirmDialogProps = {
	open: boolean;
	title: string;
	description: string;
	consequences: MockConsequence[];
	confirmLabel: string;
	onConfirm: () => void;
	onClose: () => void;
	children?: React.ReactNode;
};

// The keys stand for the texts, followed by the values they are given
function translate(key: string, values?: Record<string, unknown>) {
	if (!values) {
		return key;
	}
	return `${key} ${JSON.stringify(values)}`;
}

jest.mock('next-intl', () => ({
	useTranslations: () => translate,
	useLocale: () => 'en'
}));
jest.mock('@/core/hooks/common/use-workspace-locale', () => ({ useWorkspaceLocale: () => 'en' }));
jest.mock('@/core/components/icons', () => ({ CircleAlert: () => null, Clock: () => null }));
jest.mock('@/core/components/settings/kit/danger', () => ({
	ConfirmDestructiveDialog: (props: MockConfirmDialogProps) => {
		if (!props.open) {
			return null;
		}
		return (
			<div role="dialog">
				<h2>{props.title}</h2>
				<p>{props.description}</p>
				<ul>
					{props.consequences.map((consequence) => (
						<li key={consequence.key}>{consequence.text}</li>
					))}
				</ul>
				{props.children}
				<button type="button" onClick={props.onClose}>
					cancel
				</button>
				<button type="button" onClick={props.onConfirm}>
					{props.confirmLabel}
				</button>
			</div>
		);
	}
}));

function entry(id: string, overrides: Partial<OverlappedEntry> = {}): OverlappedEntry {
	return {
		id,
		start: new Date(2026, 10, 10, 12, 53),
		end: new Date(2026, 10, 10, 14, 47),
		isRunning: false,
		removedSeconds: 114 * 60,
		taskTitle: `Task ${id}`,
		projectName: null,
		...overrides
	};
}

function guardWith(entries: OverlappedEntry[], overrides: Partial<TimeOverlapGuard> = {}): TimeOverlapGuard {
	let totalSeconds = 0;
	for (const item of entries) {
		totalSeconds += item.removedSeconds;
	}
	return {
		saveAfterCheck: jest.fn(),
		isChecking: false,
		hasCheckFailed: false,
		isOverRunningTimer: false,
		isConfirmOpen: true,
		summary: { totalSeconds, entries },
		confirm: jest.fn(),
		cancel: jest.fn(),
		...overrides
	};
}

describe('TimeOverlapConfirmDialog', () => {
	it('says a fully covered entry is removed, with its own range and whole duration', () => {
		render(<TimeOverlapConfirmDialog guard={guardWith([entry('a')])} confirmLabel="Add time anyway" />);

		expect(screen.getByText('timeOverlap.TITLE {"duration":"1h 54m"}')).toBeTruthy();
		expect(screen.getByText('timeOverlap.DESCRIPTION {"count":1}')).toBeTruthy();
		expect(screen.getByText('Task a')).toBeTruthy();
		expect(screen.queryByText(/timeOverlap\.ENTRY_OVERLAPPING/)).toBeNull();
		const entryLine = screen.getByText(/timeOverlap\.ENTRY_REMOVED/).textContent ?? '';
		expect(entryLine).toContain('"duration":"1h 54m"');
		expect(entryLine).toContain('12:53');
		expect(entryLine).toContain('2:47');
	});

	it('shows #5720 as one minute of overlap', () => {
		const summary = overlapSummaryOf({
			periods: [{ start: new Date('2026-11-22T08:01:00Z'), end: new Date('2026-11-22T08:03:00Z') }],
			logs: [
				{ id: 'first', startedAt: '2026-11-22T08:00:41Z', stoppedAt: '2026-11-22T08:01:41Z' },
				{ id: 'second', startedAt: '2026-11-22T08:02:41Z', stoppedAt: '2026-11-22T08:03:42Z' }
			],
			now: new Date('2026-11-22T10:00:00Z')
		});
		const guard = guardWith(summary.entries, { summary });
		render(<TimeOverlapConfirmDialog guard={guard} confirmLabel="Add time anyway" />);

		expect(screen.getByText('timeOverlap.TITLE {"duration":"1m"}')).toBeTruthy();
		expect(screen.getByText('timeOverlap.DESCRIPTION {"count":2}')).toBeTruthy();
		const rows = screen.getAllByRole('listitem');
		expect(rows).toHaveLength(2);
		expect(rows[0].textContent).toContain('timeOverlap.ENTRY_OVERLAPPING');
		expect(rows[0].textContent).toContain('"duration":"41s"');
		expect(rows[1].textContent).toContain('timeOverlap.ENTRY_OVERLAPPING');
		expect(rows[1].textContent).toContain('"duration":"19s"');
	});

	it('marks only the entry lying wholly inside the new time as removed', () => {
		const summary = overlapSummaryOf({
			periods: [{ start: new Date('2026-11-22T08:00:00Z'), end: new Date('2026-11-22T09:00:00Z') }],
			logs: [
				{ id: 'inside', startedAt: '2026-11-22T08:10:00Z', stoppedAt: '2026-11-22T08:20:00Z' },
				{ id: 'across', startedAt: '2026-11-22T08:50:00Z', stoppedAt: '2026-11-22T09:30:00Z' }
			],
			now: new Date('2026-11-22T10:00:00Z')
		});
		render(<TimeOverlapConfirmDialog guard={guardWith(summary.entries, { summary })} confirmLabel="Add time" />);

		expect(screen.getByText('timeOverlap.TITLE {"duration":"20m"}')).toBeTruthy();
		const rows = screen.getAllByRole('listitem');
		expect(rows).toHaveLength(2);
		expect(rows[0].textContent).toContain('timeOverlap.ENTRY_REMOVED');
		expect(rows[0].textContent).toContain('"duration":"10m"');
		expect(rows[1].textContent).toContain('timeOverlap.ENTRY_OVERLAPPING');
		expect(rows[1].textContent).toContain('"duration":"10m"');
	});

	it('names an entry by its project, or says it has no task', () => {
		const entries = [
			entry('a', { taskTitle: null, projectName: 'Website' }),
			entry('b', { taskTitle: null, projectName: null })
		];
		render(<TimeOverlapConfirmDialog guard={guardWith(entries)} confirmLabel="Save anyway" />);

		expect(screen.getByText('Website')).toBeTruthy();
		expect(screen.getByText('timeOverlap.NO_TASK')).toBeTruthy();
		expect(screen.getByText('timeOverlap.TITLE {"duration":"3h 48m"}')).toBeTruthy();
	});

	it('says a running entry is still running instead of giving it an end', () => {
		render(
			<TimeOverlapConfirmDialog guard={guardWith([entry('a', { isRunning: true })])} confirmLabel="Save anyway" />
		);

		const entryLine = screen.getByText(/timeOverlap\.ENTRY_OVERLAPPING/).textContent ?? '';
		expect(entryLine).toContain('timeOverlap.RUNNING_SINCE');
		expect(entryLine).not.toContain('2:47');
	});

	it('lists five entries and counts the rest', () => {
		const entries = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => entry(id));
		render(<TimeOverlapConfirmDialog guard={guardWith(entries)} confirmLabel="Save anyway" />);

		expect(screen.getAllByRole('listitem')).toHaveLength(5);
		expect(screen.getByText('timeOverlap.MORE_ENTRIES {"count":2}')).toBeTruthy();
		expect(screen.getByText('timeOverlap.DESCRIPTION {"count":7}')).toBeTruthy();
	});

	it('confirms and cancels through the guard', () => {
		const guard = guardWith([entry('a')]);
		render(<TimeOverlapConfirmDialog guard={guard} confirmLabel="Add time anyway" />);

		fireEvent.click(screen.getByRole('button', { name: 'Add time anyway' }));
		fireEvent.click(screen.getByRole('button', { name: 'cancel' }));

		expect(guard.confirm).toHaveBeenCalledTimes(1);
		expect(guard.cancel).toHaveBeenCalledTimes(1);
	});

	it('shows nothing while the guard holds no save', () => {
		render(<TimeOverlapConfirmDialog guard={guardWith([], { isConfirmOpen: false })} confirmLabel="Save anyway" />);

		expect(screen.queryByRole('dialog')).toBeNull();
	});
});

describe('TimeOverlapCheckError', () => {
	it('says the check failed and nothing was saved', () => {
		render(<TimeOverlapCheckError guard={guardWith([], { isConfirmOpen: false, hasCheckFailed: true })} />);

		expect(screen.getByRole('alert').textContent).toBe('timeOverlap.CHECK_FAILED');
	});

	it('says the timer is running over the time, and to stop it or pick another time (#5724)', () => {
		render(<TimeOverlapCheckError guard={guardWith([], { isConfirmOpen: false, isOverRunningTimer: true })} />);

		expect(screen.getByRole('alert').textContent).toBe('manualTime.RUNNING_TIMER_OVERLAP');
	});

	it('shows nothing when the check went through', () => {
		render(<TimeOverlapCheckError guard={guardWith([], { isConfirmOpen: false })} />);

		expect(screen.queryByRole('alert')).toBeNull();
	});
});
