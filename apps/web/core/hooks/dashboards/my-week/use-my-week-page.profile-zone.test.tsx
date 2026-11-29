/** @jest-environment <rootDir>/test/environments/jsdom-west-of-utc.ts */
import type { PropsWithChildren } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ITimeLog } from '@/core/types/interfaces/timer/time-log/time-log';

const ME = 'employee-marta';
const MINUTE = 60;

const mockGetTimeLogs = jest.fn();
let mockUser: unknown;

jest.mock('@/core/services/client/api/timesheets/time-log.service', () => ({
	timeLogService: { getTimeLogs: (...args: unknown[]) => mockGetTimeLogs(...args) }
}));
jest.mock('@/core/hooks/queries/user-user.query', () => ({ useUserQuery: () => ({ data: mockUser }) }));
jest.mock('@/core/hooks/roles/use-my-role-permissions-query', () => ({
	useMyRolePermissionsQuery: () => ({ myPermissions: [], isLoaded: true })
}));
jest.mock('@/core/hooks/auth/use-current-organization', () => ({
	useGetCurrentOrganization: () => ({ isError: false, refetch: jest.fn() })
}));
jest.mock('@/core/lib/helpers/cookies', () => ({
	getTenantIdCookie: () => 'tenant-1',
	getOrganizationIdCookie: () => 'organization-1'
}));

import { useMyWeekPage } from './use-my-week-page';

interface TimeLogsRequest {
	startDate: string;
	endDate: string;
	timeZone: string;
}

/** Sunday noon in Tokyo, still Saturday 22:00 in New York, this file's browser zone. */
const NOW = new Date('2026-11-22T03:00:00.000Z');
const SATURDAY = '2026-11-21';
const SUNDAY = '2026-11-22';

const REAL_TIMERS = [
	'hrtime',
	'nextTick',
	'performance',
	'queueMicrotask',
	'requestAnimationFrame',
	'cancelAnimationFrame',
	'requestIdleCallback',
	'cancelIdleCallback',
	'setImmediate',
	'clearImmediate',
	'setInterval',
	'clearInterval',
	'setTimeout',
	'clearTimeout'
] as const;

function logOf(id: string, startedAt: string, stoppedAt: string): ITimeLog {
	const seconds = (new Date(stoppedAt).getTime() - new Date(startedAt).getTime()) / 1000;
	return { id, employeeId: ME, startedAt, stoppedAt, duration: seconds, isRunning: false } as unknown as ITimeLog;
}

/** Her Tokyo Sunday: 44 minutes from 10:39, 6 minutes from 16:03 (Saturday 20:39 and Sunday 02:03 in New York). */
const SUNDAY_LOGS = [
	logOf('morning', '2026-11-22T01:39:00.000Z', '2026-11-22T02:23:00.000Z'),
	logOf('afternoon', '2026-11-22T07:03:00.000Z', '2026-11-22T07:09:00.000Z')
];

function renderMyWeek() {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	const wrapper = ({ children }: PropsWithChildren) => (
		<QueryClientProvider client={client}>{children}</QueryClientProvider>
	);
	return renderHook(() => useMyWeekPage(), { wrapper });
}

function secondsOfDay(days: ReadonlyArray<{ key: string; seconds: number }>, key: string) {
	return days.find((day) => day.key === key)?.seconds;
}

describe('useMyWeekPage with a profile zone the browser is not in (#5725)', () => {
	beforeAll(() => {
		jest.useFakeTimers({ now: NOW, doNotFake: [...REAL_TIMERS] });
	});

	afterAll(() => {
		jest.useRealTimers();
	});

	beforeEach(() => {
		mockGetTimeLogs.mockReset();
	});

	afterEach(() => {
		jest.setSystemTime(NOW);
	});

	it("reads the week in the profile's zone and puts her Tokyo Sunday on Sunday, today", async () => {
		mockUser = { id: 'user-marta', timeZone: 'Asia/Tokyo (UTC +09:00)', employee: { id: ME, reWeeklyLimit: 40 } };
		mockGetTimeLogs.mockResolvedValue(SUNDAY_LOGS);
		const { result } = renderMyWeek();

		await waitFor(() => expect(result.current.entryCount).toBe(2));

		const request = mockGetTimeLogs.mock.calls[0][0] as TimeLogsRequest;
		expect(request.timeZone).toBe('Asia/Tokyo');
		expect([request.startDate, request.endDate]).toEqual(['2026-11-15', '2026-11-23']);
		expect(secondsOfDay(result.current.days, SUNDAY)).toBe(50 * MINUTE);
		expect(secondsOfDay(result.current.days, SATURDAY)).toBe(0);
		expect(result.current.days.find((day) => day.isToday)?.key).toBe(SUNDAY);
		expect(result.current.figures.todaySeconds).toBe(50 * MINUTE);
	});

	it("keeps the browser's days and zone for a profile without one", async () => {
		mockUser = { id: 'user-marta', timeZone: null, employee: { id: ME, reWeeklyLimit: 40 } };
		mockGetTimeLogs.mockResolvedValue(SUNDAY_LOGS);
		const { result } = renderMyWeek();

		await waitFor(() => expect(result.current.entryCount).toBe(2));

		const request = mockGetTimeLogs.mock.calls[0][0] as TimeLogsRequest;
		expect(request.timeZone).toBe('America/New_York');
		expect(secondsOfDay(result.current.days, SATURDAY)).toBe(44 * MINUTE);
		expect(secondsOfDay(result.current.days, SUNDAY)).toBe(6 * MINUTE);
		expect(result.current.days.find((day) => day.isToday)?.key).toBe(SATURDAY);
	});

	it("names last week by the profile's calendar when the browser is still in the week before", async () => {
		// Monday 05:00 in Tokyo, still Sunday 15:00 in New York: the profile's last week is the browser's this week
		jest.setSystemTime(new Date('2026-11-22T20:00:00.000Z'));
		mockUser = { id: 'user-marta', timeZone: 'Asia/Tokyo (UTC +09:00)', employee: { id: ME, reWeeklyLimit: 40 } };
		mockGetTimeLogs.mockResolvedValue(SUNDAY_LOGS);
		const { result } = renderMyWeek();
		await waitFor(() => expect(result.current.isLoading).toBe(false));
		expect(result.current.shownKey).toBe('thisWeek');

		act(() => result.current.pickPeriod('lastWeek'));
		await waitFor(() => expect(result.current.entryCount).toBe(2));

		expect(result.current.shownKey).toBe('lastWeek');
		expect(secondsOfDay(result.current.days, SUNDAY)).toBe(50 * MINUTE);
	});
});
