'use client';

import {
	getActiveTeamIdCookie,
	setActiveProjectIdCookie,
	setActiveTeamIdCookie,
	setOrganizationIdCookie
} from '@/core/lib/helpers/cookies';
import { useUserQuery } from '@/core/hooks/queries/user-user.query';
import {
	activeTeamIdState,
	activeTeamState,
	activeTeamTaskState,
	isTeamMemberJustDeletedState,
	isTeamMemberState,
	organizationTeamsState,
	teamTasksState
} from '@/core/stores';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import isEqual from 'lodash/isEqual';
import { readLastOpenedTeamId, storeLastOpenedTeamId } from '@/core/lib/auth/last-opened-team';
import { createdTeamMissingFrom, isTeamJustCreated } from '@/core/lib/auth/just-created-team';
import { organizationTeamService } from '@/core/services/client/api/organizations/teams';
import { useFirstLoad } from '../../common/use-first-load';
import { useSyncRef } from '../../common/use-sync-ref';
import { useSetTeamsUpdate } from './use-teams-state';
import { getMembersPresenceSignature, mergePreservingOrder } from '@/core/lib/utils/team-members.utils';
import { queryKeys } from '@/core/query/keys';
import { useSettings } from '../../users/use-settings';
import { TOrganizationTeam, TOrganizationTeamEmployee } from '@/core/types/schemas';
import type { ApiRequestScope } from '@/core/services/client/api-request-scope';
import { useScopeGuard } from '../../bootstrap/use-scope-guard';
import { useReactiveAccessTokenCookie } from '../../auth/use-reactive-access-token-cookie';
import { syncTokenOrganization } from '@/core/lib/auth/token-organization';
import { rememberTabTeam } from '@/core/lib/auth/tab-organization';
import { teamDefaultProjectId } from '@/core/lib/helpers/team-default-project';

interface UseOrganizationTeamsQueryOptions {
	enabled?: boolean;
	scope?: ApiRequestScope;
	refetchInterval?: number | false;
	detailRefetchInterval?: number | false;
	detailRefetchOnWindowFocus?: boolean;
}

// Presence, rate and workspace role changes never move team.updatedAt: a start, a stop or a rate save only touches
// the employee row, a role given to the account only its user row, and Gauzy computes the timer fields on each read.
// Worked durations stay out because they grow on every read while a timer runs, which would rebuild the active team
// on each poll.
const getMemberPresenceSignature = (member: TOrganizationTeamEmployee) =>
	[
		member.timerStatus,
		member.running,
		member.lastWorkedTask?.id,
		member.employee?.isOnline,
		member.employee?.isTrackingTime,
		member.employee?.isActive,
		member.isTrackingEnabled,
		member.employee?.isTrackingEnabled,
		member.employee?.billRateValue,
		member.employee?.billRateCurrency,
		member.employee?.reWeeklyLimit,
		member.employee?.user?.roleId
	].join(':');

/**
 * New tasks read the active project from its cookie. When the team list brings the active team another default
 * project (another manager changed it), the cookie follows at once instead of at the next read of the team itself.
 */
function followChangedDefaultProject(
	previousTeams: TOrganizationTeam[],
	nextTeams: TOrganizationTeam[],
	activeTeamId: string | null
): void {
	const previousTeam = previousTeams.find((team) => team.id === activeTeamId);
	const nextTeam = nextTeams.find((team) => team.id === activeTeamId);
	if (!previousTeam || !nextTeam) {
		return;
	}
	const previousDefaultProjectId = teamDefaultProjectId(previousTeam);
	const nextDefaultProjectId = teamDefaultProjectId(nextTeam);
	if (!nextDefaultProjectId) {
		return;
	}
	const defaultProjectChanged = nextDefaultProjectId !== previousDefaultProjectId;
	if (defaultProjectChanged) {
		setActiveProjectIdCookie(nextDefaultProjectId);
	}
}

/**
 * Hook for read-only organization teams operations.
 * Provides teams data fetching, loading states, and Jotai synchronization.
 *
 * @returns {Object} An object containing:
 * - `getOrganizationTeamsLoading` - Loading state for teams list query
 * - `loadingTeam` - Loading state for single team query
 * - `teamsFetching` - Fetching state for teams query
 * - `loadTeamsData` - Function to load/refresh teams data
 * - `firstLoadTeamsData` - First load handler with team selection logic
 * - `teams` - Array of organization teams (from Jotai)
 * - `activeTeam` - Currently active team (from Jotai)
 */
export function useOrganizationTeamsQuery(options: UseOrganizationTeamsQueryOptions = {}) {
	const queryClient = useQueryClient();
	const [teams, setTeams] = useAtom(organizationTeamsState);
	const teamsRef = useSyncRef(teams);
	const activeTeam = useAtomValue(activeTeamState);

	const setTeamsUpdate = useSetTeamsUpdate();
	const { data: user } = useUserQuery();
	const { updateAvatar: updateUserLastTeam } = useSettings();

	const [activeTeamId, setActiveTeamId] = useAtom(activeTeamIdState);
	const activeTeamIdRef = useSyncRef(activeTeamId);
	const [isTeamMemberJustDeleted, setIsTeamMemberJustDeleted] = useAtom(isTeamMemberJustDeletedState);
	const { firstLoadData: firstLoadTeamsDataInternal } = useFirstLoad();
	const [isTeamMember, setIsTeamMember] = useAtom(isTeamMemberState);
	const isTeamMemberRef = useSyncRef(isTeamMember);
	const setActiveTeamTask = useSetAtom(activeTeamTaskState);
	const setTeamTasks = useSetAtom(teamTasksState);
	const reactiveAccessToken = useReactiveAccessTokenCookie();
	const {
		enabled = true,
		scope: explicitScope,
		refetchInterval = false,
		detailRefetchInterval = false,
		detailRefetchOnWindowFocus = false
	} = options;
	const scope = useMemo<ApiRequestScope | undefined>(
		() =>
			explicitScope ?? {
				tenantId: user?.employee?.tenantId ?? user?.tenantId,
				organizationId: user?.employee?.organizationId,
				teamId: activeTeamId || null,
				userId: user?.id,
				accessToken: reactiveAccessToken
			},
		[
			activeTeamId,
			explicitScope,
			reactiveAccessToken,
			user?.employee?.organizationId,
			user?.employee?.tenantId,
			user?.id,
			user?.tenantId
		]
	);
	const canHydrateSharedState = explicitScope !== undefined;
	const scopedTeamId = scope?.teamId ?? activeTeamId;
	const listKey = queryKeys.organizationTeams.listByScope(scope?.tenantId, scope?.organizationId, scope?.userId);
	const detailKey = queryKeys.organizationTeams.detailByScope(
		scope?.tenantId,
		scope?.organizationId,
		scopedTeamId,
		scope?.userId
	);
	const listCurrent = useScopeGuard(listKey, enabled);
	const detailCurrent = useScopeGuard(detailKey, enabled);
	const scopedListReady = !!(scope?.tenantId && scope.organizationId && scope.accessToken);
	const scopedDetailReady = scopedListReady && !!scopedTeamId;

	// ==================== SET ACTIVE TEAM (inlined to avoid circular dependency) ====================

	const setActiveTeam = useCallback(
		(team: TOrganizationTeam) => {
			// NOTE: Reset both tasks array AND active task state when switching teams
			// This prevents stale data from previous team persisting during the transition
			// New tasks will be loaded by the effect that watches activeTeam?.id
			setTeamTasks([]);
			setActiveTeamTask(null);

			// This tab works in the team's organization from now on, before the cookies, shared by every tab, follow it
			rememberTabTeam(team);
			setActiveTeamIdCookie(team.id);
			setOrganizationIdCookie(team.organizationId || '');
			// Gauzy confines a non-admin to the token's organization: a team of another organization needs a token for
			// it, and the user (its employee) is read again for that organization
			void syncTokenOrganization(team.organizationId).then((switched) => {
				if (switched) queryClient.invalidateQueries({ queryKey: queryKeys.users.me });
			});

			const defaultProjectId = teamDefaultProjectId(team);
			if (defaultProjectId) {
				setActiveProjectIdCookie(defaultProjectId);
			}
			// Blocked or full storage must not stop the switch halfway, cookies and token on the new team while this
			// tab still shows the old one (Greptile on #5345)
			storeLastOpenedTeamId(team.id);
			if (user && user.lastTeamId !== team.id) {
				updateUserLastTeam({ id: user.id, lastTeamId: team.id });
			}

			setActiveTeamId(team.id);
		},
		[queryClient, setActiveTeamId, setActiveTeamTask, setTeamTasks, updateUserLastTeam, user]
	);

	// The team this tab shows, however it came to show it (a reload opens it without picking it again): the tab works in
	// its organization, whatever organization another tab switches the shared cookies to (#5134)
	const activeTeamOrganizationId = activeTeam?.organizationId;
	const activeTeamIdOfTab = activeTeam?.id;
	const activeTeamProjectId = teamDefaultProjectId(activeTeam);
	useEffect(() => {
		if (activeTeamIdOfTab && activeTeamOrganizationId) {
			rememberTabTeam({
				id: activeTeamIdOfTab,
				organizationId: activeTeamOrganizationId,
				defaultProjectId: activeTeamProjectId
			});
		}
	}, [activeTeamIdOfTab, activeTeamOrganizationId, activeTeamProjectId]);

	// ==================== QUERIES ====================

	// Query for organization teams list
	const organizationTeamsQuery = useQuery({
		queryKey: listKey,
		queryFn: ({ signal }) => organizationTeamService.getOrganizationTeams({ scope: scope!, signal }),
		enabled: enabled && scopedListReady && canHydrateSharedState,
		staleTime: 1000 * 60 * 10, // 10 minutes
		gcTime: 1000 * 60 * 30, // 30 minutes
		refetchOnWindowFocus: false,
		refetchOnReconnect: false,
		refetchInterval,
		refetchIntervalInBackground: false
	});

	// Query for specific team details
	const organizationTeamQuery = useQuery({
		queryKey: detailKey,
		queryFn: async ({ signal }) => {
			if (!scopedTeamId) {
				throw new Error('Team ID is required');
			}
			return organizationTeamService.getOrganizationTeam(scopedTeamId, { scope: scope!, signal });
		},
		enabled: enabled && scopedDetailReady && canHydrateSharedState,
		staleTime: 1000 * 60 * 10,
		gcTime: 1000 * 60 * 30,
		refetchOnWindowFocus: detailRefetchOnWindowFocus ? 'always' : false,
		refetchOnReconnect: false,
		refetchInterval: detailRefetchInterval,
		refetchIntervalInBackground: false
	});

	// ==================== JOTAI SYNCHRONIZATION ====================

	// Sync organization teams data with Jotai state
	const lastProcessedTeamsSignatureRef = useRef<string | null>(null);
	useEffect(() => {
		lastProcessedTeamsSignatureRef.current = null;
	}, [scope?.organizationId, scope?.tenantId, scope?.userId]);

	useEffect(() => {
		if (canHydrateSharedState && organizationTeamsQuery.data?.data?.items && listCurrent()) {
			const latestTeams = organizationTeamsQuery.data.data.items;

			// Create a signature based on ALL mutable fields
			const latestSignature = latestTeams
				.map((t) => {
					const memberRolesSignature =
						t.members?.map((m) => `${m.id}:${m.role?.name ?? 'none'}:${m.order ?? ''}`).join(',') || '';
					// Timer presence (other clients) and the presence heartbeat both have to change the signature
					const memberPresenceSignature = `${t.members?.map(getMemberPresenceSignature).join(',') || ''}:${getMembersPresenceSignature(t.members)}`;
					return `${t.id}:${t.updatedAt ?? ''}:${t.name}:${t.shareProfileView ?? ''}:${t.requirePlanToTrack ?? ''}:${t.defaultProjectId ?? ''}:${t.public ?? ''}:${t.color ?? ''}:${t.emoji ?? ''}:${t.prefix ?? ''}:${t.members?.length ?? 0}:${memberRolesSignature}:${memberPresenceSignature}`;
				})
				.sort()
				.join('|');

			if (latestSignature === lastProcessedTeamsSignatureRef.current) {
				return;
			}

			lastProcessedTeamsSignatureRef.current = latestSignature;

			const currentTeams = teamsRef.current;
			// A team this tab just created keeps its record while a list read before its creation leaves it out (#5686)
			const createdTeam = createdTeamMissingFrom(latestTeams, currentTeams, activeTeamIdRef.current);
			let listedTeams = latestTeams;
			if (createdTeam) {
				listedTeams = [...latestTeams, createdTeam];
			}

			// Merge teams intelligently to preserve members
			const mergedTeams = listedTeams.map((latestTeam) => {
				const existingTeam = currentTeams.find((t) => t.id === latestTeam.id);

				if (!existingTeam) {
					return latestTeam;
				}

				const existingHasMembers = existingTeam.members && existingTeam.members.length > 0;
				const newHasMembers = Array.isArray(latestTeam.members) && latestTeam.members.length > 0;

				const shouldPreserveMembers =
					!Array.isArray(latestTeam.members) || (latestTeam.members.length === 0 && existingHasMembers);

				let finalMembers = existingTeam.members ?? [];
				if (!shouldPreserveMembers && newHasMembers && latestTeam.members) {
					finalMembers = mergePreservingOrder(existingTeam.members ?? [], latestTeam.members);
				}

				const mergedTeam: TOrganizationTeam = {
					...existingTeam,
					...latestTeam,
					members: finalMembers
				};

				return isEqual(mergedTeam, existingTeam) ? existingTeam : mergedTeam;
			});

			// No team changed: passing the current array back lets Jotai skip notifying every team reader
			const teamsChanged =
				mergedTeams.length !== currentTeams.length ||
				mergedTeams.some((team, index) => team !== currentTeams[index]);
			setTeams(teamsChanged ? mergedTeams : currentTeams);
			followChangedDefaultProject(currentTeams, mergedTeams, activeTeamIdRef.current);

			if (listedTeams.length === 0) {
				setIsTeamMember(false);
				setIsTeamMemberJustDeleted(true);
			} else {
				// Recover the normal shell after an invitation/new team appears. Preserve a
				// real team-deletion toast when membership never went through no-team.
				if (!isTeamMemberRef.current) setIsTeamMemberJustDeleted(false);
				setIsTeamMember(true);
			}
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [
		organizationTeamsQuery.dataUpdatedAt,
		setTeams,
		setIsTeamMember,
		setIsTeamMemberJustDeleted,
		isTeamMemberRef,
		canHydrateSharedState,
		listCurrent
	]);

	// Resolve the selected team from the scoped list without issuing an imperative duplicate fetch.
	useEffect(() => {
		if (!canHydrateSharedState || !enabled || !organizationTeamsQuery.data?.data?.items || !listCurrent()) return;
		const latestTeams = organizationTeamsQuery.data.data.items;
		// A team this tab just created is missing from a list read before its creation, not removed: the next read
		// holds it. Falling back here put the previous team back and saved it as the last one (#5686); an empty list
		// read before a first team cleared it.
		const waitsForCreatedTeam = isTeamJustCreated(activeTeamIdRef.current);
		if (waitsForCreatedTeam) return;
		if (!latestTeams.length) {
			setActiveTeamId('');
			return;
		}
		// The team cookie is shared by every tab, and this runs on each new team list (each read while a timer runs):
		// a tab keeps its own team while the list holds it, so a switch made in another tab never moves it, nor stops
		// its timer (#5120). At startup, or once its team is gone, the cookie still picks the team.
		const keepsOwnTeam = latestTeams.some((team) => team.id === activeTeamIdRef.current);
		if (keepsOwnTeam) return;
		let selectedId = getActiveTeamIdCookie();
		if (!selectedId) selectedId = readLastOpenedTeamId() || '';
		if (!selectedId) selectedId = user?.lastTeamId || '';
		const selected = latestTeams.find((team) => team.id === selectedId) ?? latestTeams[0];
		if (selected?.id && activeTeamIdRef.current !== selected.id) setActiveTeam(selected);
	}, [
		activeTeamIdRef,
		canHydrateSharedState,
		enabled,
		listCurrent,
		organizationTeamsQuery.data,
		setActiveTeam,
		setActiveTeamId,
		user?.lastTeamId
	]);

	// Sync specific team data with Jotai state
	const lastProcessedTeamSignatureRef = useRef<string | null>(null);
	useEffect(() => {
		lastProcessedTeamSignatureRef.current = null;
	}, [scope?.organizationId, scope?.teamId, scope?.tenantId, scope?.userId]);

	useEffect(() => {
		if (canHydrateSharedState && organizationTeamQuery.data?.data && detailCurrent()) {
			const newTeam = organizationTeamQuery.data.data;

			const memberActiveTaskIds = newTeam.members?.map((m) => m.activeTaskId || 'null').join(',') || '';
			const memberRoles =
				newTeam.members?.map((m) => `${m.id}:${m.role?.name ?? 'none'}:${m.order ?? ''}`).join(',') || '';
			// Timer presence (other clients) and the presence heartbeat both have to change the signature
			const memberPresence = `${newTeam.members?.map(getMemberPresenceSignature).join(',') || ''}:${getMembersPresenceSignature(newTeam.members)}`;
			const newSignature = `${newTeam.id}:${newTeam.updatedAt ?? ''}:${newTeam.defaultProjectId ?? ''}:${newTeam.members?.length ?? 0}:${memberActiveTaskIds}:${memberRoles}:${memberPresence}`;

			if (newSignature === lastProcessedTeamSignatureRef.current) {
				return;
			}

			lastProcessedTeamSignatureRef.current = newSignature;

			setTeamsUpdate(newTeam);

			const newTeamDefaultProjectId = teamDefaultProjectId(newTeam);
			if (newTeamDefaultProjectId) {
				setActiveProjectIdCookie(newTeamDefaultProjectId);
			}
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [organizationTeamQuery.dataUpdatedAt, setTeamsUpdate, activeTeam, canHydrateSharedState, detailCurrent]);

	// ==================== QUERY FUNCTIONS ====================

	const loadTeamsData = useCallback(async () => {
		if (!user?.employee?.organizationId || !user?.employee?.tenantId) {
			return;
		}

		// TEAM SELECTION PRIORITY LOGIC: the cookie, else this browser's last team, else the user's last team
		let storedTeamId = getActiveTeamIdCookie();

		if (!storedTeamId) storedTeamId = readLastOpenedTeamId() || '';

		if (!storedTeamId && user?.lastTeamId) {
			storedTeamId = user.lastTeamId;
		}

		// This tab's own team first, as the cookie may name another tab's team (#5120)
		const ownTeamId = activeTeamIdRef.current;
		let teamId = ownTeamId || storedTeamId;

		setActiveTeamId(teamId);

		try {
			const teamsResult = await queryClient.fetchQuery({
				queryKey: listKey,
				queryFn: ({ signal }) => organizationTeamService.getOrganizationTeams({ scope: scope!, signal })
			});

			const latestTeams = teamsResult.data?.items || [];
			// A team this tab created while the list was read is missing from it, not removed (#5686)
			const waitsForCreatedTeam = isTeamJustCreated(activeTeamIdRef.current);
			const hasNoTeam = latestTeams.length === 0;

			if (hasNoTeam && !waitsForCreatedTeam) {
				setIsTeamMember(false);
				setIsTeamMemberJustDeleted(true);
			}

			// A team the person picked while the list was read stands while the list holds it: no fallback below replaces
			// it, as a team change would stop a timer they may have started on it since. One the list leaves out goes
			// through the missing-team fallback, as the team the reload started from would.
			const currentTeamId = activeTeamIdRef.current;
			const isPickedMeanwhile = !!currentTeamId && currentTeamId !== teamId;
			if (isPickedMeanwhile) {
				teamId = currentTeamId;
			}
			const isPickedAndListed = isPickedMeanwhile && latestTeams.some((team) => team.id === currentTeamId);

			// This tab's own team counts only while the list holds it: once it is gone, the stored team decides, as in
			// the list effect, before the list's first team
			const ownTeamIsGone = !!ownTeamId && !latestTeams.some((team) => team.id === ownTeamId);
			const storedTeam = latestTeams.find((team) => team.id === storedTeamId);
			const selectedTeamExists = (id: string) => latestTeams.some((team) => team.id === id);

			if (waitsForCreatedTeam) {
				// Kept as created, with its detail read below
			} else if (!latestTeams.length) {
				teamId = '';
			} else if (isPickedAndListed) {
				// Kept as picked, with its detail read below
			} else if (!isPickedMeanwhile && ownTeamIsGone && storedTeam) {
				setActiveTeam(storedTeam);
				teamId = storedTeam.id;
			} else if (!selectedTeamExists(teamId) && teamId) {
				setIsTeamMemberJustDeleted(true);
				setActiveTeam(latestTeams[0]);
				// NOTE: Update local teamId to match the new active team
				// This prevents fetching details for the removed team
				teamId = latestTeams[0].id;
			}

			if (teamId) {
				await queryClient.fetchQuery({
					queryKey: queryKeys.organizationTeams.detailByScope(
						scope?.tenantId,
						scope?.organizationId,
						teamId,
						scope?.userId
					),
					queryFn: ({ signal }) =>
						organizationTeamService.getOrganizationTeam(teamId, { scope: scope!, signal })
				});
			}

			return teamsResult;
		} catch (error) {
			console.error('Error loading teams data:', error);
			throw error;
		}
	}, [
		activeTeamIdRef,
		queryClient,
		user?.employee?.organizationId,
		user?.employee?.tenantId,
		user?.lastTeamId,
		setActiveTeamId,
		setIsTeamMember,
		setIsTeamMemberJustDeleted,
		setActiveTeam,
		listKey,
		scope
	]);

	const handleFirstLoad = useCallback(async () => {
		await loadTeamsData();

		// Use ref to get current activeTeamId after async operation
		// This prevents stale closure issues
		const currentTeamId = activeTeamIdRef.current;
		if (currentTeamId) {
			// NOTE: loadTeamsData already fetches team details via queryClient.fetchQuery
			// We use getQueryData to retrieve from cache instead of making a redundant API call
			const cachedTeamData = queryClient.getQueryData<{
				data: TOrganizationTeam;
			}>(
				queryKeys.organizationTeams.detailByScope(
					scope?.tenantId,
					scope?.organizationId,
					currentTeamId,
					scope?.userId
				)
			);
			if (cachedTeamData) {
				setTeamsUpdate(cachedTeamData.data);
			}
		}

		firstLoadTeamsDataInternal();
	}, [activeTeamIdRef, firstLoadTeamsDataInternal, loadTeamsData, queryClient, scope, setTeamsUpdate]);

	return {
		// Query states
		getOrganizationTeamsLoading: organizationTeamsQuery.isLoading,
		loadingTeam: organizationTeamQuery.isLoading,
		// No detail yet and no error: also true before the query starts, unlike isLoading
		teamDetailPending: organizationTeamQuery.isPending,
		teamsFetching: organizationTeamsQuery.isFetching,
		organizationTeamsSuccess: organizationTeamsQuery.isSuccess && listCurrent(),
		organizationTeamSuccess:
			(!teams.length && organizationTeamsQuery.isSuccess) || (organizationTeamQuery.isSuccess && detailCurrent()),

		// Data from Jotai (for backward compatibility)
		teams,
		activeTeam,

		// Query functions
		loadTeamsData,
		firstLoadTeamsData: handleFirstLoad,

		// Internal state (for backward compatibility)
		isTeamMemberJustDeleted,
		setIsTeamMemberJustDeleted
	};
}
