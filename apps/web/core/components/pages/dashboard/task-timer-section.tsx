import dynamic from 'next/dynamic';
import { EverCard } from '@/core/components/common/ever-card';
import { clsxm } from '@/core/lib/utils';
import { useState } from 'react';
import { useAtomValue } from 'jotai';
import { timerStatusState } from '@/core/stores';
import { isNotInActiveTeamState, isOwnTrackingOffState } from '@/core/stores/timer/active-timer';
import { runOfAnotherTeamState, teamTimerStatusState } from '@/core/stores/timer/team-timer-status';
import { RunOfAnotherTeam } from '@/core/components/timer/run-of-another-team';
import { ChevronDown } from '@/core/components/icons';
import { TimerSkeleton } from '@/core/components/common/skeleton/timer-skeleton';
import { AuthUserTaskInputSkeleton } from '@/core/components/common/skeleton/auth-user-task-input-skeleton';
import { NotInTeamNotice, TrackingOffNotice } from '@/core/components/timer/tracking-off-notice';

/** The task block is the page's main surface: a larger radius and a two-step shadow, deeper than the member cards. */
const TASK_BLOCK_ELEVATION =
	'rounded-2xl shadow-[0_1px_2px_rgb(0_0_0/0.04),0_12px_32px_-16px_rgb(0_0_0/0.18)] dark:shadow-[0_12px_32px_-16px_rgb(0_0_0/0.6)]';

/**
 * The room the task block has, which the page's sidebar and the docked Ever SI panel narrow: the block sets the task
 * field beside the timer only when that room fits both (56rem), never because the window is wide. Give it to the
 * block's parent, and to its skeleton's.
 */
export const TASK_BLOCK_ROOM_CLASS_NAME = '@container/task-block';

export const TASK_BLOCK_CLASS_NAME = clsxm(
	'mb-3 flex w-full min-w-0 max-w-full flex-col-reverse items-start justify-center gap-4 py-4 md:justify-between @4xl/task-block:flex-row lg:gap-4 xl:gap-6',
	'md:px-4',
	TASK_BLOCK_ELEVATION
);

export const TASK_INPUT_COLUMN_CLASS_NAME =
	'w-full grow max-w-[72%] @4xl/task-block:max-w-none @4xl/task-block:basis-0';

export const TASK_INPUT_FOLDED_CLASS_NAME = '!hidden md:!flex';

export const TASK_INPUT_WITHOUT_TIMER_CLASS_NAME = 'md:w-full';

export const TASK_INPUT_TOGGLE_CLASS_NAME =
	'w-full rounded-md p-1 md:hidden flex justify-center mt-2 cursor-pointer hairline-ring ring-border text-muted-foreground transition-colors hover:bg-foreground/5';

/**
 * The timer is as wide as its content in the pane, never the 260px minimum it has elsewhere. While the timer stands
 * above the task field (phones, tablets, a page narrowed by a side panel), the pane's own padding frames it: the round
 * controls sit 8px from every edge, and the row keeps room for the clock, its source glyph, the break button and Stop
 * (#5702). Beside the task field it keeps its own padding inside the pane.
 */
export const TASK_BLOCK_TIMER_CLASS_NAME = 'min-w-0 px-0 @4xl/task-block:px-2';

const TaskBlockInput = dynamic(
	() => import('@/core/components/auth/auth-user-task-input').then((mod) => ({ default: mod.AuthUserTaskInput })),
	{
		ssr: false,
		loading: () => (
			<AuthUserTaskInputSkeleton className={clsxm(TASK_INPUT_COLUMN_CLASS_NAME, TASK_INPUT_FOLDED_CLASS_NAME)} />
		)
	}
);

const TaskBlockTimer = dynamic(() => import('@/core/components/timer/timer').then((mod) => ({ default: mod.Timer })), {
	ssr: false,
	loading: () => <TimerSkeleton className={TASK_BLOCK_TIMER_CLASS_NAME} />
});

const TaskBlockLabels = dynamic(
	() => import('@/core/components/timer/timer-labels-control').then((mod) => ({ default: mod.TimerLabelsControl })),
	{ ssr: false }
);

const TaskBlockRunMenu = dynamic(
	() => import('@/core/components/timer/timer-run-menu').then((mod) => ({ default: mod.TimerRunMenu })),
	{ ssr: false }
);

/** Under the timer on a phone: the input's toggle, and the timer's run menu at its end while a run may be discarded. */
const TASK_INPUT_TOGGLE_ROW_CLASS_NAME = 'mt-2 flex w-full items-center gap-2 md:hidden';

/** The toggle shares its row with the run menu: it takes the room left, at the row's top. */
const TASK_INPUT_TOGGLE_IN_ROW_CLASS_NAME = 'mt-0 min-w-0 flex-1';

/**
 * The timer's own row has no room for the run menu on a phone (`Timer` leaves it out below sm): it stands here, at the
 * height of the input's toggle.
 */
const TASK_BLOCK_RUN_MENU_CLASS_NAME = 'size-7 sm:hidden';

/** The timer's Labels on a phone (#5368): its own row has no room either, so they stand here, beside Discard. */
const TASK_BLOCK_LABELS_CLASS_NAME = 'size-7 sm:hidden';

export function TaskTimerSection({ isTrackingEnabled }: Readonly<{ isTrackingEnabled: boolean }>) {
	const [showInput, setShowInput] = useState(false);
	const timerStatus = useAtomValue(timerStatusState);
	const isTimerRunning = Boolean(timerStatus?.running);
	// A timer of this team still running when tracking was turned off keeps its stop control
	const teamTimerStatus = useAtomValue(teamTimerStatusState);
	const isTeamTimerRunning = Boolean(teamTimerStatus?.running);
	// The person's run in another of their teams stands where the timer would, with its own Stop (#5731)
	const showsRunOfAnotherTeam = useAtomValue(runOfAnotherTeamState) !== null;
	const canShowTimer = isTrackingEnabled || isTeamTimerRunning;
	const showsTimer = canShowTimer && !showsRunOfAnotherTeam;
	// Where the timer would be, a member whose tracking is turned off reads why
	const isOwnTrackingOff = useAtomValue(isOwnTrackingOffState);
	// The notices take the pane only while neither the timer nor the run of another team stands in it
	const isPaneFree = !showsTimer && !showsRunOfAnotherTeam;
	const showsTrackingOff = isPaneFree && isOwnTrackingOff;
	const isNotInTeam = useAtomValue(isNotInActiveTeamState);
	const showsNotInTeam = isPaneFree && isNotInTeam;
	const hasPane = showsTimer || showsRunOfAnotherTeam || showsTrackingOff || showsNotInTeam;
	return (
		<EverCard shadow="custom" className={TASK_BLOCK_CLASS_NAME}>
			<TaskBlockInput
				className={clsxm(
					TASK_INPUT_COLUMN_CLASS_NAME,
					!showInput && TASK_INPUT_FOLDED_CLASS_NAME,
					!hasPane && TASK_INPUT_WITHOUT_TIMER_CLASS_NAME
				)}
			/>
			<div className={TASK_INPUT_TOGGLE_ROW_CLASS_NAME}>
				<button
					type="button"
					aria-expanded={showInput}
					onClick={() => setShowInput((p) => !p)}
					className={clsxm(TASK_INPUT_TOGGLE_CLASS_NAME, TASK_INPUT_TOGGLE_IN_ROW_CLASS_NAME)}
				>
					<ChevronDown
						className={clsxm('size-5 transition-transform', showInput && 'rotate-180')}
						aria-label={showInput ? 'hide the issue input' : 'show the issue input'}
					/>
				</button>
				{showsTimer && <TaskBlockLabels className={TASK_BLOCK_LABELS_CLASS_NAME} />}
				{showsTimer && <TaskBlockRunMenu className={TASK_BLOCK_RUN_MENU_CLASS_NAME} />}
			</div>
			{/* shrink-0: the timer keeps its natural width; the task-input column (min-w-0) is what gives way,
			    so the play button stays inside the viewport at 1280/1366px with the sidebar open. */}
			{showsTimer && (
				<div data-timer-surface="" className={clsxm(TIMER_PANE, isTimerRunning && TIMER_PANE_RUNNING)}>
					<TaskBlockTimer className={TASK_BLOCK_TIMER_CLASS_NAME} />
				</div>
			)}
			{showsRunOfAnotherTeam && (
				<div data-timer-surface="" className={clsxm(TIMER_PANE, TIMER_PANE_RUNNING)}>
					<RunOfAnotherTeam className={TRACKING_OFF_NOTICE_CLASS_NAME} />
				</div>
			)}
			{showsTrackingOff && (
				<div className={TIMER_PANE}>
					<TrackingOffNotice className={TRACKING_OFF_NOTICE_CLASS_NAME} />
				</div>
			)}
			{showsNotInTeam && (
				<div className={TIMER_PANE}>
					<NotInTeamNotice className={TRACKING_OFF_NOTICE_CLASS_NAME} />
				</div>
			)}
		</EverCard>
	);
}

/** The reason stands where the timer would, at about its width, so the task input keeps its share of the block. */
export const TRACKING_OFF_NOTICE_CLASS_NAME = 'max-w-72 py-2 @4xl/task-block:py-0';

/**
 * The timer sits in the light well of the profile page. Beside the task field it becomes the block's end pane (the
 * right one in a left-to-right page): flush with the card's top, bottom and end edges (cancelling the card padding),
 * its corners inherited, a hairline on its start side.
 */
export const TIMER_PANE = clsxm(
	'flex w-full max-w-fit shrink-0 items-center rounded-xl bg-foreground/[0.025] px-2',
	'@4xl/task-block:-my-4 @4xl/task-block:-me-4 @4xl/task-block:self-stretch @4xl/task-block:rounded-s-none',
	'@4xl/task-block:rounded-e-[inherit] @4xl/task-block:hairline-s @4xl/task-block:border-border @4xl/task-block:px-4'
);

/** While the timer runs the pane takes the brand tint, so the state reads from across the page. */
const TIMER_PANE_RUNNING = 'bg-primary/[0.05] @4xl/task-block:border-primary/20';
