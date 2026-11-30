import type { TOrganizationTeam } from '@/core/types/schemas/team/organization-team.schema';
import { teamOfTask } from './task-team';

function team(id: string): TOrganizationTeam {
	return { id, name: id, members: [] } as unknown as TOrganizationTeam;
}

function taskOf(...teamIds: string[]) {
	return { teams: teamIds.map((id) => ({ id })) } as never;
}

const PLATFORM = team('platform');
const MOBILE = team('mobile');
const ALL_TEAMS = [PLATFORM, MOBILE];

describe('teamOfTask (#5719)', () => {
	it("gives the task's own team when another team is active", () => {
		expect(teamOfTask(taskOf('platform'), MOBILE, ALL_TEAMS)).toBe(PLATFORM);
	});

	it('gives the active team when the task belongs to it', () => {
		expect(teamOfTask(taskOf('platform'), PLATFORM, ALL_TEAMS)).toBe(PLATFORM);
	});

	it('keeps the active team when the task belongs to several teams and one is the active one', () => {
		expect(teamOfTask(taskOf('mobile', 'platform'), PLATFORM, ALL_TEAMS)).toBe(PLATFORM);
		expect(teamOfTask(taskOf('platform', 'mobile'), MOBILE, ALL_TEAMS)).toBe(MOBILE);
	});

	it('gives the first team of the task that the user has when the active team is not one of them', () => {
		const other = team('other');

		expect(teamOfTask(taskOf('missing', 'platform'), other, [...ALL_TEAMS, other])).toBe(PLATFORM);
	});

	it('gives the active team for a task without a team', () => {
		expect(teamOfTask(taskOf(), MOBILE, ALL_TEAMS)).toBe(MOBILE);
		expect(teamOfTask({} as never, MOBILE, ALL_TEAMS)).toBe(MOBILE);
		expect(teamOfTask(undefined, MOBILE, ALL_TEAMS)).toBe(MOBILE);
	});

	it("gives the active team when the task's team is not among the user's teams", () => {
		expect(teamOfTask(taskOf('unknown'), MOBILE, ALL_TEAMS)).toBe(MOBILE);
	});

	it("gives the task's team when no team is active", () => {
		expect(teamOfTask(taskOf('platform'), null, ALL_TEAMS)).toBe(PLATFORM);
	});

	it('gives nothing when there is no active team and the task has none', () => {
		expect(teamOfTask(taskOf(), null, ALL_TEAMS)).toBeNull();
	});
});
