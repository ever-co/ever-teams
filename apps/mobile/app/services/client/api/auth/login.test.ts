/**
 * A person types a code that is too short on the sign-in step.
 *
 * The sign-in step shows the message of `response.errors.email` (every other sign-in refusal answers under that key),
 * but the check of the code answered under `code`: the message never reached the screen and Continue did nothing.
 */
import { login } from './login';
import { verifyInviteCodeRequest } from '../../requests/invite';
import { verifyAuthCodeRequest } from '../../requests/auth';

// test/setup.ts answers every message as its key: these tests read the real wording of the sign-in code error
jest.unmock('../../../../i18n/translate');
jest.mock('../../../../helpers/generate-secure-token', () => ({
	__esModule: true,
	default: async () => '0'.repeat(32),
	generateSecureToken: async () => '0'.repeat(32)
}));
jest.mock('../../requests/auth', () => ({
	loginUserRequest: jest.fn(),
	verifyAuthCodeRequest: jest.fn()
}));
jest.mock('../../requests/invite', () => ({
	acceptInviteRequest: jest.fn(),
	verifyInviteCodeRequest: jest.fn()
}));
// login.ts reaches it through workspace-setup.ts: its '@env' import has no module under Jest (as in register.test.ts)
jest.mock('../../requests/features/smtp', () => ({ createSmtpTenantRequest: jest.fn() }));
jest.mock('../../requests/organization', () => ({ getUserOrganizationsRequest: jest.fn() }));
jest.mock('../../requests/organization-team', () => ({ getAllOrganizationTeamRequest: jest.fn() }));

afterEach(() => {
	jest.clearAllMocks();
});

describe('login with a code that is too short', () => {
	it('answers a sign-in message under the key the sign-in step shows', async () => {
		const result = await login({ email: 'a@b.co', code: '12345' } as any);

		expect((result as any).response.status).toBe(400);
		expect((result as any).response.errors.email).toBe('Your sign-in code must contain 6 or 8 characters');
	});

	it('asks the server nothing', async () => {
		await login({ email: 'a@b.co', code: '12345' } as any);

		expect(verifyInviteCodeRequest).not.toHaveBeenCalled();
		expect(verifyAuthCodeRequest).not.toHaveBeenCalled();
	});

	it('keeps the message of a malformed email first', async () => {
		const result = await login({ email: 'not-an-email', code: '12345' } as any);

		expect((result as any).response.errors.email).toBe('Please provide a properly formatted email address');
	});

	it('sends a complete code on to the server', async () => {
		(verifyInviteCodeRequest as jest.Mock).mockResolvedValue({ response: { ok: false }, data: {} });
		(verifyAuthCodeRequest as jest.Mock).mockResolvedValue({ response: { ok: false }, data: {} });

		await login({ email: 'a@b.co', code: '7F016A5O' } as any);

		expect(verifyInviteCodeRequest).toHaveBeenCalledWith({ email: 'a@b.co', code: '7F016A5O' });
	});
});
