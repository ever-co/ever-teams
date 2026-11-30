/** @jest-environment jsdom */

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { createStore, Provider } from 'jotai';
import type { PropsWithChildren } from 'react';
import type { Period } from '@/core/lib/utils/dashboard-period';
import { rowIdentityOfTask } from '@/core/lib/utils/dashboards/timesheet-sheet-edit';
import { localDayKeyOf } from '@/core/lib/utils/dashboard-export';
import {
	emptySheetMemberOf,
	rowIdentityOfLog,
	sheetRowKeyFor,
	type SheetDay
} from '@/core/lib/utils/dashboards/timesheets';
import { ETimeLogType } from '@/core/types/generics/enums/timer';
import type { ITimeLog } from '@/core/types/interfaces/timer/time-log/time-log';
import type { TOrganization } from '@/core/types/schemas/organization/organization.schema';
import type { TOrganizationProject } from '@/core/types/schemas/organization/organization-project.schema';
import type { TTask } from '@/core/types/schemas/task/task.schema';

const mockPermissions = jest.fn();
const mockProjects = jest.fn();
const mockGetTimeLogs = jest.fn();
const mockCreateTimesheetFrom = jest.fn();

jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
jest.mock('sonner', () => {
	const toast = Object.assign(jest.fn(), { error: jest.fn(), success: jest.fn() });
	return { toast };
});
jest.mock('@/core/services/client/api/timesheets/time-log.service', () => ({
	timeLogService: {
		getTimeLogs: (...args: unknown[]) => mockGetTimeLogs(...args),
		createTimesheetFrom: (...args: unknown[]) => mockCreateTimesheetFrom(...args)
	}
}));
jest.mock('@/core/hooks/organizations/projects/use-organization-projects-query', () => ({
	useOrganizationProjectsQuery: () => ({ organizationProjects: mockProjects() })
}));
jest.mock('@/core/hooks/roles/use-my-role-permissions-query', () => ({
	useMyRolePermissionsQuery: () => mockPermissions()
}));

import { currentOrganizationState } from '@/core/stores/user/user-organizations';
import { type SheetEditingSource, useSheetEditing } from './use-sheet-editing';
import { useTimesheetSheet } from './use-timesheet-sheet';

const period: Period = { from: new Date(2024, 0, 8), to: new Date(2024, 0, 14) };

const NO_PROJECTS: TOrganizationProject[] = [];

const VIEWER = emptySheetMemberOf('viewer', 'Viewer', null);
const TEAMMATE = emptySheetMemberOf('teammate', 'Teammate', null);

function sourceOf(overrides: Partial<SheetEditingSource>): SheetEditingSource {
	return {
		ownEmployeeId: 'viewer',
		hasOrganizationRole: false,
		period,
		periodLogs: [],
		hasPeriodLogs: true,
		isFiltered: false,
		tenantId: 'tenant',
		organizationId: 'organization',
		userTimeZone: 'UTC',
		...overrides
	};
}

function organizationOf(overrides: Partial<TOrganization>): TOrganization {
	return { id: 'organization', allowManualTime: true, ...overrides } as TOrganization;
}

interface Scenario {
	source: SheetEditingSource;
	member: typeof VIEWER;
	organization: TOrganization | null;
}

function renderEditing(scenario: Scenario) {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	const store = createStore();
	store.set(currentOrganizationState, scenario.organization);
	const members = [scenario.member];
	const wrapper = ({ children }: PropsWithChildren) => (
		<Provider store={store}>
			<QueryClientProvider client={client}>{children}</QueryClientProvider>
		</Provider>
	);
	const { result } = renderHook(
		() => {
			const sheet = useTimesheetSheet(scenario.source.periodLogs, period, members);
			return useSheetEditing(scenario.source, sheet);
		},
		{ wrapper }
	);
	return result.current;
}

function renderSheetLock(scenario: Scenario) {
	return renderEditing(scenario).sheetLock;
}

describe('useSheetEditing', () => {
	beforeEach(() => {
		window.localStorage.clear();
		mockPermissions.mockReturnValue({ myPermissions: ['ALLOW_MANUAL_TIME'], isLoading: false });
		mockProjects.mockReturnValue(NO_PROJECTS);
	});

	it("opens the viewer's own sheet when their role may add manual time", () => {
		const lock = renderSheetLock({ source: sourceOf({}), member: VIEWER, organization: organizationOf({}) });

		expect(lock).toBe('none');
	});

	it('keeps the sheet read only without the manual time permission', () => {
		mockPermissions.mockReturnValue({ myPermissions: ['TIME_TRACKER'], isLoading: false });

		const lock = renderSheetLock({ source: sourceOf({}), member: VIEWER, organization: organizationOf({}) });

		expect(lock).toBe('permission');
	});

	it('keeps the sheet read only when the organization turns manual time off', () => {
		const organization = organizationOf({ allowManualTime: false });

		const lock = renderSheetLock({ source: sourceOf({}), member: VIEWER, organization });

		expect(lock).toBe('manualTimeOff');
	});

	it("opens another member's sheet to an organization role only", () => {
		const organization = organizationOf({});
		const asMember = renderSheetLock({ source: sourceOf({}), member: TEAMMATE, organization });
		const asAdmin = renderSheetLock({
			source: sourceOf({ hasOrganizationRole: true }),
			member: TEAMMATE,
			organization
		});

		expect(asMember).toBe('permission');
		expect(asAdmin).toBe('none');
	});

	it("stays closed until the period's logs and the permissions are read, and under a filter", () => {
		const organization = organizationOf({});
		const withoutLogs = renderSheetLock({
			source: sourceOf({ hasPeriodLogs: false }),
			member: VIEWER,
			organization
		});
		const filtered = renderSheetLock({ source: sourceOf({ isFiltered: true }), member: VIEWER, organization });
		mockPermissions.mockReturnValue({ myPermissions: [], isLoading: true });
		const withoutPermissions = renderSheetLock({ source: sourceOf({}), member: VIEWER, organization });

		expect(withoutLogs).toBe('loading');
		expect(filtered).toBe('filtered');
		expect(withoutPermissions).toBe('loading');
	});

	it('names a row added before the projects were read, and bills it, as its project says once they are', () => {
		const task = { id: 'task', projectId: 'project', title: 'Landing page' } as TTask;
		const addedEarly = rowIdentityOfTask(task, undefined, 'team');
		const drafts = { 'viewer:2024-01-08:2024-01-14': [addedEarly] };
		window.localStorage.setItem('timesheets-sheet-draft-rows', JSON.stringify(drafts));
		const project = { id: 'project', name: 'Website', billable: true } as TOrganizationProject;
		mockProjects.mockReturnValue([project]);

		const editing = renderEditing({ source: sourceOf({}), member: VIEWER, organization: organizationOf({}) });

		expect(addedEarly).toMatchObject({ projectName: null, isBillable: false });
		expect(editing.draftRows).toEqual([
			expect.objectContaining({ key: addedEarly.key, projectName: 'Website', isBillable: true })
		]);
	});
	it('hides a billable draft stored under its older key once its time is saved, so no empty copy can change it', () => {
		const saved = {
			id: 'saved',
			employeeId: 'viewer',
			projectId: 'project',
			taskId: null,
			isBillable: true,
			logType: ETimeLogType.MANUAL,
			startedAt: new Date(2024, 0, 8, 9),
			stoppedAt: new Date(2024, 0, 8, 11),
			duration: 7200
		} as unknown as ITimeLog;
		// Stored before rows carried their Billable state: the key has no Billable part, the row is billable
		const olderDraft = { ...rowIdentityOfLog(saved), key: sheetRowKeyFor('project', null) };
		const drafts = { 'viewer:2024-01-08:2024-01-14': [olderDraft] };
		window.localStorage.setItem('timesheets-sheet-draft-rows', JSON.stringify(drafts));

		const editing = renderEditing({
			source: sourceOf({ periodLogs: [saved] }),
			member: VIEWER,
			organization: organizationOf({})
		});

		expect(olderDraft.key).not.toBe(rowIdentityOfLog(saved).key);
		expect(editing.draftRows).toEqual([]);
	});

	it('reads the saved time with its labels before a write, so a labelled row finds its own entries (#5368)', async () => {
		const meeting = { id: 'label-meeting', name: 'meeting' };
		const saved = {
			id: 'typed',
			employeeId: 'viewer',
			projectId: 'project',
			taskId: 'task',
			logType: ETimeLogType.MANUAL,
			startedAt: new Date(2024, 0, 8, 9),
			stoppedAt: new Date(2024, 0, 8, 10),
			duration: 3600,
			tags: [meeting]
		} as unknown as ITimeLog;
		// The API states an entry's labels only when the read asks for them
		mockGetTimeLogs.mockImplementation(async ({ withEntryLabels }: { withEntryLabels?: boolean }) => [
			withEntryLabels ? saved : { ...saved, tags: undefined }
		]);
		const editing = renderEditing({
			source: sourceOf({ periodLogs: [saved], withEntryLabels: true }),
			member: VIEWER,
			organization: organizationOf({})
		});
		const monday = new Date(2024, 0, 8);
		const day: SheetDay = { key: localDayKeyOf(monday), date: monday, isToday: false, isWeekend: false };

		let outcome: unknown;
		await act(async () => {
			outcome = await editing.writes.commitCell(rowIdentityOfLog(saved), day, 3600);
		});

		// The hour the row shows is the hour saved under its label: nothing is added on top of it
		expect(outcome).toBe('unchanged');
		expect(mockCreateTimesheetFrom).not.toHaveBeenCalled();
		expect(mockGetTimeLogs).toHaveBeenCalledWith(expect.objectContaining({ withEntryLabels: true }));
	});

	it("reads the saved time over the profile's days before a write, the days new time is placed on (#5725)", async () => {
		mockGetTimeLogs.mockResolvedValue([]);
		const monday = new Date(2024, 0, 8);
		const day: SheetDay = { key: localDayKeyOf(monday), date: monday, isToday: false, isWeekend: false };
		const identity = rowIdentityOfTask({ id: 'task', title: 'Task', projectId: null } as TTask, undefined, null);

		const inProfileZone = renderEditing({
			source: sourceOf({ dayZone: 'Asia/Tokyo' }),
			member: VIEWER,
			organization: organizationOf({})
		});
		await act(async () => {
			await inProfileZone.writes.commitCell(identity, day, 3600);
		});
		expect(mockGetTimeLogs).toHaveBeenLastCalledWith(expect.objectContaining({ timeZone: 'Asia/Tokyo' }));

		const withoutProfileZone = renderEditing({
			source: sourceOf({}),
			member: VIEWER,
			organization: organizationOf({})
		});
		await act(async () => {
			await withoutProfileZone.writes.commitCell(identity, day, 3600);
		});
		const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
		expect(mockGetTimeLogs).toHaveBeenLastCalledWith(expect.objectContaining({ timeZone: browserZone }));
	});
});
