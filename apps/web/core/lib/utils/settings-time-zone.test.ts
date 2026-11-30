import { profileTimeZoneOf } from './settings-time-zone';

describe('profileTimeZoneOf', () => {
	it('reads the zone a profile stores, with or without its offset, and old spellings of it (#5725)', () => {
		expect(profileTimeZoneOf('Asia/Tokyo (UTC +09:00)')).toBe('Asia/Tokyo');
		expect(profileTimeZoneOf('America/Los_Angeles')).toBe('America/Los_Angeles');
		expect(profileTimeZoneOf('america/new york')).toBe('America/New_York');
		expect(profileTimeZoneOf('UTC')).toBe('UTC');
	});

	it('counts a missing value or one no zone answers to as no zone', () => {
		expect(profileTimeZoneOf(null)).toBeNull();
		expect(profileTimeZoneOf(undefined)).toBeNull();
		expect(profileTimeZoneOf('')).toBeNull();
		expect(profileTimeZoneOf('Mars/Olympus_Mons (UTC +00:00)')).toBeNull();
	});
});
