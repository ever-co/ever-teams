'use client';

import { useCallback, useMemo, useState } from 'react';
import { useAtomValue } from 'jotai';
import { parseISO } from 'date-fns';
import { useCalendarLogs } from '@/core/hooks/calendar/use-calendar-logs';
import { useUserQuery } from '@/core/hooks/queries/user-user.query';
import { useProjectClientRates } from '@/core/hooks/organizations/rates/use-project-client-rates';
import { useBillingOrganization } from '@/core/hooks/organizations/rates/use-billing-organization';
import { useKeptClientRates } from '@/core/hooks/organizations/rates/use-kept-client-rates';
import { useMyRolePermissionsQuery } from '@/core/hooks/roles/use-my-role-permissions-query';
import { useDayTimeZone } from '@/core/hooks/settings/use-day-time-zone';
import { linePriceOf } from '@/core/lib/utils/invoices';
import { defaultBillRateOf, holdsRateAdminPermission } from '@/core/lib/utils/rates';
import { durationRoundingRuleOf } from '@/core/lib/utils/duration-rounding';
import { NO_BILLABLE_FIGURES, type BillableFigures } from '@/core/lib/utils/dashboards/time-activity';
import { currentOrganizationState } from '@/core/stores/user/user-organizations';
import { getOrganizationIdCookie, getTenantIdCookie } from '@/core/lib/helpers/cookies';
import { getDefaultTimezone } from '@/core/lib/helpers/date-and-time';
import type { CalendarView } from '@/core/lib/utils/calendar-view';
import { dayKeyOfInstantIn } from '@/core/lib/utils/zoned-time';
import { type Period, presetOfPeriod, type WeekStart } from '@/core/lib/utils/dashboard-period';
import { useWorkspaceWeekStart } from '@/core/hooks/common/use-workspace-week-start';
import {
	billableProjectIdsOfEntries,
	hasBilledTime,
	dailyLimitSecondsOf,
	DEFAULT_MY_WEEK_PERIOD,
	isWeekPeriod,
	keptPriceOfEntryOf,
	MY_WEEK_PERIODS,
	type MyWeekEntry,
	type MyWeekPeriodKey,
	myWeekDaysOf,
	myWeekBillableOf,
	myWeekEntriesOf,
	myWeekFiguresOf,
	myWeekPeriodOf,
	myWeekProjectsOf,
	myWeekTargetOf,
	projectsInMinutesOf,
	RECENT_ENTRY_COUNT,
	weeklyLimitSecondsOf
} from '@/core/lib/utils/dashboards/my-week';

const NO_ENTRIES: MyWeekEntry[] = [];

function calendarViewOf(key: MyWeekPeriodKey): CalendarView {
	if (isWeekPeriod(key)) {
		return 'week';
	}
	return 'month';
}

/** Running entries end at the time of the read that returned them, so they grow with each live read. */
function readTimeOf(dataUpdatedAt: number) {
	if (dataUpdatedAt > 0) {
		return new Date(dataUpdatedAt);
	}
	return new Date();
}

/** The period the figures come from: the picked one, or the previous one kept on screen while the next loads. */
function shownPeriodOf(picked: Period, loaded: Period | undefined, isPlaceholder: boolean): Period {
	if (!loaded) {
		return picked;
	}
	if (!isPlaceholder) {
		return picked;
	}
	return loaded;
}

/** What the person's own billable time bills, for a role that may read the client rates it is priced at. */
export interface MyWeekBillable {
	isOffered: boolean;
	figures: BillableFigures;
	isPending: boolean;
	isError: boolean;
	/** Reads again what failed: the project rates, and the organization once its read failed. */
	retry: () => void;
}

function isPeriodKey(value: string | null): value is MyWeekPeriodKey {
	const keys: ReadonlyArray<string | null> = MY_WEEK_PERIODS;
	return keys.includes(value);
}

/** The preset the shown period is, counted from today in the profile's zone, where the picked one was (#5725). */
function shownKeyOf(
	shownPeriod: Period,
	pickedKey: MyWeekPeriodKey,
	weekStartsOn: WeekStart,
	today: Date
): MyWeekPeriodKey {
	const matchingKey = presetOfPeriod(shownPeriod, MY_WEEK_PERIODS, weekStartsOn, today);
	if (isPeriodKey(matchingKey)) {
		return matchingKey;
	}
	return pickedKey;
}

/**
 * The signed-in person's own week, last week or month. There is no member to pick: the one request of a period always
 * asks for the signed-in member's employee id, on the time-log list the Work diary and the Calendar read (the same
 * cache for the same days), and the weekly limit is the one of their own employee profile.
 */
export function useMyWeekPage() {
	const { data: user } = useUserQuery();
	const tenantId = getTenantIdCookie();
	const organizationId = getOrganizationIdCookie();
	// The days are the profile's, as on Timesheets, whatever zone the browser is in (#5725)
	const dayZone = useDayTimeZone();
	const timeZone = useMemo(() => dayZone ?? getDefaultTimezone(), [dayZone]);
	const [periodKey, setPeriodKey] = useState<MyWeekPeriodKey>(DEFAULT_MY_WEEK_PERIOD);

	const now = new Date();
	const todayKey = dayKeyOfInstantIn(now, dayZone);
	const today = useMemo(() => parseISO(todayKey), [todayKey]);
	const weekStart = useWorkspaceWeekStart();
	const period = useMemo(() => myWeekPeriodOf(periodKey, today, weekStart), [periodKey, today, weekStart]);

	const employeeId: string | null = user?.employee?.id ?? null;
	const isUserReady = user !== undefined;
	const logsQuery = useCalendarLogs({
		tenantId,
		organizationId,
		employeeId,
		view: calendarViewOf(periodKey),
		anchor: period.from,
		range: period,
		timeZone,
		isEnabled: isUserReady
	});

	const result = logsQuery.data;
	const loadedPeriod = result?.request.range;
	const isPlaceholder = logsQuery.isPlaceholderData;
	const shownPeriod = useMemo(
		() => shownPeriodOf(period, loadedPeriod, isPlaceholder),
		[isPlaceholder, loadedPeriod, period]
	);
	const shownKey = shownKeyOf(shownPeriod, periodKey, weekStart, today);
	const dataUpdatedAt = logsQuery.dataUpdatedAt;
	const resultLogs = result?.logs;

	const entries = useMemo(() => {
		if (!resultLogs) {
			return NO_ENTRIES;
		}
		const readTime = readTimeOf(dataUpdatedAt);
		return myWeekEntriesOf(resultLogs, shownPeriod, employeeId, readTime, dayZone);
	}, [dataUpdatedAt, dayZone, employeeId, resultLogs, shownPeriod]);

	const days = useMemo(() => myWeekDaysOf(shownPeriod, entries, today), [entries, shownPeriod, today]);
	const figures = useMemo(() => myWeekFiguresOf(entries, days), [days, entries]);
	const projects = useMemo(() => {
		const exactProjects = myWeekProjectsOf(entries);
		return projectsInMinutesOf(exactProjects);
	}, [entries]);
	const recentEntries = useMemo(() => entries.slice(0, RECENT_ENTRY_COUNT), [entries]);

	const { myPermissions, isLoaded: arePermissionsLoaded } = useMyRolePermissionsQuery();
	// The amount is priced at client rates: only a role that may read them sees it, as on Time & activity
	const readsBillable = arePermissionsLoaded && holdsRateAdminPermission(myPermissions);
	const billableProjectIds = useMemo(() => billableProjectIdsOfEntries(entries), [entries]);
	const projectRates = useProjectClientRates(billableProjectIds, readsBillable);
	const { ratesByProject } = projectRates;
	// The rates each entry kept, with a project or without: an hour is billed at the price it was worked at, as a
	// draft invoice bills it
	const keptRange = useMemo(() => {
		if (!employeeId) {
			return null;
		}
		return { ...shownPeriod, timeZone, employeeIds: [employeeId] };
	}, [employeeId, shownPeriod, timeZone]);
	const billsTime = useMemo(() => hasBilledTime(entries), [entries]);
	const readsKeptRates = readsBillable && billsTime;
	const keptRates = useKeptClientRates(keptRange, readsKeptRates);
	const { keptById } = keptRates;
	// The default rate, the currency and the rounding rule price the amount too: it waits for them
	const billingOrganization = useBillingOrganization(readsBillable);
	const organization = useAtomValue(currentOrganizationState);
	const ownRate = user?.employee;
	const billableFigures = useMemo(() => {
		if (!readsBillable) {
			return NO_BILLABLE_FIGURES;
		}
		const defaultRate = defaultBillRateOf(organization);
		// Billed as an invoice bills it: each entry rounded by the workspace's rule (#5279)
		const roundingRule = durationRoundingRuleOf(organization);
		const organizationCurrency = organization?.currency ?? null;
		const priceOf = (projectId: string | null) =>
			linePriceOf({
				employeeId: employeeId ?? '',
				projectRates: ratesByProject.get(projectId ?? ''),
				projectCurrency: null,
				employeeRate: ownRate,
				organizationCurrency,
				defaultRate
			});
		const keptPriceOf = keptPriceOfEntryOf(keptById, organizationCurrency, defaultRate);
		return myWeekBillableOf(entries, priceOf, roundingRule, keptPriceOf);
	}, [employeeId, entries, keptById, organization, ownRate, ratesByProject, readsBillable]);
	const { refetch: refetchProjectRates } = projectRates;
	const { retry: retryBillingOrganization } = billingOrganization;
	const { refetch: refetchKeptRates } = keptRates;
	const retryBillable = useCallback(() => {
		refetchProjectRates();
		retryBillingOrganization();
		refetchKeptRates();
	}, [refetchKeptRates, refetchProjectRates, retryBillingOrganization]);
	const billable = useMemo<MyWeekBillable>(
		() => ({
			isOffered: readsBillable,
			figures: billableFigures,
			isPending: projectRates.isLoading || billingOrganization.isPending || keptRates.isLoading,
			isError: projectRates.hasFailed || billingOrganization.isError || keptRates.hasFailed,
			retry: retryBillable
		}),
		[
			billableFigures,
			billingOrganization.isError,
			billingOrganization.isPending,
			keptRates.hasFailed,
			keptRates.isLoading,
			projectRates.hasFailed,
			projectRates.isLoading,
			readsBillable,
			retryBillable
		]
	);

	const weeklyLimitSeconds = weeklyLimitSecondsOf(user?.employee?.reWeeklyLimit);
	const dailyLimitSeconds = dailyLimitSecondsOf(weeklyLimitSeconds);
	const trackedSeconds = figures.trackedSeconds;
	const target = useMemo(
		() => myWeekTargetOf(shownKey, weeklyLimitSeconds, trackedSeconds),
		[shownKey, trackedSeconds, weeklyLimitSeconds]
	);

	const hasData = result !== undefined;
	const hasEmployee = Boolean(employeeId);
	const isMemberUnknown = isUserReady && !hasEmployee;
	const showsError = logsQuery.isError && !hasData;
	const isWaitingForData = hasEmployee && !hasData && !showsError;
	const isLoading = !isUserReady || isWaitingForData;
	const isUpdating = logsQuery.isFetching && hasData;
	const isEmpty = hasData && entries.length === 0;

	const refetchLogs = logsQuery.refetch;
	// The entries a refresh brings are priced at the rates they kept: those are read again with them
	const refetch = useCallback(() => {
		void refetchLogs();
		if (readsKeptRates) {
			refetchKeptRates();
		}
	}, [readsKeptRates, refetchKeptRates, refetchLogs]);

	return {
		periodKey,
		pickPeriod: setPeriodKey,
		shownKey,
		shownPeriod,
		days,
		figures,
		billable,
		target,
		weeklyLimitSeconds,
		dailyLimitSeconds,
		projects,
		recentEntries,
		dayZone,
		entryCount: entries.length,
		isMemberUnknown,
		isLoading,
		showsError,
		isUpdating,
		isEmpty,
		refetch
	};
}

export type MyWeekPageState = ReturnType<typeof useMyWeekPage>;
