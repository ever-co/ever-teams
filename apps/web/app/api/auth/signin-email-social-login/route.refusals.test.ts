/**
 * @jest-environment node
 */
/**
 * POST /api/auth/signin-email-social-login (#5726): a refused social sign-in left the handler as an unhandled
 * rejection, and the browser got an empty 500 that the app read as "Try again in a moment".
 */
const mockGuard = jest.fn();
const mockSocialSignIn = jest.fn();

jest.mock('@/core/services/server/requests', () => ({
	signWithSocialLoginsRequest: (...args: unknown[]) => mockSocialSignIn(...args)
}));

import { POST } from './route';
import { describeRefusalsPassedOn } from '@/test/api/refusals-passed-on';

const ROUTE = 'https://app.example.com/api/auth/signin-email-social-login';

function socialSignInRequest(): Request {
	return new Request(ROUTE, {
		method: 'POST',
		headers: { 'content-type': 'application/json', origin: new URL(ROUTE).origin },
		body: JSON.stringify({ provider: 'GOOGLE', access_token: 'provider-token' })
	});
}

// A public route: the person is signing in
describeRefusalsPassedOn('POST /api/auth/signin-email-social-login', mockGuard, [
	['a social sign-in', () => POST(socialSignInRequest()), mockSocialSignIn]
]);

describe('POST /api/auth/signin-email-social-login, its request', () => {
	it('asks to keep the status of a refusal whose body has none', async () => {
		mockSocialSignIn.mockResolvedValue({ data: { token: 'session' } });

		await POST(socialSignInRequest());

		expect(mockSocialSignIn).toHaveBeenCalledWith('GOOGLE', 'provider-token', { keepsStatusOnError: true });
	});
});
