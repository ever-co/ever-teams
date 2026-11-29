/**
 * @jest-environment node
 */
const mockServerFetch = jest.fn();

jest.mock('../../fetch', () => ({
	serverFetch: (...args: unknown[]) => mockServerFetch(...args)
}));

import { installGitHubIntegration } from './github';

const INSTALL = {
	tenantId: 'tenant-1',
	organizationId: 'organization-1',
	installation_id: 'installation-1',
	setup_action: 'install'
};

describe('installGitHubIntegration', () => {
	beforeEach(() => {
		mockServerFetch.mockReset();
	});

	it('asks to keep the status of a refusal when the caller does', () => {
		installGitHubIntegration(INSTALL, 'token', { keepsStatusOnError: true });

		expect(mockServerFetch).toHaveBeenCalledWith(expect.objectContaining({ keepsStatusOnError: true }));
	});

	it('leaves the default for callers that ask nothing', () => {
		installGitHubIntegration(INSTALL, 'token');

		expect(mockServerFetch).toHaveBeenCalledWith(
			expect.objectContaining({ path: '/integration/github/install', keepsStatusOnError: undefined })
		);
	});
});
