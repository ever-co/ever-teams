/**
 * @jest-environment node
 */
/**
 * POST /api/integration/github/install (#5726): a refusal of the API left the handler as an unhandled rejection, and
 * the browser got an empty 500 that the app read as "Try again in a moment". An accepted install answers as before.
 */
const mockAuthenticatedGuard = jest.fn();
const mockInstall = jest.fn();

jest.mock('@/core/services/server/guards/authenticated-guard-app', () => ({
	authenticatedGuard: (...args: unknown[]) => mockAuthenticatedGuard(...args)
}));
jest.mock('@/core/services/server/requests', () => ({
	installGitHubIntegration: (...args: unknown[]) => mockInstall(...args)
}));

import { POST } from './route';
import { routeRequest, SIGNED_IN_GUARD } from '@/test/api/refusals-passed-on';

const ROUTE = 'https://app.example.com/api/integration/github/install';
const FORBIDDEN = { statusCode: 403, message: 'Forbidden resource' };

function refusalOf(body: unknown) {
	const rejection = Promise.reject(body);
	rejection.catch(() => undefined);
	return rejection;
}

describe('POST /api/integration/github/install', () => {
	beforeEach(() => {
		jest.clearAllMocks();
		mockAuthenticatedGuard.mockResolvedValue(SIGNED_IN_GUARD);
	});

	it("passes the API's 403 on", async () => {
		mockInstall.mockRejectedValue(refusalOf(FORBIDDEN));

		const response = await POST(routeRequest(ROUTE, 'POST'));

		expect(response.status).toBe(403);
		expect(await response.json()).toEqual(FORBIDDEN);
	});

	it('keeps the status of a refusal whose body carries none', async () => {
		mockInstall.mockResolvedValue({ data: { id: 'integration-1' } });

		await POST(routeRequest(ROUTE, 'POST'));

		expect(mockInstall).toHaveBeenCalledWith(expect.anything(), expect.anything(), { keepsStatusOnError: true });
	});

	it('answers 502 when the API gave no answer', async () => {
		mockInstall.mockRejectedValue(new TypeError('fetch failed'));

		const response = await POST(routeRequest(ROUTE, 'POST'));

		expect(response.status).toBe(502);
	});

	it('answers an accepted install as it did before', async () => {
		mockInstall.mockResolvedValue({ data: { id: 'integration-1' } });

		const response = await POST(routeRequest(ROUTE, 'POST'));

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ data: { id: 'integration-1' } });
	});
});
