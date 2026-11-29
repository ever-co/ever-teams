'use client';

import { useState } from 'react';
import { useAtomValue } from 'jotai';
import { useTranslations } from 'next-intl';
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuShortcut
} from '@/core/components/common/dropdown-menu';
import {
	ArrowDown,
	ArrowUp,
	Calendar,
	ChevronsDown,
	ChevronsUp,
	Copy,
	ExternalLink,
	FileText,
	Link,
	Star,
	Tag,
	UserAdd,
	UserRemove,
	Users
} from '@/core/components/icons';
import { TaskPropertyPlaceholderIcon } from '@/core/components/tasks/task-property-icon';
import { isTaskAssignee } from '@/core/components/tasks/task-assignee-items';
import { TaskDeleteFlow } from '@/core/components/tasks/delete/task-delete-flow';
import { TaskDeleteMenuItem } from '@/core/components/tasks/delete/task-delete-menu-item';
import { useTeamMemberMutations } from '@/core/hooks';
import { useFavoriteTasks } from '@/core/hooks/tasks/use-favorites-task';
import { usePlanTaskForDay } from '@/core/hooks/daily-plans/use-plan-task-for-day';
import { useTaskMenuActions } from '@/core/hooks/tasks/use-task-menu-actions';
import { useUserQuery } from '@/core/hooks/queries/user-user.query';
import { activeTeamState } from '@/core/stores';
import type { TTask } from '@/core/types/schemas/task/task.schema';
import type { TaskOrderStep } from '@/core/lib/utils/task-view-order';
import type { TeamTaskPickerKind } from './team-tasks-list-context';

/** A point on screen for a right click, or the "..." button: what the menu opens against. */
export type TeamTaskMenuAnchor = Element | { getBoundingClientRect: () => DOMRect };

export interface TeamTaskMenuTarget {
	taskId: string;
	anchor: TeamTaskMenuAnchor;
	/** The group of the row it opened from, in a manual order: the one its moves are made in. */
	groupKey?: string | null;
}

/** The moves of the task inside its group, when the list follows a saved view's manual order. */
export interface TeamTaskMenuMoves {
	canMoveUp: boolean;
	canMoveDown: boolean;
	onMove: (step: TaskOrderStep) => void;
}

interface TeamTaskMenuProps {
	target: TeamTaskMenuTarget | null;
	isOpen: boolean;
	task: TTask | undefined;
	fallbackStatusId: string | undefined;
	onOpenChange: (isOpen: boolean) => void;
	onClosed: () => void;
	onOpenTask: (taskId: string) => void;
	onEdit: (kind: TeamTaskPickerKind, taskId: string) => void;
	onPlanSomeDay: (taskId: string) => void;
	/** Moving the task in the view's manual order; absent in any other ordering. */
	moves?: TeamTaskMenuMoves | null;
}

function favoriteLabelKey(isFavorite: boolean) {
	if (isFavorite) {
		return 'common.REMOVE_FAVORITE_TASK' as const;
	}
	return 'common.ADD_FAVORITE_TASK' as const;
}

function placeholderGlyph(kind: 'status' | 'priority' | 'size' | 'issueType') {
	return <TaskPropertyPlaceholderIcon kind={kind} />;
}

/**
 * The single action menu of the list, opened by a row's "..." or by a right click on the row. Its items, and the
 * mutation hooks behind them, mount only while it is open.
 */
export function TeamTaskMenu({
	target,
	isOpen,
	task,
	fallbackStatusId,
	onOpenChange,
	onClosed,
	onOpenTask,
	onEdit,
	onPlanSomeDay,
	moves = null
}: Readonly<TeamTaskMenuProps>) {
	const handleOpenChangeComplete = (open: boolean) => {
		if (!open) {
			onClosed();
		}
	};
	const [deleting, setDeleting] = useState<TTask | null>(null);
	const showsItems = isOpen && Boolean(task);
	return (
		<>
			<DropdownMenu open={isOpen} onOpenChange={onOpenChange} onOpenChangeComplete={handleOpenChangeComplete}>
				<DropdownMenuContent anchor={target?.anchor} align="start" sideOffset={4} className="w-60">
					{showsItems && (
						<TeamTaskMenuItems
							task={task as TTask}
							fallbackStatusId={fallbackStatusId}
							onOpenTask={onOpenTask}
							onEdit={onEdit}
							onPlanSomeDay={onPlanSomeDay}
							onDelete={setDeleting}
							moves={moves}
						/>
					)}
				</DropdownMenuContent>
			</DropdownMenu>
			{deleting && <TaskDeleteFlow task={deleting} onClose={() => setDeleting(null)} />}
		</>
	);
}

function TeamTaskMenuItems({
	task,
	fallbackStatusId,
	onOpenTask,
	onEdit,
	onPlanSomeDay,
	onDelete,
	moves
}: Readonly<{
	task: TTask;
	fallbackStatusId: string | undefined;
	onOpenTask: (taskId: string) => void;
	onEdit: (kind: TeamTaskPickerKind, taskId: string) => void;
	onPlanSomeDay: (taskId: string) => void;
	onDelete: (task: TTask) => void;
	moves: TeamTaskMenuMoves | null;
}>) {
	const t = useTranslations();
	const activeTeam = useAtomValue(activeTeamState);
	const { data: user } = useUserQuery();
	const members = activeTeam?.members ?? [];
	const currentMember = members.find((member) => member.employee?.userId === user?.id);
	const employeeId = user?.employee?.id ?? user?.employeeId ?? '';
	const { assignTask, unassignTask } = useTeamMemberMutations(currentMember);
	const { toggleFavoriteTask, isFavoriteTask } = useFavoriteTasks();
	const { planTaskForDay } = usePlanTaskForDay();
	const { copyTaskLink, copyTaskId, makeCopy } = useTaskMenuActions();

	const isAssignedToMe = isTaskAssignee(task, currentMember);
	const hasCurrentMember = Boolean(currentMember);
	const showsAssignToMe = hasCurrentMember && !isAssignedToMe;
	const showsUnassignMe = hasCurrentMember && isAssignedToMe;
	const isFavorite = isFavoriteTask(task.id);
	const openInNewTab = () => window.open(`/task/${task.id}`, '_blank', 'noopener');

	return (
		<>
			<DropdownMenuItem onClick={() => onOpenTask(task.id)}>
				<FileText />
				{t('common.TASK_DETAILS')}
				<DropdownMenuShortcut>↵</DropdownMenuShortcut>
			</DropdownMenuItem>
			<DropdownMenuItem onClick={openInNewTab}>
				<ExternalLink />
				{t('pages.teamTasks.OPEN_IN_NEW_TAB')}
			</DropdownMenuItem>
			<DropdownMenuSeparator />
			<DropdownMenuItem onClick={() => onEdit('status', task.id)}>
				{placeholderGlyph('status')}
				{t('taskMenus.search.status')}
				<DropdownMenuShortcut>S</DropdownMenuShortcut>
			</DropdownMenuItem>
			<DropdownMenuItem onClick={() => onEdit('priority', task.id)}>
				{placeholderGlyph('priority')}
				{t('taskMenus.search.priority')}
				<DropdownMenuShortcut>P</DropdownMenuShortcut>
			</DropdownMenuItem>
			<DropdownMenuItem onClick={() => onEdit('size', task.id)}>
				{placeholderGlyph('size')}
				{t('taskMenus.search.size')}
			</DropdownMenuItem>
			<DropdownMenuItem onClick={() => onEdit('issueType', task.id)}>
				{placeholderGlyph('issueType')}
				{t('taskMenus.search.issueType')}
			</DropdownMenuItem>
			<DropdownMenuItem onClick={() => onEdit('labels', task.id)}>
				<Tag />
				{t('taskMenus.search.label')}
				<DropdownMenuShortcut>L</DropdownMenuShortcut>
			</DropdownMenuItem>
			<DropdownMenuItem onClick={() => onEdit('assignees', task.id)}>
				<Users />
				{t('pages.teamTasks.ASSIGN_TO')}
			</DropdownMenuItem>
			<DropdownMenuItem onClick={() => onEdit('dueDate', task.id)}>
				<Calendar />
				{t('pages.teamTasks.SET_DUE_DATE')}
				<DropdownMenuShortcut>D</DropdownMenuShortcut>
			</DropdownMenuItem>
			{moves && <TeamTaskMoveItems moves={moves} />}
			<DropdownMenuSeparator />
			{showsAssignToMe && (
				<DropdownMenuItem onClick={() => assignTask(task)}>
					<UserAdd />
					{t('common.ASSIGN_TASK_TO_ME')}
				</DropdownMenuItem>
			)}
			{showsUnassignMe && (
				<DropdownMenuItem onClick={() => unassignTask(task)}>
					<UserRemove />
					{t('common.UNASSIGN_TASK_FROM_ME')}
				</DropdownMenuItem>
			)}
			<DropdownMenuItem onClick={() => toggleFavoriteTask(task)}>
				<Star />
				{t(favoriteLabelKey(isFavorite))}
			</DropdownMenuItem>
			<DropdownMenuSeparator />
			<DropdownMenuItem onClick={() => planTaskForDay('today', task.id, employeeId)}>
				<Calendar />
				{t('dailyPlan.PLAN_FOR_TODAY')}
			</DropdownMenuItem>
			<DropdownMenuItem onClick={() => planTaskForDay('tomorrow', task.id, employeeId)}>
				<Calendar />
				{t('dailyPlan.PLAN_FOR_TOMORROW')}
			</DropdownMenuItem>
			<DropdownMenuItem onClick={() => onPlanSomeDay(task.id)}>
				<Calendar />
				{t('dailyPlan.PLAN_FOR_SOME_DAY')}
			</DropdownMenuItem>
			<DropdownMenuSeparator />
			<DropdownMenuItem onClick={() => copyTaskLink(task)}>
				<Link />
				{t('common.COPY_ISSUE_LINK')}
			</DropdownMenuItem>
			<DropdownMenuItem onClick={() => copyTaskId(task)}>
				<Copy />
				{t('common.COPY_TASK_ID')}
			</DropdownMenuItem>
			<DropdownMenuItem onClick={() => makeCopy(task, fallbackStatusId)}>
				<Copy />
				{t('common.MAKE_A_COPY')}
			</DropdownMenuItem>
			<TaskDeleteMenuItem task={task} onDelete={onDelete} />
		</>
	);
}

/** Up, down, to the top and to the bottom of its group: the way to order a task with the keyboard or a finger. */
function TeamTaskMoveItems({ moves }: Readonly<{ moves: TeamTaskMenuMoves }>) {
	const t = useTranslations();
	return (
		<>
			<DropdownMenuSeparator />
			<DropdownMenuItem disabled={!moves.canMoveUp} onClick={() => moves.onMove('up')}>
				<ArrowUp />
				{t('pages.teamTasks.MOVE_UP')}
			</DropdownMenuItem>
			<DropdownMenuItem disabled={!moves.canMoveDown} onClick={() => moves.onMove('down')}>
				<ArrowDown />
				{t('pages.teamTasks.MOVE_DOWN')}
			</DropdownMenuItem>
			<DropdownMenuItem disabled={!moves.canMoveUp} onClick={() => moves.onMove('top')}>
				<ChevronsUp />
				{t('pages.teamTasks.MOVE_TO_TOP')}
			</DropdownMenuItem>
			<DropdownMenuItem disabled={!moves.canMoveDown} onClick={() => moves.onMove('bottom')}>
				<ChevronsDown />
				{t('pages.teamTasks.MOVE_TO_BOTTOM')}
			</DropdownMenuItem>
		</>
	);
}
