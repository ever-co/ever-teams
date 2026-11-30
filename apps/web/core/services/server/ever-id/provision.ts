import type { NextResponse } from 'next/server';
import { SMTP_PASSWORD, SMTP_USERNAME } from '@/core/constants/config/constants';
import { setAuthCookies } from '@/core/lib/helpers/cookies';
import {
	createEmployeeFromUser,
	createOrganizationRequest,
	createOrganizationTeamRequest,
	createTenantRequest,
	createTenantSmtpRequest,
	getAllOrganizationTeamRequest,
	getOrganizationEmployees,
	getUserOrganizationsRequest,
	refreshTokenRequest
} from '@/core/services/server/requests';
import { everIdWorkspaceSigninRequest } from '@/core/services/server/requests/ever-id';
import { saveSignupProfileTimeZone } from '@/core/services/server/signup-time-zone';

/**
 * The workspace setup of an account the Gauzy API created for an Ever ID (it has no tenant yet), with the same
 * steps as the register route: Gauzy's unchanged workspace sign-in with the account's workspace token, then the
 * tenant (and its SMTP settings when configured), the organization, the employee, the team and the session cookies.
 *
 * Used right after an Ever ID sign-up, and to resume a setup that did not finish at a later Ever ID sign-in: an
 * account without a tenant (the setup failed early, or the sign-up was completed by the API after checkout), or the
 * owner of a tenant without a team (the setup stopped after the tenant or the organization), whose tenant,
 * organization and employee are kept and whose remaining steps run. Any other account with a tenant is left alone:
 * it signs in the usual way.
 */

const SMTP_CONFIGURED = Boolean(SMTP_USERNAME && SMTP_PASSWORD);

/**
 * `ok`: set up and signed in (the cookies are on `response`); `token_expired`: the workspace token is too old
 * (Ever ID workspace tokens last 15 minutes): sign in with Ever ID again; `has_workspace`: nothing to set up (the
 * account has its organization, or a tenant it does not own); `failed`: the API failed somewhere.
 */
type EverIdProvisionResult = 'ok' | 'token_expired' | 'has_workspace' | 'failed';

/** The session of a workspace just set up, for what the caller does in it next (invitations, #5025). */
export interface ProvisionedWorkspace {
	accessToken: string;
	tenantId: string;
	organizationId: string;
	teamId: string;
	userId: string;
}

interface EverIdProvisionInput {
	req: Request;
	response: NextResponse;
	email: string;
	workspaceToken: string;
	/** The user id of the workspace entry, when the workspace sign-in answer has none. */
	fallbackUserId?: string;
	/** The team (and tenant, organization) name; by default "<name>'s Team". */
	team?: string;
	/** The tenant and organization name, when it is not the team's (a workspace created from the app, #5025). */
	workspace?: string;
	timezone?: string;
	/** The zone a sign-up asked for, saved as the profile's time zone when the account has none (#5687). */
	profileTimeZone?: string;
	/** The language of the session; English by default. */
	languageId?: string;
	/**
	 * Told once the workspace exists (its tenant, organization, employee and team), before its session is opened: a
	 * caller that then gets `failed` knows the workspace was created all the same (#5025).
	 */
	onSetUp?: (workspace: Omit<ProvisionedWorkspace, 'accessToken'>) => void;
	/**
	 * Told once the tenant is created, before its organization, employee and team: a caller that then gets `failed`
	 * knows the account holds a workspace whose setup stopped (a sign-in with it resumes the setup), so another
	 * creation would make a second one (#5025).
	 */
	onTenantCreated?: () => void;
	/**
	 * Run once the workspace is set up and signed in, with its session. Its failure does not undo the workspace: the
	 * caller notes it (the invitations of a new workspace).
	 */
	onProvisioned?: (workspace: ProvisionedWorkspace) => Promise<void>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** Gauzy's answer to an expired workspace token: 400 "JWT token has been expired." */
function isExpiredWorkspaceTokenAnswer(status: number, data: unknown): boolean {
	return status === 400 && isRecord(data) && typeof data.message === 'string' && /expired/i.test(data.message);
}

/** Whether the account owns its tenant: the creator of a tenant is its super admin. */
function ownsTenant(user: Record<string, unknown> | undefined): boolean {
	const role = user?.role;
	return isRecord(role) && role.name === 'SUPER_ADMIN';
}

/** The default name of a first team, as the sign-up form proposes it. */
function defaultTeamName(user: Record<string, unknown> | undefined): string {
	const named = typeof user?.name === 'string' ? user.name.trim() : '';
	const parts = [user?.firstName, user?.lastName].filter((part): part is string => typeof part === 'string');
	const name = named || parts.join(' ').trim();
	return name ? `${name}'s Team` : 'My Team';
}

/** A page that says it holds fewer rows than the list has (`total`): what it omits may be exactly what is looked for. */
function isPartial(list: { items: unknown[]; total?: unknown }): boolean {
	return typeof list.total === 'number' && list.total > list.items.length;
}

export async function provisionEverIdWorkspace(input: EverIdProvisionInput): Promise<EverIdProvisionResult> {
	let signin;
	try {
		signin = await everIdWorkspaceSigninRequest(input.email, input.workspaceToken);
	} catch {
		return 'failed';
	}
	if (isExpiredWorkspaceTokenAnswer(signin.status, signin.data)) return 'token_expired';
	if (signin.status !== 200 || !signin.data?.token || !signin.data.refresh_token) return 'failed';
	const user = signin.data.user as unknown as Record<string, unknown> | undefined;
	const existingTenantId = typeof user?.tenantId === 'string' ? user.tenantId : '';
	if (existingTenantId && !ownsTenant(user)) return 'has_workspace';

	try {
		let auth_token = signin.data.token;
		const userId = signin.data.user?.id ?? input.fallbackUserId ?? '';
		const team = input.team || defaultTeamName(user);
		const workspace = input.workspace || team;

		let tenantId: string;
		let organizationId: string | undefined;
		let employeeId: string | undefined;
		if (existingTenantId) {
			// The setup stopped after the tenant (no organization yet) or after the organization (no team yet): keep
			// what exists and run the remaining steps. An organization with a team is a finished workspace.
			const { data: memberships } = await getUserOrganizationsRequest(
				{ tenantId: existingTenantId, userId },
				auth_token
			);
			tenantId = existingTenantId;
			// An unreadable list is never read as "no organization" or "no employee": that would create a second one
			// A partial one neither (an omitted organization may have its team): fail, never guess
			if (!Array.isArray(memberships?.items) || isPartial(memberships)) return 'failed';
			const organizationIds = memberships.items.map((membership) => membership.organizationId);
			if (!organizationIds.every((id): id is string => typeof id === 'string' && !!id)) return 'failed';
			// A team in ANY of the owner's organizations is a finished workspace
			for (const id of organizationIds) {
				const { data: teams } = await getAllOrganizationTeamRequest(
					{ organizationId: id, tenantId, relations: [] },
					auth_token
				);
				if (!Array.isArray(teams?.items)) return 'failed';
				if (teams.items.length) return 'has_workspace';
				if (isPartial(teams)) return 'failed';
			}
			organizationId = organizationIds[0];
			if (organizationId) {
				const { data: employees } = await getOrganizationEmployees(auth_token, tenantId, organizationId);
				if (!Array.isArray(employees?.items)) return 'failed';
				// `userId`, or the `user` relation the request asks for when an answer leaves `userId` out
				const userIds = employees.items.map((item) => item.userId ?? item.user?.id);
				// A row naming no user could be the owner's: fail rather than create a second employee
				if (!userIds.every((id) => typeof id === 'string' && !!id)) return 'failed';
				const employee = employees.items[userIds.indexOf(userId)];
				if (!employee && isPartial(employees)) return 'failed';
				if (employee && (typeof employee.id !== 'string' || !employee.id)) return 'failed';
				employeeId = employee?.id;
			}
		} else {
			const { data: tenant } = await createTenantRequest(workspace, auth_token);
			tenantId = tenant.id;
			try {
				input.onTenantCreated?.();
			} catch {
				// The caller's note: never a failure of the setup
			}
			if (SMTP_CONFIGURED) {
				await createTenantSmtpRequest({ access_token: auth_token, tenantId });
			}
		}

		if (!organizationId) {
			const { data: organization } = await createOrganizationRequest(
				{ currency: 'USD', name: workspace, tenantId, invitesAllowed: true },
				auth_token
			);
			organizationId = organization.id;
		}

		if (!employeeId) {
			const { data: employee } = await createEmployeeFromUser(
				{ organizationId, startedWorkOn: new Date(), tenantId, userId },
				auth_token
			);
			employeeId = employee.id;
		}

		const { data: createdTeam } = await createOrganizationTeamRequest(
			{
				name: team,
				tenantId,
				organizationId,
				managerIds: [employeeId],
				public: true
			},
			auth_token
		);
		try {
			input.onSetUp?.({ tenantId, organizationId, teamId: createdTeam.id, userId });
		} catch {
			// The caller's note: never a failure of the setup
		}

		const { data: refreshed } = await refreshTokenRequest(signin.data.refresh_token);
		auth_token = refreshed.token;

		await saveSignupProfileTimeZone({
			userId,
			tenantId,
			token: auth_token,
			sentTimeZone: input.profileTimeZone,
			currentTimeZone: user?.timeZone
		});

		setAuthCookies(
			{
				access_token: auth_token,
				refresh_token: { token: refreshed.refresh_token || signin.data.refresh_token },
				timezone: input.timezone,
				teamId: createdTeam.id,
				tenantId,
				organizationId,
				languageId: input.languageId || 'en',
				userId
			},
			{ req: input.req, res: input.response }
		);
		if (input.onProvisioned) {
			const session = { accessToken: auth_token, tenantId, organizationId, teamId: createdTeam.id, userId };
			await input.onProvisioned(session).catch(() => undefined);
		}
		return 'ok';
	} catch {
		return 'failed';
	}
}
