import { expect, test } from '../../fixtures';
import { overrideRuntimeEnv } from '../../helpers';

test('recently opened in Command remembers the project and moves the reopened task to the top', async ({
	app,
	fixture,
	mock,
	page
}) => {
	await overrideRuntimeEnv(page, { NEXT_PUBLIC_TASK_VIEWS_ENABLED: 'true' });
	await app('/work-diary', { scenario: { manager: false } });
	const trigger = page.getByRole('button', { name: 'Command', exact: true });
	const search = page.getByPlaceholder('Type a command or search');
	const group = (name: string) => page.getByRole('group', { name, exact: true });
	const chooseResult = async (groupName: string, title: string) => {
		await trigger.click();
		await search.fill(title);
		await group(groupName)
			.getByRole('option')
			.filter({ has: page.getByText(title, { exact: true }) })
			.click();
		await expect(search).toBeHidden();
	};
	const task = fixture.names.task;
	const project = 'Fixture Project';
	const taskPath = '/task/' + fixture.ids.task;
	const projectPath = '/projects/' + fixture.ids.project;
	await chooseResult('Tasks', task);
	await expect(page).toHaveURL((url) => url.pathname === taskPath);
	await chooseResult('Projects', project);
	await expect(page).toHaveURL((url) => url.pathname === projectPath);

	await page.reload({ waitUntil: 'domcontentloaded' });
	await trigger.click();
	await expect(search).toHaveValue('');
	const recent = group('Recently opened').getByRole('option');
	await expect(recent).toHaveCount(2);
	await expect(recent.nth(0).getByText(project, { exact: true })).toBeVisible();
	await expect(recent.nth(1).getByText(task, { exact: true })).toBeVisible();
	await recent.nth(1).click();
	await expect(search).toBeHidden();
	await expect(page).toHaveURL((url) => url.pathname === taskPath);
	await page.reload({ waitUntil: 'domcontentloaded' });
	await trigger.click();
	await expect(search).toHaveValue('');
	await expect(recent).toHaveCount(2);
	await expect(recent.nth(0).getByText(task, { exact: true })).toBeVisible();
	await expect(recent.nth(1).getByText(project, { exact: true })).toBeVisible();
	expect((await mock.calls('/api/timesheet/timer/')).filter((request) => request.method === 'POST')).toEqual([]);
});
