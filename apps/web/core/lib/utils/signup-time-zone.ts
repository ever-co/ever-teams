import { zoneNameOf } from './settings-time-zone';

const MAX_ZONE_NAME_LENGTH = 64;

function isKnownZone(zone: string): boolean {
	try {
		new Intl.DateTimeFormat('en-US', { timeZone: zone });
		return true;
	} catch {
		return false;
	}
}

/**
 * The zone's name behind the label the sign-up form sends ("America/New York (UTC -05:00)"). The runtime decides what a
 * zone is: its list names `Asia/Calcutta` where a browser in India sends `Asia/Kolkata`.
 */
export function signupZoneNameOf(sentValue: unknown): string | null {
	if (typeof sentValue !== 'string') {
		return null;
	}
	const beforeOffset = zoneNameOf(sentValue);
	if (!beforeOffset) {
		return null;
	}
	const zone = beforeOffset.replace(/\s+/g, '_');
	if (zone.length > MAX_ZONE_NAME_LENGTH) {
		return null;
	}
	if (!isKnownZone(zone)) {
		return null;
	}
	return zone;
}
