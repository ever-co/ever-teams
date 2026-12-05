import { expect, test } from '../../fixtures';
import { APP_ORIGIN, MOCK_ORIGIN } from '../../test-servers';

test('switching teams from a task outside the new team opens its Home', async ({ app, page, fixture }) => {
	const { ids, names } = fixture;
	const secondId = '425ae1aa-2ce4-4052-84aa-242343f00342';
	const secondName = 'Delivery team';
	const otherTaskId = 'ab4dd890-0000-4000-8000-000000000342';
	const otherTaskOf = (base: Record<string, unknown>) => ({
		...base,
		id: otherTaskId,
		title: 'Prepare delivery labels',
		number: 42,
		teams: [{ id: secondId, name: secondName, organizationId: ids.organizationA, tenantId: ids.tenantA }]
	});
	const list = '/api/organization-team';
	const secondPath = list + '/' + secondId;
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
	await page.route(
		(url) => url.origin === MOCK_ORIGIN && (url.pathname === list || url.pathname === secondPath),
		async (route) => {
			if (route.request().method() !== 'GET') return route.fallback();
			const onList = new URL(route.request().url()).pathname === list;
			const response = await route.fetch();
			const payload = await response.json();
			const original = onList ? payload.items.find((item: { id: string }) => item.id === ids.teamA) : payload;
			const task = original.tasks.find((item: { id: string }) => item.id === ids.task);
			if (!task) throw new Error('Current task missing from the loopback team');
			const member = original.members.find((item: { employeeId: string }) => item.employeeId === ids.employee);
			if (!member) throw new Error('Current member missing from the loopback team');
			const other = {
				...original,
				id: secondId,
				name: secondName,
				tasks: [otherTaskOf(task)],
				managers: [],
				projects: [],
				members: [
					{
						...member,
						id: 'ff06df83-0000-4000-8000-000000000342',
						organizationTeamId: secondId,
						activeTask: null,
						activeTaskId: null,
						isManager: false
					}
				]
			};
			return route.fulfill({
				response,
				json: onList ? { ...payload, items: [...payload.items, other], total: payload.total + 1 } : other
			});
		}
	);
	await page.route(
		(url) =>
			url.origin === MOCK_ORIGIN &&
			url.pathname === '/api/tasks/team' &&
			url.searchParams.get('where[teams][0]') === secondId,
		async (route) => {
			if (route.request().method() !== 'GET') return route.fallback();
			const response = await route.fetch();
			const data = await response.json();
			const base = data.items.find((item: { id: string }) => item.id === ids.task);
			if (!base) throw new Error('Current task missing from the loopback list');
			return route.fulfill({ response, json: { ...data, items: [otherTaskOf(base)], total: 1 } });
		}
	);
	await app('/task/' + ids.task, { scenario: { manager: false, timerRunning: false } });
	const taskHeading = page.getByRole('heading', { level: 1, name: names.task, exact: true });
	await expect(taskHeading).toBeVisible();
	await expect(page).toHaveURL(APP_ORIGIN + '/task/' + ids.task);
	const trigger = page.getByRole('button').filter({ has: page.getByText(names.teamA, { exact: true }) });
	await trigger.click();
	const menu = page.getByRole('menu');
	await menu
		.getByRole('menuitem')
		.filter({ has: page.getByText(secondName, { exact: true }) })
		.click();
	await expect(page).toHaveURL(APP_ORIGIN + '/');
	const heading = page.getByRole('heading', { level: 1, name: secondName, exact: true });
	await expect(heading).toBeVisible();
	await expect(taskHeading).toHaveCount(0);
	const read = page
		.waitForEvent('framenavigated', (frame) => frame === page.mainFrame())
		.then(() =>
			page.waitForRequest(
				(req) =>
					req.frame() === page.mainFrame() &&
					req.method() === 'GET' &&
					req.url().split('?')[0] === MOCK_ORIGIN + secondPath
			)
		);
	await page.reload({ waitUntil: 'domcontentloaded' });
	const response = await (await read).response();
	expect(response?.status()).toBe(200);
	expect(await response!.json()).toMatchObject({
		id: secondId,
		name: secondName,
		tenantId: ids.tenantA,
		organizationId: ids.organizationA,
		tasks: [expect.objectContaining({ id: otherTaskId, title: 'Prepare delivery labels' })]
	});
	await expect(heading).toBeVisible();
	await expect(page).toHaveURL(APP_ORIGIN + '/');
	expect(writes).toEqual([]);
});
