import { text as readText } from 'node:stream/consumers';
import type { Page } from '@playwright/test';
import { expect, test } from '../../fixtures';
import { overrideRuntimeEnv, signInAndVisit, type BootstrapFixture } from '../../helpers';
import { MOCK_ORIGIN } from '../../test-servers';

async function serveTeamTasks(
	page: Page,
	fixture: BootstrapFixture,
	tasks: { id: string; title: string; dueDate: string | null; status?: string; taskStatusId?: string }[]
) {
	await page.route(
		(url) => url.origin === MOCK_ORIGIN && url.pathname === '/api/tasks/team',
		async (route) => {
			if (route.request().method() !== 'GET') return route.fallback();
			const response = await route.fetch();
			const body = (await response.json()) as { items: Array<{ id: string }> };
			const base = body.items.find((item) => item.id === fixture.ids.task);
			if (!base) throw new Error('The fixture team task was missing');
			const items = tasks.map((task, index) => ({ ...base, ...task, number: index + 1 }));
			return route.fulfill({ response, json: { ...body, items, total: items.length } });
		}
	);
}

test('reversing due date order keeps undated tasks last after reloading the team list', async ({ page, fixture }) => {
	const tasks = [
		{ id: '19191919-1111-4111-8111-111111111112', title: 'Late brief', dueDate: '2027-03-12T00:00:00.000Z' },
		{ id: '19191919-1111-4111-8111-111111111113', title: 'Undated brief', dueDate: null },
		{ id: fixture.ids.task, title: 'Early brief', dueDate: '2027-03-10T00:00:00.000Z' }
	];

	await serveTeamTasks(page, fixture, tasks);
	await signInAndVisit(page, fixture, '/team/tasks', { requireShell: false });

	const grid = page.getByRole('grid', { name: "Team's tasks", exact: true });
	const taskRows = grid.locator('[data-task-id]');

	const assertOrder = async (expected: typeof tasks) => {
		await expect(taskRows).toHaveCount(expected.length);
		for (const [index, task] of expected.entries()) {
			await expect(taskRows.nth(index)).toHaveAttribute('data-task-id', task.id);
			await expect(taskRows.nth(index)).toContainText(task.title);
		}
	};

	await page.getByRole('button', { name: 'Display', exact: true }).click();
	const ordering = page.getByText('Ordering', { exact: true }).locator('..').getByRole('combobox');
	await ordering.click();
	await page.getByRole('option', { name: 'Due date', exact: true }).click();
	await expect(ordering).toHaveText('Due date');

	const ascending = page.getByRole('button', { name: 'Ascending', exact: true });
	await expect(ascending).toBeVisible();
	await assertOrder([tasks[2], tasks[0], tasks[1]]);

	await ascending.click();
	await expect(page.getByRole('button', { name: 'Descending', exact: true })).toBeVisible();
	await page.keyboard.press('Escape');
	await assertOrder([tasks[0], tasks[2], tasks[1]]);

	await page.reload({ waitUntil: 'domcontentloaded' });
	await expect(grid).toBeVisible();
	await assertOrder([tasks[0], tasks[2], tasks[1]]);
});

test('separates done overdue work from open overdue work across scopes', async ({ page, fixture }) => {
	const yesterday = '2027-01-19T00:00:00.000Z';
	const tomorrow = '2027-01-21T00:00:00.000Z';
	const doneId = '19191919-2222-4222-8222-222222222222';
	const tomorrowId = '19191919-2222-4222-8222-222222222223';
	const doneStatus = '19191919-2222-4222-8222-222222222224';
	await page.route(
		(url) => url.origin === MOCK_ORIGIN && url.pathname === '/api/task-metadata/bootstrap',
		async (route) => {
			if (route.request().method() !== 'GET') return route.fallback();
			const response = await route.fetch();
			const body = (await response.json()) as { taskStatuses: { items: Record<string, unknown>[] } };
			const items = [
				...body.taskStatuses.items,
				{
					id: doneStatus,
					name: 'done',
					value: 'done',
					isDone: true,
					order: 3,
					tenantId: fixture.ids.tenantA,
					organizationId: fixture.ids.organizationA,
					organizationTeamId: fixture.ids.teamA
				}
			];
			return route.fulfill({
				response,
				json: { ...body, taskStatuses: { ...body.taskStatuses, items, total: items.length } }
			});
		}
	);
	await serveTeamTasks(page, fixture, [
		{
			id: fixture.ids.task,
			title: 'Review overdue brief',
			dueDate: yesterday,
			status: 'open',
			taskStatusId: fixture.ids.todoStatus
		},
		{
			id: doneId,
			title: 'Archive yesterday’s brief',
			dueDate: yesterday,
			status: 'done',
			taskStatusId: doneStatus
		},
		{
			id: tomorrowId,
			title: 'Send tomorrow’s brief',
			dueDate: tomorrow,
			status: 'open',
			taskStatusId: fixture.ids.todoStatus
		}
	]);

	await page.clock.setFixedTime(new Date('2027-01-20T12:00:00.000Z'));
	await signInAndVisit(page, fixture, '/team/tasks', { requireShell: false });

	const grid = page.getByRole('grid', { name: "Team's tasks", exact: true });
	const row = (id: string) => grid.locator(`[data-task-id="${id}"]`);
	const scopes = page.getByRole('tablist', { name: 'Tasks shown' });
	const earlier = grid.getByRole('button', { name: /^Earlier\s*1$/ });
	const overdue = grid.getByRole('button', { name: /^Overdue\s*1$/ });
	await page.getByRole('button', { name: 'Display', exact: true }).click();
	await page.getByText('Grouping', { exact: true }).locator('..').getByRole('combobox').click();
	await page.getByRole('option', { name: 'Due date', exact: true }).click();
	await page.keyboard.press('Escape');
	await expect(overdue).toBeVisible();
	await expect(row(fixture.ids.task)).toContainText('Review overdue brief');
	await expect(row(tomorrowId)).toBeVisible();
	await expect(row(doneId)).toBeHidden();
	await scopes.getByRole('tab', { name: /^All\b/ }).click();
	await expect(row(doneId)).toContainText('Archive yesterday’s brief');
	await earlier.click();
	await expect(row(doneId)).toBeHidden();
	await expect(row(fixture.ids.task)).toBeVisible();
	await expect(row(tomorrowId)).toBeVisible();
	await earlier.click();
	await overdue.click();
	await expect(row(fixture.ids.task)).toBeHidden();
	await expect(row(doneId)).toBeVisible();
	await overdue.click();
	await scopes.getByRole('tab', { name: /^Done\b/ }).click();
	await expect(overdue).toHaveCount(0);
	await expect(row(doneId)).toBeVisible();
	const freshRead = page
		.waitForEvent('framenavigated', (frame) => frame === page.mainFrame())
		.then(() =>
			page.waitForResponse((response) => {
				const url = new URL(response.url());
				return (
					response.request().frame() === page.mainFrame() &&
					response.request().method() === 'GET' &&
					url.origin === MOCK_ORIGIN &&
					url.pathname === '/api/tasks/team'
				);
			})
		);
	await page.reload({ waitUntil: 'domcontentloaded' });
	expect((await (await freshRead).json()).items).toEqual(
		expect.arrayContaining([expect.objectContaining({ id: doneId, taskStatusId: doneStatus })])
	);
	await expect(earlier).toBeVisible();
	await expect(row(doneId)).toContainText('Archive yesterday’s brief');
	await expect(row(fixture.ids.task)).toBeHidden();
	await expect(row(tomorrowId)).toBeHidden();
});

test('groups team tasks by due date and keeps the grouping after reload', async ({ page, fixture }) => {
	const tasks = [
		{ id: fixture.ids.task, title: 'Review overdue brief', dueDate: '2027-01-19T00:00:00.000Z' },
		{
			id: '19191919-1111-4111-8111-111111111112',
			title: 'Send tomorrow’s brief',
			dueDate: '2027-01-21T00:00:00.000Z'
		},
		{ id: '19191919-1111-4111-8111-111111111113', title: 'Outline the next brief', dueDate: null }
	];
	await serveTeamTasks(page, fixture, tasks);
	await page.clock.setFixedTime(new Date('2027-01-20T12:00:00.000Z'));
	await signInAndVisit(page, fixture, '/team/tasks', { requireShell: false });
	const grid = page.getByRole('grid', { name: "Team's tasks", exact: true });
	const rows = tasks.map(({ id }) => grid.locator(`[data-task-id="${id}"]`));
	for (const [index, row] of rows.entries()) await expect(row).toContainText(tasks[index].title);

	await page.getByRole('button', { name: 'Display', exact: true }).click();
	await page.getByText('Grouping', { exact: true }).locator('..').getByRole('combobox').click();
	await page.getByRole('option', { name: 'Due date', exact: true }).click();
	await page.keyboard.press('Escape');
	const overdue = grid.getByRole('button', { name: /^Overdue\s*1$/ });
	const tomorrow = grid.getByRole('button', { name: /^Tomorrow\s*1$/ });
	const undated = grid.getByRole('button', { name: /^No due date\s*1$/ });
	await expect(tomorrow).toBeVisible();
	await expect(undated).toBeVisible();
	await overdue.click();
	await expect(overdue).toHaveAttribute('aria-expanded', 'false');
	await expect(rows[0]).toBeHidden();
	await expect(rows[1]).toBeVisible();
	await expect(rows[2]).toBeVisible();
	await overdue.click();
	await expect(rows[0]).toBeVisible();

	await page.reload({ waitUntil: 'domcontentloaded' });
	for (const header of [overdue, tomorrow, undated]) await expect(header).toBeVisible();
	for (const row of rows) await expect(row).toBeVisible();
});

function teamTasksAfterReload(page: Page, teamId: string) {
	return page
		.waitForEvent('framenavigated', (frame) => frame === page.mainFrame())
		.then(() =>
			page.waitForRequest((req) => {
				const url = new URL(req.url());
				return (
					req.frame() === page.mainFrame() &&
					req.method() === 'GET' &&
					url.origin === MOCK_ORIGIN &&
					url.pathname === '/api/tasks/team' &&
					url.searchParams.get('where[teams][0]') === teamId
				);
			})
		);
}

test('shifting a task range and shortening its end from the timeline saves both dates', async ({ page, fixture }) => {
	const { ids } = fixture;
	const day = (date: string) => date + 'T00:00:00.000Z';
	const initialStart = day('2027-03-08');
	const initialEnd = day('2027-03-10');
	const movedStart = day('2027-03-09');
	const movedEnd = day('2027-03-11');
	const target = { id: ids.task, title: 'Review launch dates', startDate: initialStart, dueDate: initialEnd };
	const control = {
		id: '19191919-1111-4111-8111-111111111114',
		title: 'Publish summary',
		startDate: null,
		dueDate: initialEnd
	};
	const tasks = [target, control];
	await overrideRuntimeEnv(page, { NEXT_PUBLIC_TASK_VIEWS_ENABLED: 'true' });
	await page.clock.setFixedTime(new Date('2027-03-09T12:00:00Z'));
	await serveTeamTasks(page, fixture, tasks);
	const writes: Array<{ id: string; startDate: string; dueDate: string; tenantId: string; organizationId: string }> =
		[];
	await page.route(
		(url) => url.origin === MOCK_ORIGIN && tasks.some((task) => url.pathname === '/api/tasks/' + task.id),
		async (route) => {
			const req = route.request();
			if (req.method() !== 'PUT') return route.fallback();
			const id = new URL(req.url()).pathname.split('/').pop()!;
			const body = req.postDataJSON();
			writes.push({
				id,
				startDate: body.startDate,
				dueDate: body.dueDate,
				tenantId: body.tenantId,
				organizationId: body.organizationId
			});
			const response = await route.fetch();
			if (response.ok())
				Object.assign(tasks.find((task) => task.id === id)!, {
					startDate: body.startDate,
					dueDate: body.dueDate
				});
			return route.fulfill({ response });
		}
	);
	await signInAndVisit(page, fixture, '/team/tasks', { requireShell: false });
	await page.getByRole('tab', { name: 'Timeline', exact: true }).click();
	const bar = page.getByTestId('timeline-bar-' + target.id);
	const other = page.getByTestId('timeline-bar-' + control.id);
	const controlLabel = control.title + ' · Mar 10 · due date only';
	await expect(bar).toHaveAccessibleName(target.title + ' · Mar 8 – Mar 10');
	await expect(other).toHaveAccessibleName(controlLabel);
	const edit = async (key: string, startDate: string, dueDate: string, label: string) => {
		const reply = page.waitForResponse(
			(resp) => resp.request().method() === 'PUT' && resp.url() === MOCK_ORIGIN + '/api/tasks/' + target.id
		);
		await bar.press(key);
		expect((await reply).status()).toBe(200);
		expect(writes.at(-1)).toEqual({
			id: target.id,
			startDate,
			dueDate,
			organizationId: ids.organizationA,
			tenantId: ids.tenantA
		});
		await expect(bar).toHaveAccessibleName(target.title + ' · ' + label);
	};
	await edit('Alt+ArrowRight', movedStart, movedEnd, 'Mar 9 – Mar 11');
	await edit('Alt+Shift+ArrowLeft', movedStart, initialEnd, 'Mar 9 – Mar 10');
	const listRead = teamTasksAfterReload(page, ids.teamA);
	await page.reload({ waitUntil: 'domcontentloaded' });
	const response = await (await listRead).response();
	expect(response?.status()).toBe(200);
	const { items } = await response!.json();
	expect(items).toEqual(
		expect.arrayContaining([
			expect.objectContaining({ id: target.id, startDate: movedStart, dueDate: initialEnd }),
			expect.objectContaining({ id: control.id, startDate: null, dueDate: initialEnd })
		])
	);
	await expect(bar).toHaveAccessibleName(target.title + ' · Mar 9 – Mar 10');
	await expect(other).toHaveAccessibleName(controlLabel);
	expect(writes).toHaveLength(2);
});

test('scrolling the timeline beneath a held task changes its due date', async ({ page, fixture }) => {
	const { ids } = fixture;
	const target = { id: ids.task, title: fixture.names.task, startDate: null, dueDate: '2027-03-10T00:00:00.000Z' };
	const control = {
		id: '19191919-1111-4111-8111-111111111114',
		title: 'Publish summary',
		startDate: null,
		dueDate: '2027-05-10T00:00:00.000Z'
	};
	const movedDue = '2027-03-12T00:00:00.000Z';
	await overrideRuntimeEnv(page, { NEXT_PUBLIC_TASK_VIEWS_ENABLED: 'true' });
	await page.clock.setFixedTime(new Date('2027-03-09T12:00:00Z'));
	await serveTeamTasks(page, fixture, [target, control]);
	const writes: Array<{ path: string; body: Record<string, unknown>; status: number }> = [];
	const taskPath = '/api/tasks/' + target.id;
	await page.route(
		(url) =>
			url.origin === MOCK_ORIGIN && (url.pathname === taskPath || url.pathname === '/api/tasks/' + control.id),
		async (route) => {
			const req = route.request();
			if (req.method() !== 'PUT') return route.fallback();
			const path = new URL(req.url()).pathname;
			const body = req.postDataJSON();
			const response = await route.fetch();
			writes.push({ path, body, status: response.status() });
			if (response.ok() && path === taskPath) {
				target.dueDate = body.dueDate;
				if ('startDate' in body) target.startDate = body.startDate;
			}
			return route.fulfill({ response });
		}
	);
	await signInAndVisit(page, fixture, '/team/tasks', { requireShell: false });
	await page.getByRole('tab', { name: 'Timeline', exact: true }).click();
	const bar = page.getByTestId('timeline-bar-' + target.id);
	const label = (day: string) => target.title + ' · Mar ' + day + ' · due date only';
	await expect(bar).toHaveAccessibleName(label('10'));
	await bar.scrollIntoViewIfNeeded();
	const scrollLeft = () => bar.evaluate((el) => el.closest('.overflow-auto')!.scrollLeft);
	const initialLeft = await scrollLeft();
	const box = await bar.boundingBox();
	if (!box) throw new Error('The task bar has no screen position');
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.down();
	const twoDays = 72; // Week zoom has 36 pixels per day.
	try {
		await page.mouse.wheel(twoDays, 0);
		await expect.poll(scrollLeft).toBe(initialLeft + twoDays);
		expect(writes).toEqual([]);
	} finally {
		await page.mouse.up();
	}
	await expect(bar).toHaveAccessibleName(label('12'));
	await expect.poll(() => writes.length).toBe(1);
	expect(writes).toEqual([
		{
			path: taskPath,
			status: 200,
			body: expect.objectContaining({
				dueDate: movedDue,
				organizationId: ids.organizationA,
				tenantId: ids.tenantA
			})
		}
	]);
	const fullPage = page.getByRole('link', { name: 'Open full page', exact: true });
	const drawer = page.getByRole('dialog').filter({ has: fullPage });
	await expect(drawer).toBeHidden();
	await bar.click();
	await expect(drawer).toBeVisible();
	await expect(fullPage).toHaveAttribute('href', '/task/' + target.id);
	await page.keyboard.press('Escape');
	const fresh = teamTasksAfterReload(page, ids.teamA);
	await page.reload({ waitUntil: 'domcontentloaded' });
	const read = await (await fresh).response();
	expect(read?.status()).toBe(200);
	expect((await read!.json()).items).toEqual(
		expect.arrayContaining([
			expect.objectContaining({ id: target.id, startDate: null, dueDate: movedDue }),
			expect.objectContaining(control)
		])
	);
	await expect(bar).toHaveAccessibleName(label('12'));
	expect(writes).toHaveLength(1);
});

test('exporting the team calendar includes due tasks outside the visible month', async ({ page, fixture }) => {
	const marchTaskId = fixture.ids.task;
	const julyTaskId = '4d2f6c34-2f71-4d7a-9d63-31b8c47d1249';
	const undatedTaskId = 'f774c115-5f16-4d83-8701-91d117011859';

	const tasks = [
		{
			id: marchTaskId,
			title: 'March due task',
			dueDate: '2027-03-12T12:00:00.000Z'
		},
		{
			id: julyTaskId,
			title: 'July offscreen task',
			dueDate: '2027-07-20T12:00:00.000Z'
		},
		{
			id: undatedTaskId,
			title: 'Undated task',
			dueDate: null
		}
	];

	await overrideRuntimeEnv(page, { NEXT_PUBLIC_TASK_VIEWS_ENABLED: 'true' });
	await serveTeamTasks(page, fixture, tasks);
	await signInAndVisit(page, fixture, '/team/tasks', { requireShell: false });

	const grid = page.getByRole('grid', { name: "Team's tasks" });
	for (const task of tasks) await expect(grid.locator('[data-task-id="' + task.id + '"]')).toContainText(task.title);
	await page.clock.setFixedTime(new Date('2027-03-10T12:00:00Z'));

	await page.getByRole('tab', { name: 'Calendar', exact: true }).click();

	const calendar = page.getByRole('region', { name: 'Calendar', exact: true });
	await expect(calendar).toBeVisible();

	await expect(calendar.getByText('March due task', { exact: true })).toBeVisible();
	await expect(calendar.getByText('July offscreen task', { exact: true })).toBeHidden();

	const downloadPromise = page.waitForEvent('download');
	await calendar.getByRole('button', { name: 'Export due dates (.ics)', exact: true }).click();
	const download = await downloadPromise;

	expect(download.suggestedFilename()).toBe('ever-teams-due-dates.ics');

	const stream = await download.createReadStream();
	if (!stream) throw new Error('Chrome returned no calendar file');
	const file = await readText(stream);
	// cspell:ignore VCALENDAR VEVENT DTSTART DTEND
	expect(file).toMatch(/^BEGIN:VCALENDAR\r\n/);
	const events = [...file.matchAll(/BEGIN:VEVENT\r\n([\s\S]*?)\r\nEND:VEVENT/g)].map((match) =>
		match[1].split('\r\n')
	);
	expect(events).toHaveLength(2);
	expect(events.flatMap((lines) => lines.filter((line) => line.startsWith('UID:'))).sort()).toEqual(
		[marchTaskId, julyTaskId].map((id) => 'UID:task-' + id + '@ever-teams').sort()
	);
	for (const [task, start, end] of [
		[tasks[0], '20270312', '20270313'],
		[tasks[1], '20270720', '20270721']
	] as const) {
		const uid = 'UID:task-' + task.id + '@ever-teams';
		const event = events.find((lines) => lines.includes(uid));
		expect(event).toEqual(
			expect.arrayContaining(['SUMMARY:' + task.title, 'DTSTART;VALUE=DATE:' + start, 'DTEND;VALUE=DATE:' + end])
		);
	}
	expect(file).not.toContain('SUMMARY:' + tasks[2].title);
});

test('opening a hidden task from a crowded calendar day shows that same task in the drawer', async ({
	page,
	fixture
}) => {
	const crowded = ['Confirm requirements', 'Draft the brief', 'Prepare design notes', 'Review with the client'].map(
		(title, index) => ({
			id: '19191919-1111-4111-8111-11111111127' + index,
			title,
			dueDate: '2027-03-12T12:00:00.000Z'
		})
	);
	const control = { id: fixture.ids.task, title: fixture.names.task, dueDate: '2027-03-13T12:00:00.000Z' };
	await overrideRuntimeEnv(page, { NEXT_PUBLIC_TASK_VIEWS_ENABLED: 'true' });
	await serveTeamTasks(page, fixture, [...crowded, control]);
	await page.route(
		(url) => url.origin === MOCK_ORIGIN && crowded.some((task) => url.pathname === '/api/tasks/' + task.id),
		async (route) => {
			if (route.request().method() !== 'GET') return route.fallback();
			const path = new URL(route.request().url()).pathname;
			const task = crowded.find((item) => path === '/api/tasks/' + item.id)!;
			const response = await route.fetch();
			return route.fulfill({ response, json: { ...(await response.json()), ...task } });
		}
	);
	await signInAndVisit(page, fixture, '/team/tasks', { requireShell: false });
	await expect(page.getByRole('grid', { name: "Team's tasks" }).locator('[data-task-id]')).toHaveCount(5);
	await page.clock.setFixedTime(new Date('2027-03-10T12:00:00Z'));
	await page.getByRole('tab', { name: 'Calendar', exact: true }).click();
	const calendar = page.getByRole('region', { name: 'Calendar', exact: true });
	const day = calendar.getByRole('gridcell', { name: 'Friday, March 12', exact: true });
	await expect(
		calendar
			.getByRole('gridcell', { name: 'Saturday, March 13', exact: true })
			.getByText(control.title, { exact: true })
	).toBeVisible();
	const visible = day.locator('button[data-selected]');
	await expect(visible).toHaveCount(3);
	const missing = [];
	for (const task of crowded) {
		if ((await day.getByText(task.title, { exact: true }).count()) === 0) missing.push(task);
	}
	expect(missing).toHaveLength(1);
	const [target] = missing;
	await day.getByRole('button', { name: '+1 more', exact: true }).click();
	const overflow = page.getByRole('dialog').filter({ has: page.getByText('Friday, March 12', { exact: true }) });
	for (const task of crowded) await expect(overflow.getByText(task.title, { exact: true })).toBeVisible();
	await expect(overflow.locator('button[data-selected]')).toHaveCount(4);
	await expect(overflow.getByText(control.title, { exact: true })).toHaveCount(0);
	await overflow
		.getByRole('button')
		.filter({ has: page.getByText(target.title, { exact: true }) })
		.click();
	await expect(overflow).toBeHidden();
	const fullPage = page.getByRole('link', { name: 'Open full page', exact: true });
	const drawer = page.getByRole('dialog').filter({ has: fullPage });
	await expect(drawer.getByText(target.title, { exact: true })).toBeVisible();
	await expect(drawer.getByRole('link', { name: 'Open full page', exact: true })).toHaveAttribute(
		'href',
		'/task/' + target.id
	);
});

test('dragging an undated task onto the calendar respects its start and schedules only that task', async ({
	page,
	fixture
}) => {
	const { ids } = fixture;
	const start = '2027-03-10T00:00:00.000Z';
	const due = '2027-03-12T00:00:00.000Z';
	const target = { id: ids.task, title: 'Review launch notes', startDate: start, dueDate: null as string | null };
	const control = {
		id: '19191919-1111-4111-8111-111111111115',
		title: 'Draft retro notes',
		startDate: null,
		dueDate: null
	};
	const tasks = [target, control];
	await overrideRuntimeEnv(page, { NEXT_PUBLIC_TASK_VIEWS_ENABLED: 'true' });
	await serveTeamTasks(page, fixture, tasks);
	const writes: Array<{ path: string; body: Record<string, unknown> }> = [];
	await page.route(
		(url) => url.origin === MOCK_ORIGIN && tasks.some((task) => url.pathname === '/api/tasks/' + task.id),
		async (route) => {
			const req = route.request();
			if (req.method() !== 'PUT') return route.fallback();
			const path = new URL(req.url()).pathname;
			const body = req.postDataJSON();
			writes.push({ path, body });
			const response = await route.fetch();
			if (response.ok() && path === '/api/tasks/' + target.id) {
				target.dueDate = body.dueDate;
				if ('startDate' in body) target.startDate = body.startDate;
			}
			return route.fulfill({ response });
		}
	);
	await signInAndVisit(page, fixture, '/team/tasks', { requireShell: false });
	await expect(page.getByRole('grid', { name: "Team's tasks" }).locator('[data-task-id]')).toHaveCount(2);
	await page.clock.setFixedTime(new Date('2027-03-09T12:00:00Z'));
	await page.getByRole('tab', { name: 'Calendar', exact: true }).click();
	const calendar = page.getByRole('region', { name: 'Calendar', exact: true });
	const panel = calendar.getByRole('complementary', { name: 'No due date' });
	const unscheduled = panel.getByRole('button', { name: target.title, exact: true });
	const other = panel.getByRole('button', { name: control.title, exact: true });
	const friday = calendar.getByRole('gridcell', { name: 'Friday, March 12', exact: true });
	await calendar.getByRole('button', { name: /^No due date\s*2$/ }).click();
	await expect(unscheduled).toHaveAttribute('draggable', 'true');
	await unscheduled.dragTo(calendar.getByRole('gridcell', { name: 'Tuesday, March 9', exact: true }));
	await expect(unscheduled).toBeVisible();
	await expect(other).toBeVisible();
	expect(writes).toEqual([]);

	const reply = page.waitForResponse(
		(resp) => resp.request().method() === 'PUT' && resp.url() === MOCK_ORIGIN + '/api/tasks/' + target.id
	);
	await unscheduled.dragTo(friday);
	expect((await reply).status()).toBe(200);
	expect(writes).toEqual([
		{
			path: '/api/tasks/' + target.id,
			body: expect.objectContaining({ dueDate: due, tenantId: ids.tenantA, organizationId: ids.organizationA })
		}
	]);
	await expect(friday.getByText(target.title, { exact: true })).toBeVisible();
	await expect(unscheduled).toHaveCount(0);
	await expect(other).toBeVisible();

	const fresh = teamTasksAfterReload(page, ids.teamA);
	await page.reload({ waitUntil: 'domcontentloaded' });
	const read = await (await fresh).response();
	expect(read?.status()).toBe(200);
	expect((await read!.json()).items).toEqual(
		expect.arrayContaining([
			expect.objectContaining({ id: target.id, startDate: start, dueDate: due }),
			expect.objectContaining(control)
		])
	);
	await expect(friday.getByText(target.title, { exact: true })).toBeVisible();
	await calendar.getByRole('button', { name: /^No due date\s*1$/ }).click();
	await expect(other).toBeVisible();
	await expect(unscheduled).toHaveCount(0);
	expect(writes).toHaveLength(1);
});

test.describe('team calendar on a phone', () => {
	test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
	test('tapping next month on a phone opens a task from its due day', async ({ page, fixture }) => {
		const march = { id: fixture.ids.task, title: fixture.names.task, dueDate: '2027-03-12T12:00:00.000Z' };
		const april = {
			id: '19191919-1111-4111-8111-111111111298',
			title: 'Review April drawings',
			dueDate: '2027-04-05T12:00:00.000Z'
		};
		await overrideRuntimeEnv(page, { NEXT_PUBLIC_TASK_VIEWS_ENABLED: 'true' });
		await serveTeamTasks(page, fixture, [march, april]);
		const detailUrl = MOCK_ORIGIN + '/api/tasks/' + april.id;
		await page.route(
			(url) => url.origin === MOCK_ORIGIN && url.pathname === '/api/tasks/' + april.id,
			async (route) => {
				if (route.request().method() !== 'GET') return route.fallback();
				const response = await route.fetch();
				return route.fulfill({ response, json: { ...(await response.json()), ...april } });
			}
		);
		await signInAndVisit(page, fixture, '/team/tasks', { requireShell: false });
		const tab = page.getByRole('tab', { name: 'Calendar', exact: true });
		await expect(tab).toBeVisible();
		await page.clock.setFixedTime(new Date('2027-03-10T12:00:00Z'));
		await tab.tap();
		const calendar = page.getByRole('region', { name: 'Calendar', exact: true });
		const days = calendar.getByRole('heading', { level: 3 });
		await expect(calendar.getByRole('heading', { level: 2 })).toHaveText('March 2027');
		await expect(days).toHaveText(['Friday, March 12']);
		await expect(calendar.getByRole('grid')).toHaveCount(0);
		await expect(calendar.getByText(march.title, { exact: true })).toBeVisible();
		await calendar.getByRole('button', { name: 'Next month', exact: true }).tap();
		await expect(calendar.getByRole('heading', { level: 2 })).toHaveText('April 2027');
		await expect(days).toHaveText(['Monday, April 5']);
		await expect(calendar.getByText(march.title, { exact: true })).toHaveCount(0);
		const day = calendar
			.getByRole('listitem')
			.filter({ has: page.getByRole('heading', { name: 'Monday, April 5', exact: true }) });
		const chip = day.getByRole('button').filter({ has: page.getByText(april.title, { exact: true }) });
		const [detail] = await Promise.all([
			page.waitForResponse(
				(response) => response.request().method() === 'GET' && response.url().split('?')[0] === detailUrl
			),
			chip.tap()
		]);
		expect(detail.status()).toBe(200);
		expect(await detail.json()).toMatchObject(april);
		const drawer = page
			.getByRole('dialog')
			.filter({ has: page.getByRole('link', { name: 'Open full page', exact: true }) });
		await expect(drawer.getByText(april.title, { exact: true })).toBeVisible();
		await expect(drawer.getByRole('link', { name: 'Open full page', exact: true })).toHaveAttribute(
			'href',
			'/task/' + april.id
		);
	});

	test('scheduling an undated team task from a phone places it under the chosen day', async ({ page, fixture }) => {
		const { ids } = fixture;
		const target = { id: ids.task, title: 'Check the packing list', dueDate: null as string | null };
		const control = {
			id: '5511af77-0000-4000-8000-000000000343',
			title: 'Review the delivery address',
			dueDate: null
		};
		const date = '2027-03-11T00:00:00.000Z';
		const tasks = [control, target];
		await overrideRuntimeEnv(page, { NEXT_PUBLIC_TASK_VIEWS_ENABLED: 'true' });
		await serveTeamTasks(page, fixture, tasks);
		const writes: Array<{ path: string; body: unknown }> = [];
		await page.route(
			(url) => url.origin === MOCK_ORIGIN && tasks.some((t) => url.pathname === '/api/tasks/' + t.id),
			async (route) => {
				const req = route.request();
				if (req.method() !== 'PUT') return route.fallback();
				const path = new URL(req.url()).pathname;
				const body = req.postDataJSON();
				writes.push({ path, body });
				const response = await route.fetch();
				if (response.ok() && path === '/api/tasks/' + target.id) target.dueDate = body.dueDate;
				return route.fulfill({ response });
			}
		);
		await signInAndVisit(page, fixture, '/team/tasks', { requireShell: false });
		const tab = page.getByRole('tab', { name: 'Calendar', exact: true });
		await expect(tab).toBeVisible();
		await page.clock.setFixedTime(new Date('2027-03-10T12:00:00Z'));
		await tab.tap();
		const calendar = page.getByRole('region', { name: 'Calendar', exact: true });
		await calendar.getByRole('button', { name: /^No due date\s*2$/ }).tap();
		const chooseDate = (title: string) =>
			calendar.getByRole('button', { name: title + ', Set due date…', exact: true });
		await expect(chooseDate(control.title)).toBeVisible();
		await chooseDate(target.title).tap({ position: { x: 5, y: 5 }, timeout: 15_000 });
		const [saved] = await Promise.all([
			page.waitForResponse(
				(resp) =>
					resp.frame() === page.mainFrame() &&
					resp.request().method() === 'PUT' &&
					resp.url().split('?')[0] === MOCK_ORIGIN + '/api/tasks/' + target.id
			),
			page.getByRole('menuitem', { name: /^Tomorrow\b/ }).tap()
		]);
		expect(saved.status()).toBe(200);
		const day = calendar
			.getByRole('listitem')
			.filter({ has: page.getByRole('heading', { name: 'Thursday, March 11', exact: true }) });
		await expect(day.getByText(target.title, { exact: true })).toBeVisible();
		const fresh = teamTasksAfterReload(page, ids.teamA);
		await page.reload({ waitUntil: 'domcontentloaded' });
		const response = await (await fresh).response();
		expect(response?.status()).toBe(200);
		expect((await response!.json()).items).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ id: target.id, dueDate: date }),
				expect.objectContaining(control)
			])
		);
		await expect(day.getByText(target.title, { exact: true })).toBeVisible();
		await calendar.getByRole('button', { name: /^No due date\s*1$/ }).tap();
		await expect(chooseDate(control.title)).toBeVisible();
		await expect(chooseDate(target.title)).toHaveCount(0);
		expect(writes).toEqual([
			{
				path: '/api/tasks/' + target.id,
				body: expect.objectContaining({
					dueDate: date,
					tenantId: ids.tenantA,
					organizationId: ids.organizationA
				})
			}
		]);
	});
});

test('returning to Today on a scrolled task timeline opens the task due today', async ({ page, fixture }) => {
	const today = {
		id: fixture.ids.task,
		title: fixture.names.task,
		startDate: null,
		dueDate: '2027-03-09T00:00:00.000Z'
	};
	const future = {
		id: '19191919-1111-4111-8111-111111111158',
		title: 'Deliver summer work',
		startDate: null,
		dueDate: '2027-05-18T00:00:00.000Z'
	};
	const writes: string[] = [];
	page.on('request', (req) => {
		const url = new URL(req.url());
		if (
			url.origin === MOCK_ORIGIN &&
			/^\/api\/tasks(?:\/|$)/.test(url.pathname) &&
			['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method())
		)
			writes.push(req.method() + ' ' + url.pathname);
	});
	await overrideRuntimeEnv(page, { NEXT_PUBLIC_TASK_VIEWS_ENABLED: 'true' });
	await page.clock.setFixedTime(new Date('2027-03-09T12:00:00Z'));
	await serveTeamTasks(page, fixture, [today, future]);
	await signInAndVisit(page, fixture, '/team/tasks', { requireShell: false });
	await page.getByRole('tab', { name: 'Timeline', exact: true }).click();
	const timeline = page.getByTestId('team-tasks-timeline');
	const todayBar = timeline.getByTestId('timeline-bar-' + today.id);
	const futureBar = timeline.getByTestId('timeline-bar-' + future.id);
	await expect(todayBar).toBeInViewport({ ratio: 0.9 });
	await expect(futureBar).not.toBeInViewport();
	const currentBox = await todayBar.boundingBox();
	const futureBox = await futureBar.boundingBox();
	if (!currentBox || !futureBox) throw new Error('Both dated tasks must have timeline bars');
	await todayBar.hover();
	await page.mouse.wheel(Math.round(futureBox.x - currentBox.x), 0);
	await expect(todayBar).not.toBeInViewport();
	await expect(futureBar).toBeInViewport({ ratio: 0.9 });
	await timeline.getByRole('button', { name: 'Today', exact: true }).click();
	await expect(futureBar).not.toBeInViewport();
	await expect(todayBar).toBeInViewport({ ratio: 0.9 });
	await expect
		.poll(() =>
			todayBar.evaluate((bar) => {
				const box = bar.getBoundingClientRect();
				return bar.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
			})
		)
		.toBe(true);
	await todayBar.click();
	const fullPage = page.getByRole('dialog').getByRole('link', { name: 'Open full page', exact: true });
	await expect(fullPage).toBeVisible();
	await expect(fullPage).toHaveAttribute('href', '/task/' + today.id);
	expect(writes).toEqual([]);
});

test('opening an overdue task beyond the timeline shows its original due date', async ({ page, fixture }) => {
	const historicalDueDate = '2019-01-01T00:00:00.000Z';
	const id = fixture.ids.task;
	const title = fixture.names.task;
	const historicalTask = { id, title, startDate: null, dueDate: historicalDueDate };
	const currentTask = {
		id: '19191919-1111-4111-8111-111111111362',
		title: 'Current planning',
		startDate: null,
		dueDate: '2027-03-09T00:00:00.000Z'
	};
	const writes: string[] = [];
	page.on('request', (req) => {
		const url = new URL(req.url());
		if (
			url.origin === MOCK_ORIGIN &&
			/^\/api\/tasks(?:\/|$)/.test(url.pathname) &&
			['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method())
		)
			writes.push(req.method() + ' ' + url.pathname);
	});

	await overrideRuntimeEnv(page, { NEXT_PUBLIC_TASK_VIEWS_ENABLED: 'true' });
	await page.clock.setFixedTime(new Date('2027-03-09T12:00:00Z'));
	await serveTeamTasks(page, fixture, [historicalTask, currentTask]);

	const taskUrl = MOCK_ORIGIN + '/api/tasks/' + id;
	await page.route(
		(url) => url.origin + url.pathname === taskUrl,
		async (route) => {
			if (route.request().method() !== 'GET') return route.fallback();
			const response = await route.fetch();
			const task = await response.json();
			if (task.id !== id) throw new Error('Expected the scoped fixture task');
			return route.fulfill({ response, json: { ...task, ...historicalTask } });
		}
	);
	await signInAndVisit(page, fixture, '/team/tasks', { requireShell: false });
	await page.getByRole('tab', { name: 'Timeline', exact: true }).click();

	const timeline = page.getByTestId('team-tasks-timeline');
	const marker = timeline.getByTestId(`timeline-outside-${id}`);
	await expect(marker).toHaveAttribute('aria-label', `${title} · Jan 1, 2019 · due date only · overdue`);

	await expect(timeline.getByTestId('timeline-title-before-' + id)).toBeVisible();
	await expect(timeline.getByTestId('timeline-bar-' + currentTask.id)).toBeVisible();

	const responsePromise = page.waitForResponse((response) => {
		const url = new URL(response.url());
		return (
			url.origin === MOCK_ORIGIN && url.pathname === `/api/tasks/${id}` && response.request().method() === 'GET'
		);
	});

	await marker.click();

	const response = await responsePromise;
	expect(response.status()).toBe(200);
	expect(await response.json()).toMatchObject(historicalTask);

	const drawer = page.getByRole('dialog');
	await expect(drawer).toBeVisible();
	await expect(drawer.getByRole('button', { name: 'Due date', exact: true })).toHaveText('Jan 1, 2019');

	const fullPage = drawer.getByRole('link', { name: 'Open full page', exact: true });
	await expect(fullPage).toBeVisible();
	await expect(fullPage).toHaveAttribute('href', `/task/${id}`);

	expect(writes).toEqual([]);
});

test.describe('task dates west of UTC', () => {
	test.use({ timezoneId: 'America/New_York' });
	test('correcting an early task due date saves it on the start day', async ({ page, fixture }) => {
		const { ids } = fixture;
		const taskUrl = MOCK_ORIGIN + '/api/tasks/' + ids.task;
		const startDay = '2027-03-10T00:00:00.000Z';
		let dates = { startDate: startDay, dueDate: '2027-03-12T00:00:00.000Z' };
		const writes: string[] = [];
		page.on('request', (request) => {
			const url = new URL(request.url());
			if (
				url.origin === MOCK_ORIGIN &&
				/^\/api\/tasks(?:\/|$)/.test(url.pathname) &&
				['POST', 'PATCH', 'PUT', 'DELETE'].includes(request.method())
			) {
				writes.push(request.method() + ' ' + url.pathname);
			}
		});
		await page.route(
			(url) => url.origin + url.pathname === taskUrl,
			async (route) => {
				const method = route.request().method();
				if (method !== 'GET' && method !== 'PUT') return route.fallback();
				const response = await route.fetch();
				if (!response.ok()) return route.fulfill({ response });
				const task = await response.json();
				if (task.id !== ids.task) throw new Error('Expected the signed-in member’s task');
				if (method === 'PUT') {
					dates = { startDate: task.startDate, dueDate: task.dueDate };
					return route.fulfill({ response });
				}
				return route.fulfill({ response, json: { ...task, ...dates } });
			}
		);
		await signInAndVisit(page, fixture, '/task/' + ids.task, { requireShell: false });
		const start = page.getByRole('button', { name: 'Start date', exact: true });
		const due = page.getByRole('button', { name: 'Due date', exact: true });
		await expect(start).toContainText('Mar 10');
		await expect(due).toContainText('Mar 12');
		await page.clock.setFixedTime(new Date('2027-03-09T12:00:00Z'));
		await due.click();
		const picker = page.locator('[data-slot="popover-content"]');
		await picker.getByRole('button', { name: 'Today Tue, Mar 9', exact: true }).click();
		await expect(
			page
				.locator('[data-sonner-toast]')
				.getByText('The due date must come after the start date.', { exact: true })
		).toBeVisible();
		const tomorrow = picker.getByRole('button', { name: 'Tomorrow Wed, Mar 10', exact: true });
		await expect(tomorrow).toBeVisible();
		await expect(due).toContainText('Mar 12');
		expect(writes).toEqual([]);

		const savedResponse = page.waitForResponse(
			(resp) =>
				resp.frame() === page.mainFrame() &&
				resp.request().method() === 'PUT' &&
				resp.url().split('?')[0] === taskUrl
		);
		await tomorrow.click();
		const saved = await savedResponse;
		const expectedDates = { startDate: startDay, dueDate: startDay };
		expect(saved.status()).toBe(200);
		expect(saved.request().postDataJSON()).toMatchObject({
			...expectedDates,
			tenantId: ids.tenantA,
			organizationId: ids.organizationA
		});
		expect(await saved.json()).toMatchObject({ id: ids.task, ...expectedDates });
		await expect(due).toContainText('Mar 10');

		const fresh = page
			.waitForEvent('framenavigated', (frame) => frame === page.mainFrame())
			.then(() =>
				page.waitForRequest(
					(req) =>
						req.frame() === page.mainFrame() &&
						req.method() === 'GET' &&
						req.url().split('?')[0] === taskUrl
				)
			);
		await page.reload({ waitUntil: 'domcontentloaded' });
		const detail = await (await fresh).response();
		expect(detail?.status()).toBe(200);
		expect(await detail!.json()).toMatchObject({ id: ids.task, ...expectedDates });
		await expect(start).toContainText('Mar 10');
		await expect(due).toContainText('Mar 10');
		expect(writes).toEqual(['PUT /api/tasks/' + ids.task]);
	});
});
