'use client';

import { setActiveProjectIdCookie, setActiveTeamIdCookie, setOrganizationIdCookie } from '@/core/lib/helpers/cookies';
import {
	activeTeamIdState,
	activeTeamTaskState,
	isTeamMemberState,
	organizationTeamsState,
	teamTasksState
} from '@/core/stores';
import { createElement, useCallback } from 'react';
import { useAtom, useSetAtom } from 'jotai';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { syncTokenOrganization } from '@/core/lib/auth/token-organization';
import { rememberTabTeam } from '@/core/lib/auth/tab-organization';
import { organizationTeamService } from '@/core/services/client/api/organizations/teams';
import { useSyncRef } from '../../common';
import { useAuthenticateUser } from '../../auth';
import { TOrganizationTeam } from '@/core/types/schemas';
import { ZodValidationError } from '@/core/types/schemas/utils/validation';
import { queryKeys } from '@/core/query/keys';
import { useTranslations } from 'next-intl';
import { useCacheInvalidation } from '../../common/use-cache-invalidation';
import { storeLastOpenedTeamId } from '@/core/lib/auth/last-opened-team';
import { noteTeamJustCreated } from '@/core/lib/auth/just-created-team';
import { useSettings } from '../../users';
import { toastMoment } from '@/core/components/common/toast-moment';
import { UsersGroup } from '@/core/components/icons';
import { teamDefaultProjectId } from '@/core/lib/helpers/team-default-project';

/**
 *Creates a custom hook for creating an organization team.
 *
 * @returns {Object} An object containing:
 * - `loading`: A boolean indicating if team creation is in progress
 * - `createOrganizationTeam`: A function to create a team with a given name
 */

export function useCreateOrganizationTeam() {
	const queryClient = useQueryClient();
	const [teams, setTeams] = useAtom(organizationTeamsState);
	const teamsRef = useSyncRef(teams);
	const setActiveTeamId = useSetAtom(activeTeamIdState);
	const { refreshToken, user } = useAuthenticateUser();
	const t = useTranslations();

	const [isTeamMember, setIsTeamMember] = useAtom(isTeamMemberState);
	const setActiveTeamTask = useSetAtom(activeTeamTaskState);
	const setTeamTasks = useSetAtom(teamTasksState);

	const { updateAvatar: updateUserLastTeam } = useSettings();

	const setActiveTeam = useCallback(
		(team: (typeof teams)[0]) => {
			// NOTE: Reset both tasks array AND active task state when switching teams
			// This prevents stale data from previous team persisting during the transition
			// New tasks will be loaded by the effect that watches activeTeam?.id
			setTeamTasks([]);
			setActiveTeamTask(null);

			// This tab works in the new team's organization, before the cookies, shared by every tab, follow it (#5134)
			rememberTabTeam(team);
			setActiveTeamIdCookie(team.id);
			setOrganizationIdCookie(team.organizationId || '');
			// Gauzy confines a non-admin to the token's organization: a team of another organization needs a token
			// for it, and the user (its employee) is read again for that organization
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
			// Only update user last team if it's different to avoid unnecessary API calls
			if (user && user.lastTeamId !== team.id) {
				updateUserLastTeam({ id: user.id, lastTeamId: team.id });
			}

			// Set active team ID AFTER teams are updated to ensure proper synchronization
			// This must be called at the end (Update store)
			setActiveTeamId(team.id);
		},
		[queryClient, setActiveTeamId, setActiveTeamTask, setTeamTasks, updateUserLastTeam, user]
	);

	// Use cache invalidation hook - much cleaner than manual invalidations
	const { smartInvalidate } = useCacheInvalidation();

	// React Query mutation with full validation and critical side-effects preservation
	const createOrganizationTeamMutation = useMutation({
		mutationFn: ({ name, user }: { name: string; user: any }) => {
			return organizationTeamService.createOrganizationTeam(name, user);
		},
		mutationKey: queryKeys.organizationTeams.mutations.create(null),
		onSuccess: async (response, { name }) => {
			let isAnnounced = false;
			try {
				const dt = response.data.items || [];
				const created = dt.find((t: TOrganizationTeam) => t.name === name);

				if (created) {
					// The cached team list predates it until the next read: the tab must not take that for a removal (#5686)
					noteTeamJustCreated(created.id);
					// 1. Update cookies first (no re-renders)
					setActiveTeam(created);
					// 2. Update team member status if needed (minimal re-render)
					if (!isTeamMember) {
						setIsTeamMember(true);
					}

					/**
					 * 3. Refresh token BEFORE updating state to avoid conflicts
					 * Refresh Token needed for the first time when new Organization is created,
					 * As in backend permissions are getting updated
					 */
					await refreshToken();

					// 4. Update teams list first
					setTeams(dt);

					// 5. Success notification (no cache invalidation needed since we already have fresh data)
					// Note: Removed queryClient.invalidateQueries to prevent conflicts with manual state updates
					toastMoment(t('toasts.teams.CREATED', { name }), createElement(UsersGroup));
					isAnnounced = true;
					// Cache invalidation using semantic hook - much cleaner and more maintainable!
					await smartInvalidate('team-creation');
				}
			} catch (error) {
				console.error('Error in team creation success handler:', error);
				// The team exists even though the steps after its creation failed
				if (!isAnnounced) {
					toastMoment(t('toasts.teams.CREATED', { name }), createElement(UsersGroup), {
						description: t('toasts.teams.CREATED_NOT_SHOWN_YET')
					});
				}
			}
		},
		// No toast: both create forms show the failure next to the name field
		onError: (error) => {
			if (error instanceof ZodValidationError) {
				console.error('Create team validation failed:', {
					message: error.message,
					issues: error.issues
				});
			}
			// Original error will be thrown and handled by calling code
		}
	});

	// Preserve exact same interface and logic as original
	// Depend on the STABLE mutateAsync, not the mutation object (recreated on every state change).
	const createOrganizationTeamMutateAsync = createOrganizationTeamMutation.mutateAsync;
	const createOrganizationTeam = useCallback(
		(name: string) => {
			const teams = teamsRef.current;
			const $name = name.trim();
			const teamExists = teams.find((t: TOrganizationTeam) => t?.name?.toLowerCase() === $name?.toLowerCase());

			if (teamExists) {
				return Promise.reject(new Error('Team with this name already exists'));
			}
			if ($name.length < 2) {
				return Promise.reject(new Error('Team name must be at least 2 characters long'));
			}
			if (!user) {
				return Promise.reject(new Error('User authentication required'));
			}

			// Use React Query mutation with Promise interface preserved
			return createOrganizationTeamMutateAsync({ name: $name, user: user });
		},
		[createOrganizationTeamMutateAsync, teamsRef, user]
	);

	return {
		createOrganizationTeam,
		setActiveTeam,
		loading: createOrganizationTeamMutation.isPending // Map to legacy loading interface
	};
}
