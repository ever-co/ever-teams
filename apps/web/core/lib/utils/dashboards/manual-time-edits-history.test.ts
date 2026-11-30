import {
	changesByEntryOf,
	type DeletedEntry,
	historyChangesOf,
	type TimeLogHistoryChange
} from '@/core/lib/utils/time-log-history';
import type { ITimeLogHistoryRow } from '@/core/types/interfaces/timer/time-log/time-log-history';
import type { ITimeLog } from '@/core/types/interfaces/timer/time-log/time-log';
import { NO_TASK_VALUE } from '@/core/lib/utils/dashboards/timesheets';
import { localDayKeyOf } from '@/core/lib/utils/dashboard-export';
import {
	changedEntriesOf,
	editedDayChoicesOf,
	editsFiguresOf,
	EMPTY_EDITS_FILTERS,
	entryMatchesFilters,
	totalSecondsOfEntries
} from './manual-time-edits';
import { deletedEntriesOf, withHistoryOf } from './manual-time-edits-history';

const PAUL = 'paul';

/** Built from local date parts, so the entry's day is November 11 in every time zone. */
const DELETED_START = new Date(2026, 10, 11, 9, 0);

const DELETED_END = new Date(2026, 10, 11, 10, 30);

const MEMBERS = new Map([[PAUL, { employeeId: PAUL, name: 'Paul', imageUrl: null }]]);

function row(overrides: Partial<ITimeLogHistoryRow>): ITimeLogHistoryRow {
	return {
		id: 'row',
		entityId: 'entry-1',
		action: 'Updated',
		createdAt: '2026-11-10T15:00:00.000Z',
		updatedFields: ['stoppedAt', 'duration'],
		previousValues: [{ stoppedAt: '2026-11-10T11:00:00.000Z' }, { duration: 7200 }],
		updatedValues: [{ stoppedAt: '2026-11-10T14:00:00.000Z' }, { duration: 18000 }],
		previousEntities: [],
		updatedEntities: [],
		data: { employeeId: PAUL, reason: 'Forgot to stop' },
		employeeId: 'manager',
		createdByUserId: 'manager-user',
		...overrides
	};
}

function log(id: string, overrides: Partial<ITimeLog> = {}): ITimeLog {
	return {
		id,
		employeeId: PAUL,
		startedAt: new Date('2026-11-10T09:00:00.000Z'),
		stoppedAt: new Date('2026-11-10T14:00:00.000Z'),
		editedAt: new Date('2026-11-10T15:00:00.000Z'),
		duration: 18000,
		version: '1',
		...overrides
	};
}

function entriesOf(logs: ITimeLog[]) {
	return changedEntriesOf({ addedLogs: [], editedLogs: logs, members: MEMBERS, unnamedLabel: 'Unnamed' });
}

function byEntryOf(rows: ITimeLogHistoryRow[]) {
	return changesByEntryOf(historyChangesOf(rows));
}

const DELETION = row({
	id: 'gone',
	entityId: 'entry-gone',
	action: 'Deleted',
	updatedFields: ['startedAt', 'stoppedAt', 'employeeId', 'projectId', 'taskId', 'isBillable'],
	previousValues: [
		{ startedAt: DELETED_START.toISOString() },
		{ stoppedAt: DELETED_END.toISOString() },
		{ employeeId: PAUL },
		{ projectId: 'p1' },
		{ taskId: 't1' },
		{ isBillable: true }
	],
	updatedValues: [],
	previousEntities: [{ projectId: { id: 'p1', name: 'Website' } }, { taskId: { id: 't1', name: 'Fix login' } }],
	data: { employeeId: PAUL, reason: 'Logged twice' },
	createdAt: '2026-11-12T08:00:00.000Z'
});

function deletedOf(change: TimeLogHistoryChange): DeletedEntry {
	return {
		entryId: change.entryId,
		deletedAt: change.at,
		startedAt: DELETED_START,
		stoppedAt: DELETED_END,
		employeeId: PAUL,
		projectId: 'p1',
		projectName: 'Website',
		taskId: 't1',
		taskTitle: 'Fix login',
		isBillable: true,
		description: null,
		reason: 'Logged twice'
	};
}

describe('withHistoryOf', () => {
	it('gives an edited entry its last change and the kinds of its changes', () => {
		const added = row({
			id: 'added',
			action: 'Created',
			createdAt: '2026-11-10T08:00:00.000Z',
			previousValues: []
		});
		const edit = row({ id: 'edit' });
		const [entry] = withHistoryOf(entriesOf([log('entry-1')]), byEntryOf([added, edit]));
		expect(entry.lastChange?.id).toBe('edit');
		expect(entry.changeKinds).toEqual(['time']);
	});

	it('leaves an entry edited before the history was kept without a last change', () => {
		const [entry] = withHistoryOf(entriesOf([log('entry-old')]), byEntryOf([row({})]));
		expect(entry.lastChange).toBeNull();
		expect(entry.changeKinds).toEqual([]);
	});
});

describe('deletedEntriesOf', () => {
	it('lists a deleted entry with what it was, marked deleted', () => {
		const byEntry = byEntryOf([DELETION]);
		const [deletion] = byEntry.get('entry-gone') ?? [];
		const [entry] = deletedEntriesOf({
			deleted: [deletedOf(deletion)],
			byEntry,
			members: MEMBERS,
			unnamedLabel: 'Unnamed'
		});
		expect(entry).toMatchObject({
			key: 'entry-gone',
			isDeleted: true,
			isAdded: false,
			isEdited: false,
			memberName: 'Paul',
			projectName: 'Website',
			taskTitle: 'Fix login',
			seconds: 5400,
			isBillable: true,
			reason: 'Logged twice',
			changeKinds: ['deleted'],
			editedAt: new Date('2026-11-12T08:00:00.000Z')
		});
		expect(entry.lastChange?.id).toBe('gone');
		expect(entry.dayKey).toBe('2026-11-11');
	});
});

describe('the kinds of change filter', () => {
	it('keeps the entries with a change of a picked kind, and every entry when none is picked', () => {
		const byEntry = byEntryOf([row({}), DELETION]);
		const [edited] = withHistoryOf(entriesOf([log('entry-1')]), byEntry);
		const [deletion] = byEntry.get('entry-gone') ?? [];
		const [deleted] = deletedEntriesOf({
			deleted: [deletedOf(deletion)],
			byEntry,
			members: MEMBERS,
			unnamedLabel: ''
		});
		const onlyDeleted = { ...EMPTY_EDITS_FILTERS, kinds: ['deleted'] };
		expect(entryMatchesFilters(edited, EMPTY_EDITS_FILTERS)).toBe(true);
		expect(entryMatchesFilters(edited, onlyDeleted)).toBe(false);
		expect(entryMatchesFilters(deleted, onlyDeleted)).toBe(true);
	});
});

describe('the tasks filter (#3157)', () => {
	it('keeps an entry by its task, a deleted one by the task its deletion recorded, and No task for the rest', () => {
		const byEntry = byEntryOf([DELETION]);
		const [onTask, withoutTask] = entriesOf([log('entry-1', { taskId: 't2' }), log('entry-2')]);
		const [deletion] = byEntry.get('entry-gone') ?? [];
		const [deleted] = deletedEntriesOf({
			deleted: [deletedOf(deletion)],
			byEntry,
			members: MEMBERS,
			unnamedLabel: ''
		});
		const onT1 = { ...EMPTY_EDITS_FILTERS, tasks: ['t1'] };
		const onT2OrNoTask = { ...EMPTY_EDITS_FILTERS, tasks: ['t2', NO_TASK_VALUE] };

		expect(entryMatchesFilters(deleted, onT1)).toBe(true);
		expect(entryMatchesFilters(onTask, onT1)).toBe(false);
		expect(entryMatchesFilters(onTask, onT2OrNoTask)).toBe(true);
		expect(entryMatchesFilters(withoutTask, onT2OrNoTask)).toBe(true);
		expect(entryMatchesFilters(deleted, onT2OrNoTask)).toBe(false);
	});
});

describe('deleted entries in the figures', () => {
	it('are counted apart and add no time', () => {
		const byEntry = byEntryOf([row({}), DELETION]);
		const edited = withHistoryOf(entriesOf([log('entry-1')]), byEntry);
		const [deletion] = byEntry.get('entry-gone') ?? [];
		const deleted = deletedEntriesOf({
			deleted: [deletedOf(deletion)],
			byEntry,
			members: MEMBERS,
			unnamedLabel: ''
		});
		const entries = [...edited, ...deleted];
		const figures = editsFiguresOf(entries);
		expect(figures.entryCount).toBe(1);
		expect(figures.deletedCount).toBe(1);
		expect(figures.manualSeconds).toBe(18000);
		expect(totalSecondsOfEntries(entries)).toBe(18000);
	});
});

describe('the Edited at filter (#3157)', () => {
	function entriesOfEveryKind() {
		const byEntry = byEntryOf([DELETION]);
		const [edited] = entriesOf([log('entry-1')]);
		const [addedOnly] = changedEntriesOf({
			addedLogs: [log('entry-2', { editedAt: undefined })],
			editedLogs: [],
			members: MEMBERS,
			unnamedLabel: ''
		});
		const [deletion] = byEntry.get('entry-gone') ?? [];
		const [deleted] = deletedEntriesOf({
			deleted: [deletedOf(deletion)],
			byEntry,
			members: MEMBERS,
			unnamedLabel: ''
		});
		return { edited, addedOnly, deleted };
	}

	it('offers the days entries were edited or deleted on, newest first, and none for time only added', () => {
		const { edited, addedOnly, deleted } = entriesOfEveryKind();

		const keys = editedDayChoicesOf([edited, addedOnly, deleted, edited]).map((choice) => choice.key);

		expect(keys).toEqual([localDayKeyOf(deleted.editedAt as Date), localDayKeyOf(edited.editedAt as Date)]);
	});

	it('keeps the entries edited or deleted on a picked day, and no entry that was never changed', () => {
		const { edited, addedOnly, deleted } = entriesOfEveryKind();
		const onEditDay = { ...EMPTY_EDITS_FILTERS, editedDays: [localDayKeyOf(edited.editedAt as Date)] };

		expect(entryMatchesFilters(edited, onEditDay)).toBe(true);
		expect(entryMatchesFilters(deleted, onEditDay)).toBe(false);
		expect(entryMatchesFilters(addedOnly, onEditDay)).toBe(false);
		expect(entryMatchesFilters(addedOnly, EMPTY_EDITS_FILTERS)).toBe(true);
	});
});
