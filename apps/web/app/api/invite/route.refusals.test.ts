/**
 * @jest-environment node
 */
/**
 * GET /api/invite (#5726): the route read the team's invitations through a helper that answers an empty list on any
 * failure, so a refusal of the API showed a manager "no invitations" in proxy mode. It now goes back as it does in
 * direct mode.
 */
const mockAuthenticatedGuard = jest.fn();
const mockGET = jest.fn();

jest.mock('@/core/services/server/guards/authenticated-guard-app', () => ({
	authenticatedGuard: (...args: unknown[]) => mockAuthenticatedGuard(...args)
}));
jest.mock('@/core/services/server/requests', () => ({
	getTeamInvitationsRequest: (...args: unknown[]) => mockGET(...args)
}));

import { GET } from './route';
import { describeRefusalsPassedOn, routeRequest } from '@/test/api/refusals-passed-on';

const ROUTE = 'https://app.example.com/api/invite';

describeRefusalsPassedOn('GET /api/invite', mockAuthenticatedGuard, [
	['a read of the invitations', () => GET(routeRequest(ROUTE, 'GET')), mockGET]
]);
