/**
 * The team this tab created a moment ago. Until a team list read after the creation comes back, the cached list does
 * not hold it, and a team missing from the list reads as a team removed (#5120): the tab would fall back to another
 * team and save it as the last one (#5686). For a short while, a list without it is a list read too early.
 */
const JUST_CREATED_WINDOW_MS = 60_000;

let justCreated: { id: string; at: number } | null = null;

export function noteTeamJustCreated(teamId: string, now: number = Date.now()): void {
	justCreated = { id: teamId, at: now };
}

/** Whether `teamId` is the team created a moment ago, which a team list read before its creation does not hold. */
export function isTeamJustCreated(teamId: string | null | undefined, now: number = Date.now()): boolean {
	if (!teamId || !justCreated) {
		return false;
	}
	const isSameTeam = justCreated.id === teamId;
	const isRecent = now - justCreated.at < JUST_CREATED_WINDOW_MS;
	return isSameTeam && isRecent;
}

/**
 * The record of the active team when this tab just created it and a list read before its creation leaves it out:
 * the list holds it from the next read, so the record stays until then.
 */
export function createdTeamMissingFrom<T extends { id: string }>(
	listedTeams: readonly T[],
	knownTeams: readonly T[],
	activeTeamId: string | null | undefined,
	now: number = Date.now()
): T | null {
	if (!isTeamJustCreated(activeTeamId, now)) {
		return null;
	}
	const isListed = listedTeams.some((team) => team.id === activeTeamId);
	if (isListed) {
		return null;
	}
	return knownTeams.find((team) => team.id === activeTeamId) ?? null;
}

/** For tests: no team was created in this tab. */
export function forgetTeamJustCreated(): void {
	justCreated = null;
}
