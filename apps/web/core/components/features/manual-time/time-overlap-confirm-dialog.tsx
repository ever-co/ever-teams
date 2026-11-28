'use client';

import { useTranslations } from 'next-intl';
import { CircleAlert, Clock } from '@/core/components/icons';
import { ConfirmDestructiveDialog, type DangerConsequence } from '@/core/components/settings/kit/danger';
import type { TimeOverlapGuard } from '@/core/hooks/timesheet/use-time-overlap-guard';
import { formatOverlapDuration, isRemovedWhole, type OverlappedEntry } from '@/core/lib/utils/time-log-overlap';
import { useWorkspaceLocale } from '@/core/hooks/common/use-workspace-locale';
import { dateFormatOf } from '@/core/lib/utils/workspace-formats';

const LISTED_ENTRIES = 5;

function entryNameOf(entry: OverlappedEntry, fallback: string): string {
	return entry.taskTitle ?? entry.projectName ?? fallback;
}

/**
 * Asked before a manual time save that overlaps time already recorded: each entry with the time it shares with the
 * new one, "removed" when saving deletes the entry itself. Cancel returns to the manual time dialog with the form
 * values intact.
 */
export function TimeOverlapConfirmDialog({
	guard,
	confirmLabel
}: Readonly<{ guard: TimeOverlapGuard; confirmLabel: string }>) {
	const t = useTranslations();
	const locale = useWorkspaceLocale();
	const { summary } = guard;
	const startFormatter = dateFormatOf(locale, { dateStyle: 'medium', timeStyle: 'short' });
	const rangeFormatter = dateFormatOf(locale, {
		month: 'short',
		day: 'numeric',
		hour: 'numeric',
		minute: '2-digit'
	});

	const whenOf = (entry: OverlappedEntry) => {
		if (entry.isRunning) {
			return t('timeOverlap.RUNNING_SINCE', { start: startFormatter.format(entry.start) });
		}
		return rangeFormatter.formatRange(entry.start, entry.end);
	};

	const listedEntries = summary.entries.slice(0, LISTED_ENTRIES);
	const unlistedCount = summary.entries.length - listedEntries.length;
	const consequences: DangerConsequence[] = listedEntries.map((entry) => ({
		key: entry.id,
		icon: <Clock aria-hidden="true" />,
		text: (
			<span className="flex min-w-0 flex-col">
				<span className="truncate font-medium">{entryNameOf(entry, t('timeOverlap.NO_TASK'))}</span>
				<span className="text-xs tabular-nums text-muted-foreground">
					{t(isRemovedWhole(entry) ? 'timeOverlap.ENTRY_REMOVED' : 'timeOverlap.ENTRY_OVERLAPPING', {
						when: whenOf(entry),
						duration: formatOverlapDuration(entry.removedSeconds)
					})}
				</span>
			</span>
		)
	}));

	return (
		<ConfirmDestructiveDialog
			open={guard.isConfirmOpen}
			onClose={guard.cancel}
			title={t('timeOverlap.TITLE', { duration: formatOverlapDuration(summary.totalSeconds) })}
			description={t('timeOverlap.DESCRIPTION', { count: summary.entries.length })}
			consequences={consequences}
			confirmLabel={confirmLabel}
			isPending={false}
			onConfirm={guard.confirm}
		>
			{unlistedCount > 0 && (
				<p className="text-xs text-muted-foreground">
					{t('timeOverlap.MORE_ENTRIES', { count: unlistedCount })}
				</p>
			)}
		</ConfirmDestructiveDialog>
	);
}

/** Why the check saved nothing, in the words the dialog shows: a running timer in the way, or a lookup that failed. */
function checkRefusalKeyOf(guard: TimeOverlapGuard) {
	if (guard.isOverRunningTimer) {
		return 'manualTime.RUNNING_TIMER_OVERLAP' as const;
	}
	if (guard.hasCheckFailed) {
		return 'timeOverlap.CHECK_FAILED' as const;
	}
	return null;
}

/**
 * Shown in the dialog when the check saved nothing: the range covers a running timer, or the overlap lookup failed.
 * The member is told which.
 */
export function TimeOverlapCheckError({ guard }: Readonly<{ guard: TimeOverlapGuard }>) {
	const t = useTranslations();
	const refusalKey = checkRefusalKeyOf(guard);
	if (!refusalKey) {
		return null;
	}
	return (
		<p role="alert" className="flex items-start gap-1.5 text-[13px] text-destructive-ink">
			<CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
			{t(refusalKey)}
		</p>
	);
}
