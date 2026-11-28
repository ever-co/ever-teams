import { signupZoneNameOf } from './signup-time-zone';

describe('signupZoneNameOf (#5687)', () => {
	it.each([
		['Europe/Berlin (UTC +01:00)', 'Europe/Berlin'],
		['America/New York (UTC -05:00)', 'America/New_York'],
		['Asia/Kolkata (UTC +05:30)', 'Asia/Kolkata'],
		['America/Port of_Spain (UTC -04:00)', 'America/Port_of_Spain'],
		['America/Argentina/Buenos Aires (UTC -03:00)', 'America/Argentina/Buenos_Aires'],
		['Europe/Berlin', 'Europe/Berlin'],
		['UTC', 'UTC']
	])('reads %p as the zone %p', (sentValue, zone) => {
		expect(signupZoneNameOf(sentValue)).toBe(zone);
	});

	it.each([
		[''],
		['   '],
		['Not/AZone (UTC +01:00)'],
		['(UTC +01:00)'],
		[undefined],
		[null],
		[42],
		[{}],
		['A'.repeat(80)]
	])('reads %p as no zone', (sentValue) => {
		expect(signupZoneNameOf(sentValue)).toBeNull();
	});
});
