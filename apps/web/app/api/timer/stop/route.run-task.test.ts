/**
 * POST /api/timer/stop and the task it names (#5696). Priya's run is on "Review the on-call handover notes", started in
 * her work browser; her laptop's active task is "Prepare the Platform sync agenda". The laptop's Stop named that
 * active task: the route now names the run's own task when the browser sends it.
 */
import { signedIn } from '@/test/auth/guard-answers';

const mockAuthenticatedGuard = jest.fn();

jest.mock('@/core/services/server/guards/authenticated-guard-app', () => ({
	authenticatedGuard: (...args: unknown[]) => mockAuthenticatedGuard(...args),
	sessionChecks: { drop: jest.fn() }
}));

import { POST } from './route';

const originalFetch = global.fetch;

function stopTimerWith(body: unknown) {
	return POST(
		new Request('https://app.ever.team/api/timer/stop', {
			method: 'POST',
			body: JSON.stringify(body)
		})
	);
}

function sentStopBody(fetchMock: jest.Mock) {
	const stopCall = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/timesheet/timer/stop'));
	return JSON.parse(String(stopCall?.[1]?.body));
}

describe('POST /api/timer/stop, the task a stop names', () => {
	let fetchMock: jest.Mock;

	beforeEach(() => {
		mockAuthenticatedGuard.mockResolvedValue({
			...signedIn({ id: 'user-priya' }),
			taskId: 'task-agenda-picked-on-this-laptop'
		});
		fetchMock = jest.fn().mockImplementation(() => Promise.resolve(Response.json({ running: false })));
		global.fetch = fetchMock;
	});

	afterEach(() => {
		global.fetch = originalFetch;
		jest.clearAllMocks();
	});

	it("names the run's own task when the browser sends it", async () => {
		await stopTimerWith({ source: 'TEAMS', taskId: 'task-handover-notes' });

		expect(sentStopBody(fetchMock).taskId).toBe('task-handover-notes');
	});

	it("names this browser's active task for a stop that names none, as before", async () => {
		await stopTimerWith({ source: 'TEAMS' });

		expect(sentStopBody(fetchMock).taskId).toBe('task-agenda-picked-on-this-laptop');
	});

	it('ignores a task id that is not a string', async () => {
		await stopTimerWith({ source: 'TEAMS', taskId: 42 });

		expect(sentStopBody(fetchMock).taskId).toBe('task-agenda-picked-on-this-laptop');
	});
});
