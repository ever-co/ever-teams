import { generateToken } from '@/core/lib/helpers/generate-token';
import { splitFullName } from '@/core/lib/helpers/strings';
import { authFormValidate } from '@/core/lib/helpers/validations';
import { IRegisterDataAPI } from '@/core/types/interfaces/auth/auth';
import {
	createEmployeeFromUser,
	createOrganizationRequest,
	createOrganizationTeamRequest,
	createTenantRequest,
	createTenantSmtpRequest,
	loginUserRequest,
	refreshTokenRequest,
	registerUserRequest
} from '@/core/services/server/requests';
import { setAuthCookies } from '@/core/lib/helpers/cookies';
import { recaptchaVerification } from '@/core/services/server/recaptcha';
import {
	RECAPTCHA_SECRET_KEY,
	SMTP_PASSWORD,
	SMTP_USERNAME,
	VERIFY_EMAIL_CALLBACK_PATH
} from '@/core/constants/config/constants';
import { NextResponse } from 'next/server';
import { isEverIdRegisterBody, registerWithEverId } from '@/core/services/server/ever-id/register';
import { setSignupTeamCookie, setSignupTimeZoneCookie } from '@/core/services/server/finish-signup';
import { saveSignupProfileTimeZone } from '@/core/services/server/signup-time-zone';

export async function POST(req: Request) {
	const url = new URL(req.url);
	const response = new NextResponse();

	const appEmailConfirmationUrl = `${url.origin}${VERIFY_EMAIL_CALLBACK_PATH}`;

	const body = (await req.json()) as unknown as IRegisterDataAPI;

	const noRecaptchaArray = ['email', 'name', 'team'];

	const withRecaptchaArray = [...noRecaptchaArray, 'recaptcha'];

	const validationFields = RECAPTCHA_SECRET_KEY ? withRecaptchaArray : noRecaptchaArray;

	const { errors, valid: formValid } = authFormValidate(validationFields, body);

	// A 400 here is load-bearing: useAuthenticationTeam only reads `errors` on status 400.
	// This route used to answer 200 with { errors }, so every validation failure looked like a
	// success to the client — it router.push("/")-ed with the "creating your workplace" loader
	// pinned forever and the real reason never shown (that is how the blank-captcha stage
	// outage read to a user). Same for a failed captcha verification below.
	if (!formValid) {
		return NextResponse.json({ errors }, { status: 400 });
	}

	if (RECAPTCHA_SECRET_KEY) {
		const { success } = await recaptchaVerification({
			secret: RECAPTCHA_SECRET_KEY,
			response: body.recaptcha ? body.recaptcha : ''
		});

		if (!success) {
			return NextResponse.json({ errors: { recaptcha: 'Invalid reCAPTCHA. Please try again' } }, { status: 400 });
		}
	}

	// Ever ID sign-up (the body carries the `ever_id` marker; the one-time key is in the sealed cookie of the sign-in):
	// the account comes from the verified Ever ID, created by the Gauzy API once the person confirmed. Without the
	// marker nothing below changes.
	if (isEverIdRegisterBody(body)) {
		return registerWithEverId(req, body, response);
	}
	/**
	 * Verify if the SMTP has been configured
	 */
	// const hasSMTPConfig = validSMTPConfig();

	// if (0 && hasSMTPConfig) {
	// 	return NextResponse.json({
	// 		status: 400,
	// 		message: 'Unable to find SMTP configuration',
	// 	});
	// }

	// General a random password with 8 chars
	const password = generateToken(8);
	const { firstName, lastName } = splitFullName(body.name);

	// Register user
	const { data: user } = await registerUserRequest({
		password: password,
		confirmPassword: password,
		user: {
			firstName,
			lastName,
			email: body.email,
			timeZone: body.timezone as string
		},
		appEmailConfirmationUrl
	});

	// Gauzy keeps a self-registration inactive until the link in its verification e-mail is opened (owner decision 4,
	// ever-co/ever-gauzy#11341): signing in now would answer 401. The person confirms, then signs in with the e-mail
	// code, and that sign-in sets up the workspace with the team name kept here (finish-signup.ts).
	if ((user as { isActive?: boolean } | undefined)?.isActive === false) {
		const pending = NextResponse.json({ verifyEmail: true }, { status: 201 });
		const isSecure = url.protocol === 'https:';
		setSignupTeamCookie(pending, body.team, isSecure);
		setSignupTimeZoneCookie(req, pending, body.email, body.timezone, isSecure);
		return pending;
	}

	// User Login, get the access token
	const { data: loginRes } = await loginUserRequest(body.email, password);
	let auth_token = loginRes.token;

	// Create user tenant
	const { data: tenant } = await createTenantRequest(body.team, auth_token);

	// Create tenant SMTP
	if (SMTP_USERNAME && SMTP_PASSWORD) {
		await createTenantSmtpRequest({
			access_token: auth_token,
			tenantId: tenant.id
		});
	}

	// Create user organization
	const { data: organization } = await createOrganizationRequest(
		{
			currency: 'USD',
			name: body.team,
			tenantId: tenant.id,
			invitesAllowed: true
		},
		auth_token
	);

	// Create employee
	const { data: employee } = await createEmployeeFromUser(
		{
			organizationId: organization.id,
			startedWorkOn: new Date(),
			tenantId: tenant.id,
			userId: user.id
		},
		auth_token
	);

	// Create user organization team
	const { data: team } = await createOrganizationTeamRequest(
		{
			name: body.team,
			tenantId: tenant.id,
			organizationId: organization.id,
			managerIds: [employee.id],
			public: true // By default team should be public,
		},
		auth_token
	);

	await saveSignupProfileTimeZone({
		userId: user.id,
		tenantId: tenant.id,
		token: auth_token,
		sentTimeZone: body.timezone
	});

	const { data: refreshTokenRes } = await refreshTokenRequest(loginRes.refresh_token);
	auth_token = refreshTokenRes.token;

	setAuthCookies(
		{
			access_token: auth_token,
			refresh_token: {
				token: loginRes.refresh_token
			},
			timezone: body['timezone'],
			teamId: team.id,
			tenantId: tenant.id,
			organizationId: organization.id,
			languageId: 'en', // TODO: not sure what should be here
			userId: user.id
		},
		{ req, res: response }
	);

	return response;
}
