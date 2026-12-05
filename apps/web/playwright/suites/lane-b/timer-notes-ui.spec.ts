import { reloadAndReadTimerStatus } from '../../timer-status';
import { expect, test } from '../../fixtures';
import { MOCK_ORIGIN } from '../../test-servers';

test('clearing the running timer notes saves an empty description on the stopped entry', async ({
	app,
	fixture,
	mock,
	page
}) => {
	const runId = 'c0d0a700-b133-4000-8000-000000000005';
	const original = 'Reviewed the client brief';
	const base = MOCK_ORIGIN + '/api/timesheet/timer/';

	await mock.scenario({
		manager: false,
		timerRunning: true,
		timerLogId: runId,
		timerStartedAt: new Date(Date.now() - 120_000).toISOString()
	});

	let savedDescription = original;

	await page.route(
		(url) => url.origin + url.pathname === base + 'status',
		async (route) => {
			if (route.request().method() !== 'GET') return route.fallback();

			const response = await route.fetch();
			const status = await response.json();

			if (status?.lastLog?.id === runId) {
				status.lastLog = {
					...status.lastLog,
					description: savedDescription
				};
			}

			return route.fulfill({ response, json: status });
		}
	);

	await page.route(
		(url) => url.origin + url.pathname === base + 'stop',
		async (route) => {
			if (route.request().method() !== 'POST') return route.fallback();

			const response = await route.fetch();

			const description = route.request().postDataJSON().description;
			if (response.ok() && typeof description === 'string') savedDescription = description;

			return route.fulfill({ response });
		}
	);

	await app('/');

	const timer = page.locator('[data-timer-surface]:visible');
	await timer.getByRole('button', { name: 'Edit timer notes', exact: true }).click();

	const notes = page.getByRole('textbox', { name: 'Notes', exact: true });
	await expect(notes).toHaveValue(original);

	await notes.fill('');
	await expect(notes).toHaveValue('');
	await notes.press('Escape');
	await expect(notes).toBeHidden();

	const [stop] = await Promise.all([
		page.waitForResponse((r) => r.request().method() === 'POST' && r.url() === base + 'stop'),
		timer.getByRole('button', { name: 'Stop timer', exact: true }).click()
	]);

	expect(stop.ok()).toBe(true);
	expect(stop.request().postDataJSON()).toMatchObject({
		description: '',
		taskId: fixture.ids.task,
		tenantId: fixture.ids.tenantA,
		organizationId: fixture.ids.organizationA
	});

	await expect(timer.getByRole('button', { name: 'Start timer', exact: true })).toBeVisible();
	expect(await reloadAndReadTimerStatus(page)).toMatchObject({
		running: false,
		lastLog: { id: runId, taskId: fixture.ids.task, description: '' }
	});

	await expect(timer.getByRole('button', { name: 'Start timer', exact: true })).toHaveAttribute(
		'aria-disabled',
		'false'
	);

	const stopCalls = await mock.calls('/api/timesheet/timer/stop');
	const startCalls = await mock.calls('/api/timesheet/timer/start');

	expect(stopCalls.filter((req) => req.method === 'POST')).toHaveLength(1);
	expect(startCalls.filter((req) => req.method === 'POST')).toHaveLength(0);
});

test('starting a timer with notes', async ({ app, fixture, mock, page }) => {
	const notes = `Notes for ${fixture.names.task}`;
	const runId = 'c0d0a700-b133-4000-8000-000000000121';
	const base = MOCK_ORIGIN + '/api/timesheet/timer/';
	let savedNotes: string | undefined;
	// The loopback timer tracks running state. Carry the accepted description on its matching time log.
	await page.route(
		(url) => url.origin + url.pathname === base + 'start',
		async (route) => {
			if (route.request().method() !== 'POST') return route.fallback();
			const response = await route.fetch();
			if (response.ok()) savedNotes = route.request().postDataJSON().description;
			return route.fulfill({ response });
		}
	);
	await page.route(
		(url) => url.origin + url.pathname === base + 'status',
		async (route) => {
			if (route.request().method() !== 'GET') return route.fallback();
			const response = await route.fetch();
			const status = await response.json();
			if (status.running && status.lastLog?.id === runId && savedNotes !== undefined)
				return route.fulfill({
					response,
					json: { ...status, lastLog: { ...status.lastLog, description: savedNotes } }
				});
			return route.fulfill({ response });
		}
	);
	await app('/', { scenario: { manager: false, requirePlanToTrack: false, timerRunning: false, timerLogId: runId } });
	await expect(page.getByRole('textbox', { name: 'What are you working on?' })).toHaveValue(fixture.names.task);

	const timer = page.locator('[data-timer-surface]:visible');
	await expect(timer.getByRole('button', { name: 'Start timer', exact: true })).toBeVisible();

	await timer.getByRole('button', { name: 'Add timer notes', exact: true }).click();
	const notesInput = page.getByRole('textbox', { name: 'Notes', exact: true });
	await notesInput.fill(notes);
	await notesInput.press('Escape');
	await expect(notesInput).toBeHidden();

	await timer.getByRole('button', { name: /(?:Add|Edit) timer notes/, exact: true }).click();
	await expect(notesInput).toHaveValue(notes);

	await notesInput.press('Escape');
	const [start] = await Promise.all([
		page.waitForResponse((r) => r.request().method() === 'POST' && r.url() === base + 'start'),
		timer.getByRole('button', { name: 'Start timer', exact: true }).click()
	]);
	expect(start.ok()).toBe(true);
	expect(start.request().postDataJSON()).toMatchObject({
		description: notes,
		taskId: fixture.ids.task,
		organizationTeamId: fixture.ids.teamA,
		tenantId: fixture.ids.tenantA,
		organizationId: fixture.ids.organizationA
	});
	await expect(timer.getByRole('button', { name: 'Stop timer', exact: true })).toBeVisible();
	expect(await reloadAndReadTimerStatus(page)).toMatchObject({
		running: true,
		lastLog: { id: runId, description: notes }
	});
	await timer.getByRole('button', { name: 'Edit timer notes', exact: true }).click();
	await expect(notesInput).toHaveValue(notes);
	await notesInput.press('Escape');
	const [stop] = await Promise.all([
		page.waitForResponse((r) => r.request().method() === 'POST' && r.url() === base + 'stop'),
		timer.getByRole('button', { name: 'Stop timer', exact: true }).click()
	]);
	expect(stop.ok()).toBe(true);
	expect((await mock.calls('/api/timesheet/timer/start')).filter((req) => req.method === 'POST')).toHaveLength(1);
	await expect(timer.getByRole('button', { name: 'Start timer', exact: true })).toBeVisible();
});

test('warns when stopping a run keeps the original notes', async ({ app, fixture, mock, page }) => {
	const runId = 'c0d0a700-b133-4000-8000-000000000004';
	const original = 'Reviewed the client brief';
	const revised = 'Reviewed the client brief and answered questions';
	const base = MOCK_ORIGIN + '/api/timesheet/timer/';
	await mock.scenario({
		manager: false,
		timerRunning: true,
		timerLogId: runId,
		timerStartedAt: new Date(Date.now() - 120_000).toISOString()
	});
	const statuses: Array<{ running: boolean; lastLog: { id: string; description: string } }> = [];
	// Model an API that accepts the stop but retains the entry's original notes.
	await page.route(
		(url) => url.origin + url.pathname === base + 'status',
		async (route) => {
			if (route.request().method() !== 'GET') return route.fallback();
			const response = await route.fetch();
			const status = await response.json();
			const entry = { ...status, lastLog: { ...status.lastLog, description: original } };
			statuses.push(entry);
			return route.fulfill({ response, json: entry });
		}
	);
	await app('/');
	const timer = page.locator('[data-timer-surface]:visible');
	await timer.getByRole('button', { name: 'Edit timer notes', exact: true }).click();
	const notes = page.getByRole('textbox', { name: 'Notes', exact: true });
	await expect(notes).toHaveValue(original);
	await notes.fill(revised);
	await notes.press('Escape');
	await expect(notes).toBeHidden();
	const beforeStop = statuses.length;
	const [stop] = await Promise.all([
		page.waitForResponse((r) => r.request().method() === 'POST' && r.url() === base + 'stop'),
		timer.getByRole('button', { name: 'Stop timer', exact: true }).click()
	]);
	expect(stop.ok()).toBe(true);
	expect(stop.request().postDataJSON()).toMatchObject({
		description: revised,
		taskId: fixture.ids.task,
		tenantId: fixture.ids.tenantA,
		organizationId: fixture.ids.organizationA
	});
	await expect(page.getByText('The notes changed while the timer ran were not saved', { exact: true })).toBeVisible();
	await expect(
		page.getByText('The entry kept the notes it started with. Edit the entry in Timesheets to change them.', {
			exact: true
		})
	).toBeVisible();
	expect(statuses.slice(beforeStop)).toContainEqual(
		expect.objectContaining({
			running: false,
			lastLog: expect.objectContaining({ id: runId, description: original })
		})
	);
	await expect(timer.getByRole('button', { name: 'Start timer', exact: true })).toHaveAttribute(
		'aria-disabled',
		'false'
	);
	await timer.getByRole('button', { name: 'Add timer notes', exact: true }).click();
	await expect(notes).toHaveValue('');
	await expect(page.getByText('Optional. Saved on the entry when the timer starts.', { exact: true })).toBeVisible();
	expect((await mock.calls('/api/timesheet/timer/stop')).filter((req) => req.method === 'POST')).toHaveLength(1);
});

test('notes edited while Start is pending are saved on the same entry when the timer stops', async ({
	app,
	fixture,
	mock,
	page
}) => {
	const base = MOCK_ORIGIN + '/api/timesheet/timer/';
	const runId = 'c0d0a700-b133-4000-8000-000000000269';
	const first = 'Review the client brief';
	const revised = 'Review the client brief and its attachments';
	let acceptedDescription: string | undefined;
	let releaseStart!: () => void;
	const gate = new Promise<void>((resolve) => {
		releaseStart = resolve;
	});
	await page.route(
		(url) => url.origin + url.pathname === base + 'start',
		async (route) => {
			if (route.request().method() !== 'POST') return route.fallback();
			await gate;
			const response = await route.fetch();
			if (response.ok()) acceptedDescription = route.request().postDataJSON().description;
			return route.fulfill({ response });
		}
	);
	await page.route(
		(url) => url.origin + url.pathname === base + 'status',
		async (route) => {
			if (route.request().method() !== 'GET') return route.fallback();
			const response = await route.fetch();
			const status = await response.json();
			if (status.lastLog?.id === runId && acceptedDescription !== undefined)
				return route.fulfill({
					response,
					json: { ...status, lastLog: { ...status.lastLog, description: acceptedDescription } }
				});
			return route.fulfill({ response });
		}
	);
	await page.route(
		(url) => url.origin + url.pathname === base + 'stop',
		async (route) => {
			if (route.request().method() !== 'POST') return route.fallback();
			const response = await route.fetch();
			const description = route.request().postDataJSON().description;
			if (response.ok() && typeof description === 'string') acceptedDescription = description;
			return route.fulfill({ response });
		}
	);
	await app('/', { scenario: { manager: false, requirePlanToTrack: false, timerLogId: runId, timerRunning: false } });
	const timer = page.locator('[data-timer-surface]:visible');
	const notes = page.getByRole('textbox', { name: 'Notes', exact: true });
	await expect(page.getByRole('textbox', { name: 'What are you working on?' })).toHaveValue(fixture.names.task);
	await timer.getByRole('button', { name: 'Add timer notes', exact: true }).click();
	await notes.fill(first);
	await notes.press('Escape');
	try {
		const [request] = await Promise.all([
			page.waitForRequest((req) => req.method() === 'POST' && req.url() === base + 'start'),
			timer.getByRole('button', { name: 'Start timer', exact: true }).click()
		]);
		expect(request.postDataJSON()).toMatchObject({
			description: first,
			taskId: fixture.ids.task,
			organizationTeamId: fixture.ids.teamA,
			tenantId: fixture.ids.tenantA,
			organizationId: fixture.ids.organizationA
		});
		await timer.getByRole('button', { name: 'Edit timer notes', exact: true }).click();
		await expect(notes).toHaveValue(first);
		await notes.fill(revised);
		await notes.press('Escape');
		const freshRunning = page.waitForRequest(
			(req) => req.method() === 'GET' && req.url().split('?')[0] === base + 'status'
		);
		releaseStart();
		const started = await (await freshRunning).response();
		expect(started?.ok()).toBe(true);
		expect(await started!.json()).toMatchObject({ running: true, lastLog: { id: runId, description: first } });
	} finally {
		releaseStart();
	}
	await timer.getByRole('button', { name: 'Edit timer notes', exact: true }).click();
	await expect(notes).toHaveValue(revised);
	await notes.press('Escape');
	const [stop] = await Promise.all([
		page.waitForResponse((resp) => resp.request().method() === 'POST' && resp.url() === base + 'stop'),
		timer.getByRole('button', { name: 'Stop timer', exact: true }).click()
	]);
	expect(stop.ok()).toBe(true);
	expect(stop.request().postDataJSON()).toMatchObject({
		description: revised,
		taskId: fixture.ids.task,
		tenantId: fixture.ids.tenantA,
		organizationId: fixture.ids.organizationA
	});
	await expect(timer.getByRole('button', { name: 'Start timer', exact: true })).toBeVisible();
	expect(await reloadAndReadTimerStatus(page)).toMatchObject({
		running: false,
		lastLog: { id: runId, taskId: fixture.ids.task, description: revised }
	});
	for (const action of ['start', 'stop'])
		expect(
			(await mock.calls('/api/timesheet/timer/' + action)).filter((req) => req.method === 'POST')
		).toHaveLength(1);
});

test('editing notes while a timer stop is pending warns about the unsent change and keeps the submitted notes', async ({
	app,
	fixture,
	mock,
	page
}) => {
	const base = MOCK_ORIGIN + '/api/timesheet/timer/';
	const runId = 'c0d0a700-b133-4000-8000-000000000355';
	let stored = 'Review the client brief';
	const submitted = 'Reviewed the client brief';
	const late = 'Reviewed the client brief and added comments';
	let releaseStop!: () => void;
	const gate = new Promise<void>((resolve) => {
		releaseStop = resolve;
	});
	await mock.scenario({
		manager: false,
		timerRunning: true,
		timerLogId: runId,
		timerStartedAt: new Date(Date.now() - 120_000).toISOString()
	});
	await page.route(
		(url) => url.origin + url.pathname === base + 'status',
		async (route) => {
			if (route.request().method() !== 'GET') return route.fallback();
			const response = await route.fetch();
			const status = await response.json();
			if (status.lastLog?.id !== runId) return route.fulfill({ response });
			return route.fulfill({
				response,
				json: { ...status, lastLog: { ...status.lastLog, description: stored } }
			});
		}
	);
	await page.route(
		(url) => url.origin + url.pathname === base + 'stop',
		async (route) => {
			if (route.request().method() !== 'POST') return route.fallback();
			await gate;
			const response = await route.fetch();
			const description = route.request().postDataJSON().description;
			if (response.ok() && typeof description === 'string') stored = description;
			return route.fulfill({ response });
		}
	);
	await app('/');
	const timer = page.locator('[data-timer-surface]:visible');
	const edit = timer.getByRole('button', { name: 'Edit timer notes', exact: true });
	const notes = page.getByRole('textbox', { name: 'Notes', exact: true });
	await edit.click();
	await expect(notes).toHaveValue(stored);
	await notes.fill(submitted);
	await notes.press('Escape');
	await expect(notes).toBeHidden();
	try {
		const [stop] = await Promise.all([
			page.waitForRequest(
				(request) =>
					request.frame() === page.mainFrame() &&
					request.method() === 'POST' &&
					request.url() === base + 'stop'
			),
			timer.getByRole('button', { name: 'Stop timer', exact: true }).click()
		]);
		expect(stop.postDataJSON()).toMatchObject({
			description: submitted,
			taskId: fixture.ids.task,
			tenantId: fixture.ids.tenantA,
			organizationId: fixture.ids.organizationA
		});
		await edit.click();
		await expect(notes).toHaveValue(submitted);
		await notes.fill(late);
		await expect(notes).toHaveValue(late);
		const refreshed = page.waitForRequest(
			(request) =>
				stored === submitted &&
				request.frame() === page.mainFrame() &&
				request.method() === 'GET' &&
				request.url().split('?')[0] === base + 'status'
		);
		releaseStop();
		expect((await stop.response())?.ok()).toBe(true);
		const status = await (await refreshed).response();
		expect(status?.ok()).toBe(true);
		expect(await status!.json()).toMatchObject({
			running: false,
			lastLog: { id: runId, taskId: fixture.ids.task, description: submitted }
		});
	} finally {
		releaseStop();
	}
	await expect(page.getByText('The notes changed while the timer ran were not saved', { exact: true })).toBeVisible();
	await expect(timer.getByRole('button', { name: 'Start timer', exact: true })).toHaveAttribute(
		'aria-disabled',
		'false'
	);
	expect(await reloadAndReadTimerStatus(page)).toMatchObject({
		running: false,
		lastLog: { id: runId, taskId: fixture.ids.task, description: submitted }
	});
	expect((await mock.calls('/api/timesheet/timer/stop')).filter((req) => req.method === 'POST')).toHaveLength(1);
	expect((await mock.calls('/api/timesheet/timer/start')).filter((req) => req.method === 'POST')).toHaveLength(0);
});
