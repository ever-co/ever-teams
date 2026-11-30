/**
 * @jest-environment node
 */
/**
 * POST /api/timer/toggle (#5726): a refusal of the API left the handler as an unhandled rejection, and the browser got
 * an empty 500 that the app read as "Try again in a moment".
 */
const mockAuthenticatedGuard = jest.fn();
const mockToggle = jest.fn();
const mockStatus = jest.fn();

jest.mock('@/core/services/server/guards/authenticated-guard-app', () => ({
	authenticatedGuard: (...args: unknown[]) => mockAuthenticatedGuard(...args)
}));
jest.mock('@/core/services/server/requests', () => ({
	toggleTimerRequest: (...args: unknown[]) => mockToggle(...args),
	getTimerStatusRequest: (...args: unknown[]) => mockStatus(...args),
	readTodayRange: () => ({})
}));

import { POST } from './route';
import { describeRefusalsPassedOn, routeRequest } from '@/test/api/refusals-passed-on';

const ROUTE = 'https://app.example.com/api/timer/toggle';

// Both calls go through unless the case makes one of them fail
beforeEach(() => {
	mockToggle.mockResolvedValue({ data: {} });
	mockStatus.mockResolvedValue({ data: { id: 'row-1' } });
});

describeRefusalsPassedOn('POST /api/timer/toggle', mockAuthenticatedGuard, [
	['a switch of the timer', () => POST(routeRequest(ROUTE, 'POST')), mockToggle],
	['the status read after the switch', () => POST(routeRequest(ROUTE, 'POST')), mockStatus]
]);
