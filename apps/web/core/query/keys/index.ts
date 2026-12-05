/**
 * Centralize all query keys used by Tanstack Query.
 * Each key is defined once for better consistency.
 */
import {
	TaskMetadataScope,
	TaskMetadataSection,
	canonicalizeTaskMetadataInclude
} from '@/core/types/interfaces/task/task-metadata-bootstrap';
import type { TProfileActivityRequest } from '@/core/types/schemas/activities/profile-activity.schema';

export const queryKeys = {
	// Keys related to authentication and users
	// Keys related to users
	users: {
		auth: {
			all: ['auth'] as const,
			signIn: ['auth', 'sign-in'] as const,
			signUp: ['auth', 'sign-up'] as const,
			signOut: ['auth', 'sign-out'] as const,
			refreshToken: ['auth', 'refresh-token'] as const,
			verifyEmail: ['auth', 'verify-email'] as const,
			resetPassword: ['auth', 'reset-password'] as const,
			// Where the signed-in user is signed in (Gauzy /auth/sessions): kept out of ['users'], which every saved
			// profile field refreshes, while the sessions do not depend on the profile
			sessions: (userId: string | undefined | null) => ['auth', 'sessions', ...(userId ? [userId] : [])] as const
		},
		emailReset: {
			all: ['users', 'email-reset'] as const,
			request: (email: string | undefined | null) =>
				['users', 'email-reset', 'request', ...(email ? [email] : [])] as const,
			verify: (code: string | undefined | null) =>
				['users', 'email-reset', 'verify', ...(code ? [code] : [])] as const
		},
		operations: {
			all: ['users', 'operations'] as const,
			delete: (userId: string | undefined | null) =>
				['users', 'operations', 'delete', ...(userId ? [userId] : [])] as const,
			reset: ['users', 'operations', 'reset'] as const,
			// Signed-in account deletion (Gauzy /account-deletion/me): its preview and the deletion itself
			deletionPreview: (userId: string | undefined | null) =>
				['users', 'operations', 'deletion-preview', ...(userId ? [userId] : [])] as const,
			deleteMe: ['users', 'operations', 'delete-me'] as const
		},
		// The signed-in person's own two-factor authentication (the organization decides whether it is asked for)
		twoFactor: {
			all: ['users', 'two-factor'] as const,
			status: (
				tenantId: string | undefined | null,
				organizationId: string | undefined | null,
				userId: string | undefined | null
			) => ['users', 'two-factor', 'status', tenantId ?? null, organizationId ?? null, userId ?? null] as const
		},
		settings: {
			all: ['users', 'settings'] as const,
			updateAvatar: (userId: string | undefined | null) =>
				['users', 'settings', 'update-avatar', ...(userId ? [userId] : [])] as const,
			refreshUser: ['users', 'settings', 'refresh-user'] as const
		},
		me: ['users', 'me'] as const,
		// Gauzy resolves its verification switch for the user's tenant and last organization, and answers for one address
		emailVerificationStatus: (
			userId: string | undefined | null,
			organizationId: string | undefined | null,
			email: string | undefined | null
		) => ['users', 'email-verification-status', userId ?? null, organizationId ?? null, email ?? null] as const,
		all: ['users'] as const,
		userProfile: (userId: string | undefined | null) => ['profile', ...(userId ? [userId] : [])] as const,
		// Employee-related keys under users
		employees: {
			all: ['users', 'employees'] as const,
			workingByScope: (
				tenantId: string | undefined | null,
				organizationId: string | undefined | null,
				organizationTeamId?: string | undefined | null
			) =>
				[
					'users',
					'employees',
					'working-scope',
					tenantId ?? null,
					organizationId ?? null,
					organizationTeamId ?? null
				] as const,
			inactiveByScope: (tenantId: string | undefined | null, organizationId: string | undefined | null) =>
				['users', 'employees', 'inactive-scope', tenantId ?? null, organizationId ?? null] as const,
			working: (
				tenantId: string | undefined | null,
				organizationId: string | undefined | null,
				organizationTeamId?: string | undefined | null
			) =>
				[
					'users',
					'employees',
					'working',
					...(tenantId ? [tenantId] : []),
					...(organizationId ? [organizationId] : []),
					...(organizationTeamId ? [organizationTeamId] : [])
				] as const,
			detail: (employeeId: string | undefined | null) =>
				['users', 'employees', ...(employeeId ? [employeeId] : [])] as const,
			operations: {
				all: ['users', 'employees', 'operations'] as const,
				update: (employeeId: string | undefined | null) =>
					['users', 'employees', 'operations', 'update', ...(employeeId ? [employeeId] : [])] as const
			}
		},
		// Invitation-related keys under users
		invitations: {
			all: ['users', 'invitations'] as const,
			team: (
				tenantId: string | undefined | null,
				organizationId: string | undefined | null,
				teamId: string | undefined | null
			) =>
				[
					'users',
					'invitations',
					'team',
					...(tenantId ? [tenantId] : []),
					...(organizationId ? [organizationId] : []),
					...(teamId ? [teamId] : [])
				] as const,
			teamByScope: (
				tenantId: string | undefined | null,
				organizationId: string | undefined | null,
				teamId: string | undefined | null
			) =>
				[
					'users',
					'invitations',
					'team-scope',
					tenantId ?? null,
					organizationId ?? null,
					teamId ?? null
				] as const,
			my: (tenantId: string | undefined | null) =>
				['users', 'invitations', 'my', ...(tenantId ? [tenantId] : [])] as const,
			myByUser: (tenantId: string | undefined | null, userId: string | undefined | null) =>
				['users', 'invitations', 'my-user', tenantId ?? null, userId ?? null] as const,
			operations: {
				all: ['users', 'invitations', 'operations'] as const,
				validateByCode: (code: string | undefined | null, email: string | undefined | null) =>
					['validate-invite-by-code', ...(code ? [code] : []), ...(email ? [email] : [])] as const,
				validateByToken: (token: string | undefined | null, email: string | undefined | null) =>
					['validate-invite-byt-token', ...(token ? [token] : []), ...(email ? [email] : [])] as const,
				invite: (teamId: string | undefined | null) =>
					['users', 'invitations', 'operations', 'invite', ...(teamId ? [teamId] : [])] as const,
				remove: (invitationId: string | undefined | null) =>
					['users', 'invitations', 'operations', 'remove', ...(invitationId ? [invitationId] : [])] as const,
				resend: (invitationId: string | undefined | null) =>
					['users', 'invitations', 'operations', 'resend', ...(invitationId ? [invitationId] : [])] as const,
				acceptReject: (invitationId: string | undefined | null) =>
					[
						'users',
						'invitations',
						'operations',
						'acceptReject',
						...(invitationId ? [invitationId] : [])
					] as const
			}
		}
	},
	roles: {
		all: ['roles'] as const,
		byTenant: (tenantId: string | undefined | null) => ['roles', 'tenant', tenantId ?? null] as const,
		teamAssignable: (tenantId: string | undefined | null) =>
			['roles', 'team-assignable', tenantId ?? null] as const,
		detail: (roleId: string | undefined | null) => ['roles', ...(roleId ? [roleId] : [])] as const,
		permissions: (roleId: string | undefined | null) =>
			['roles', ...(roleId ? [roleId] : []), 'permissions'] as const,
		users: (roleId: string | undefined | null) => ['roles', ...(roleId ? [roleId] : []), 'users'] as const,
		myPermissions: (tenantId: string | undefined | null) =>
			['roles', 'my-permissions', ...(tenantId ? [tenantId] : [])] as const
	},
	permissions: {
		all: ['permissions'] as const,
		detail: (permissionId: string | undefined | null) =>
			['permissions', ...(permissionId ? [permissionId] : [])] as const
	},
	organizations: {
		all: ['organizations'] as const,
		detail: (organizationId: string | undefined | null) =>
			['organizations', ...(organizationId ? [organizationId] : [])] as const,
		/** What the confirmation of an organization's deletion reads: its counts, and the workspace's organizations. */
		deletionFacts: (organizationId: string | undefined | null) =>
			['organizations', 'deletion-facts', organizationId ?? null] as const
	},
	teams: {
		all: ['teams'] as const,
		detail: (teamId: string | undefined | null) => ['teams', ...(teamId ? [teamId] : [])] as const,

		// Public teams keys
		public: {
			all: ['teams', 'public'] as const,
			byProfileAndTeam: (profileLink: string | undefined | null, teamId: string | undefined | null) =>
				[
					'teams',
					'public',
					'by-profile-team',
					...(profileLink ? [profileLink] : []),
					...(teamId ? [teamId] : [])
				] as const,
			miscData: (profileLink: string | undefined | null, teamId: string | undefined | null) =>
				[
					'teams',
					'public',
					'misc-data',
					...(profileLink ? [profileLink] : []),
					...(teamId ? [teamId] : [])
				] as const
		}
	},
	workspaces: {
		all: ['workspaces'] as const,
		byUser: (userId: string | undefined | null) => ['workspaces', ...(userId ? [userId] : [])] as const,
		currentWorkspace: (userId: string | undefined | null) =>
			['workspaces', 'current-workspace', ...(userId ? [userId] : [])] as const,
		switchWorkspace: (workspaceId: string | undefined | null, userId: string | undefined | null) =>
			[
				'workspaces',
				'switch-workspace',
				...(workspaceId ? [workspaceId] : []),
				...(userId ? [userId] : [])
			] as const,
		currentOrganization: (id: string) => ['workspaces', 'current-organization', id] as const,
		currentOrganizationByScope: (tenantId: string | undefined | null, organizationId: string | undefined | null) =>
			['workspaces', 'current-organization-scope', tenantId ?? null, organizationId ?? null] as const
	},
	// Keys related to Daily Plans
	dailyPlans: {
		// Standard daily plans keys (preserved for backward compatibility)
		all: ['daily-plans'] as const,
		myPlans: (teamId: string | undefined | null) =>
			['daily-plans', 'my-plans', ...(teamId ? [teamId] : [])] as const,
		/** Prefix shared by every myPlansByScope key */
		myPlansByScopeAll: ['daily-plans', 'my-plans-scope'] as const,
		myPlansByScope: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			teamId: string | undefined | null,
			userId: string | undefined | null
		) =>
			[
				'daily-plans',
				'my-plans-scope',
				tenantId ?? null,
				organizationId ?? null,
				teamId ?? null,
				userId ?? null
			] as const,
		detail: (planId: string | undefined | null) => ['daily-plans', ...(planId ? [planId] : [])] as const,
		tasks: (planId: string | undefined | null) => ['daily-plans', ...(planId ? [planId] : []), 'tasks'] as const,
		allPlans: (teamId: string | undefined | null) =>
			['daily-plans', 'all-plans', ...(teamId ? [teamId] : [])] as const,
		allPlansByScope: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			teamId: string | undefined | null
		) => ['daily-plans', 'all-plans-scope', tenantId ?? null, organizationId ?? null, teamId ?? null] as const,
		byTaskByScope: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			teamId: string | undefined | null,
			taskId: string | undefined | null
		) =>
			[
				'daily-plans',
				'by-task-scope',
				tenantId ?? null,
				organizationId ?? null,
				teamId ?? null,
				taskId ?? null
			] as const,
		byEmployee: (employeeId: string | undefined | null, teamId: string | undefined | null) =>
			['daily-plans', 'by-employee', ...(employeeId ? [employeeId] : []), ...(teamId ? [teamId] : [])] as const,
		byTask: (taskId: string | undefined | null) => ['daily-plans', 'by-task', ...(taskId ? [taskId] : [])] as const
	},

	// Keys related to teams (organization-team)
	organizationTeams: {
		// Standard organization teams keys (preserved for backward compatibility)
		all: ['organization-teams'] as const,
		listByScope: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			userId: string | undefined | null
		) => ['organization-teams', 'list-scope', tenantId ?? null, organizationId ?? null, userId ?? null] as const,
		paginated: (params: Record<string, string>) => ['organization-teams', 'paginated', params] as const,
		/** The person's organizations of the workspace, as the team menu groups them (#5204). */
		menuOrganizations: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			userId: string | undefined | null
		) =>
			[
				'organization-teams',
				'menu-organizations',
				tenantId ?? null,
				organizationId ?? null,
				userId ?? null
			] as const,
		detail: (teamId: string | undefined | null) => ['organization-teams', ...(teamId ? [teamId] : [])] as const,
		detailByScope: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			teamId: string | undefined | null,
			userId: string | undefined | null
		) =>
			[
				'organization-teams',
				'detail-scope',
				tenantId ?? null,
				organizationId ?? null,
				teamId ?? null,
				userId ?? null
			] as const,
		members: (teamId: string | undefined | null) =>
			['organization-teams', ...(teamId ? [teamId] : []), 'members'] as const,
		joinRequests: (teamId: string | undefined | null) =>
			['organization-teams', ...(teamId ? [teamId] : []), 'join-requests'] as const,

		// ✅ Mutation keys for team operations
		mutations: {
			create: (params: any | undefined | null) =>
				['organization-teams', 'mutations', 'create', ...(params ? [params] : [])] as const,
			update: (teamId: string | undefined | null) =>
				['organization-teams', 'mutations', 'update', ...(teamId ? [teamId] : [])] as const,
			edit: (teamId: string | undefined | null) =>
				['organization-teams', 'mutations', 'edit', ...(teamId ? [teamId] : [])] as const,
			delete: (teamId: string | undefined | null) =>
				['organization-teams', 'mutations', 'delete', ...(teamId ? [teamId] : [])] as const,
			removeUser: (userId: string | undefined | null) =>
				['organization-teams', 'mutations', 'remove-user', ...(userId ? [userId] : [])] as const,
			// ✅ New keys for employee operations
			employee: {
				all: ['organization-teams', 'mutations', 'employee'] as const,
				delete: (employeeId: string | undefined | null) =>
					[
						'organization-teams',
						'mutations',
						'employee',
						'delete',
						...(employeeId ? [employeeId] : [])
					] as const,
				update: (employeeId: string | undefined | null) =>
					[
						'organization-teams',
						'mutations',
						'employee',
						'update',
						...(employeeId ? [employeeId] : [])
					] as const,
				updateOrder: (employeeId: string | undefined | null) =>
					[
						'organization-teams',
						'mutations',
						'employee',
						'update-order',
						...(employeeId ? [employeeId] : [])
					] as const,
				updateActiveTask: (employeeId: string | undefined | null) =>
					[
						'organization-teams',
						'mutations',
						'employee',
						'update-active-task',
						...(employeeId ? [employeeId] : [])
					] as const
			}
		},

		// ✅ Request to join operations (consolidated from separate 'team' namespace)
		requestToJoin: {
			all: ['organization-teams', 'request-to-join'] as const,
			list: () => ['organization-teams', 'request-to-join', 'list'] as const,
			mutations: {
				request: ['organization-teams', 'request-to-join', 'request'] as const,
				validate: ['organization-teams', 'request-to-join', 'validate'] as const,
				resendCode: ['organization-teams', 'request-to-join', 'resend-code'] as const,
				acceptReject: ['organization-teams', 'request-to-join', 'accept-reject'] as const
			}
		}
	},

	tags: {
		all: ['tags'] as const
	},

	// Keys related to tasks
	taskViews: {
		all: ['task-views'] as const,
		list: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			teamId: string | undefined | null,
			userId: string | undefined | null
		) => ['task-views', 'list', tenantId ?? null, organizationId ?? null, teamId ?? null, userId ?? null] as const,
		detail: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			userId: string | undefined | null,
			viewId: string | undefined | null
		) => ['task-views', 'detail', tenantId ?? null, organizationId ?? null, userId ?? null, viewId ?? null] as const,
		/** Prefix shared by every builtIn key */
		builtInAll: ['task-views', 'built-in'] as const,
		builtIn: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			userId: string | undefined | null,
			key: string | undefined | null
		) => ['task-views', 'built-in', tenantId ?? null, organizationId ?? null, userId ?? null, key ?? null] as const
	},
	tasks: {
		// Standard task keys (preserved for backward compatibility)
		all: ['tasks'] as const,
		/** The trash of a team or a project, under `tasks.all`: a task change (a live hint, a delete) refetches it. */
		trash: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			teamId: string | undefined | null,
			projectId: string | undefined | null,
			search: string
		) => ['tasks', 'trash', tenantId ?? null, organizationId ?? null, teamId ?? null, projectId ?? null, search] as const,
		detail: (taskId: string | undefined | null) => ['tasks', ...(taskId ? [taskId] : [])] as const,
		byEmployee: (employeeId: string | undefined | null, teamId: string | undefined | null) =>
			['tasks', 'by-employee', ...(employeeId ? [employeeId] : []), ...(teamId ? [teamId] : [])] as const,
		byTeam: (teamId: string | undefined | null) => ['tasks', 'by-team', ...(teamId ? [teamId] : [])] as const,
		byTeamByScope: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			teamId: string | undefined | null,
			projectId: string | undefined | null
		) =>
			[
				'tasks',
				'by-team-scope',
				tenantId ?? null,
				organizationId ?? null,
				teamId ?? null,
				projectId ?? null
			] as const,
		byTeamAndProject: (teamId: string | undefined | null, projectId: string | undefined | null) =>
			['tasks', 'by-team', ...(teamId ? [teamId] : []), 'project', ...(projectId ? [projectId] : [])] as const,
		statistics: (teamId?: string | undefined | null) =>
			['tasks', 'statistics', ...(teamId ? [teamId] : [])] as const,
		statisticsByScope: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			teamId: string | undefined | null,
			taskId: string | undefined | null,
			employeeId: string | undefined | null
		) =>
			[
				'tasks',
				'statistics-scope',
				tenantId ?? null,
				organizationId ?? null,
				teamId ?? null,
				taskId ?? null,
				employeeId ?? null
			] as const,
		activity: (taskId: string | undefined | null) => ['tasks', ...(taskId ? [taskId] : []), 'activity'] as const,
		linked: (taskId: string | undefined | null) => ['tasks', ...(taskId ? [taskId] : []), 'linked'] as const,
		// Under `tasks` on purpose: the task mutations invalidate `tasks.all`, so an edit refreshes its activity log.
		activityLog: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			taskId: string | undefined | null
		) => ['tasks', 'activity-log', tenantId ?? null, organizationId ?? null, taskId ?? null] as const
	},

	notifications: {
		all: ['notifications'] as const,
		inbox: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			employeeId: string | undefined | null
		) => ['notifications', 'inbox', tenantId ?? null, organizationId ?? null, employeeId ?? null] as const,
		unreadCount: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			employeeId: string | undefined | null
		) => ['notifications', 'unread-count', tenantId ?? null, organizationId ?? null, employeeId ?? null] as const,
		settings: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			employeeId: string | undefined | null
		) => ['notifications', 'settings', tenantId ?? null, organizationId ?? null, employeeId ?? null] as const
	},

	// Goals: the goals a person may read, and where they (or each member of a team they manage) stand against them.
	// The user is part of every key: what one sign-in may read never shows for the next one.
	timeGoals: {
		all: ['time-goals'] as const,
		list: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			userId: string | undefined | null
		) => ['time-goals', 'list', tenantId ?? null, organizationId ?? null, userId ?? null] as const,
		progress: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			userId: string | undefined | null,
			teamId: string | undefined | null
		) =>
			[
				'time-goals',
				'progress',
				tenantId ?? null,
				organizationId ?? null,
				userId ?? null,
				teamId ?? null
			] as const
	},

	// Settings → API tokens: whether the server offers them, and the person's own tokens. The tenant and the user are
	// part of every key: one sign-in's tokens never show for the next one.
	userApiTokens: {
		all: ['user-api-tokens'] as const,
		config: (tenantId: string | undefined | null, userId: string | undefined | null) =>
			['user-api-tokens', 'config', tenantId ?? null, userId ?? null] as const,
		list: (tenantId: string | undefined | null, userId: string | undefined | null) =>
			['user-api-tokens', 'list', tenantId ?? null, userId ?? null] as const
	},

	// Settings → Embeds: whether the server has embeds on (per person, an admin's route), and the organization's
	// allowed sites and credentials.
	embeds: {
		all: ['embeds'] as const,
		config: (tenantId: string | undefined | null, userId: string | undefined | null) =>
			['embeds', 'config', tenantId ?? null, userId ?? null] as const,
		origins: (tenantId: string | undefined | null, organizationId: string | undefined | null) =>
			['embeds', 'origins', tenantId ?? null, organizationId ?? null] as const,
		credentials: (tenantId: string | undefined | null, organizationId: string | undefined | null) =>
			['embeds', 'credentials', tenantId ?? null, organizationId ?? null] as const,
		// The sites the signed-in person allowed to use their timer (Settings > Security): each person's own
		siteGrants: (userId: string | undefined | null) => ['embeds', 'site-grants', userId ?? null] as const
	},

	// Settings → Automations: the organization's rules, the templates and a rule's run history. The user is part of
	// every key: what one sign-in read (or was refused) never shows for the next one.
	taskAutomations: {
		all: ['task-automations'] as const,
		templates: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			userId: string | undefined | null
		) => ['task-automations', 'templates', tenantId ?? null, organizationId ?? null, userId ?? null] as const,
		rules: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			userId: string | undefined | null
		) => ['task-automations', 'rules', tenantId ?? null, organizationId ?? null, userId ?? null] as const,
		runs: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			userId: string | undefined | null,
			ruleId: string | undefined | null
		) => ['task-automations', 'runs', tenantId ?? null, organizationId ?? null, userId ?? null, ruleId ?? null] as const
	},

	inbox: {
		all: ['inbox'] as const,
		items: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			userId: string | undefined | null,
			filters: string
		) => ['inbox', 'items', tenantId ?? null, organizationId ?? null, userId ?? null, filters] as const,
		counts: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			userId: string | undefined | null
		) => ['inbox', 'counts', tenantId ?? null, organizationId ?? null, userId ?? null] as const,
		// One item as the caller sees it: its read, archive and snooze state are the caller's, so the key names the
		// whole scope, as the lists' keys do.
		item: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			userId: string | undefined | null,
			id: string | undefined | null
		) => ['inbox', 'item', tenantId ?? null, organizationId ?? null, userId ?? null, id ?? null] as const,
		// Whether emails and web push can deliver for the organization: the platform's answer, not the caller's.
		deliveryStatus: (tenantId: string | undefined | null, organizationId: string | undefined | null) =>
			['inbox', 'delivery-status', tenantId ?? null, organizationId ?? null] as const
	},
	chat: {
		all: ['chat'] as const,
		conversations: (tenantId: string | undefined | null, organizationId: string | undefined | null, userId: string | undefined | null) =>
			['chat', 'conversations', tenantId ?? null, organizationId ?? null, userId ?? null] as const,
		browse: (tenantId: string | undefined | null, organizationId: string | undefined | null, userId: string | undefined | null) =>
			['chat', 'browse', tenantId ?? null, organizationId ?? null, userId ?? null] as const,
		states: (tenantId: string | undefined | null, organizationId: string | undefined | null, userId: string | undefined | null) =>
			['chat', 'states', tenantId ?? null, organizationId ?? null, userId ?? null] as const,
		people: (tenantId: string | undefined | null, organizationId: string | undefined | null) =>
			['chat', 'people', tenantId ?? null, organizationId ?? null] as const,
		messages: (tenantId: string | undefined | null, conversationId: string | undefined | null) =>
			['chat', 'messages', tenantId ?? null, conversationId ?? null] as const,
		thread: (tenantId: string | undefined | null, rootMessageId: string | undefined | null) =>
			['chat', 'thread', tenantId ?? null, rootMessageId ?? null] as const,
		threads: (tenantId: string | undefined | null, userId: string | undefined | null) => ['chat', 'threads', tenantId ?? null, userId ?? null] as const,
		members: (tenantId: string | undefined | null, conversationId: string | undefined | null) =>
			['chat', 'members', tenantId ?? null, conversationId ?? null] as const,
		files: (tenantId: string | undefined | null, conversationId: string | undefined | null) =>
			['chat', 'files', tenantId ?? null, conversationId ?? null] as const
	},

	// The preview of a link, one per link and kept for the session. Outside the `chat` prefix on purpose: the live
	// channel invalidates `['chat']` on every change, and no message event changes what a page says about itself.
	chatLinkPreview: (tenantId: string | undefined | null, url: string) => ['chat-link-preview', tenantId ?? null, url] as const,
	chatLinkPreviewPicture: (tenantId: string | undefined | null, url: string) =>
		['chat-link-preview-picture', tenantId ?? null, url] as const,
	// A channel's incoming webhooks, for its managers. Outside the `chat` prefix too: the live channel's invalidation
	// on every message has no reason to read the list again; the Integrations dialog reads it when it opens.
	chatWebhooks: (tenantId: string | undefined | null, conversationId: string | undefined | null) =>
		['chat-webhooks', tenantId ?? null, conversationId ?? null] as const,

	taskComments: {
		all: ['task-comments'] as const,
		byTask: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			taskId: string | undefined | null
		) => ['task-comments', 'by-task', tenantId ?? null, organizationId ?? null, taskId ?? null] as const,
		/** Under the task's comments key: whatever refetches the comments (a live hint, a post) refetches these too. */
		reactionsByTask: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			taskId: string | undefined | null
		) => ['task-comments', 'by-task', tenantId ?? null, organizationId ?? null, taskId ?? null, 'reactions'] as const
	},

	taskMetadata: {
		bootstrap: (scope: TaskMetadataScope, include?: readonly TaskMetadataSection[]) =>
			[
				'task-metadata',
				'bootstrap',
				scope.tenantId,
				scope.organizationId,
				scope.organizationTeamId ?? null,
				scope.projectId ?? null,
				canonicalizeTaskMetadataInclude(include).join(',')
			] as const
	},

	// Keys related to activities
	activities: {
		all: ['activities'] as const,
		byTask: (
			taskId: string | undefined | null,
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			defaultRange?: string | undefined | null,
			unitOfTime?: string | undefined | null
		) =>
			[
				'activities',
				'by-task',
				...(taskId ? [taskId] : []),
				...(tenantId ? [tenantId] : []),
				...(organizationId ? [organizationId] : []),
				...(defaultRange ? [defaultRange] : []),
				...(unitOfTime ? [unitOfTime] : [])
			] as const,
		dailyChart: (params: Record<string, any>) => ['activities', 'daily-activity-report-chart', params] as const,
		daily: (params: Record<string, any>) => ['activities', 'daily-activity-report', params] as const,
		weekly: (params: Record<string, any>) => ['activities', 'weekly-activity-report', params] as const,
		statisticsCounts: (params: Record<string, any>) => ['activities', 'statistics-counts', params] as const,
		/** The time on breaks of a Time & Activity period (#5216). */
		breaks: (params: Record<string, unknown>) => ['activities', 'breaks', params] as const,
		activityReport: (params: Record<string, any>) => ['activities', 'activity-report', params] as const
	},

	profileActivity: {
		byScope: (request: TProfileActivityRequest) =>
			[
				'profile-activity',
				request.tenantId,
				request.organizationId,
				request.organizationTeamId ?? null,
				request.employeeId,
				request.startDate,
				request.endDate,
				request.timeZone,
				request.includeDaily === true
			] as const
	},

	// Keys related to task statuses
	taskStatuses: {
		all: ['task-statuses'] as const,
		byTeam: (teamId: string | undefined | null) =>
			['task-statuses', 'by-team', ...(teamId ? [teamId] : [])] as const,
		byScope: (scope: TaskMetadataScope) =>
			[
				'task-statuses',
				'by-scope',
				scope.tenantId,
				scope.organizationId,
				scope.organizationTeamId ?? null,
				scope.projectId ?? null
			] as const,
		detail: (statusId: string | undefined | null) => ['task-statuses', ...(statusId ? [statusId] : [])] as const
	},

	// Keys related to task priorities
	taskPriorities: {
		all: ['task-priorities'] as const,
		byTeam: (teamId: string | undefined | null) =>
			['task-priorities', 'by-team', ...(teamId ? [teamId] : [])] as const,
		byScope: (scope: TaskMetadataScope) =>
			[
				'task-priorities',
				'by-scope',
				scope.tenantId,
				scope.organizationId,
				scope.organizationTeamId ?? null,
				scope.projectId ?? null
			] as const,
		detail: (priorityId: string | undefined | null) =>
			['task-priorities', ...(priorityId ? [priorityId] : [])] as const
	},

	// Keys related to task sizes
	taskSizes: {
		all: ['task-sizes'] as const,
		byTeam: (teamId: string | undefined | null) => ['task-sizes', 'by-team', ...(teamId ? [teamId] : [])] as const,
		byScope: (scope: TaskMetadataScope) =>
			[
				'task-sizes',
				'by-scope',
				scope.tenantId,
				scope.organizationId,
				scope.organizationTeamId ?? null,
				scope.projectId ?? null
			] as const,
		detail: (sizeId: string | undefined | null) => ['task-sizes', ...(sizeId ? [sizeId] : [])] as const
	},

	// Keys related to task labels (tags)
	taskLabels: {
		all: ['task-labels'] as const,
		byTeam: (teamId: string | undefined | null) => ['task-labels', 'by-team', ...(teamId ? [teamId] : [])] as const,
		byScope: (scope: TaskMetadataScope) =>
			[
				'task-labels',
				'by-scope',
				scope.tenantId,
				scope.organizationId,
				scope.organizationTeamId ?? null,
				scope.projectId ?? null
			] as const,
		detail: (labelId: string | undefined | null) => ['task-labels', ...(labelId ? [labelId] : [])] as const
	},

	// Keys related to issue types
	issueTypes: {
		all: ['issue-types'] as const,
		byTeam: (teamId: string | undefined | null) => ['issue-types', 'by-team', ...(teamId ? [teamId] : [])] as const,
		byScope: (scope: TaskMetadataScope) =>
			[
				'issue-types',
				'by-scope',
				scope.tenantId,
				scope.organizationId,
				scope.organizationTeamId ?? null,
				scope.projectId ?? null
			] as const,
		detail: (issueTypeId: string | undefined | null) =>
			['issue-types', ...(issueTypeId ? [issueTypeId] : [])] as const
	},

	// Keys related to task versions
	taskVersions: {
		all: ['task-versions'] as const,
		byTeam: (teamId: string | undefined | null) =>
			['task-versions', 'by-team', ...(teamId ? [teamId] : [])] as const,
		byScope: (scope: TaskMetadataScope) =>
			[
				'task-versions',
				'by-scope',
				scope.tenantId,
				scope.organizationId,
				scope.organizationTeamId ?? null,
				scope.projectId ?? null
			] as const,
		detail: (versionId: string | undefined | null) => ['task-versions', ...(versionId ? [versionId] : [])] as const
	},

	// Keys related to task related issue types
	taskRelatedIssueTypes: {
		all: ['task-related-issue-types'] as const,
		byTeam: (teamId: string | undefined | null) =>
			['task-related-issue-types', 'by-team', ...(teamId ? [teamId] : [])] as const,
		byScope: (scope: TaskMetadataScope) =>
			[
				'task-related-issue-types',
				'by-scope',
				scope.tenantId,
				scope.organizationId,
				scope.organizationTeamId ?? null,
				scope.projectId ?? null
			] as const,
		detail: (relatedIssueTypeId: string | undefined | null) =>
			['task-related-issue-types', ...(relatedIssueTypeId ? [relatedIssueTypeId] : [])] as const
	},

	// Keys related to projects
	projects: {
		all: ['projects'] as const,
		detail: (projectId: string | undefined | null) => ['projects', ...(projectId ? [projectId] : [])] as const
	},

	// Keys related to clients (organization contacts of the client type)
	clients: {
		all: ['clients'] as const,
		list: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			includeArchived: boolean
		) => ['clients', 'list', tenantId ?? null, organizationId ?? null, includeArchived] as const
	},

	// Keys related to invoices
	invoices: {
		all: ['invoices'] as const,
		list: (tenantId: string | undefined | null, organizationId: string | undefined | null) =>
			['invoices', 'list', tenantId ?? null, organizationId ?? null] as const,
		ofClient: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			clientId: string | undefined | null
		) => ['invoices', 'client', tenantId ?? null, organizationId ?? null, clientId ?? null] as const,
		highestNumber: (tenantId: string | undefined | null) =>
			['invoices', 'highest-number', tenantId ?? null] as const,
		/** The drafts and the invoices still owed, read whole. */
		live: (tenantId: string | undefined | null, organizationId: string | undefined | null) =>
			['invoices', 'live', tenantId ?? null, organizationId ?? null] as const,
		detail: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			invoiceId: string | undefined | null
		) => ['invoices', 'detail', tenantId ?? null, organizationId ?? null, invoiceId ?? null] as const
	},

	// Keys related to the billing schedules of clients
	invoiceSchedules: {
		all: ['invoice-schedules'] as const,
		/** The workspace's schedules; with a client, that client's, which holds one at most. */
		list: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			clientId: string | undefined | null
		) => ['invoice-schedules', 'list', tenantId ?? null, organizationId ?? null, clientId ?? null] as const,
		runs: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			scheduleId: string | undefined | null
		) => ['invoice-schedules', 'runs', tenantId ?? null, organizationId ?? null, scheduleId ?? null] as const
	},

	// Keys related to organization projects
	organizationProjects: {
		all: ['organization-projects'] as const,
		detail: (projectId: string | undefined | null) =>
			['organization-projects', ...(projectId ? [projectId] : [])] as const,
		detailByScope: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			projectId: string | undefined | null
		) =>
			[
				'organization-projects',
				'detail-scope',
				tenantId ?? null,
				organizationId ?? null,
				projectId ?? null
			] as const,
		byOrganization: (organizationId: string | undefined | null, tenantId: string | undefined | null) =>
			[
				'organization-projects',
				'by-organization',
				...(organizationId ? [organizationId] : []),
				...(tenantId ? [tenantId] : [])
			] as const,
		byScope: (tenantId: string | undefined | null, organizationId: string | undefined | null) =>
			['organization-projects', 'by-scope', tenantId ?? null, organizationId ?? null] as const,
		withQueries: (queries: Record<string, string> | undefined | null) =>
			['organization-projects', 'with-queries', ...(queries ? [queries] : [])] as const,
		withQueriesByScope: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			queries: Record<string, string> | undefined | null
		) =>
			[
				'organization-projects',
				'with-queries-scope',
				tenantId ?? null,
				organizationId ?? null,
				queries ?? null
			] as const,
		paginationByScope: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			pagination: { skip?: number; take?: number }
		) =>
			['organization-projects', 'pagination-scope', tenantId ?? null, organizationId ?? null, pagination] as const
	},

	// The signed-in member's saved reports (a report's period, filters and grouping, and its read-only link)
	savedReports: {
		all: ['saved-reports'] as const,
		list: (
			tenantId: string | null | undefined,
			organizationId: string | null | undefined,
			userId: string | null | undefined
		) => ['saved-reports', 'list', tenantId ?? null, organizationId ?? null, userId ?? null] as const,
		// A shared report read through its link, without a session
		shared: (token: string | null | undefined) => ['saved-reports', 'shared', token ?? null] as const,
		// Whether Gauzy keeps the labels of entries on a saved report (ever-gauzy#12073): once per workspace, and out of
		// `all`, so a write's refresh of the list does not ask it again
		entryLabelsSupport: (tenantId: string | null | undefined, organizationId: string | null | undefined) =>
			['saved-report-entry-labels-support', tenantId ?? '', organizationId ?? ''] as const
	},

	// Keys related to the Timesheet / Timer
	timesheet: {
		all: ['timesheet'] as const,
		// Under `timesheet` so the invalidation every time-log mutation runs also refreshes the reports.
		reports: {
			all: ['timesheet', 'reports'] as const,
			changedLogs: (params: Record<string, unknown>) => ['timesheet', 'reports', 'changed-logs', params] as const,
			owedAmounts: (params: Record<string, unknown>) => ['timesheet', 'reports', 'owed-amounts', params] as const,
			billableLogs: (params: Record<string, unknown>) =>
				['timesheet', 'reports', 'billable-logs', params] as const,
			projectBudgets: (params: Record<string, unknown>) =>
				['timesheet', 'reports', 'project-budgets', params] as const
		},
		dailyReport: (date: string | null | undefined) =>
			['timesheet', 'daily-report', ...(date ? [date] : [])] as const,
		timerLogsDailyReport: (
			tenantId: string | null | undefined,
			organizationId: string | null | undefined,
			employeeIds: string[] | null | undefined,
			startDate: string | null | undefined,
			endDate: string | null | undefined
		) =>
			[
				'timesheet',
				'timer-logs-daily-report',
				...(tenantId ? [tenantId] : []),
				...(organizationId ? [organizationId] : []),
				...(employeeIds && employeeIds.length ? [employeeIds.join(',')] : []),
				...(startDate ? [startDate] : []),
				...(endDate ? [endDate] : [])
			] as const,
		timeLog: (logId: string | null | undefined) => ['timesheet', 'time-log', ...(logId ? [logId] : [])] as const,
		// Under `timesheet` so an edit, a deletion or a status change refreshes the history it adds a row to.
		history: {
			entry: (scope: { tenantId: string; organizationId: string; entryId: string }) =>
				['timesheet', 'history', 'entry', scope] as const,
			period: (params: Record<string, unknown>) => ['timesheet', 'history', 'period', params] as const
		},
		// Under `timesheet` so a saved or removed entry never leaves a stale overlap answer behind.
		conflicts: (params: {
			tenantId: string | null;
			organizationId: string | null;
			employeeId: string;
			startDate: string;
			endDate: string;
			ignoreId: string | null;
		}) => ['timesheet', 'conflicts', params] as const,
		logs: (
			tenantId: string | null | undefined,
			organizationId: string | null | undefined,
			startDate: string | null | undefined,
			endDate: string | null | undefined,
			employeeIds?: string[] | null | undefined,
			projectIds?: string[] | null | undefined,
			taskIds?: string[] | null | undefined,
			status?: string[] | null | undefined
		) =>
			[
				'timesheet',
				'logs',
				...(tenantId ? [tenantId] : []),
				...(organizationId ? [organizationId] : []),
				...(startDate ? [startDate] : []),
				...(endDate ? [endDate] : []),
				...(employeeIds && employeeIds.length ? [employeeIds.join(',')] : []),
				...(projectIds && projectIds.length ? [projectIds.join(',')] : []),
				...(taskIds && taskIds.length ? [taskIds.join(',')] : []),
				...(status && status.length ? [status.join(',')] : [])
			] as const
	},

	// Keys related to Timer activities and limits
	timer: {
		all: ['timer'] as const,
		timer: (teamId?: string | null) => ['timer', ...(teamId ? [teamId] : [])] as const,
		byScope: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			teamId: string | undefined | null,
			userId: string | undefined | null
		) =>
			['timer', 'state-scope', tenantId ?? null, organizationId ?? null, teamId ?? null, userId ?? null] as const,
		statusByScope: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			teamId: string | undefined | null,
			userId: string | undefined | null
		) => ['timer', 'scope', tenantId ?? null, organizationId ?? null, teamId ?? null, userId ?? null] as const,
		lastLog: (employeeId: string | undefined | null) => ['timer', 'last-log', employeeId ?? null] as const,
		lastLogsOf: (employeeIdsKey: string) => ['timer', 'last-logs', employeeIdsKey] as const,
		timeLimits: {
			all: ['timer', 'time-limits'] as const,
			byParams: (params: Record<string, any> | null) =>
				['timer', 'time-limits', 'by-params', ...(params ? [params] : [])] as const
		},
		timeSlots: {
			all: ['timer', 'time-slots'] as const,
			byParams: (params: Record<string, any> | null) =>
				['timer', 'time-slots', 'by-params', ...(params ? [params] : [])] as const,
			operations: {
				all: ['timer', 'time-slots', 'operations'] as const,
				delete: (ids: string[] | undefined | null) =>
					['timer', 'time-slots', 'operations', 'delete', ...(ids ? [ids.join(',')] : [])] as const
			}
		}
	},

	// Keys related to languages
	languages: {
		all: ['languages'] as const,
		system: (isSystem: boolean) => ['languages', 'system', isSystem] as const,
		byScope: (tenantId: string | undefined | null, userId: string | undefined | null, isSystem: boolean) =>
			['languages', 'scope', tenantId ?? null, userId ?? null, isSystem] as const,
		byCode: (code: string | undefined | null) => ['languages', 'by-code', ...(code ? [code] : [])] as const
	},

	// Keys related to currencies
	currencies: {
		all: ['currencies'] as const,
		byScope: (tenantId: string | undefined | null, organizationId: string | undefined | null) =>
			['currencies', 'scope', tenantId ?? null, organizationId ?? null] as const,
		byOrganization: (tenantId: string | undefined | null, organizationId: string | undefined | null) =>
			[
				'currencies',
				'organization',
				...(tenantId ? [tenantId] : []),
				...(organizationId ? [organizationId] : [])
			] as const
	},

	// Keys related to integration
	integrations: {
		all: ['integrations'] as const,
		linear: {
			all: ['integrations', 'linear'] as const,
			status: (tenantId: string | undefined | null, organizationId: string | undefined | null) =>
				['integrations', 'linear', 'status', tenantId ?? null, organizationId ?? null] as const,
			mappings: (tenantId: string | undefined | null, organizationId: string | undefined | null, integrationId: string | undefined | null) =>
				['integrations', 'linear', 'mappings', tenantId ?? null, organizationId ?? null, integrationId ?? null] as const,
			teams: (tenantId: string | undefined | null, organizationId: string | undefined | null, integrationId: string | undefined | null) =>
				['integrations', 'linear', 'teams', tenantId ?? null, organizationId ?? null, integrationId ?? null] as const,
			runs: (tenantId: string | undefined | null, organizationId: string | undefined | null, integrationId: string | undefined | null) =>
				['integrations', 'linear', 'runs', tenantId ?? null, organizationId ?? null, integrationId ?? null] as const,
			/** Every conflict list of the provider (a resolve or a finished run reads them again). */
			conflictsAll: ['integrations', 'linear', 'conflicts'] as const,
			conflicts: (
				tenantId: string | undefined | null,
				organizationId: string | undefined | null,
				integrationId: string | undefined | null,
				status: string | undefined | null,
				runId: string | undefined | null
			) => ['integrations', 'linear', 'conflicts', tenantId ?? null, organizationId ?? null, integrationId ?? null, status ?? null, runId ?? null] as const
		},
		asana: {
			all: ['integrations', 'asana'] as const,
			status: (tenantId: string | undefined | null, organizationId: string | undefined | null) =>
				['integrations', 'asana', 'status', tenantId ?? null, organizationId ?? null] as const,
			mappings: (tenantId: string | undefined | null, organizationId: string | undefined | null, integrationId: string | undefined | null) =>
				['integrations', 'asana', 'mappings', tenantId ?? null, organizationId ?? null, integrationId ?? null] as const,
			metadata: (tenantId: string | undefined | null, organizationId: string | undefined | null, integrationId: string | undefined | null) =>
				['integrations', 'asana', 'metadata', tenantId ?? null, organizationId ?? null, integrationId ?? null] as const,
			projects: (tenantId: string | undefined | null, organizationId: string | undefined | null, integrationId: string | undefined | null, workspaceGid: string | undefined | null) =>
				['integrations', 'asana', 'projects', tenantId ?? null, organizationId ?? null, integrationId ?? null, workspaceGid ?? null] as const,
			sections: (tenantId: string | undefined | null, organizationId: string | undefined | null, integrationId: string | undefined | null, projectGid: string | undefined | null) =>
				['integrations', 'asana', 'sections', tenantId ?? null, organizationId ?? null, integrationId ?? null, projectGid ?? null] as const,
			runs: (tenantId: string | undefined | null, organizationId: string | undefined | null, integrationId: string | undefined | null) =>
				['integrations', 'asana', 'runs', tenantId ?? null, organizationId ?? null, integrationId ?? null] as const,
			/** Every conflict list of the provider (a resolve or a finished run reads them again). */
			conflictsAll: ['integrations', 'asana', 'conflicts'] as const,
			conflicts: (
				tenantId: string | undefined | null,
				organizationId: string | undefined | null,
				integrationId: string | undefined | null,
				status: string | undefined | null,
				runId: string | undefined | null
			) => ['integrations', 'asana', 'conflicts', tenantId ?? null, organizationId ?? null, integrationId ?? null, status ?? null, runId ?? null] as const
		},
		trello: {
			all: ['integrations', 'trello'] as const,
			status: (tenantId: string | undefined | null, organizationId: string | undefined | null) =>
				['integrations', 'trello', 'status', tenantId ?? null, organizationId ?? null] as const,
			mappings: (tenantId: string | undefined | null, organizationId: string | undefined | null, integrationId: string | undefined | null) =>
				['integrations', 'trello', 'mappings', tenantId ?? null, organizationId ?? null, integrationId ?? null] as const,
			metadata: (tenantId: string | undefined | null, organizationId: string | undefined | null, integrationId: string | undefined | null) =>
				['integrations', 'trello', 'metadata', tenantId ?? null, organizationId ?? null, integrationId ?? null] as const,
			lists: (tenantId: string | undefined | null, organizationId: string | undefined | null, integrationId: string | undefined | null, boardId: string | undefined | null) =>
				['integrations', 'trello', 'lists', tenantId ?? null, organizationId ?? null, integrationId ?? null, boardId ?? null] as const,
			runs: (tenantId: string | undefined | null, organizationId: string | undefined | null, integrationId: string | undefined | null) =>
				['integrations', 'trello', 'runs', tenantId ?? null, organizationId ?? null, integrationId ?? null] as const,
			/** Every conflict list of the provider (a resolve or a finished run reads them again). */
			conflictsAll: ['integrations', 'trello', 'conflicts'] as const,
			conflicts: (
				tenantId: string | undefined | null,
				organizationId: string | undefined | null,
				integrationId: string | undefined | null,
				status: string | undefined | null,
				runId: string | undefined | null
			) => ['integrations', 'trello', 'conflicts', tenantId ?? null, organizationId ?? null, integrationId ?? null, status ?? null, runId ?? null] as const
		},
		jira: {
			all: ['integrations', 'jira'] as const,
			status: (tenantId: string | undefined | null, organizationId: string | undefined | null) =>
				['integrations', 'jira', 'status', tenantId ?? null, organizationId ?? null] as const,
			sites: (tenantId: string | undefined | null, organizationId: string | undefined | null, integrationId: string | undefined | null) =>
				['integrations', 'jira', 'sites', tenantId ?? null, organizationId ?? null, integrationId ?? null] as const,
			mappings: (tenantId: string | undefined | null, organizationId: string | undefined | null, integrationId: string | undefined | null) =>
				['integrations', 'jira', 'mappings', tenantId ?? null, organizationId ?? null, integrationId ?? null] as const,
			/** The projects of the connection's site (keyed by the site: a new site has other projects). */
			projects: (tenantId: string | undefined | null, organizationId: string | undefined | null, integrationId: string | undefined | null, cloudId: string | undefined | null) =>
				['integrations', 'jira', 'projects', tenantId ?? null, organizationId ?? null, integrationId ?? null, cloudId ?? null] as const,
			/** One project's statuses and issue types, keyed by the site too (two sites may hold a project of the same id). */
			project: (tenantId: string | undefined | null, organizationId: string | undefined | null, integrationId: string | undefined | null, cloudId: string | undefined | null, jiraProjectId: string | undefined | null) =>
				['integrations', 'jira', 'project', tenantId ?? null, organizationId ?? null, integrationId ?? null, cloudId ?? null, jiraProjectId ?? null] as const,
			runs: (tenantId: string | undefined | null, organizationId: string | undefined | null, integrationId: string | undefined | null) =>
				['integrations', 'jira', 'runs', tenantId ?? null, organizationId ?? null, integrationId ?? null] as const,
			/** Every conflict list of the provider (a resolve or a finished run reads them again). */
			conflictsAll: ['integrations', 'jira', 'conflicts'] as const,
			conflicts: (
				tenantId: string | undefined | null,
				organizationId: string | undefined | null,
				integrationId: string | undefined | null,
				status: string | undefined | null,
				runId: string | undefined | null
			) => ['integrations', 'jira', 'conflicts', tenantId ?? null, organizationId ?? null, integrationId ?? null, status ?? null, runId ?? null] as const
		},
		types: (tenantId: string | undefined | null) =>
			['integrations', 'types', ...(tenantId ? [tenantId] : [])] as const,
		byTenant: (tenantId: string | undefined | null) =>
			['integrations', 'tenant', ...(tenantId ? [tenantId] : [])] as const,
		byTypeAndQuery: (integrationTypeId: string | undefined | null, searchQuery: string | undefined | null) =>
			[
				'integrations',
				'by-type-query',
				...(integrationTypeId ? [integrationTypeId] : []),
				...(searchQuery ? [searchQuery] : [])
			] as const,
		tenantByName: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			name: string | undefined | null
		) =>
			[
				'integrations',
				'tenant-by-name',
				...(tenantId ? [tenantId] : []),
				...(organizationId ? [organizationId] : []),
				...(name ? [name] : [])
			] as const,
		github: {
			all: ['integrations', 'github'] as const,
			metadata: (
				tenantId: string | undefined | null,
				organizationId: string | undefined | null,
				integrationId: string | undefined | null
			) =>
				[
					'integrations',
					'github',
					'metadata',
					...(tenantId ? [tenantId] : []),
					...(organizationId ? [organizationId] : []),
					...(integrationId ? [integrationId] : [])
				] as const,
			repositories: (
				tenantId: string | undefined | null,
				organizationId: string | undefined | null,
				integrationId: string | undefined | null
			) =>
				[
					'integrations',
					'github',
					'repositories',
					...(tenantId ? [tenantId] : []),
					...(organizationId ? [organizationId] : []),
					...(integrationId ? [integrationId] : [])
				] as const
		}
	},

	// Keys related to API health check
	apiCheck: {
		all: ['api-check'] as const,
		health: ['api-check', 'health'] as const
	},

	appVersion: {
		all: ['app-version'] as const
	},

	changelog: {
		all: ['changelog'] as const,
		entries: (platform: string) => ['changelog', platform] as const
	},

	// Keys related to email verification
	emailVerification: {
		all: ['email-verification'] as const,
		verifyToken: (email: string | undefined | null, token: string | undefined | null) =>
			['email-verification', 'verify-token', ...(email ? [email] : []), ...(token ? [token] : [])] as const
	},

	// Keys related to favorites
	favorites: {
		all: ['favorites'] as const,
		byEmployee: (employeeId: string | undefined | null) =>
			['favorites', 'by-employee', ...(employeeId ? [employeeId] : [])] as const,
		detail: (favoriteId: string | undefined | null) => ['favorites', ...(favoriteId ? [favoriteId] : [])] as const
	},

	board: {
		liveCollaboration: ['live-collaboration'] as const
	},

	// Meetings the signed-in member scheduled (Ever Gauzy employee appointments)
	meetings: {
		all: ['meetings'] as const,
		scheduled: (employeeId: string | undefined | null) =>
			['meetings', 'scheduled', ...(employeeId ? [employeeId] : [])] as const,
		// The meetings others host that the member is invited to (#5022)
		invited: (employeeId: string | undefined | null) =>
			['meetings', 'invited', ...(employeeId ? [employeeId] : [])] as const
	},

	timeLogs: {
		all: ['time-logs'] as const,
		/** Whether the API files entries under labels of their own (Gauzy #12029), per tenant and organization. */
		entryLabelsSupport: (tenantId: string | null | undefined, organizationId: string | null | undefined) =>
			['time-logs', 'entry-labels-support', tenantId ?? '', organizationId ?? ''] as const,
		dailyReport: {
			withParams: (params: Record<string, any> | null) =>
				[
					'time-logs',
					'daily-report',
					'with-params',
					...(params ? Object.entries(params).map(([key, value]) => `${key}-${value}`) : [])
				] as const
		},
		withParams: (params: Record<string, any> | null) =>
			[
				'time-logs',
				'with-params',
				...(params ? Object.entries(params).map(([key, value]) => `${key}-${value}`) : [])
			] as const
	},
	// Ever Platform settings (the paired API's connection parts and this app's anonymous usage statistics)
	everPlatform: {
		all: ['ever-platform'] as const,
		connect: {
			all: ['ever-platform', 'connect'] as const,
			health: (tenantId: string | undefined | null, userId: string | undefined | null) =>
				['ever-platform', 'connect', 'health', tenantId ?? null, userId ?? null] as const,
			status: (tenantId: string | undefined | null, organizationId: string | undefined | null) =>
				['ever-platform', 'connect', 'status', tenantId ?? null, organizationId ?? null] as const,
			integrations: (tenantId: string | undefined | null, organizationId: string | undefined | null) =>
				['ever-platform', 'connect', 'integrations', tenantId ?? null, organizationId ?? null] as const,
			entitlement: (tenantId: string | undefined | null, organizationId: string | undefined | null) =>
				['ever-platform', 'connect', 'entitlement', tenantId ?? null, organizationId ?? null] as const
		},
		stats: {
			all: ['ever-platform', 'stats'] as const,
			view: (tenantId: string | undefined | null, userId: string | undefined | null) =>
				['ever-platform', 'stats', 'view', tenantId ?? null, userId ?? null] as const,
			last: (tenantId: string | undefined | null, userId: string | undefined | null) =>
				['ever-platform', 'stats', 'last', tenantId ?? null, userId ?? null] as const
		}
	},
	// The licence suggestions of a self-hosted workspace: one answer per tenant and person (only administrators ask)
	licence: {
		all: ['licence'] as const,
		summary: (tenantId: string | undefined | null, userId: string | undefined | null) =>
			['licence', 'summary', tenantId ?? null, userId ?? null] as const
	},
	// Writing help of the rich editors: whether the deployment holds its own AI key (no id, one answer per server)
	editorAssist: {
		availability: ['editor-assist', 'availability'] as const
	},
	dictation: {
		availability: ['dictation', 'availability'] as const
	},
	voiceFill: {
		availability: ['voice-fill', 'availability'] as const
	},
	rates: {
		all: ['rates'] as const,
		project: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			projectId: string | undefined | null
		) => ['rates', 'project', tenantId ?? null, organizationId ?? null, projectId ?? null] as const,
		payRate: (
			tenantId: string | undefined | null,
			organizationId: string | undefined | null,
			employeeId: string | undefined | null
		) => ['rates', 'pay', tenantId ?? null, organizationId ?? null, employeeId ?? null] as const
	},
	entityFiles: {
		all: ['entity-files'] as const,
		byEntity: (organizationId: string, entity: string, entityId: string) =>
			['entity-files', organizationId, entity, entityId] as const
	},

	// The Docs pages (platform documents of kind PAGE): the tree, one page, its path, versions, the trash, a search
	docs: {
		all: ['docs'] as const,
		tree: (tenantId: string | undefined | null, organizationId: string | undefined | null) =>
			['docs', 'tree', tenantId ?? null, organizationId ?? null] as const,
		trash: (tenantId: string | undefined | null, organizationId: string | undefined | null) =>
			['docs', 'trash', tenantId ?? null, organizationId ?? null] as const,
		page: (tenantId: string | undefined | null, pageId: string | undefined | null) =>
			['docs', 'page', tenantId ?? null, pageId ?? null] as const,
		path: (tenantId: string | undefined | null, pageId: string | undefined | null) =>
			['docs', 'path', tenantId ?? null, pageId ?? null] as const,
		versions: (tenantId: string | undefined | null, pageId: string | undefined | null) =>
			['docs', 'versions', tenantId ?? null, pageId ?? null] as const,
		search: (tenantId: string | undefined | null, organizationId: string | undefined | null, query: string) =>
			['docs', 'search', tenantId ?? null, organizationId ?? null, query] as const,
		projectPages: (tenantId: string | undefined | null, organizationId: string | undefined | null, projectId: string | undefined | null) =>
			['docs', 'project-pages', tenantId ?? null, organizationId ?? null, projectId ?? null] as const,
		// What the reader sees of the spaces and of a page's follow state is their own: the user is part of the key.
		spaces: (tenantId: string | undefined | null, organizationId: string | undefined | null, userId: string | undefined | null) =>
			['docs', 'spaces', tenantId ?? null, organizationId ?? null, userId ?? null] as const,
		follow: (tenantId: string | undefined | null, userId: string | undefined | null, pageId: string | undefined | null) =>
			['docs', 'follow', tenantId ?? null, userId ?? null, pageId ?? null] as const,
		// Whether the platform imports exported workspaces / exports PDFs (404 while off), and one import's state.
		importProbe: (tenantId: string | undefined | null, organizationId: string | undefined | null, userId: string | undefined | null) =>
			['docs', 'import-probe', tenantId ?? null, organizationId ?? null, userId ?? null] as const,
		pdfProbe: (tenantId: string | undefined | null) => ['docs', 'pdf-probe', tenantId ?? null] as const,
		import: (tenantId: string | undefined | null, importId: string | undefined | null) =>
			['docs', 'import', tenantId ?? null, importId ?? null] as const,
		/** The platform's comments on the page (entity `Document`), block threads and page comments alike. */
		comments: (tenantId: string | undefined | null, organizationId: string | undefined | null, pageId: string | undefined | null) =>
			['docs', 'comments', tenantId ?? null, organizationId ?? null, pageId ?? null] as const,
		/** The text ranges of the page's comments: under the comments' key, so whatever reads the comments again reads them too. */
		commentAnchors: (tenantId: string | undefined | null, organizationId: string | undefined | null, pageId: string | undefined | null) =>
			['docs', 'comments', tenantId ?? null, organizationId ?? null, pageId ?? null, 'anchors'] as const
	}
};
