// cspell:ignore Showable
'use client';

import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { IS_DEMO_MODE } from '@/core/constants/config/constants';
import { ILicenceSummary, isShowable } from '@/core/lib/licence/licence-suggestions';
import { isTenantAdminRole } from '@/core/lib/utils/roles';
import { queryKeys } from '@/core/query/keys';
import { licenceSummaryService } from '@/core/services/client/api/licence/licence-summary.service';
import { useReactiveAccessTokenCookie } from '../auth/use-reactive-access-token-cookie';
import { useUserQuery } from '../queries/user-user.query';

/** How long an answer is trusted before it is asked again. */
export const LICENCE_SUMMARY_STALE_MS = 5 * 60 * 1000;

export interface LicenceSummaryReading {
	/** The signed-in administrator: dismissals are theirs alone. */
	userId: string;
	summary: ILicenceSummary;
}

/**
 * The licence suggestions of this workspace, for the people who run it and nobody else.
 *
 * Asked only for a signed-in workspace administrator (the ADMIN and SUPER_ADMIN roles), never on a demo
 * deployment. For everyone else no request is made at all. The answer is `null` whenever there is nothing to
 * show: a deployment Ever operates, an API without the route, a refusal, a network error.
 *
 * It only reports. Nothing reads it to refuse, disable or limit anything.
 */
export function useLicenceSummary(): LicenceSummaryReading | null {
	const { data: user } = useUserQuery();
	const accessToken = useReactiveAccessTokenCookie();
	const userId = user?.id ?? null;
	const tenantId = user?.tenantId ?? null;
	const isAdmin = isTenantAdminRole(user?.role?.name);
	const enabled = Boolean(userId && accessToken) && isAdmin && !IS_DEMO_MODE;

	const { data } = useQuery({
		queryKey: queryKeys.licence.summary(tenantId, userId),
		queryFn: ({ signal }) => licenceSummaryService.read(signal),
		enabled,
		staleTime: LICENCE_SUMMARY_STALE_MS,
		retry: false,
		refetchOnWindowFocus: false,
		refetchOnReconnect: false
	});

	return useMemo(() => {
		if (!enabled || !userId || !isShowable(data)) return null;
		return { userId, summary: data };
	}, [enabled, userId, data]);
}
