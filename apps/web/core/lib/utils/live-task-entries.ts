import type { Person } from '@/core/components/teams/people-avatars';
import { ETimerStatus } from '@/core/types/generics/enums/timer';
import type { TOrganizationTeamEmployee } from '@/core/types/schemas';

/** One person tracking time on one task right now. */
export interface LiveEntry {
	taskId: string;
	person: Person;
}

type TTeamMembers = TOrganizationTeamEmployee[] | null | undefined;

function isTracking(member: TOrganizationTeamEmployee) {
	const isRunning = member.timerStatus === ETimerStatus.RUNNING;
	const isTrackingTime = Boolean(member.employee?.isTrackingTime);
	return isRunning || isTrackingTime;
}

/** Who tracks which task, as the team's presence says. */
export function liveEntriesOf(members: TTeamMembers) {
	const entries: LiveEntry[] = [];
	for (const member of members ?? []) {
		if (!isTracking(member)) {
			continue;
		}
		const taskId = member.activeTaskId ?? member.activeTask?.id;
		if (!taskId) {
			continue;
		}
		const user = member.employee?.user;
		const name = member.employee?.fullName ?? user?.name ?? '';
		entries.push({ taskId, person: { id: member.id, name, imageUrl: user?.imageUrl } });
	}
	return entries;
}

/** The signed-in member's own timer is known before the team's presence catches up with it. */
export function ownLiveTaskId(isRunning: boolean, taskId: string | null) {
	if (!isRunning) {
		return null;
	}
	return taskId;
}

/** The team's presence, plus the signed-in member's own run when the presence does not show it yet. */
export function liveEntriesWithOwnOf(members: TTeamMembers, ownLiveTask: string | null, userId: string | undefined) {
	const liveEntries = liveEntriesOf(members);
	// Until the person is known, a member without employee data would match them
	if (!userId) {
		return liveEntries;
	}
	const ownMember = (members ?? []).find((member) => member.employee?.userId === userId);
	const hasOwnEntry = liveEntries.some((entry) => entry.person.id === ownMember?.id);
	const hasOwnTimer = Boolean(ownLiveTask) && Boolean(ownMember);
	const addsOwnEntry = hasOwnTimer && !hasOwnEntry;
	if (addsOwnEntry) {
		const ownUser = ownMember?.employee?.user;
		const ownName = ownMember?.employee?.fullName ?? ownUser?.name ?? '';
		const ownPerson = { id: ownMember?.id ?? '', name: ownName, imageUrl: ownUser?.imageUrl };
		liveEntries.push({ taskId: ownLiveTask ?? '', person: ownPerson });
	}
	return liveEntries;
}
