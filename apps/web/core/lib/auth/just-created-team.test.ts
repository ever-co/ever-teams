import {
	createdTeamMissingFrom,
	forgetTeamJustCreated,
	isTeamJustCreated,
	noteTeamJustCreated
} from './just-created-team';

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

describe('the record of the team just created, missing from a list', () => {
	const CEDAR = { id: 'team-cedar' };
	const JUNIPER = { id: 'team-juniper' };

	afterEach(() => forgetTeamJustCreated());

	it('is kept while a list read before the creation leaves it out', () => {
		noteTeamJustCreated('team-juniper', NOON);

		expect(createdTeamMissingFrom([CEDAR], [CEDAR, JUNIPER], 'team-juniper', NOON + 2_000)).toBe(JUNIPER);
		expect(createdTeamMissingFrom([], [JUNIPER], 'team-juniper', NOON + 2_000)).toBe(JUNIPER);
	});

	it('is not added again once the list holds it', () => {
		noteTeamJustCreated('team-juniper', NOON);

		expect(createdTeamMissingFrom([CEDAR, JUNIPER], [CEDAR, JUNIPER], 'team-juniper', NOON + 2_000)).toBeNull();
	});

	it('is not kept for a team not created here, nor after the window', () => {
		noteTeamJustCreated('team-juniper', NOON);

		expect(createdTeamMissingFrom([], [CEDAR], 'team-cedar', NOON + 2_000)).toBeNull();
		expect(createdTeamMissingFrom([CEDAR], [CEDAR, JUNIPER], 'team-juniper', NOON + 60_000)).toBeNull();
	});
});
