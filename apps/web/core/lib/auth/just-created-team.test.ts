import { forgetTeamJustCreated, isTeamJustCreated, noteTeamJustCreated } from './just-created-team';

const NOON = Date.parse('2026-11-29T12:00:00.000Z');

describe('the team this tab just created (#5686)', () => {
	afterEach(() => forgetTeamJustCreated());

	it('is the team created a moment ago', () => {
		noteTeamJustCreated('team-juniper', NOON);

		expect(isTeamJustCreated('team-juniper', NOON + 2_000)).toBe(true);
	});

	it('is no other team', () => {
		noteTeamJustCreated('team-juniper', NOON);

		expect(isTeamJustCreated('team-cedar', NOON + 2_000)).toBe(false);
		expect(isTeamJustCreated('', NOON + 2_000)).toBe(false);
	});

	it('is no team once a list read after the creation had time to come back', () => {
		noteTeamJustCreated('team-juniper', NOON);

		expect(isTeamJustCreated('team-juniper', NOON + 60_000)).toBe(false);
	});

	it('is no team when this tab created none', () => {
		expect(isTeamJustCreated('team-juniper', NOON)).toBe(false);
	});
});
