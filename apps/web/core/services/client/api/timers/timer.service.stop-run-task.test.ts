// apps/web/.env sets NEXT_PUBLIC_GAUZY_API_SERVER_URL, which would otherwise decide the API mode of every case.
jest.mock('@/core/constants/config/constants', () => ({
	...jest.requireActual('@/core/constants/config/constants'),
	GAUZY_API_BASE_SERVER_URL: { value: undefined }
}));

const mockFallbackPost = jest.fn();

// This browser last picked the agenda task: the run it stops was started on another task, in another browser
jest.mock('@/core/lib/helpers/cookies', () => ({
	...jest.requireActual('@/core/lib/helpers/cookies'),
	getActiveTaskIdCookie: () => 'task-agenda-picked-on-this-laptop'
}));

jest.mock('../../api.service', () => ({
	...jest.requireActual('../../api.service'),
	getFallbackAPI: async () => ({ post: mockFallbackPost, get: jest.fn() })
}));

import { GAUZY_API_BASE_SERVER_URL } from '@/core/constants/config/constants';
import { ETimeLogSource } from '@/core/types/generics/enums/timer';
import { timerService } from './timer.service';

const publishedApiOrigin = GAUZY_API_BASE_SERVER_URL as { value: string | undefined };

/** Priya stops, from her laptop, the run her work browser started on the handover notes (#5696). */
describe('TimerService.stopTimer, the task it names', () => {
	beforeEach(() => {
		mockFallbackPost.mockResolvedValue({ data: {} });
	});

	afterEach(() => {
		jest.restoreAllMocks();
		jest.clearAllMocks();
		publishedApiOrigin.value = undefined;
	});

	it("names the run's own task to Gauzy in direct mode", async () => {
		publishedApiOrigin.value = 'https://api.example.test';
		const post = jest.spyOn(timerService, 'post').mockResolvedValue({ data: {} } as never);
		jest.spyOn(timerService, 'getTimerStatus').mockResolvedValue({ data: {} } as never);

		await timerService.stopTimer({ source: ETimeLogSource.TEAMS, taskId: 'task-handover-notes' });

		expect(post).toHaveBeenCalledWith(
			'/timesheet/timer/stop',
			expect.objectContaining({ taskId: 'task-handover-notes' })
		);
	});

	it("names this browser's active task when the stop names none, as before", async () => {
		publishedApiOrigin.value = 'https://api.example.test';
		const post = jest.spyOn(timerService, 'post').mockResolvedValue({ data: {} } as never);
		jest.spyOn(timerService, 'getTimerStatus').mockResolvedValue({ data: {} } as never);

		await timerService.stopTimer({ source: ETimeLogSource.TEAMS });

		expect(post).toHaveBeenCalledWith(
			'/timesheet/timer/stop',
			expect.objectContaining({ taskId: 'task-agenda-picked-on-this-laptop' })
		);
	});

	it("sends the run's own task to the stop route in proxy mode, and none when the stop names none", async () => {
		await timerService.stopTimer({ source: ETimeLogSource.TEAMS, taskId: 'task-handover-notes' });
		await timerService.stopTimer({ source: ETimeLogSource.TEAMS });

		expect(mockFallbackPost.mock.calls[0][1]).toEqual(expect.objectContaining({ taskId: 'task-handover-notes' }));
		expect(mockFallbackPost.mock.calls[1][1]).not.toHaveProperty('taskId');
	});
});
