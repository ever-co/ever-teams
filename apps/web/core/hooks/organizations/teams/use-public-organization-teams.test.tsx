/** @jest-environment jsdom */

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Provider, createStore } from 'jotai';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';

const mockGetPublicTeam = jest.fn();
const mockGetPublicTeamSettings = jest.fn();

jest.mock('@/core/services/client/api/organizations', () => ({
	publicOrganizationTeamService: {
		getPublicOrganizationTeams: (...args: unknown[]) => mockGetPublicTeam(...args),
		getPublicOrganizationTeamsMiscData: (...args: unknown[]) => mockGetPublicTeamSettings(...args)
	}
}));
jest.mock('./use-organization-teams-query', () => ({
	useOrganizationTeamsQuery: () => ({ getOrganizationTeamsLoading: false })
}));

import { usePublicOrganizationTeams } from './use-public-organization-teams';

const TEAM = { id: 'team-1', name: 'Acme', members: [], tasks: [] };

function renderPublicTeams() {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	const wrapper = ({ children }: PropsWithChildren) => (
		<QueryClientProvider client={client}>
			<Provider store={createStore()}>{children}</Provider>
		</QueryClientProvider>
	);
	return renderHook(() => usePublicOrganizationTeams(), { wrapper });
}

/**
 * The page's first load runs before its query is set up. The loader primed the cache with the key alone, so the read
 * failed with "Missing queryFn" without asking the API, and the page could wait on its skeleton.
 */
describe('usePublicOrganizationTeams, on its first load', () => {
	beforeEach(() => {
		mockGetPublicTeam.mockReset();
		mockGetPublicTeamSettings.mockReset();
	});

	it('asks the API for the team at once and gives the page its answer', async () => {
		mockGetPublicTeam.mockResolvedValue(TEAM);
		const { result } = renderPublicTeams();

		let answer: unknown;
		await act(async () => {
			answer = await result.current.loadPublicTeamData('acme-team', 'team-1');
		});

		expect(mockGetPublicTeam).toHaveBeenCalledWith('acme-team', 'team-1');
		expect(answer).toEqual(TEAM);
		await waitFor(() => expect(result.current.publicTeam?.name).toBe('Acme'));
	});

	it('asks the API for the team settings at once', async () => {
		mockGetPublicTeamSettings.mockResolvedValue({ statuses: [] });
		const { result } = renderPublicTeams();

		await act(async () => {
			await result.current.loadPublicTeamMiscData('acme-team', 'team-1');
		});

		expect(mockGetPublicTeamSettings).toHaveBeenCalledWith('acme-team', 'team-1');
	});
});

/**
 * Ada opens a team's public link while the API refuses it. The page stayed on its loading skeleton for good: nothing
 * told her the read failed, or let her ask again.
 */
describe('usePublicOrganizationTeams, when the first read fails', () => {
	beforeEach(() => {
		mockGetPublicTeam.mockReset();
		mockGetPublicTeamSettings.mockReset();
		jest.spyOn(console, 'error').mockImplementation(() => undefined);
	});

	afterEach(() => {
		jest.restoreAllMocks();
	});

	it('says the team could not be loaded', async () => {
		mockGetPublicTeam.mockRejectedValue(new Error('Bad Gateway'));
		const { result } = renderPublicTeams();

		await act(async () => {
			await result.current.loadPublicTeamData('acme-team', 'team-1');
		});

		await waitFor(() => expect(result.current.hasFailedToLoad).toBe(true));
	});

	it('reads again at once on retry, and shows the team once the API answers', async () => {
		let isApiUp = false;
		mockGetPublicTeam.mockImplementation(async () => {
			if (!isApiUp) {
				throw new Error('Bad Gateway');
			}
			return TEAM;
		});
		const { result } = renderPublicTeams();
		await act(async () => {
			await result.current.loadPublicTeamData('acme-team', 'team-1');
		});
		await waitFor(() => expect(result.current.hasFailedToLoad).toBe(true));
		const readsBeforeRetry = mockGetPublicTeam.mock.calls.length;

		isApiUp = true;
		await act(async () => {
			result.current.retryPublicTeam();
		});

		await waitFor(() => expect(result.current.hasFailedToLoad).toBe(false));
		expect(mockGetPublicTeam.mock.calls.length).toBe(readsBeforeRetry + 1);
		await waitFor(() => expect(result.current.publicTeam?.name).toBe('Acme'));
	});

	it('is not a failure while the first read is on its way', () => {
		mockGetPublicTeam.mockImplementation(() => new Promise(() => undefined));
		const { result } = renderPublicTeams();

		act(() => {
			void result.current.loadPublicTeamData('acme-team', 'team-1');
		});

		expect(result.current.hasFailedToLoad).toBe(false);
	});
});
