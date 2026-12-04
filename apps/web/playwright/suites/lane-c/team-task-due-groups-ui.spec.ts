import type { Page } from '@playwright/test';
import { expect, test } from '../../fixtures';
import { signInAndVisit, type BootstrapFixture } from '../../helpers';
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
