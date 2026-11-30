'use client';

import { useMemo } from 'react';
import { useUserQuery } from '@/core/hooks/queries/user-user.query';
import { profileTimeZoneOf } from '@/core/lib/utils/settings-time-zone';

/**
 * The zone Timesheets, My week and the Work diary count the signed-in person's days in: the one their profile names,
 * or null for the browser's own days when the profile has none (#5725).
 */
export function useDayTimeZone(): string | null {
	const { data: user } = useUserQuery();
	const storedZone = user?.timeZone;
	return useMemo(() => profileTimeZoneOf(storedZone), [storedZone]);
}
