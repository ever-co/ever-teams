/**
 * @jest-environment node
 */
/**
 * GET /api/public/team/:profileLink/:teamId (#5726): a refusal of the API left the handler as an unhandled rejection,
 * and the browser got an empty 500 where direct mode gets the API's own status and reason.
 */
const mockGuard = jest.fn();
const mockTeamRead = jest.fn();
const mockSettingsRead = jest.fn();

jest.mock('@/core/services/server/requests/public-organization-team', () => ({
	getPublicOrganizationTeamRequest: (...args: unknown[]) => mockTeamRead(...args),
	getPublicOrganizationTeamMiscDataRequest: (...args: unknown[]) => mockSettingsRead(...args)
}));

import { GET } from './route';
import { describeRefusalsPassedOn } from '@/test/api/refusals-passed-on';

function publicTeamRead(query = '') {
	return GET(new Request(`https://app.example.com/api/public/team/acme-team/team-1${query}`), {
		params: Promise.resolve({ profileLink: 'acme-team', teamId: 'team-1' })
	});
}

// A public route: the visitor is not signed in
describeRefusalsPassedOn('GET /api/public/team/:profileLink/:teamId', mockGuard, [
	['the team', () => publicTeamRead(), mockTeamRead],
	['the team settings', () => publicTeamRead('?type=misc'), mockSettingsRead]
]);
