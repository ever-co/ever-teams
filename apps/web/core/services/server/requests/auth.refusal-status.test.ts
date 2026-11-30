/**
 * @jest-environment node
 */
const mockServerFetch = jest.fn();

jest.mock('../fetch', () => ({
	serverFetch: (...args: unknown[]) => mockServerFetch(...args)
}));

import { signWithSocialLoginsRequest, verifyUserEmailByTokenRequest } from './auth';
import { EProvider } from '@/core/types/generics/enums/social-accounts';

/** The two sign-in routes ask to keep a refusal's status (#5726); the sign-in flow of Auth.js asks nothing, as before. */
describe('the sign-in requests the proxy routes call', () => {
	beforeEach(() => {
		mockServerFetch.mockReset();
	});

	it('keep the status of a refusal when the route asks', () => {
		signWithSocialLoginsRequest(EProvider.GOOGLE, 'provider-token', { keepsStatusOnError: true });
		verifyUserEmailByTokenRequest({ email: 'ines@example.com', token: 'link-token' }, { keepsStatusOnError: true });

		expect(mockServerFetch).toHaveBeenNthCalledWith(
			1,
			expect.objectContaining({ path: '/auth/signin.email.social', keepsStatusOnError: true })
		);
		expect(mockServerFetch).toHaveBeenNthCalledWith(
			2,
			expect.objectContaining({ path: '/auth/email/verify', keepsStatusOnError: true })
		);
	});

	it('leave the default to callers that ask nothing, as the Auth.js social sign-in does', () => {
		signWithSocialLoginsRequest(EProvider.GOOGLE, 'provider-token');

		expect(mockServerFetch.mock.calls[0][0].keepsStatusOnError).toBeUndefined();
		expect(mockServerFetch.mock.calls[0][0].body).toEqual({
			provider: EProvider.GOOGLE,
			token: 'provider-token',
			includeTeams: true
		});
	});
});
