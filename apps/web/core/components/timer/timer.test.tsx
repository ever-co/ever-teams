/** @jest-environment jsdom */

/**
 * The timers draw the team-filtered status: a run on a task outside the active team's tasks (from the desktop app, the
 * mobile app, the extension, or another tab on another team's task) reads as stopped there, and they offer Start. That
 * Start never stops the run: it says time is already tracked elsewhere (#5117). A run the timer shows still stops.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { HotkeysEvent } from 'hotkeys-js';
import { Provider, createStore } from 'jotai';
import type { ReactNode } from 'react';
import { toast } from 'sonner';

import { useHotkeys } from '@/core/hooks/common/use-hotkeys';
import { ALREADY_TRACKING_TOAST_ID } from '@/core/hooks/timer/use-timer-api';
import {
	activeTeamIdState,
	activeTeamTaskState,
	organizationTeamsState,
	teamTasksState,
	timerStatusState
} from '@/core/stores';
import { ETimeLogSource } from '@/core/types/generics/enums/timer';
import type { ITimerStatus } from '@/core/types/interfaces/timer/timer-status';
import type { TOrganizationTeam } from '@/core/types/schemas';
import type { TTask } from '@/core/types/schemas/task/task.schema';
import { MinTimerFrame, Timer } from './timer';

// An API without labels on entries (#5368): the labels controls stay out, as before
jest.mock('@/core/hooks/timer/use-entry-labels-support', () => ({ useEntryLabelsSupport: () => false }));

const mockStartTimer = jest.fn();
const mockStopTimer = jest.fn();

type TChildrenProps = { children?: ReactNode };

// Breaks (#5216) off: the timer shows no break control
jest.mock('@/core/hooks/timer/use-timer-break', () => ({
	useTimerBreak: () => ({
		allowsBreaks: false,
		breakState: { isOnBreak: false, startedAt: null, taskId: null, isFromThisApp: false },
		pendingAction: null,
		takeBreak: jest.fn(),
		endBreak: jest.fn()
	}),
	useBreakElapsedSeconds: () => 0
}));
// The two labels of the timer button are answered in English, every other text as its key
jest.mock('next-intl', () => ({
	useTranslations: () => (key: string) => {
		const labels: Record<string, string> = {
			'hotkeys.START_TIMER': 'Start timer',
			'hotkeys.STOP_TIMER': 'Stop timer'
		};
		return labels[key] ?? key;
	}
}));
jest.mock('sonner', () => ({ toast: { warning: jest.fn(), info: jest.fn(), error: jest.fn() } }));
jest.mock('assets/svg', () => ({ TimerPlayIcon: () => null, TimerStopIcon: () => null }), { virtual: true });
jest.mock('@headlessui/react', () => ({ Transition: ({ children }: TChildrenProps) => <>{children}</> }));
// The timers draw the status as useTimerApi exposes it: filtered to the active team's tasks
jest.mock('@/core/hooks/activities/use-timer', () => {
	const { useAtomValue } = jest.requireActual('jotai');
	const { teamTimerStatusState } = jest.requireActual('@/core/stores/timer/team-timer-status');
	return {
		useTimerView: () => ({
			timerStatus: useAtomValue(teamTimerStatusState),
			canRunTimer: true,
			startTimer: mockStartTimer,
			stopTimer: mockStopTimer
		}),
		useActiveTaskEstimation: () => 0
	};
});
jest.mock('@/core/hooks/timer/use-timer-ui', () => ({
	useTimerClock: () => ({ hours: 0, minutes: 0, seconds: 0, ms_p: 0 })
}));
jest.mock('@/core/hooks/activities/use-today-worked-time', () => ({
	useTodayWorkedTime: () => ({ hours: 0, minutes: 0, seconds: 0 })
}));
jest.mock('@/core/hooks/auth/use-authenticate-user', () => ({
	useAuthenticateUser: () => ({ user: { isEmailVerified: true } })
}));
jest.mock('@/core/hooks/auth/use-email-verification-status', () => ({ useIsEmailVerificationSatisfied: () => true }));
jest.mock('@/core/hooks/daily-plans/use-my-daily-plans', () => ({
	useMyDailyPlans: () => ({ myDailyPlans: { items: [] } })
}));
jest.mock('@/core/hooks/common/use-hotkeys', () => ({
	HostKeys: { START_STOP_TIMER: 'start-stop-timer' },
	useHotkeys: jest.fn()
}));
jest.mock('@/core/hooks/common/use-detect-os', () => ({ useDetectOS: () => ({ os: 'Windows' }) }));
jest.mock('@/core/components/features/daily-plan/timer-plan-dialogs', () => ({ TimerPlanDialogs: () => null }));
jest.mock('./timer-billable-toggle', () => ({ TimerBillableToggle: () => null }));
// The run's menu and its discard have their own tests (timer-run-menu.test.tsx).
jest.mock('./timer-run-menu', () => ({
	TimerRunMenu: ({ className }: { className?: string }) => <span data-testid="run-menu" className={className} />
}));
jest.mock('../duplicated-components/_progress-bar', () => ({ ProgressBar: () => null }));
jest.mock('../duplicated-components/tooltip', () => ({ Tooltip: ({ children }: TChildrenProps) => <>{children}</> }));

const TEAM_ID = 'team-a';
const team = { id: TEAM_ID, requirePlanToTrack: false, members: [] } as unknown as TOrganizationTeam;
const listedTask = { id: 'task-listed', title: 'Listed task', teams: [{ id: TEAM_ID }] } as unknown as TTask;

const runningLog = (taskId: string, organizationTeamId: string, source: ETimeLogSource) =>
	({ running: true, lastLog: { taskId, organizationTeamId, source, isRunning: true } }) as unknown as ITimerStatus;

/** The desktop app tracks a task of another team: outside the team's task list, so the timer shows Start. */
const desktopRunElsewhere = runningLog('task-of-team-b', 'team-b', ETimeLogSource.DESKTOP);
/** A web timer on one of the team's listed tasks: the timer shows it running. */
const runOnListedTask = runningLog(listedTask.id, TEAM_ID, ETimeLogSource.TEAMS);

function renderTimerWith(timer: ReactNode, timerStatus: ITimerStatus) {
	const store = createStore();
	store.set(organizationTeamsState, [team]);
	store.set(activeTeamIdState, TEAM_ID);
	store.set(teamTasksState, [listedTask]);
	store.set(activeTeamTaskState, listedTask);
	store.set(timerStatusState, timerStatus);
	render(<Provider store={store}>{timer}</Provider>);
}

describe.each([
	['the top bar timer', () => <MinTimerFrame />],
	['the dashboard timer', () => <Timer />]
])('%s', (_name, timer) => {
	it('never stops a desktop run on a task outside the team, and says time is tracked elsewhere', () => {
		renderTimerWith(timer(), desktopRunElsewhere);

		fireEvent.click(screen.getByRole('button', { name: 'Start timer' }));

		expect(mockStopTimer).not.toHaveBeenCalled();
		expect(mockStartTimer).not.toHaveBeenCalled();
		expect(toast.warning).toHaveBeenCalledWith('timer.ALREADY_TRACKING_MESSAGE', { id: ALREADY_TRACKING_TOAST_ID });
	});

	it('still stops a run it shows', () => {
		renderTimerWith(timer(), runOnListedTask);

		fireEvent.click(screen.getByRole('button', { name: 'Stop timer' }));

		expect(mockStopTimer).toHaveBeenCalledTimes(1);
		expect(toast.warning).not.toHaveBeenCalled();
	});
});

describe('the start key of the dashboard timer', () => {
	/** Presses a key of the timer shortcut: hotkeys-js calls the handler the timer registered last. */
	const pressShortcut = (shortcut: string) => {
		const [, onShortcut] = jest.mocked(useHotkeys).mock.calls.at(-1)!;
		act(() => onShortcut(undefined, { shortcut } as HotkeysEvent));
	};

	it('answers like the Start button: a run the timer does not show is never stopped', () => {
		renderTimerWith(<Timer />, desktopRunElsewhere);

		pressShortcut('ctrl+alt+]');

		expect(mockStopTimer).not.toHaveBeenCalled();
		expect(mockStartTimer).not.toHaveBeenCalled();
		expect(toast.warning).toHaveBeenCalledWith('timer.ALREADY_TRACKING_MESSAGE', { id: ALREADY_TRACKING_TOAST_ID });
	});

	it('leaves a run the timer shows to the stop key', () => {
		renderTimerWith(<Timer />, runOnListedTask);

		pressShortcut('ctrl+alt+]');
		expect(mockStopTimer).not.toHaveBeenCalled();

		pressShortcut('ctrl+alt+[');
		expect(mockStopTimer).toHaveBeenCalledTimes(1);
	});
});

/** The diameter a round control of the timer resolves to, as its size utility. */
function diameterClassOf(element: HTMLElement) {
	return Array.from(element.classList).find((name) => name.startsWith('size-'));
}

const stoppedTimer = { running: false } as unknown as ITimerStatus;

describe('the round controls of a timer', () => {
	it("gives the home timer's toggles the diameter of its start button", () => {
		renderTimerWith(<Timer />, stoppedTimer);

		const start = screen.getByRole('button', { name: 'Start timer' });
		const notes = screen.getByRole('button', { name: 'timer.notes.ADD' });

		expect(diameterClassOf(start)).toBe('size-11');
		expect(diameterClassOf(notes)).toBe(diameterClassOf(start));
	});

	it("gives the profile timer's toggles the diameter of its start button", () => {
		renderTimerWith(<Timer compact />, stoppedTimer);

		const start = screen.getByRole('button', { name: 'Start timer' });
		const notes = screen.getByRole('button', { name: 'timer.notes.ADD' });

		expect(diameterClassOf(start)).toBe('size-9');
		expect(diameterClassOf(notes)).toBe(diameterClassOf(start));
	});

	it("leaves the home timer's run menu out of a phone's row, where the block under the timer carries it", () => {
		renderTimerWith(<Timer />, runOnListedTask);

		const runMenu = screen.getByTestId('run-menu');

		expect(diameterClassOf(runMenu)).toBe('size-11');
		expect(runMenu.classList).toContain('max-sm:hidden');
	});

	it("keeps the profile timer's run menu in its row at every width", () => {
		renderTimerWith(<Timer compact />, runOnListedTask);

		const runMenu = screen.getByTestId('run-menu');

		expect(diameterClassOf(runMenu)).toBe('size-9');
		expect(runMenu.classList).not.toContain('max-sm:hidden');
	});
});

/** A width class that fixes the clock's box whatever its digits need (`w-[6.75rem]`, `sm:w-[9.5rem]`). */
const FIXED_WIDTH_CLASS = /^([a-z]+:)?w-\[/;

describe('the clock of a timer (#5702)', () => {
	it.each([
		['home', () => <Timer />],
		['profile', () => <Timer compact />]
	])('never makes the %s clock narrower than its digits', (_name, timer) => {
		renderTimerWith(timer(), desktopRunElsewhere);

		const clock = screen.getByRole('heading', { level: 3 });
		const fixedWidths = Array.from(clock.classList).filter((name) => FIXED_WIDTH_CLASS.test(name));

		expect(fixedWidths).toEqual([]);
		expect(clock.classList).toContain('whitespace-nowrap');
	});

	it.each([
		['home', () => <Timer />],
		['profile', () => <Timer compact />]
	])("keeps the %s clock's column from shrinking under its source glyph and the buttons", (_name, timer) => {
		renderTimerWith(timer(), desktopRunElsewhere);

		const clock = screen.getByRole('heading', { level: 3 });
		const column = clock.parentElement as HTMLElement;
		const clockAndGlyph = column.parentElement as HTMLElement;

		expect(column.classList).toContain('shrink-0');
		expect(column.classList).not.toContain('min-w-0');
		expect(clockAndGlyph.classList).toContain('shrink-0');
		expect(clockAndGlyph.classList).not.toContain('min-w-0');
	});
});
