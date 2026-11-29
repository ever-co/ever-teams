'use client';

import { type ReactNode, use, useCallback, useMemo } from 'react';
import { useStore } from 'jotai';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { PageLayout } from '@/core/components/layouts/default-layout/page-layout';
import { Button } from '@/core/components/duplicated-components/_button';
import { DashboardBreadcrumb } from '@/core/components/dashboards/kit/dashboard-breadcrumb';
import { BlockEmptyMessage, DashboardErrorNotice } from '@/core/components/dashboards/kit/dashboard-states';
import { ExportMenu } from '@/core/components/dashboards/kit/export-menu';
import { DASHBOARD_STACK, DASHBOARD_SURFACE } from '@/core/components/dashboards/kit/recipes';
import { Clock, Plus } from '@/core/components/icons';
import { TimerTaskStartLayer } from '@/core/components/timer/timer-task-start';
import { useAddTimeAccess } from '@/core/hooks/dashboards/timesheets/use-add-time-access';
import { useBulkEditDialog } from '@/core/hooks/dashboards/timesheets/use-bulk-edit-dialog';
import { useSimilarEntryGrouping } from '@/core/hooks/dashboards/timesheets/use-similar-entry-grouping';
import { useTimesheetDialogs } from '@/core/hooks/dashboards/timesheets/use-timesheet-dialogs';
import { useTimesheetGroupChange } from '@/core/hooks/dashboards/timesheets/use-timesheet-group-change';
import { useTimesheetLogActions } from '@/core/hooks/dashboards/timesheets/use-timesheet-log-actions';
import { useSheetEditing } from '@/core/hooks/dashboards/timesheets/use-sheet-editing';
import { useSheetEmptyMembers } from '@/core/hooks/dashboards/timesheets/use-sheet-empty-members';
import { useTimesheetSheet } from '@/core/hooks/dashboards/timesheets/use-timesheet-sheet';
import {
	canEditLog,
	sheetEditingSourceOf,
	useTimesheetsPage
} from '@/core/hooks/dashboards/timesheets/use-timesheets-page';
import { useTimeEntryContinue } from '@/core/hooks/timer/use-time-entry-continue';
import { useTimerTaskStart } from '@/core/hooks/timer/use-timer-task-start';
import { useTimeEntryDuplicate } from '@/core/hooks/timesheet/use-time-entry-duplicate';
import { canMemberTrackTime } from '@/core/lib/helpers/team-member-tracking';
import { isBreakLog } from '@/core/lib/utils/timer/timer-break';
import { offersApproveAndReject } from '@/core/lib/helpers/timesheet-review';
import { formatDurationShort } from '@/core/lib/utils/dashboard-figures';
import type { BulkEditResult } from '@/core/lib/utils/dashboards/timesheet-bulk-edit';
import { ADD_TIME_ENTRY_STEP_MINUTES, canDuplicateLog } from '@/core/lib/utils/time-entry-reuse';
import { activeTeamState, tasksByTeamState } from '@/core/stores';
import {
	sheetMembersOf,
	type TimesheetDay,
	type TimesheetView,
	totalDurationOf
} from '@/core/lib/utils/dashboards/timesheets';
import { ETimesheetStatus } from '@/core/types/generics/enums/timesheet';
import type { ITimeLog } from '@/core/types/interfaces/timer/time-log/time-log';
import type { TOrganizationTeam, TOrganizationTeamEmployee } from '@/core/types/schemas';
import type { TimeEntryReuseHandlers } from './time-entry-reuse';
import type { TimesheetRowHandlers } from './timesheet-log-row';
import { TimesheetsBulkEdit } from './timesheets-bulk-edit';
import { TimesheetsMonthView, TimesheetsWeekView } from './timesheets-calendar';
import { TimesheetsDialogs } from './timesheets-dialogs';
import { TimesheetsGroupChangeDialog } from './timesheets-group-change-dialog';
import { useTimesheetExportOptions } from './timesheets-export';
import { useTimesheetFilterCategories, useTimesheetFilterControls } from './timesheets-filters';
import { TimesheetsList } from './timesheets-list';
import { TimesheetsReportSkeleton } from './timesheets-page-skeleton';
import { TimesheetsScreenshotsView } from './timesheets-screenshots-view';
import { TimesheetsSheetView } from './timesheets-sheet-view';
import { TimesheetsSelectionBar } from './timesheets-states';
import { TimesheetsStatusCards } from './timesheets-status-cards';
import { TimesheetsToolbar } from './timesheets-toolbar';
import { TimesheetsViewMenu } from './timesheets-view-menu';
import { useEntryLabelsSupport } from '@/core/hooks/timer/use-entry-labels-support';

const NO_MEMBERS: TOrganizationTeamEmployee[] = [];

const NO_LOGS: ITimeLog[] = [];

const META_SEPARATOR = ' · ';

function isTrackingEnabledFor(team: TOrganizationTeam | null | undefined, userId: string | null) {
	if (!userId) {
		return false;
	}
	const members = team?.members ?? NO_MEMBERS;
	return members.some((member) => {
		const isCurrentUser = member.employee?.userId === userId;
		return isCurrentUser && canMemberTrackTime(member);
	});
}

/** The sheet groups the logs by member and task only while it is the view on screen. */
/** The sheet adds up work per task and day: a break is no work, so it never reaches a cell (#5216). */
function sheetLogsOf(view: TimesheetView, logs: ITimeLog[]) {
	if (view === 'sheet') {
		return workLogsOf(logs);
	}
	return NO_LOGS;
}

function workLogsOf(logs: ITimeLog[]) {
	const hasBreak = logs.some((log) => isBreakLog(log));
	if (!hasBreak) {
		return logs;
	}
	return logs.filter((log) => !isBreakLog(log));
}

/** The screenshots open on the one member the filter holds, when it holds one. */
function filteredMemberIdOf(filteredMembers: ReadonlyArray<string>) {
	const hasOneMember = filteredMembers.length === 1;
	if (hasOneMember) {
		return filteredMembers[0];
	}
	return null;
}

/** The screenshots list the members with time in the period only while they are the view on screen. */
function diaryLogsOf(view: TimesheetView, logs: ITimeLog[]) {
	if (view === 'screenshots') {
		return workLogsOf(logs);
	}
	return NO_LOGS;
}

function dayLookupOf(days: ReadonlyArray<TimesheetDay>) {
	const lookup = new Map<string, TimesheetDay>();
	for (const day of days) {
		lookup.set(day.key, day);
	}
	return lookup;
}

interface PageMetaFacts {
	periodText: string;
	showsError: boolean;
	showsMember: boolean;
	totalSeconds: number;
	/** The time on breaks, never in the total (#5216). */
	breakSeconds: number;
	memberCount: number;
}

function pageMetaOf(facts: PageMetaFacts, t: ReturnType<typeof useTranslations>) {
	const metaParts = [facts.periodText];
	if (!facts.showsError) {
		const totalText = formatDurationShort(facts.totalSeconds);
		metaParts.push(totalText);
	}
	// The breaks of the period beside the worked time, once there are some (#5216)
	const showsBreaks = facts.breakSeconds > 0 && !facts.showsError;
	if (showsBreaks) {
		const breaksText = t('breaks.FIGURE', { duration: formatDurationShort(facts.breakSeconds) });
		metaParts.push(breaksText);
	}
	const showsMemberCount = facts.showsMember && !facts.showsError;
	if (showsMemberCount) {
		const memberCountText = t('dashboard.timesheets.MEMBER_COUNT', { count: facts.memberCount });
		metaParts.push(memberCountText);
	}
	return metaParts.join(META_SEPARATOR);
}

/**
 * Timesheets and work diary: the time logs of a period for a manager to review (or for a member, their own diary).
 * The status cards filter every view; the default view is the week sheet of one member at a time, with the member
 * rail and the approval strip; the logs can also be listed by the day the time was worked or laid out as weeks or
 * months. Approval and rejection one by one or in bulk, editing, deleting and adding time go through the existing
 * dialogs.
 */
export function TimesheetsPage({ params }: Readonly<{ params: Promise<{ memberId: string }> }>) {
	const { memberId } = use(params);
	const t = useTranslations();
	const page = useTimesheetsPage();
	const dialogs = useTimesheetDialogs();
	const bulkEdit = useBulkEditDialog();
	const actions = useTimesheetLogActions();
	const { permissions, formatters, clearSelection, setLogsSelected } = page;

	const members = page.activeTeam?.members ?? NO_MEMBERS;
	const supportsEntryLabels = useEntryLabelsSupport();
	const categories = useTimesheetFilterCategories({
		isManage: permissions.isManage,
		members,
		logs: page.allLogs,
		clients: page.clientChoices,
		canFilterByClient: page.canFilterByClient,
		hasPickedClient: page.filters.clients.length > 0,
		supportsEntryLabels
	});
	const filterControls = useTimesheetFilterControls({
		filters: page.filters,
		categories,
		onChange: page.setFilter,
		onRemove: page.removeFilterValue,
		onClear: page.clearFilters
	});

	// Always Timesheets, whoever the filter keeps: one's own day has its page, My work › Work diary
	const title = t('dashboard.timesheets.TITLE');
	const showsMember = permissions.isManage && !page.showsOwnDiaryOnly;
	const isTrackingEnabled = isTrackingEnabledFor(page.activeTeam, permissions.userId);
	const { canAddTime, fixedMember: addTimeMember } = useAddTimeAccess(permissions, page.user);
	const dayByKey = useMemo(() => dayLookupOf(page.days), [page.days]);
	const diaryLogs = diaryLogsOf(page.view, page.allLogs);
	const diaryMembers = useMemo(() => sheetMembersOf(diaryLogs), [diaryLogs]);
	const filteredMemberId = filteredMemberIdOf(page.filters.members);

	const meta = pageMetaOf(
		{
			periodText: page.periodText,
			showsError: page.showsError,
			showsMember,
			totalSeconds: page.periodFigures.totalSeconds,
			breakSeconds: page.periodFigures.breakSeconds,
			memberCount: page.periodFigures.memberCount
		},
		t
	);

	const { changeStatus, setBillable, deleteLogs, isChangingStatus, isDeleting } = actions;
	const { openReject, openEdit, openDelete } = dialogs;
	const grouping = useSimilarEntryGrouping();
	const groupChange = useTimesheetGroupChange({ permissions, changeStatus, openReject, openDelete });

	const timerStart = useTimerTaskStart();
	const { canContinue, continueLog } = useTimeEntryContinue(timerStart.startOn);
	const duplicate = useTimeEntryDuplicate({ stepMinutes: ADD_TIME_ENTRY_STEP_MINUTES });
	const openDuplicate = duplicate.open;
	const store = useStore();
	// Duplicate opens the page's Add time entry dialog, so it is offered to whoever the page offers Add time, on an
	// entry whose task and member that dialog offers (the active team's), read when a menu opens
	const reuse = useMemo<TimeEntryReuseHandlers>(
		() => ({
			canContinue,
			continueLog,
			canDuplicate: (log) => {
				const members = store.get(activeTeamState)?.members ?? [];
				const targets = { tasks: store.get(tasksByTeamState), members };
				return canDuplicateLog(log, canAddTime, addTimeMember?.employeeId ?? null, targets);
			},
			duplicate: (log) => {
				void openDuplicate({ log });
			}
		}),
		[addTimeMember, canAddTime, canContinue, continueLog, openDuplicate, store]
	);

	const handlers = useMemo<TimesheetRowHandlers>(
		() => ({
			toggleLog: page.toggleLog,
			approve: (log) => {
				void changeStatus([log], ETimesheetStatus.APPROVED, true);
			},
			reject: (log) => openReject([log], 'row'),
			changeStatus: (log, status) => {
				const needsReason = status === ETimesheetStatus.DENIED;
				if (needsReason) {
					openReject([log], 'row');
					return;
				}
				void changeStatus([log], status, true);
			},
			setBillable: (log, isBillable) => {
				void setBillable(log, isBillable);
			},
			edit: openEdit,
			remove: (log) => openDelete([log], 'row'),
			reuse
		}),
		[changeStatus, openDelete, openEdit, openReject, page.toggleLog, reuse, setBillable]
	);

	const selectedLogs = page.selectedLogs;
	const hasSelection = selectedLogs.length > 0;
	const canDeleteSelection = selectedLogs.every((log) => canEditLog(log, permissions));
	const canEditSelection = selectedLogs.some((log) => canEditLog(log, permissions));
	const canApproveSelection = offersApproveAndReject(permissions, selectedLogs);
	const selectedSeconds = useMemo(() => totalDurationOf(selectedLogs), [selectedLogs]);
	const isSheetView = page.view === 'sheet';
	const isListView = page.view === 'list';
	let listViewMenu: ReactNode = null;
	if (isListView) {
		listViewMenu = (
			<TimesheetsViewMenu isGrouping={grouping.isGrouping} onGroupingChange={grouping.setIsGrouping} />
		);
	}
	const isScreenshotsView = page.view === 'screenshots';
	const isSelectableView = !isSheetView && !isScreenshotsView;
	const showsSelectionBar = hasSelection && isSelectableView;
	const sheetLogs = sheetLogsOf(page.view, page.shownLogs);
	const emptySheetMembers = useSheetEmptyMembers({
		user: page.user,
		activeTeam: page.activeTeam,
		pickedMemberIds: page.filters.members,
		isManage: permissions.isManage
	});
	const sheet = useTimesheetSheet(sheetLogs, page.period, emptySheetMembers, page.dayZone);
	const sheetEditingSource = sheetEditingSourceOf(page);
	const sheetEditing = useSheetEditing(sheetEditingSource, sheet);
	const { pendingLogs } = sheet;
	const canApprovePending = offersApproveAndReject(permissions, pendingLogs);

	const approveSelection = async () => {
		const isDone = await changeStatus(selectedLogs, ETimesheetStatus.APPROVED, false);
		if (isDone) {
			clearSelection();
		}
	};

	const approvePending = () => {
		void changeStatus(pendingLogs, ETimesheetStatus.APPROVED, true);
	};

	const rejectPending = () => {
		openReject(pendingLogs, 'row');
	};

	const handleRejected = useCallback(() => {
		const isBulk = dialogs.rejectTarget.source === 'bulk';
		if (isBulk) {
			clearSelection();
			return;
		}
		toast.success(t('toasts.time.LOG_REJECTED'));
	}, [clearSelection, dialogs.rejectTarget.source, t]);

	const handleDeleteConfirmed = useCallback(async () => {
		const { logIds, source } = dialogs.deleteTarget;
		const isBulk = source === 'bulk';
		const announces = !isBulk;
		const isDone = await deleteLogs(logIds, announces);
		if (isDone && isBulk) {
			clearSelection();
		}
	}, [clearSelection, deleteLogs, dialogs.deleteTarget]);

	const handleBulkEdited = useCallback(
		(result: BulkEditResult) => {
			setLogsSelected(result.releasedLogIds, false);
		},
		[setLogsSelected]
	);

	const { shownLogs } = page;
	const exportOptions = useTimesheetExportOptions({
		logs: shownLogs,
		period: page.period,
		appliedFilters: filterControls.applied,
		statusFilter: page.statusFilter,
		search: page.search,
		withEntryLabels: supportsEntryLabels,
		dayZone: page.dayZone
	});
	const hasShownLogs = shownLogs.length > 0;

	const actionsNode = (
		<>
			<ExportMenu options={exportOptions} isDisabled={!hasShownLogs} />
			{canAddTime && (
				<Button type="button" variant="default" size="default" onClick={dialogs.openAddTime}>
					<Plus />
					<span>{t('dashboard.timesheets.ADD_TIME')}</span>
				</Button>
			)}
		</>
	);

	let emptyMessage: ReactNode = null;
	if (page.isPeriodEmpty) {
		emptyMessage = (
			<BlockEmptyMessage
				title={t('dashboard.timesheets.EMPTY_TITLE', { period: page.periodText })}
				message={t('dashboard.timesheets.EMPTY_MESSAGE')}
				action={
					canAddTime && (
						<Button type="button" variant="outline" size="default" onClick={dialogs.openAddTime}>
							<Plus />
							<span>{t('dashboard.timesheets.ADD_TIME')}</span>
						</Button>
					)
				}
			/>
		);
	}
	const isNarrowedToNothing = !page.isPeriodEmpty && !hasShownLogs;
	if (isNarrowedToNothing) {
		emptyMessage = (
			<BlockEmptyMessage
				title={t('dashboard.timesheets.NO_MATCH_TITLE')}
				message={t('dashboard.timesheets.NO_MATCH_MESSAGE', { period: page.periodText })}
				action={
					<Button type="button" variant="outline" size="default" onClick={page.clearNarrowing}>
						{t('common.CLEAR_FILTERS')}
					</Button>
				}
			/>
		);
	}

	let body: ReactNode = null;
	if (page.showsError) {
		body = (
			<div className="p-4">
				<DashboardErrorNotice onRetry={page.retry} />
			</div>
		);
	} else if (isScreenshotsView) {
		body = (
			<TimesheetsScreenshotsView
				period={page.period}
				members={diaryMembers}
				ownEmployeeId={permissions.employeeId}
				preferredEmployeeId={filteredMemberId}
				teamId={page.activeTeam?.id ?? null}
				dayZone={page.dayZone}
				emptyContent={emptyMessage}
			/>
		);
	} else if (isSheetView) {
		body = (
			<TimesheetsSheetView
				state={sheet}
				formatters={formatters}
				permissions={permissions}
				handlers={handlers}
				selectedIdSet={page.selectedIdSet}
				onSelectLogs={page.setLogsSelected}
				selection={{
					count: selectedLogs.length,
					seconds: selectedSeconds,
					canApprove: canApproveSelection,
					canDelete: canDeleteSelection,
					onApprove: () => void approveSelection(),
					onReject: () => openReject(selectedLogs, 'bulk'),
					onDelete: () => openDelete(selectedLogs, 'bulk'),
					onClear: clearSelection
				}}
				pending={{
					count: pendingLogs.length,
					seconds: sheet.pendingSeconds,
					canApprove: canApprovePending,
					onApprove: approvePending,
					onReject: rejectPending
				}}
				isApproving={isChangingStatus}
				emptyContent={emptyMessage}
				editing={sheetEditing}
				onClearFilters={page.clearNarrowing}
			/>
		);
	} else if (page.view === 'week') {
		body = (
			<TimesheetsWeekView
				period={page.period}
				dayByKey={dayByKey}
				formatters={formatters}
				onOpenDay={page.openDayInList}
				notice={emptyMessage}
			/>
		);
	} else if (page.view === 'month') {
		body = (
			<TimesheetsMonthView
				period={page.period}
				dayByKey={dayByKey}
				formatters={formatters}
				onOpenDay={page.openDayInList}
				notice={emptyMessage}
			/>
		);
	} else {
		body = (
			<TimesheetsList
				days={page.days}
				visibleDayCount={page.visibleDayCount}
				collapsedDayKeys={page.collapsedDayKeys}
				onToggleDay={page.toggleDay}
				onShowMoreDays={page.showMoreDays}
				onSelectDay={page.setLogsSelected}
				showsMember={showsMember}
				selectedIdSet={page.selectedIdSet}
				permissions={permissions}
				formatters={formatters}
				handlers={handlers}
				focusedDayKey={page.focusedDayKey}
				onFocusHandled={page.clearFocusedDay}
				sort={page.sort}
				onSort={page.sortBy}
				emptyContent={emptyMessage}
				grouping={grouping}
				groupHandlers={groupChange.handlers}
			/>
		);
	}

	let report = (
		<>
			{!isScreenshotsView && (
				<TimesheetsStatusCards
					summary={page.statusSummary}
					selected={page.statusFilter}
					onSelect={page.setStatusFilter}
					isLoading={false}
					isUnavailable={page.showsError}
				/>
			)}
			<section aria-label={title} aria-busy={page.isUpdating} className={DASHBOARD_SURFACE}>
				{body}
			</section>
		</>
	);
	if (page.isInitialLoading) {
		report = (
			<TimesheetsReportSkeleton
				title={title}
				view={page.view}
				showsMember={showsMember}
				statusFilter={page.statusFilter}
				onStatusChange={page.setStatusFilter}
			/>
		);
	}

	const breadcrumbPaths = [
		{ title: page.activeTeam?.name ?? '', href: '/' },
		{ title, href: `/reports/timesheet/${memberId}` }
	];

	return (
		<PageLayout
			title={title}
			showTimer={isTrackingEnabled}
			breadcrumb={<DashboardBreadcrumb icon={<Clock aria-hidden="true" />} paths={breadcrumbPaths} />}
			mainHeaderSlot={
				<TimesheetsToolbar
					title={title}
					meta={meta}
					isMetaLoading={page.isInitialLoading}
					isUpdating={page.isUpdating}
					period={page.period}
					onPeriodChange={page.setPeriod}
					view={page.view}
					onViewChange={page.changeView}
					search={page.search}
					onSearchChange={page.setSearch}
					filterMenu={filterControls.menu}
					appliedFilters={filterControls.chips}
					actions={actionsNode}
					viewMenu={listViewMenu}
				/>
			}
		>
			<div className={DASHBOARD_STACK}>{report}</div>
			{showsSelectionBar && (
				<TimesheetsSelectionBar
					count={selectedLogs.length}
					canApprove={canApproveSelection}
					canEdit={canEditSelection}
					canDelete={canDeleteSelection}
					isApproving={isChangingStatus}
					onApprove={() => void approveSelection()}
					onReject={() => openReject(selectedLogs, 'bulk')}
					onEdit={() => bulkEdit.open(selectedLogs)}
					onDelete={() => openDelete(selectedLogs, 'bulk')}
					onClear={clearSelection}
				/>
			)}
			<TimesheetsBulkEdit dialog={bulkEdit} permissions={permissions} onFinished={handleBulkEdited} />
			<TimesheetsDialogs
				dialogs={dialogs}
				canAddTime={canAddTime}
				addTimeMember={addTimeMember}
				isDeleting={isDeleting}
				onRejected={handleRejected}
				onDeleteConfirmed={handleDeleteConfirmed}
				duplicate={duplicate}
			/>
			<TimesheetsGroupChangeDialog state={groupChange} />
			<TimerTaskStartLayer request={timerStart.request} />
		</PageLayout>
	);
}
