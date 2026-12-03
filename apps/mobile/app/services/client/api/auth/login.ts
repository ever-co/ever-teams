/* eslint-disable no-void */
import generateSecureToken from '../../../../helpers/generate-secure-token';
import { authFormValidate } from '../../../../helpers/validations';
import { ILoginDataAPI, ILoginResponse } from '../../../interfaces/IAuthentication';
import { loginUserRequest, verifyAuthCodeRequest } from '../../requests/auth';
import { acceptInviteRequest, verifyInviteCodeRequest } from '../../requests/invite';
import { getUserOrganizationsRequest } from '../../requests/organization';
import { pickTokenOrganization } from './workspace-setup';
import { getAllOrganizationTeamRequest } from '../../requests/organization-team';
import { translate } from '../../../../i18n';
import { inviteAcceptRefusalKey } from './invite-accept-refusal';

export async function login(params: ILoginDataAPI) {
	let loginResponse: ILoginResponse | null = null;

	const { errors, valid: formValid } = authFormValidate(['email', 'code'], params as any);

	if (!formValid) {
		// Every sign-in answer carries its message under `email`, the one key the sign-in step reads and shows: a too-short
		// code answered under `code` reached no one, and Continue did nothing
		return {
			response: {
				status: 400,
				errors: { email: errors.email ?? errors.code }
			}
		};
	}

	/**
	 * Verify first if match with invite code
	 */
	const inviteResponse = await verifyInviteCodeRequest({
		email: params.email,
		code: params.code
	}).catch(() => void 0);

	if (!inviteResponse || !inviteResponse.response.ok || (inviteResponse.data as any).response?.statusCode) {
		/**
		 * If the invite code verification failed then try again with auth code
		 */
		const authReq = await verifyAuthCodeRequest(params.email, params.code).catch(() => void 0);

		if (
			!authReq ||
			!authReq.response.ok ||
			(authReq.data as any).status === 404 ||
			(authReq.data as any).status === 400 ||
			(authReq.data as any).status === 401
		) {
			return {
				status: 400,
				errors: {
					email: translate('loginScreen.errors.invalidCode')
				}
			};
		}

		// The confirm reply lists the workspaces (no user or token) and the code is single-use,
		// so hand the workspaces back as they are instead of reading them as a login reply.
		if (Array.isArray(authReq.data?.workspaces)) {
			return {
				status: 201,
				workspacesResponse: authReq.data
			};
		}

		// Any other confirm reply is read as a login reply, which its type does not describe
		loginResponse = authReq.data as unknown as ILoginResponse;
		/**
		 * If provided code is an invite code and
		 * verified the accepte and register the related user
		 */
	} else {
		// A random password the user never sees (they sign in with a code): 32 hex characters, 128 bits, not 24
		const password = '123456' + (await generateSecureToken(32));
		const email = inviteResponse.data.email;
		const names = inviteResponse.data.fullName.split(' ');

		const acceptInviteRes = await acceptInviteRequest({
			user: {
				firstName: names[0],
				lastName: names[1] || '',
				name: inviteResponse.data.fullName,
				email
			},
			password,
			code: params.code,
			email: params.email
		}).catch(() => void 0);

		if (
			!acceptInviteRes ||
			!acceptInviteRes.response.ok ||
			acceptInviteRes.response.status === 401 ||
			acceptInviteRes.response.status === 400 ||
			(acceptInviteRes.data as any).response?.statusCode
		) {
			const refusalKey = inviteAcceptRefusalKey(acceptInviteRes?.response.status);
			return {
				response: {
					status: 400,
					errors: {
						email: translate(refusalKey)
					}
				}
			};
		}
		const { data: loginRes } = await loginUserRequest(email, password);
		loginResponse = loginRes;
	}

	if (!loginResponse) {
		return {
			status: 400,
			errors: {
				email: translate('loginScreen.errors.invalidCode')
			}
		};
	}

	/**
	 * Get the first team from first organization
	 */

	const tenantId = loginResponse.user.tenantId || '';
	const accessToken = loginResponse.token;
	const userId = loginResponse.user.id;

	const { data: organizations } = await getUserOrganizationsRequest({ tenantId, userId }, accessToken);

	const organization = pickTokenOrganization(organizations?.items, accessToken);

	if (!organization) {
		return {
			response: {
				status: 400,
				errors: {
					email: translate('loginScreen.errors.notSetUp')
				}
			}
		};
	}

	const { data: teams } = await getAllOrganizationTeamRequest(
		{ tenantId, organizationId: organization.organizationId },
		accessToken
	);

	const team = teams.items[0];
	const noTeam = !team;

	// if (!team) {
	// 	// No need to check now if user is in any Team or not, as we are allowing to login and then user can Join/Create new Team
	// 	// return res.status(400).json({
	// 	// 	errors: {
	// 	// 		email: "We couldn't find any teams associated to this account",
	// 	// 	},
	// 	// });
	// }

	return {
		response: {
			data: {
				team,
				loginResponse,
				authStoreData: {
					access_token: loginResponse.token,
					refresh_token: {
						token: loginResponse.refresh_token
					},
					tenantId,
					organizationId: organization.organizationId
				},
				noTeam
			}
		},
		status: 200
	};
}
