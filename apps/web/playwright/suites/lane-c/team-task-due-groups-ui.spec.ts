import { expect, test } from '../../fixtures';
import { signInAndVisit } from '../../helpers';
import { MOCK_ORIGIN } from '../../test-servers';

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
