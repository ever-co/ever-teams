/**
 * @jest-environment node
 */
/**
 * POST /api/timer/sync (#5726): a refusal of the API left the handler as an unhandled rejection, and the browser got
 * an empty 500 that the app read as "Try again in a moment". Direct mode writes the slot itself and gets the refusal.
 */
const mockAuthenticatedGuard = jest.fn();
const mockSync = jest.fn();
const mockStatus = jest.fn();

jest.mock('@/core/services/server/guards/authenticated-guard-app', () => ({
	authenticatedGuard: (...args: unknown[]) => mockAuthenticatedGuard(...args)
}));
jest.mock('@/core/services/server/requests', () => ({
	syncTimeSlotRequest: (...args: unknown[]) => mockSync(...args),
	getTimerStatusRequest: (...args: unknown[]) => mockStatus(...args),
	readTodayRange: () => ({})
}));

import { POST } from './route';
import { describeRefusalsPassedOn, routeRequest } from '@/test/api/refusals-passed-on';

const ROUTE = 'https://app.example.com/api/timer/sync';

// The status the route answers once the slot is written
beforeEach(() => {
	mockStatus.mockResolvedValue({ data: { id: 'row-1' } });
});

describeRefusalsPassedOn('POST /api/timer/sync', mockAuthenticatedGuard, [
	['a slot of tracked time', () => POST(routeRequest(ROUTE, 'POST')), mockSync]
]);

describe('POST /api/timer/sync, the status read after the slot', () => {
	it('still answers the sync as done when only the status read fails', async () => {
		const { SIGNED_IN_GUARD } = jest.requireActual('@/test/api/refusals-passed-on');
		mockAuthenticatedGuard.mockResolvedValue(SIGNED_IN_GUARD);
		mockSync.mockResolvedValue({ data: {} });
		mockStatus.mockRejectedValue(new TypeError('fetch failed'));

		const response = await POST(routeRequest(ROUTE, 'POST'));

		expect(response.status).toBe(200);
	});
});
