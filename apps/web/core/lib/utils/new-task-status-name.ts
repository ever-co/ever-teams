interface StatusRecord {
	id?: string | null;
	name?: string | null;
}

interface OpenStatusCandidate {
	id?: string | null;
	value?: string | null;
	organizationTeamId?: string | null;
}

interface PickedStatusCandidate extends OpenStatusCandidate {
	name?: string | null;
}

const OPEN_VALUE = 'open';

/** The team's own row among rows that stand for the same status, else the first of them. */
function teamRowFirst<T extends OpenStatusCandidate>(rows: ReadonlyArray<T>): T | undefined {
	const ofTheTeam = rows.find((row) => Boolean(row.organizationTeamId));
	if (ofTheTeam) {
		return ofTheTeam;
	}
	return rows[0];
}

/**
 * The "open" status a task gets when none was picked. A list can hold two of them, the platform's own row and the
 * team's: the team's is taken when there is one, so the task sits in the team's own lane (#5682). Otherwise the
 * first of the list, as before.
 */
export function openStatusOfNewTask<T extends OpenStatusCandidate>(statuses: ReadonlyArray<T>): T | undefined {
	const openStatuses = statuses.filter((status) => status.value === OPEN_VALUE);
	return teamRowFirst(openStatuses);
}

/**
 * The status record a task is created in for the status the form picked: the menus pick a status by its value, and a
 * name is matched too, as the form used to pass it. The team's own row wins over the platform's, as for "open".
 */
export function pickedStatusOfNewTask<T extends PickedStatusCandidate>(
	picked: string | null | undefined,
	statuses: ReadonlyArray<T>
): T | undefined {
	if (!picked) {
		return undefined;
	}
	const matching = statuses.filter((status) => status.value === picked || status.name === picked);
	return teamRowFirst(matching);
}

/**
 * The status name a new task is saved with. A task carries its status twice, as a name and as the id of a status
 * record, and each screen reads one or the other: when no name was picked, the name is the one of the record the task
 * is created with, so both agree (#5682). Without such a record it stays the first status of the list, as before.
 */
export function newTaskStatusNameOf(
	pickedName: string | null | undefined,
	taskStatusId: string | null | undefined,
	statuses: ReadonlyArray<StatusRecord>
): string | null | undefined {
	const hasPickedName = pickedName !== undefined && pickedName !== null;
	if (hasPickedName) {
		return pickedName;
	}
	const record = statuses.find((status) => status.id === taskStatusId);
	if (record?.name) {
		return record.name;
	}
	return statuses[0]?.name;
}
