/** @jest-environment <rootDir>/test/environments/jsdom-west-of-utc.ts */

import { act, renderHook } from '@testing-library/react';
import type { ITimeLog } from '@/core/types/interfaces/timer/time-log/time-log';

const ME = 'employee-marta';
const MINUTE = 60;

const mockReplace = jest.fn();
const mockLogsRead = jest.fn();
const mockDayRead = jest.fn();
const mockWeekRead = jest.fn();
let mockSearch = '';
let mockProfileZone: string | null = null;
let mockLogs: ITimeLog[] = [];

// The signed-in member, whose profile names the zone the diary counts days in
jest.mock('@/core/hooks/queries/user-user.query', () => ({
	useUserQuery: () => ({ data: { id: 'user', name: 'Marta', timeZone: mockProfileZone, employee: { id: ME } } })
}));
jest.mock('next/navigation', () => ({
	useRouter: () => ({ replace: mockReplace }),
	useSearchParams: () => new URLSearchParams(mockSearch)
}));
jest.mock('@/core/hooks/calendar/use-calendar-logs', () => ({
	useCalendarLogs: (scope: unknown) => {
		mockLogsRead(scope);
		return {
			data: { request: {}, logs: mockLogs },
			isPlaceholderData: false,
			dataUpdatedAt: Date.now(),
			isError: false,
			isFetching: false,
			refetch: jest.fn()
		};
	}
}));
jest.mock('@/core/hooks/timer/use-breaks-allowed', () => ({ useBreaksAllowed: () => false }));
jest.mock('@/core/lib/helpers/cookies', () => ({
	getTenantIdCookie: () => 'tenant',
	getOrganizationIdCookie: () => 'organization'
}));
jest.mock('./use-work-diary-week', () => ({
	useWorkDiaryWeek: (scope: unknown) => {
		mockWeekRead(scope);
		return { hasLogs: true, isError: false, isUpdating: false, source: { ownEmployeeId: ME }, refetch: jest.fn() };
	}
}));
jest.mock('@/core/lib/utils/dashboards/team', () => ({ timesheetPathOf: () => '/reports/timesheet/user' }));
jest.mock('@/core/hooks/organizations/teams/use-team-member', () => ({
	useIsMemberManager: () => ({ isTeamManager: false })
}));
jest.mock('./use-work-diary-day', () => ({
	useWorkDiaryDay: (scope: unknown) => {
		mockDayRead(scope);
		return { activities: [], isLoading: false, isError: false };
	}
}));
jest.mock('@/core/hooks/daily-plans/use-employee-daily-plans', () => ({
	useEmployeeDailyPlans: () => ({
		employeeDailyPlans: { items: [] },
		loadEmployeeDailyPlans: jest.fn(),
		isLoading: false
	})
}));

import { useWorkDiaryPage } from './use-work-diary-page';

/** Sunday noon in Tokyo, still Saturday 22:00 in New York, this file's browser zone. */
const NOW = new Date('2026-11-22T03:00:00.000Z');
const SATURDAY = '2026-11-21';
const SUNDAY = '2026-11-22';

function logOf(id: string, startedAt: string, stoppedAt: string): ITimeLog {
	const seconds = (new Date(stoppedAt).getTime() - new Date(startedAt).getTime()) / 1000;
	return { id, employeeId: ME, startedAt, stoppedAt, duration: seconds, isRunning: false } as unknown as ITimeLog;
}

/** Her Tokyo Sunday: 44 minutes from 10:39, 6 minutes from 16:03 (Saturday 20:39 and Sunday 02:03 in New York). */
const SUNDAY_LOGS = [
	logOf('morning', '2026-11-22T01:39:00.000Z', '2026-11-22T02:23:00.000Z'),
	logOf('afternoon', '2026-11-22T07:03:00.000Z', '2026-11-22T07:09:00.000Z')
];

describe('useWorkDiaryPage with a profile zone the browser is not in (#5725)', () => {
	beforeAll(() => {
		jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'queueMicrotask', 'setTimeout', 'clearTimeout'] });
	});

	afterAll(() => {
		jest.useRealTimers();
	});

	beforeEach(() => {
		mockSearch = '';
		mockLogs = SUNDAY_LOGS;
		mockProfileZone = 'Asia/Tokyo (UTC +09:00)';
	});

	it("opens on her Sunday, today in Tokyo, with the 50 minutes on it, read in the profile's zone", () => {
		const { result } = renderHook(() => useWorkDiaryPage());

		expect(result.current.dayKey).toBe(SUNDAY);
		expect(result.current.isToday).toBe(true);
		expect(result.current.shownDay.trackedSeconds).toBe(50 * MINUTE);
		expect([...result.current.trackedKeys]).toEqual([SUNDAY]);
		expect(mockLogsRead).toHaveBeenLastCalledWith(expect.objectContaining({ timeZone: 'Asia/Tokyo' }));
		expect(mockDayRead).toHaveBeenLastCalledWith(expect.objectContaining({ zone: 'Asia/Tokyo' }));
		expect(mockWeekRead).toHaveBeenLastCalledWith(expect.objectContaining({ timeZone: 'Asia/Tokyo' }));
	});

	it("links today's diary without a day, and Saturday with one, by the profile's calendar", () => {
		const { result } = renderHook(() => useWorkDiaryPage());

		act(() => result.current.pickDay(new Date(2026, 10, 22)));
		expect(mockReplace).toHaveBeenLastCalledWith('/work-diary', { scroll: false });

		act(() => result.current.pickDay(new Date(2026, 10, 21)));
		expect(mockReplace).toHaveBeenLastCalledWith(`/work-diary?date=${SATURDAY}`, { scroll: false });
	});

	it("keeps the browser's days for a profile without a zone", () => {
		mockProfileZone = null;
		const { result } = renderHook(() => useWorkDiaryPage());

		expect(result.current.dayKey).toBe(SATURDAY);
		expect(result.current.shownDay.trackedSeconds).toBe(44 * MINUTE);
		expect(mockLogsRead).toHaveBeenLastCalledWith(expect.objectContaining({ timeZone: 'America/New_York' }));
		expect(mockDayRead).toHaveBeenLastCalledWith(expect.objectContaining({ zone: null }));
	});
});
