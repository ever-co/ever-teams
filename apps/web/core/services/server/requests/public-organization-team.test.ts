/**
 * @jest-environment node
 */
const mockServerFetch = jest.fn();

jest.mock('../fetch', () => ({
	serverFetch: (...args: unknown[]) => mockServerFetch(...args)
}));

import { getPublicOrganizationTeamMiscDataRequest, getPublicOrganizationTeamRequest } from './public-organization-team';

describe('the public team reads', () => {
	beforeEach(() => {
		mockServerFetch.mockReset();
	});

	it.each([
		['the team', () => getPublicOrganizationTeamRequest({ profileLink: 'acme-team', teamId: 'team-1' })],
		[
			'the team settings',
			() => getPublicOrganizationTeamMiscDataRequest({ profileLink: 'acme-team', teamId: 'team-1' })
		]
	])('keep the status of a refusal whose body carries none, for %s', (_label, read) => {
		read();

		expect(mockServerFetch).toHaveBeenCalledWith(
			expect.objectContaining({ method: 'GET', keepsStatusOnError: true })
		);
		expect(mockServerFetch.mock.calls[0][0].path).toMatch(/^\/public\/team\/acme-team\/team-1\?/);
	});
});
