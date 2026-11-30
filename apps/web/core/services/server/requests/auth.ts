import { VERIFY_EMAIL_CALLBACK_URL, APP_NAME, APP_SIGNATURE, APP_LOGO_URL } from '@/core/constants/config/constants';
import {
	IRegisterDataRequest,
	ISigninEmailConfirmResponse,
	ISigninWorkspaceInput
} from '@/core/types/interfaces/auth/auth';
import { IAuthResponse } from '@/core/types/interfaces/auth/auth';
import { appEmailBranding } from '@/core/lib/helpers/app-email-branding';
import { serverFetch } from '../fetch';
import qs from 'qs';
import { EProvider } from '@/core/types/generics/enums/social-accounts';
import { TUser } from '@/core/types/schemas';
import { ISuccessResponse } from '@/core/types/interfaces/common/data-response';
import {
	ISocialAccount,
	ISocialAccountExistUser,
	ISocialAccountSendToken
} from '@/core/types/interfaces/user/social-account';

const registerDefaultValue = {
	appName: APP_NAME,
	appSignature: APP_SIGNATURE,
	appLogo: APP_LOGO_URL
};

export function registerUserRequest(data: IRegisterDataRequest) {
	const body = {
		...data,
		...registerDefaultValue,
		appEmailConfirmationUrl: VERIFY_EMAIL_CALLBACK_URL || data.appEmailConfirmationUrl
	};

	return serverFetch<TUser>({
		path: '/auth/register',
		browserUserAgent: true,
		method: 'POST',
		body
	});
}

export function sendAuthCodeRequest(email: string, callbackUrl: string) {
	return serverFetch<{ status: number; message: string | 'ok' }>({
		path: '/auth/send-code',
		method: 'POST',
		body: { email, callbackUrl }
	});
}

/**
 * Asks Gauzy to e-mail a sign-in code, as this app: its branding, and `callbackUrl`, the link to its sign-in page.
 * Gauzy adds `?email=&code=` to the link, and uses it only on an origin its deployment lists (its own page otherwise).
 * Without a `callbackUrl` (no public origin is configured for this app) no page is named and Gauzy links to its own.
 */
export function signInEmailRequest(email: string, callbackUrl?: string) {
	return serverFetch<{ status: number; message: string | 'ok' }>({
		path: '/auth/signin.email',
		method: 'POST',
		body: { email, ...appEmailBranding(), ...(callbackUrl ? { appMagicSignUrl: callbackUrl } : {}) }
	});
}

export function signInEmailPasswordRequest(email: string, password: string) {
	return serverFetch<ISigninEmailConfirmResponse>({
		path: '/auth/signin.email.password',
		browserUserAgent: true,
		method: 'POST',
		body: { email, password, includeTeams: true }
	});
}

/**
 * @param options `keepsStatusOnError`: a refusal whose body carries no status keeps the answer's HTTP status, so the
 * route passes it on instead of a 502. The sign-in flow of Auth.js calls it without, as before.
 */
export function signWithSocialLoginsRequest(
	provider: EProvider,
	token: string,
	options: { keepsStatusOnError?: boolean } = {}
) {
	return serverFetch<ISigninEmailConfirmResponse>({
		path: '/auth/signin.email.social',
		browserUserAgent: true,
		method: 'POST',
		body: { provider, token, includeTeams: true },
		keepsStatusOnError: options.keepsStatusOnError
	});
}

export const signInEmailConfirmRequest = (data: { code: string; email: string }) => {
	const { code, email } = data;

	return serverFetch<ISigninEmailConfirmResponse>({
		path: '/auth/signin.email/confirm',
		browserUserAgent: true,
		method: 'POST',
		body: { code, email, includeTeams: true }
	});
};

export function signInWorkspaceRequest(input: ISigninWorkspaceInput) {
	return serverFetch<IAuthResponse>({
		path: '/auth/signin.workspace',
		browserUserAgent: true,
		method: 'POST',
		body: input,
		bearer_token: input.token
	});
}

export function verifyAuthCodeRequest(email: string, code: string) {
	return serverFetch<IAuthResponse>({
		path: '/auth/verify-code',
		browserUserAgent: true,
		method: 'POST',
		body: { email, code }
	});
}

export const loginUserRequest = (email: string, password: string) => {
	return serverFetch<IAuthResponse>({
		path: '/auth/login',
		browserUserAgent: true,
		method: 'POST',
		body: {
			email,
			password
		}
	});
};

export const whetherUserAuthenticatedRequest = (bearer_token: string) => {
	return serverFetch<boolean>({
		path: '/user/authenticated',
		method: 'GET',
		bearer_token
	});
};

type IUEmployeeParam = {
	bearer_token: string;
	relations?: string[];
};

/**
 * Fetches details of the currently authenticated user, including specified relations.
 *
 * @param {IUEmployeeParam} employeeParams - The employee parameters, including bearer token and optional relations.
 * @returns A Promise resolving to the TUser object with the desired relations.
 */
export const currentAuthenticatedUserRequest = ({
	bearer_token,
	relations = ['role', 'tenant'],
	signal
}: IUEmployeeParam & { signal?: AbortSignal }) => {
	// Construct the query string with 'qs', including the includeEmployee parameter
	const query = qs.stringify({
		relations: relations,
		includeEmployee: true // Append includeEmployee parameter set to true
	});

	// Construct and return the server fetch request (the signal, when given, aborts it at the caller's deadline)
	return serverFetch<TUser>({
		path: `/user/me?${query}`,
		method: 'GET',
		bearer_token,
		...(signal ? { init: { signal } } : {})
	});
};

/**
 * Renews a session. The browser's user agent goes along so that Gauzy keeps naming the session's device
 * (ever-co/ever-gauzy#11983): read from the request being handled, unless the caller gives it (the proxy).
 */
export const refreshTokenRequest = (refresh_token: string, browserUserAgent: true | string = true) => {
	return serverFetch<{ token: string; refresh_token: string }>({
		path: '/auth/refresh-token',
		method: 'POST',
		body: {
			refresh_token
		},
		browserUserAgent
	});
};

export const verifyUserEmailByCodeRequest = (data: {
	bearer_token: string;
	code: string;
	email: string;
	tenantId: string;
}) => {
	const { code, email, bearer_token, tenantId } = data;

	return serverFetch<ISuccessResponse>({
		path: '/auth/email/verify/code',
		method: 'POST',
		body: { code, email, tenantId },
		tenantId: data.tenantId,
		bearer_token
	});
};

/** @param options `keepsStatusOnError`: as for `signWithSocialLoginsRequest`. */
export const verifyUserEmailByTokenRequest = (
	data: { token: string; email: string },
	options: { keepsStatusOnError?: boolean } = {}
) => {
	const { token, email } = data;

	return serverFetch<ISuccessResponse>({
		path: '/auth/email/verify',
		method: 'POST',
		body: { token, email },
		keepsStatusOnError: options.keepsStatusOnError
	});
};

export const resentVerifyUserLinkRequest = (data: {
	bearer_token: string;
	email: string;
	tenantId: string;
	appEmailConfirmationUrl: string;
}) => {
	const { email, bearer_token, tenantId, appEmailConfirmationUrl } = data;

	const body = {
		email,
		tenantId,
		...registerDefaultValue,
		appEmailConfirmationUrl: VERIFY_EMAIL_CALLBACK_URL || appEmailConfirmationUrl
	};

	return serverFetch<ISuccessResponse>({
		path: '/auth/email/verify/resend-link',
		method: 'POST',
		body,
		tenantId: data.tenantId,
		bearer_token
	});
};

/**
 * Asks Gauzy to e-mail a password reset link that opens this app: `resetPasswordUrl` is its own page, to which
 * Gauzy adds `?token=`. Gauzy uses it only on an origin its deployment lists (its own page otherwise), and a Gauzy
 * that does not know the field yet leaves it out. Without a `resetPasswordUrl` (no public origin is configured for
 * this app) no page is named and Gauzy links to its own.
 */
export const requestPasswordRequest = (email: string, resetPasswordUrl?: string) => {
	return serverFetch<boolean>({
		path: '/auth/request-password',
		method: 'POST',
		body: { email, ...(resetPasswordUrl ? { appResetPasswordUrl: resetPasswordUrl } : {}) }
	});
};

export const resetPasswordRequest = (data: { token: string; password: string; confirmPassword: string }) => {
	return serverFetch<boolean>({
		path: '/auth/reset-password',
		method: 'POST',
		body: data
	});
};

export const signinGetUserBySocialEmailRequest = (data: { email: string }) => {
	return serverFetch<ISocialAccountExistUser>({
		method: 'POST',
		path: `/auth/signup.email.social`,
		body: data
	});
};

export const signinGetSocialUserByProviderIdRequest = (data: { providerAccountId: string; provider: string }) => {
	return serverFetch<ISocialAccountExistUser>({
		method: 'POST',
		path: `/auth/signup.provider.social`,
		body: data
	});
};

export const linkUserToSocialAccount = (data: ISocialAccountSendToken) => {
	return serverFetch<ISocialAccount>({
		method: 'POST',
		path: `/auth/signup.link.account`,
		body: data
	});
};

/**
 * Another workspace for the signed-in person (`POST /auth/workspaces`, #5025): the e-mail address and the workspace
 * sign-in token of the account the workspace is created with, which has no tenant yet. Gauzy refuses it (403) for an
 * unconfirmed address, or while the operator has closed tenant registration.
 */
export const openWorkspaceServerRequest = (bearerToken: string, tenantId: string) => {
	return serverFetch<{ email: string; token: string }>({
		method: 'POST',
		path: '/auth/workspaces',
		browserUserAgent: true,
		body: {},
		tenantId,
		bearer_token: bearerToken
	});
};

/**
 * Switch workspace server request - calls Gauzy API directly
 * Only needs tenantId, organizationId is retrieved from the response
 */
export const switchWorkspaceServerRequest = (data: { tenantId: string }, bearerToken?: string) => {
	return serverFetch<IAuthResponse>({
		method: 'POST',
		path: `/auth/switch-workspace`,
		browserUserAgent: true,
		body: data,
		tenantId: data.tenantId,
		bearer_token: bearerToken
	});
};

/**
 * Tokens of `bearerToken`'s user for another organization of the tenant (`POST /auth/switch-organization`), as the
 * app asks when the token acts in another organization than the one it works in (token-organization.ts). Gauzy
 * answers null for an error it did not expect.
 */
export const switchOrganizationServerRequest = (
	data: { organizationId: string; tenantId: string },
	bearerToken: string
) => {
	return serverFetch<IAuthResponse | null>({
		method: 'POST',
		path: '/auth/switch-organization',
		browserUserAgent: true,
		body: { organizationId: data.organizationId },
		tenantId: data.tenantId,
		bearer_token: bearerToken
	});
};
