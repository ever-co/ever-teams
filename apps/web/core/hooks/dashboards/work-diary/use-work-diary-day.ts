'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '@/core/query/keys';
import { statisticsService } from '@/core/services/client/api/timesheets/statistic.service';
import { getOrganizationIdCookie, getTenantIdCookie } from '@/core/lib/helpers/cookies';
import { localDayKeyOf } from '@/core/lib/utils/dashboard-export';
import { isLiveDayRange, liveQueryOptionsOf } from '@/core/lib/utils/dashboard-live';
import { diaryDayOf } from '@/core/lib/utils/dashboards/work-diary';
import type { TTimeSlotsData } from '@/core/types/schemas/timer/time-slot.schema';
import { useMemberDayActivities } from '@/core/hooks/dashboards/activity/use-member-day-activities';
import { dayOfInstantIn, dayStartIn, nextDayStartIn } from '@/core/lib/utils/zoned-time';

const STALE_TIME = 1000 * 60 * 3;
const GC_TIME = 1000 * 60 * 15;
const NO_SLOTS: TTimeSlotsData[] = [];

/** Gauzy returns another member's slots only to a manager of the team sent with the request. */
function teamIdsOf(isOwn: boolean, teamId: string | null) {
	if (isOwn) {
		return [];
	}
	if (!teamId) {
		return [];
	}
	return [teamId];
}

/**
 * One member's day in the work diary: the ten-minute slots with their screenshots and activity, and the app and site
 * entries recorded in them. Under the time-slot key family, so deleting a slot elsewhere refreshes it. Nothing is
 * read while `isEnabled` is false: the day is not on screen. The day is the one of `zone`, the profile's (#5725),
 * the browser's without one.
 */
export function useWorkDiaryDay({
	employeeId,
	isOwn,
	teamId,
	day,
	isEnabled = true,
	zone = null
}: Readonly<{
	employeeId: string | null;
	isOwn: boolean;
	teamId: string | null;
	day: Date;
	isEnabled?: boolean;
	zone?: string | null;
}>) {
	const tenantId = getTenantIdCookie();
	const organizationId = getOrganizationIdCookie();
	const dayKey = localDayKeyOf(day);
	const teamIds = useMemo(() => teamIdsOf(isOwn, teamId), [isOwn, teamId]);
	const hasScope = Boolean(tenantId) && Boolean(organizationId);
	const hasMember = Boolean(employeeId);
	const canRead = hasScope && hasMember;
	const isReady = canRead && isEnabled;
	const isLive = isLiveDayRange(dayKey, dayKey, dayOfInstantIn(new Date(), zone));
	const slotsQuery = useQuery({
		queryKey: [
			...queryKeys.timer.timeSlots.all,
			'work-diary',
			tenantId,
			organizationId,
			employeeId,
			dayKey,
			teamIds,
			zone
		],
		queryFn: async () => {
			const entries = await statisticsService.getTimeSlotsStatistics({
				employeeId: employeeId ?? '',
				teamIds,
				todayStart: dayStartIn(day, zone),
				todayEnd: new Date(nextDayStartIn(day, zone).getTime() - 1)
			});
			const memberEntry = entries.find((entry) => entry.id === employeeId);
			return memberEntry?.timeSlots ?? NO_SLOTS;
		},
		enabled: isReady,
		staleTime: STALE_TIME,
		gcTime: GC_TIME,
		...liveQueryOptionsOf(isLive)
	});
	const slots = slotsQuery.data ?? NO_SLOTS;
	const diary = useMemo(() => diaryDayOf(slots, day, zone), [day, slots, zone]);
	const apps = useMemberDayActivities({ employeeId, day, isEnabled, zone });
	return {
		diary,
		activities: apps.activities,
		isAppsLoading: apps.isLoading,
		// A failed read of the apps and sites is said as such, with a retry, never as a day with none recorded
		isAppsError: apps.isError,
		refetchApps: apps.refetch,
		isLoading: slotsQuery.isPending && isReady,
		isError: slotsQuery.isError,
		refetch: slotsQuery.refetch
	};
}
