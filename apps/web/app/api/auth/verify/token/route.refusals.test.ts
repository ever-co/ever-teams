/**
 * @jest-environment node
 */
/**
 * POST /api/auth/verify/token (#5726): a refusal of the API (a wrong or used link) left the handler as an unhandled
 * rejection, and the browser got an empty 500 that the app read as "Try again in a moment".
 */
const mockGuard = jest.fn();
const mockVerify = jest.fn();

jest.mock('@/core/services/server/requests', () => ({
	verifyUserEmailByTokenRequest: (...args: unknown[]) => mockVerify(...args)
}));

import { POST } from './route';
import { describeRefusalsPassedOn } from '@/test/api/refusals-passed-on';

const ROUTE = 'https://app.example.com/api/auth/verify/token';

function verifyRequest(): Request {
	return new Request(ROUTE, {
		method: 'POST',
		headers: { 'content-type': 'application/json', origin: new URL(ROUTE).origin },
		body: JSON.stringify({ email: 'ines@example.com', token: 'link-token' })
	});
}

// A public route: the person following the link is not signed in
describeRefusalsPassedOn('POST /api/auth/verify/token', mockGuard, [
	['a link to verify', () => POST(verifyRequest()), mockVerify]
]);

describe('POST /api/auth/verify/token, its request', () => {
	it('asks to keep the status of a refusal whose body has none', async () => {
		mockVerify.mockResolvedValue({ data: { status: 200 } });

		await POST(verifyRequest());

		expect(mockVerify).toHaveBeenCalledWith(
			{ email: 'ines@example.com', token: 'link-token' },
			{ keepsStatusOnError: true }
		);
	});
});
