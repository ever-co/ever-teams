/** @jest-environment jsdom */
/**
 * #5731: Rafael's timer runs on "Inspect the forklift on dock B" in Harbor Field while his browser is on Harbor Support.
 * That team's timer read 00:00:00 with Start disabled, and nothing there could stop the run.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createStore, Provider } from 'jotai';
import type { PropsWithChildren } from 'react';

import { activeTeamIdState, organizationTeamsState, timerStatusState } from '@/core/stores';
import { RunOfAnotherTeam } from './run-of-another-team';

const mockStopTimer = jest.fn(async () => undefined);
const mockGetTaskById = jest.fn(async (id: string) => ({ id, title: 'Inspect the forklift on dock B' }));

jest.mock('next-intl', () => ({
	useTranslations: () => (key: string, values?: Record<string, string>) =>
		values ? `${key} ${JSON.stringify(values)}` : key
}));
jest.mock('@/core/hooks/timer', () => ({ useTimerActions: () => ({ stopTimer: mockStopTimer }) }));
jest.mock('@/core/services/client/api/tasks/task.service', () => ({
	taskService: { getTaskById: (id: string) => mockGetTaskById(id) }
}));

const TEAMS = [
	{ id: 'team-field', name: 'Harbor Field', members: [] },
	{ id: 'team-support', name: 'Harbor Support', members: [] }
];

/** Harbor Support's home, with the timer status `status`. */
function renderOnHarborSupport(status: unknown, teams: unknown[] = TEAMS) {
	const store = createStore();
	store.set(organizationTeamsState, teams as never);
	store.set(activeTeamIdState, 'team-support');
	store.set(timerStatusState, status as never);
	const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	const wrapper = ({ children }: PropsWithChildren) => (
		<QueryClientProvider client={queryClient}>
			<Provider store={store}>{children}</Provider>
		</QueryClientProvider>
	);
	return render(<RunOfAnotherTeam />, { wrapper });
}

const runIn = (teamId: string) => ({
	running: true,
	lastLog: { id: 'log-a', taskId: 'task-a', organizationTeamId: teamId, source: 'BROWSER' }
});

beforeEach(() => {
	mockStopTimer.mockClear();
	mockGetTaskById.mockClear();
});

describe('the run of another team of the person', () => {
	it('shows its task and its team, and its Stop ends it', async () => {
		renderOnHarborSupport(runIn('team-field'));

		expect(await screen.findByText('Inspect the forklift on dock B')).toBeTruthy();
		expect(screen.getByText('timer.RUN_OF_ANOTHER_TEAM {"team":"Harbor Field"}')).toBeTruthy();

		await act(async () => {
			fireEvent.click(screen.getByRole('button'));
		});

		expect(mockStopTimer).toHaveBeenCalledTimes(1);
		expect(mockGetTaskById).toHaveBeenCalledWith('task-a');
	});

	it('still names where it runs when its team is not among the loaded ones', async () => {
		renderOnHarborSupport(runIn('team-gone'), [TEAMS[1]]);

		await waitFor(() => expect(screen.getByText('timer.RUN_OF_ANOTHER_TEAM_UNNAMED')).toBeTruthy());
	});

	it('shows nothing for a run of the active team, which its own timer shows', () => {
		const { container } = renderOnHarborSupport(runIn('team-support'));

		expect(container.textContent).toBe('');
		expect(mockGetTaskById).not.toHaveBeenCalled();
	});
});
