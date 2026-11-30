/**
 * @jest-environment node
 */
/**
 * POST /api/invite/validate-by-code (#5726): a refusal of the API (a wrong or used code) left the handler as an
 * unhandled rejection, and the browser got an empty 500 that the app read as "Try again in a moment".
 */
const mockGuard = jest.fn();
const mockPOST = jest.fn();

jest.mock('@/core/services/server/requests', () => ({
	verifyInviteCodeRequest: (...args: unknown[]) => mockPOST(...args)
}));

import { POST } from './route';
import { describeRefusalsPassedOn } from '@/test/api/refusals-passed-on';

const ROUTE = 'https://app.example.com/api/invite/validate-by-code';

function codeRequest(): Request {
	return new Request(ROUTE, {
		method: 'POST',
		headers: { 'content-type': 'application/json', origin: new URL(ROUTE).origin },
		body: JSON.stringify({ code: '123456', email: 'ines@example.com' })
	});
}

// A public route: the person checking a code is not signed in yet
describeRefusalsPassedOn('POST /api/invite/validate-by-code', mockGuard, [
	['a code to check', () => POST(codeRequest()), mockPOST]
]);
