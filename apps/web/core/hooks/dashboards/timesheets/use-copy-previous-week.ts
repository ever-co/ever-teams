'use client';

import { useCallback, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { type DottedLanguageObjectStringPaths, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { differenceInCalendarDays, subWeeks } from 'date-fns';
import { formatDurationShort } from '@/core/lib/utils/dashboard-figures';
import type { Period } from '@/core/lib/utils/dashboard-period';
import {
	type CellLock,
	type CopyCellPlan,
	copyPlanOf,
	type PreviousWeekRow,
	sheetCellKeyOf,
	totalSecondsOfPlans
} from '@/core/lib/utils/dashboards/timesheet-sheet-edit';
import {
	memberIdOfLog,
	type SheetDay,
	type SheetRow,
	type SheetRowIdentity,
	weekSheetOf
} from '@/core/lib/utils/dashboards/timesheets';
import { errorReasonKeyOf } from '@/core/lib/utils/error-feedback';
import { useIsomorphicLayoutEffect } from '@/core/hooks/common/use-isomorphic-layout-effect';
import { type TimesheetPageLogsScope, timesheetPageLogsRequestOf } from './use-timesheet-page-logs';
import type { SheetCellWrites } from './use-sheet-cell-writes';

const DAYS_IN_A_WEEK = 7;

export interface PendingCopy {
	/** The member and week the copy was prepared for: it is never confirmed into another sheet. */
	sheetKey: string;
	/** The zone its days were counted in (#5725): a copy prepared under another zone would land on other days. */
	dayZone: string | null;
	plans: CopyCellPlan[];
	totalSeconds: number;
	/** Cells of last week that land on a closed day of this one (future, approved, running). */
	lockedCount: number;
	/** Open cells whose day has no free time left for last week's time. */
	withoutRoomCount: number;
}

export interface CopyPreviousWeekInput {
	/** The member and week shown; null while no member is. */
	sheetKey: string | null;
	period: Period;
	logsScope: Omit<TimesheetPageLogsScope, 'isEnabled' | 'employeeIds'>;
	/** Last week is read with each entry's own labels where the page reads them, so a copied row keeps them (#5368). */
	withEntryLabels?: boolean;
	/** The zone the sheet counts its days in (#5725): last week's cells are read by those days. */
	dayZone?: string | null;
	memberId: string | null;
	days: ReadonlyArray<SheetDay>;
	rows: ReadonlyArray<SheetRow>;
	/** The rows already added by hand to this sheet. */
	draftRows: ReadonlyArray<SheetRowIdentity>;
	dayLockOf: (day: SheetDay) => CellLock;
	addRows: (identities: ReadonlyArray<SheetRowIdentity>) => void;
	writes: SheetCellWrites;
}

function isOneWeek(period: Period) {
	const daysAfterFirst = differenceInCalendarDays(period.to, period.from);
	const length = daysAfterFirst + 1;
	return length === DAYS_IN_A_WEEK;
}

function previousWeekOf(period: Period): Period {
	const from = subWeeks(period.from, 1);
	const to = subWeeks(period.to, 1);
	return { from, to };
}

function previousRowOf(row: SheetRow): PreviousWeekRow {
	const secondsByDayKey = new Map<string, number>();
	for (const [dayKey, cell] of row.cells) {
		secondsByDayKey.set(dayKey, cell.seconds);
	}
	return { identity: row.identity, secondsByDayKey };
}

function filledCellKeysOf(rows: ReadonlyArray<SheetRow>) {
	const keys = new Set<string>();
	for (const row of rows) {
		for (const dayKey of row.cells.keys()) {
			const cellKey = sheetCellKeyOf(row.key, dayKey);
			keys.add(cellKey);
		}
	}
	return keys;
}

export function useCopyPreviousWeek(input: CopyPreviousWeekInput) {
	const t = useTranslations();
	const queryClient = useQueryClient();
	const [isReading, setIsReading] = useState(false);
	const [pendingCopy, setPendingCopy] = useState<PendingCopy | null>(null);
	const { sheetKey, period, logsScope, withEntryLabels = false, memberId, days, rows, draftRows } = input;
	const { dayZone = null } = input;
	const { dayLockOf, addRows, writes } = input;
	const hasMember = Boolean(memberId);
	const isAvailable = hasMember && isOneWeek(period);

	const isPendingForAnotherSheet = pendingCopy !== null && pendingCopy.sheetKey !== sheetKey;
	const isPendingForAnotherZone = pendingCopy !== null && pendingCopy.dayZone !== dayZone;
	if (isPendingForAnotherSheet || isPendingForAnotherZone) {
		setPendingCopy(null);
	}

	// Updated as the new sheet is committed, before any read can answer: a passive effect would leave a moment in
	// which a late read of the sheet just left still passes for the shown one
	const shownSheetKeyRef = useRef(sheetKey);
	useIsomorphicLayoutEffect(() => {
		shownSheetKeyRef.current = sheetKey;
	}, [sheetKey]);

	/** Null when the read failed, or when another member or week is shown by the time it answers. */
	const readPreviousRows = useCallback(async (): Promise<PreviousWeekRow[] | null> => {
		if (!memberId) {
			return null;
		}
		const previousWeek = previousWeekOf(period);
		const request = timesheetPageLogsRequestOf(
			previousWeek,
			{ ...logsScope, employeeIds: [memberId] },
			{ withEntryLabels }
		);
		setIsReading(true);
		try {
			const logs = await queryClient.fetchQuery({
				queryKey: request.queryKey,
				queryFn: request.queryFn,
				staleTime: request.staleTime
			});
			const hasLeftTheSheet = shownSheetKeyRef.current !== sheetKey;
			if (hasLeftTheSheet) {
				return null;
			}
			const memberLogs = logs.filter((log) => memberIdOfLog(log) === memberId);
			const previousSheet = weekSheetOf(memberLogs, dayZone);
			return previousSheet.rows.map(previousRowOf);
		} catch (error) {
			const reasonKey = errorReasonKeyOf(error) as DottedLanguageObjectStringPaths;
			toast.error(t('dashboard.timesheets.SHEET.COPY.READ_FAILED'), { description: t(reasonKey) });
			return null;
		} finally {
			setIsReading(false);
		}
	}, [dayZone, logsScope, memberId, period, queryClient, sheetKey, t, withEntryLabels]);

	const copyRows = useCallback(async () => {
		const previousRows = await readPreviousRows();
		if (!previousRows) {
			return;
		}
		if (previousRows.length === 0) {
			toast(t('dashboard.timesheets.SHEET.COPY.NOTHING'));
			return;
		}
		const knownKeys = new Set(rows.map((row) => row.key));
		for (const draftRow of draftRows) {
			knownKeys.add(draftRow.key);
		}
		const identities = previousRows.map((row) => row.identity);
		const newIdentities = identities.filter((identity) => !knownKeys.has(identity.key));
		addRows(newIdentities);
		toast.success(t('dashboard.timesheets.SHEET.COPY.ROWS_ADDED', { count: newIdentities.length }));
	}, [addRows, draftRows, readPreviousRows, rows, t]);

	const prepareRowsAndTime = useCallback(async () => {
		if (!sheetKey) {
			return;
		}
		const previousRows = await readPreviousRows();
		if (!previousRows) {
			return;
		}
		if (previousRows.length === 0) {
			toast(t('dashboard.timesheets.SHEET.COPY.NOTHING'));
			return;
		}
		const filled = filledCellKeysOf(rows);
		const candidates = copyPlanOf(previousRows, days, filled);
		const openPlans = candidates.filter((plan) => dayLockOf(plan.day) === 'none');
		const lockedCount = candidates.length - openPlans.length;
		const fit = writes.fitCopyPlans(openPlans);
		const plans = fit.fitting;
		const identities = previousRows.map((row) => row.identity);
		addRows(identities);
		if (plans.length === 0) {
			toast(t('dashboard.timesheets.SHEET.COPY.NO_OPEN_CELL'));
			return;
		}
		const totalSeconds = totalSecondsOfPlans(plans);
		setPendingCopy({ sheetKey, dayZone, plans, totalSeconds, lockedCount, withoutRoomCount: fit.withoutRoomCount });
	}, [addRows, dayZone, days, dayLockOf, readPreviousRows, rows, sheetKey, t, writes]);

	const cancelCopy = useCallback(() => {
		setPendingCopy(null);
	}, []);

	const confirmCopy = useCallback(async () => {
		if (!pendingCopy) {
			return;
		}
		const isForThisSheet = pendingCopy.sheetKey === sheetKey;
		const isForThisZone = pendingCopy.dayZone === dayZone;
		const isStillValid = isForThisSheet && isForThisZone;
		if (!isStillValid) {
			return;
		}
		const { plans, lockedCount, withoutRoomCount } = pendingCopy;
		setPendingCopy(null);
		const result = await writes.applyCopyPlan(plans);
		if (result.savedCount > 0) {
			const total = formatDurationShort(result.savedSeconds);
			toast.success(t('dashboard.timesheets.SHEET.COPY.DONE', { total, count: result.savedCount }));
		}
		const leftOut = result.skippedCount + lockedCount + withoutRoomCount;
		if (leftOut > 0) {
			toast(t('dashboard.timesheets.SHEET.COPY.LEFT_OUT', { count: leftOut }));
		}
		if (result.isPartlyCopied) {
			toast(t('dashboard.timesheets.SHEET.COPY.PARTLY_COPIED'));
		}
		if (result.notCopiedCount > 0) {
			toast(t('dashboard.timesheets.SHEET.COPY.NOT_COPIED', { count: result.notCopiedCount }));
		}
	}, [dayZone, pendingCopy, sheetKey, t, writes]);

	return {
		isAvailable,
		isReading,
		isRunning: writes.isCopying,
		pendingCopy,
		copyRows,
		prepareRowsAndTime,
		confirmCopy,
		cancelCopy
	};
}

export type CopyPreviousWeek = ReturnType<typeof useCopyPreviousWeek>;
