import { expect, test, type Page } from '../../fixtures';
import { signInAndVisit, type BootstrapFixture } from '../../helpers';
import { APP_ORIGIN, MOCK_ORIGIN } from '../../test-servers';

async function serveGoalPeriods(
	page: Page,
	ids: BootstrapFixture['ids'],
	weeklyClients?: Array<{ id: string; name: string }>
) {
	const employeeId = ids.employee;
	const listPath = '/api/time-goals';
	const progressPath = `${listPath}/progress`;
	const trackedHoursById: Record<string, number> = { 'daily-focus': 2, 'weekly-training': 8 };
	const goals = [
		{ id: 'daily-focus', name: 'Focus day', period: 'DAY', targetHours: 4 },
		{ id: 'weekly-training', name: 'Training week', period: 'WEEK', targetHours: 8 }
	].map((goal) => ({
		...goal,
		scope: 'EMPLOYEE',
		comparison: 'AT_LEAST',
		employeeId,
		isArchived: false,
		...(goal.id === 'weekly-training' && weeklyClients ? { organizationContacts: [...weeklyClients] } : {})
	}));

	const currentProgress = () =>
		goals
			.filter((goal) => !goal.isArchived)
			.map((goal) => {
				const weekly = goal.period === 'WEEK';
				const trackedHours = trackedHoursById[goal.id] ?? 0;
				const limitState = trackedHours > goal.targetHours ? 'EXCEEDED' : 'ON_TRACK';
				const targetState = trackedHours >= goal.targetHours ? 'ACHIEVED' : 'IN_PROGRESS';
				return {
					goal,
					goalId: goal.id,
					employeeId: goal.employeeId,
					period: goal.period,
					timeZone: 'UTC',
					startDate: weekly ? '2026-11-30' : '2026-12-03',
					endDate: weekly ? '2026-12-06' : '2026-12-03',
					targetSeconds: goal.targetHours * 3600,
					trackedSeconds: trackedHours * 3600,
					state: goal.comparison === 'AT_MOST' ? limitState : targetState
				};
			});
	const headers = {
		'access-control-allow-origin': APP_ORIGIN,
		'access-control-allow-credentials': 'true',
		'access-control-allow-headers': 'authorization, content-type, tenant-id, organization-id, organization-team-id',
		'access-control-allow-methods': 'GET, POST, PUT, OPTIONS',
		'cache-control': 'no-store'
	};
	const unexpectedCalls: string[] = [];
	const mutations: { method: string; path: string; body: Record<string, unknown> }[] = [];
	await page.route(
		(url) =>
			url.origin === new URL(MOCK_ORIGIN).origin &&
			(url.pathname === listPath || url.pathname.startsWith(`${listPath}/`)),
		async (route) => {
			const request = route.request();
			const method = request.method();
			const url = new URL(request.url());
			if (method === 'OPTIONS') return route.fulfill({ status: 204, headers });
			const scoped =
				url.searchParams.get('organizationId') === ids.organizationA &&
				url.searchParams.get('tenantId') === ids.tenantA;
			if (method === 'GET' && scoped) {
				if (url.pathname === listPath && url.searchParams.get('includeArchived') === 'true')
					return route.fulfill({ headers, json: { items: goals, total: goals.length } });
				if (
					url.pathname === progressPath &&
					[...url.searchParams.keys()].every((key) =>
						['organizationId', 'tenantId', 'organizationTeamId'].includes(key)
					)
				)
					return route.fulfill({
						headers,
						json: currentProgress().filter((row) =>
							url.searchParams.has('organizationTeamId')
								? url.searchParams.get('organizationTeamId') === ids.teamA &&
									row.employeeId === ids.teammateEmployee
								: row.employeeId === employeeId
						)
					});
			}
			if (method === 'POST' || method === 'PUT') {
				const body = request.postDataJSON() as Record<string, unknown>;
				mutations.push({ method, path: url.pathname, body });
				if (body.organizationId === ids.organizationA && body.tenantId === ids.tenantA) {
					if (
						method === 'POST' &&
						url.pathname === listPath &&
						body.scope === 'EMPLOYEE' &&
						(body.employeeId === undefined || body.employeeId === ids.teammateEmployee) &&
						typeof body.targetHours === 'number' &&
						typeof body.name === 'string' &&
						typeof body.period === 'string' &&
						typeof body.comparison === 'string'
					) {
						const createdGoal = {
							id: `personal-${goals.length + 1}`,
							isArchived: false,
							employeeId: typeof body.employeeId === 'string' ? body.employeeId : employeeId,
							name: body.name,
							period: body.period,
							comparison: body.comparison,
							scope: body.scope,
							targetHours: body.targetHours
						};
						goals.push(createdGoal);
						return route.fulfill({ status: 201, headers, json: createdGoal });
					}
					if (method === 'PUT') {
						const [goalId, ...segments] = url.pathname.slice(listPath.length + 1).split('/');
						const goal = goals.find((item) => item.id === goalId);
						const action = segments.join('/');
						if (goal && (action === 'archive' || action === 'restore')) {
							goal.isArchived = action === 'archive';
							return route.fulfill({ headers, json: goal });
						}
						if (goal && !action && typeof body.targetHours === 'number') {
							goal.targetHours = body.targetHours;
							if (body.comparison === 'AT_LEAST' || body.comparison === 'AT_MOST')
								goal.comparison = body.comparison;
							const contactIds = body.organizationContactIds;
							if (Array.isArray(contactIds) && weeklyClients)
								goal.organizationContacts = weeklyClients.filter((contact) =>
									contactIds.includes(contact.id)
								);
							return route.fulfill({ headers, json: goal });
						}
					}
				}
			}
			unexpectedCalls.push(`${method} ${url.pathname}${url.search}`);
			return route.fulfill({ status: 400, headers, json: { message: 'Unexpected time goal request' } });
		}
	);
	return { mutations, unexpectedCalls };
}

test('archiving a goal from My Week removes it from the dashboard and keeps the remaining goal', async ({
	page,
	fixture,
	shield
}) => {
	const { mutations, unexpectedCalls } = await serveGoalPeriods(page, fixture.ids);

	await signInAndVisit(page, fixture, '/my-week');

	const goalsRegion = page.getByRole('region', { name: 'Goals', exact: true });
	const myWeekWeeklyRow = goalsRegion.getByRole('listitem').filter({ hasText: 'Training week' });
	const myWeekFocusRow = goalsRegion.getByRole('listitem').filter({ hasText: 'Focus day' });

	await expect(myWeekWeeklyRow).toBeVisible({ timeout: 30_000 });
	await expect(myWeekFocusRow).toBeVisible();

	await goalsRegion.getByRole('link', { name: 'All goals', exact: true }).click();

	const yourGoals = page.getByRole('region', { name: 'Your goals' });
	const weeklyRow = yourGoals.getByRole('listitem').filter({ hasText: 'Training week' });

	await expect(weeklyRow).toBeVisible({ timeout: 30_000 });

	await weeklyRow.getByRole('button', { name: 'Actions for Training week', exact: true }).click();
	await page.getByRole('menuitem', { name: 'Archive goal', exact: true }).click();

	await expect(weeklyRow).toHaveCount(0);

	await page.goBack({ waitUntil: 'domcontentloaded' });
	await expect(page).toHaveURL(/\/my-week\/?$/);
	await expect(myWeekFocusRow.getByText('2h 0m / 4h', { exact: true })).toBeVisible();
	await expect(myWeekWeeklyRow).toHaveCount(0);
	const fresh = page
		.waitForEvent('framenavigated', (frame) => frame === page.mainFrame())
		.then(() =>
			page.waitForRequest((request) => {
				const url = new URL(request.url());
				return (
					request.method() === 'GET' &&
					request.frame() === page.mainFrame() &&
					url.origin === new URL(MOCK_ORIGIN).origin &&
					url.pathname === '/api/time-goals/progress' &&
					url.searchParams.get('organizationId') === fixture.ids.organizationA &&
					url.searchParams.get('tenantId') === fixture.ids.tenantA &&
					!url.searchParams.has('organizationTeamId')
				);
			})
		);
	const [read] = await Promise.all([fresh, page.reload({ waitUntil: 'domcontentloaded' })]);
	const response = await read.response();
	expect(response?.ok()).toBe(true);
	expect(await response!.json()).toEqual([
		expect.objectContaining({
			goalId: 'daily-focus',
			employeeId: fixture.ids.employee,
			trackedSeconds: 7200,
			targetSeconds: 14400
		})
	]);
	await expect(myWeekFocusRow.getByText('2h 0m / 4h', { exact: true })).toBeVisible();
	await expect(myWeekWeeklyRow).toHaveCount(0);
	expect(mutations).toEqual([
		{
			method: 'PUT',
			path: '/api/time-goals/weekly-training/archive',
			body: {
				tenantId: fixture.ids.tenantA,
				organizationId: fixture.ids.organizationA
			}
		}
	]);
	expect(unexpectedCalls).toEqual([]);
	expect(shield.pageErrors()).toEqual([]);
	expect(shield.externalCalls()).toEqual([]);
});

test('removing a former client from a weekly goal persists its new scope', async ({ page, fixture }) => {
	const { ids } = fixture;
	const former = { id: 'client-former', name: 'Former client' };
	const active = {
		id: 'client-current',
		name: 'Current Studio',
		contactType: 'CLIENT',
		organizationId: ids.organizationA,
		tenantId: ids.tenantA
	};
	const { mutations, unexpectedCalls } = await serveGoalPeriods(page, ids, [former]);
	const origin = new URL(MOCK_ORIGIN).origin;
	const contactsPath = '/api/organization-contact/pagination';
	await page.route(
		(url) => url.origin === origin && url.pathname === contactsPath,
		async (route) => {
			const req = route.request();
			if (req.method() !== 'GET') return route.fallback();
			const q = new URL(req.url()).searchParams;
			const isScoped =
				q.get('where[organizationId]') === ids.organizationA &&
				q.get('where[tenantId]') === ids.tenantA &&
				q.get('where[contactType]') === 'CLIENT';
			return route.fulfill({
				status: isScoped ? 200 : 400,
				headers: { 'access-control-allow-origin': APP_ORIGIN, 'access-control-allow-credentials': 'true' },
				json: isScoped ? { items: [active], total: 1 } : {}
			});
		}
	);
	await signInAndVisit(page, fixture, '/goals');
	const weekly = page
		.getByRole('region', { name: 'Your goals' })
		.getByRole('listitem')
		.filter({ hasText: 'Training week' });
	const dialog = page.getByRole('dialog', { name: 'Edit goal' });
	const open = async () => {
		await weekly.getByRole('button', { name: 'Actions for Training week', exact: true }).click();
		await page.getByRole('menuitem', { name: 'Edit goal', exact: true }).click();
	};
	const reloadGoal = async () => {
		const read = page
			.waitForEvent('framenavigated', (frame) => frame === page.mainFrame())
			.then(() =>
				page.waitForRequest((req) => {
					const u = new URL(req.url());
					return (
						req.frame() === page.mainFrame() &&
						req.method() === 'GET' &&
						u.origin === origin &&
						u.pathname === '/api/time-goals' &&
						u.searchParams.get('includeArchived') === 'true' &&
						u.searchParams.get('organizationId') === ids.organizationA &&
						u.searchParams.get('tenantId') === ids.tenantA
					);
				})
			);
		await page.reload({ waitUntil: 'domcontentloaded' });
		const response = await (await read).response();
		expect(response?.ok()).toBe(true);
		const data = (await response!.json()) as {
			items: Array<{ id: string; organizationContacts: Array<{ id: string; name: string }> }>;
		};
		return data.items.find((goal) => goal.id === 'weekly-training');
	};
	await expect(weekly).toContainText(former.name);
	await open();
	const remove = dialog.getByRole('button', { name: 'Remove Former client', exact: true });
	await expect(remove).toBeVisible();
	await dialog.getByRole('button', { name: 'Add clients', exact: true }).click();
	const options = page.getByRole('listbox');
	await expect(options.getByRole('option', { name: /Current Studio/ })).toBeVisible();
	await expect(options.getByRole('option', { name: /Former client/ })).toHaveCount(0);
	await page.keyboard.press('Escape');
	await dialog.getByLabel('Number of hours', { exact: true }).fill('10');
	const save = dialog.getByRole('button', { name: 'Save changes', exact: true });
	await save.click();
	await expect(dialog).toHaveCount(0);
	const rule = {
		name: 'Training week',
		comparison: 'AT_LEAST',
		targetHours: 10,
		period: 'WEEK',
		billableOnly: false,
		organizationId: ids.organizationA,
		tenantId: ids.tenantA
	};
	const firstWrite = { method: 'PUT', path: '/api/time-goals/weekly-training', body: rule };
	expect(mutations).toEqual([firstWrite]);
	expect(await reloadGoal()).toMatchObject({ targetHours: 10, organizationContacts: [former] });
	await expect(weekly).toContainText('8h 0m / 10h');
	await expect(weekly).toContainText(former.name);
	await open();
	await remove.click();
	await expect(dialog.getByText('Any client', { exact: true })).toBeVisible();
	await save.click();
	await expect(dialog).toHaveCount(0);
	expect(await reloadGoal()).toMatchObject({ targetHours: 10, organizationContacts: [] });
	await expect(weekly).not.toContainText(former.name);
	await open();
	await expect(dialog.getByText('Any client', { exact: true })).toBeVisible();
	await expect(remove).toHaveCount(0);
	expect(mutations).toEqual([firstWrite, { ...firstWrite, body: { ...rule, organizationContactIds: [] } }]);
	expect(unexpectedCalls).toEqual([]);
});

test('correcting a refused goal edit saves the revised target and keeps its tracked hours', async ({
	page,
	fixture,
	shield
}) => {
	const { mutations, unexpectedCalls } = await serveGoalPeriods(page, fixture.ids);

	const weeklyEditPath = '/api/time-goals/weekly-training';
	const weeklyEditBody = (targetHours: number) => ({
		name: 'Training week',
		comparison: 'AT_LEAST',
		targetHours,
		period: 'WEEK',
		billableOnly: false,
		organizationId: fixture.ids.organizationA,
		tenantId: fixture.ids.tenantA
	});

	const editUrl = MOCK_ORIGIN + weeklyEditPath;
	const refusedBodies: unknown[] = [];
	await page.route(editUrl, async (route) => {
		if (route.request().method() !== 'PUT' || refusedBodies.length) return route.fallback();
		refusedBodies.push(route.request().postDataJSON());
		return route.fulfill({
			status: 500,
			headers: { 'access-control-allow-origin': APP_ORIGIN, 'access-control-allow-credentials': 'true' },
			json: { message: 'Goal save refused' }
		});
	});

	await signInAndVisit(page, fixture, '/goals');

	const yourGoals = page.getByRole('region', { name: 'Your goals' });
	const weeklyRow = yourGoals.getByRole('listitem').filter({ hasText: 'Training week' });

	await expect(weeklyRow.getByText('8h 0m / 8h', { exact: true })).toBeVisible({ timeout: 30_000 });
	await expect(weeklyRow.getByText(/^100\s*%$/)).toBeVisible();

	await weeklyRow.getByRole('button', { name: 'Actions for Training week', exact: true }).click();
	await page.getByRole('menuitem', { name: 'Edit goal', exact: true }).click();

	const dialog = page.getByRole('dialog', { name: 'Edit goal' });
	await expect(dialog.getByLabel('Number of hours', { exact: true })).toHaveValue('8');

	await dialog.getByLabel('Number of hours', { exact: true }).fill('10');
	const save = dialog.getByRole('button', { name: 'Save changes', exact: true });
	const [refused] = await Promise.all([
		page.waitForResponse((response) => response.url() === editUrl && response.request().method() === 'PUT'),
		save.click()
	]);
	expect(refused.status()).toBe(500);
	await expect(dialog.getByRole('alert')).toHaveText('The goal could not be saved. Try again.');
	await expect(dialog.getByLabel('Number of hours', { exact: true })).toHaveValue('10');
	expect(mutations).toEqual([]);

	await dialog.getByLabel('Number of hours', { exact: true }).fill('16');
	await dialog.getByRole('button', { name: 'Save changes', exact: true }).click();

	await expect(dialog).toHaveCount(0);
	await expect(weeklyRow.getByText('8h 0m / 16h', { exact: true })).toBeVisible();

	await page.reload({ waitUntil: 'domcontentloaded' });

	await expect(weeklyRow.getByText('8h 0m / 16h', { exact: true })).toBeVisible();
	await expect(weeklyRow.getByText(/^50\s*%$/)).toBeVisible();

	expect(refusedBodies).toEqual([weeklyEditBody(10)]);
	expect(mutations).toEqual([
		{
			method: 'PUT',
			path: weeklyEditPath,
			body: weeklyEditBody(16)
		}
	]);
	expect(unexpectedCalls).toEqual([]);
	expect(shield.pageErrors()).toEqual([]);
});

test('raising a weekly goal target keeps the tracked time and mutations the percentage', async ({
	page,
	fixture,
	shield
}) => {
	const { mutations, unexpectedCalls } = await serveGoalPeriods(page, fixture.ids);

	await signInAndVisit(page, fixture, '/goals');

	const yourGoals = page.getByRole('region', { name: 'Your goals' });
	const weeklyRow = yourGoals.getByRole('listitem').filter({ hasText: 'Training week' });

	await expect(weeklyRow.getByText('8h 0m / 8h', { exact: true })).toBeVisible({ timeout: 30_000 });
	await expect(weeklyRow.getByText(/^100\s*%$/)).toBeVisible();

	await weeklyRow.getByRole('button', { name: 'Actions for Training week', exact: true }).click();
	await page.getByRole('menuitem', { name: 'Edit goal', exact: true }).click();

	const dialog = page.getByRole('dialog', { name: 'Edit goal' });
	await expect(dialog.getByLabel('Number of hours', { exact: true })).toHaveValue('8');
	await dialog.getByLabel('Number of hours', { exact: true }).fill('10');
	await dialog.getByRole('button', { name: 'Save changes', exact: true }).click();

	await expect(dialog).toHaveCount(0);
	await expect(weeklyRow.getByText('8h 0m / 10h', { exact: true })).toBeVisible();
	await page.reload({ waitUntil: 'domcontentloaded' });

	await expect(weeklyRow.getByText('8h 0m / 10h', { exact: true })).toBeVisible();
	await expect(weeklyRow.getByText(/^80\s*%$/)).toBeVisible();

	expect(mutations).toEqual([
		{
			method: 'PUT',
			path: '/api/time-goals/weekly-training',
			body: {
				name: 'Training week',
				comparison: 'AT_LEAST',
				targetHours: 10,
				period: 'WEEK',
				billableOnly: false,
				organizationId: fixture.ids.organizationA,
				tenantId: fixture.ids.tenantA
			}
		}
	]);
	expect(unexpectedCalls).toEqual([]);
	expect(shield.pageErrors()).toEqual([]);
	expect(shield.externalCalls()).toEqual([]);
});

test('a delayed edit leaves the next goal draft ready to save', async ({ page, fixture, shield }) => {
	const { mutations, unexpectedCalls } = await serveGoalPeriods(page, fixture.ids);
	let releaseHeldPut!: () => void;
	const heldPut = new Promise<void>((resolve) => {
		releaseHeldPut = resolve;
	});

	const updateUrl = new URL('/api/time-goals/weekly-training', MOCK_ORIGIN).href;
	let updateRequested = false;
	await page.route(
		(url) => url.href === updateUrl,
		async (route) => {
			if (route.request().method() === 'PUT') {
				updateRequested = true;
				await heldPut;
			}
			return route.fallback();
		}
	);

	await signInAndVisit(page, fixture, '/goals');
	const yourGoals = page.getByRole('region', { name: 'Your goals' });
	const weeklyRow = yourGoals.getByRole('listitem').filter({ hasText: 'Training week' });

	try {
		await weeklyRow.getByRole('button', { name: 'Actions for Training week', exact: true }).click();
		await page.getByRole('menuitem', { name: 'Edit goal', exact: true }).click();

		const editDialog = page.getByRole('dialog', { name: 'Edit goal' });
		await editDialog.getByLabel('Number of hours', { exact: true }).fill('10');
		const saveChanges = editDialog.getByRole('button', { name: 'Save changes', exact: true });
		await saveChanges.click();
		await expect.poll(() => updateRequested).toBe(true);

		await expect(saveChanges).toBeDisabled();
		await expect(editDialog.getByRole('button', { name: 'Cancel', exact: true })).toBeEnabled();
		await editDialog.getByRole('button', { name: 'Cancel', exact: true }).click();
		await expect(editDialog).toHaveCount(0);

		const newGoalName = 'Reader feedback';
		await page.getByRole('button', { name: 'New goal', exact: true }).click();
		const newDialog = page.getByRole('dialog', { name: 'New goal' });
		await newDialog.getByLabel('Goal name', { exact: true }).fill(newGoalName);
		await newDialog.getByLabel('Number of hours', { exact: true }).fill('3');

		releaseHeldPut();
		// The refreshed row shows that the earlier edit has reached the page behind the new dialog.
		await expect(page.getByText('8h 0m / 10h', { exact: true })).toBeVisible();

		await expect(newDialog.getByLabel('Goal name', { exact: true })).toHaveValue(newGoalName);
		await expect(newDialog.getByLabel('Number of hours', { exact: true })).toHaveValue('3');

		await newDialog.getByRole('button', { name: 'Create goal', exact: true }).click();
		await expect(newDialog).toHaveCount(0);

		await page.reload({ waitUntil: 'domcontentloaded' });
		await expect(weeklyRow.getByText('8h 0m / 10h', { exact: true })).toBeVisible();
		await expect(
			yourGoals.getByRole('listitem').filter({ hasText: newGoalName }).getByText('0h 0m / 3h', { exact: true })
		).toBeVisible();

		expect(mutations).toEqual([
			{
				method: 'PUT',
				path: '/api/time-goals/weekly-training',
				body: {
					name: 'Training week',
					comparison: 'AT_LEAST',
					targetHours: 10,
					period: 'WEEK',
					billableOnly: false,
					organizationId: fixture.ids.organizationA,
					tenantId: fixture.ids.tenantA
				}
			},
			{
				method: 'POST',
				path: '/api/time-goals',
				body: {
					name: newGoalName,
					scope: 'EMPLOYEE',
					projectIds: [],
					organizationContactIds: [],
					comparison: 'AT_LEAST',
					targetHours: 3,
					period: 'WEEK',
					billableOnly: false,
					organizationId: fixture.ids.organizationA,
					tenantId: fixture.ids.tenantA
				}
			}
		]);
		expect(unexpectedCalls).toEqual([]);
		expect(shield.pageErrors()).toEqual([]);
		expect(shield.externalCalls()).toEqual([]);
	} finally {
		releaseHeldPut();
	}
});

test('switching goal periods shows the selected target and progress', async ({ page, fixture, shield }) => {
	const { mutations, unexpectedCalls } = await serveGoalPeriods(page, fixture.ids);
	await signInAndVisit(page, fixture, '/goals');

	const yourGoals = page.getByRole('region', { name: 'Your goals' });
	const weekTab = page.getByRole('tab', { name: /This week/ });
	const dayTab = page.getByRole('tab', { name: /Today/ });
	const monthTab = page.getByRole('tab', { name: /This month/ });

	await expect(yourGoals).toBeVisible({ timeout: 30_000 });

	await expect(weekTab).toHaveAttribute('aria-selected', 'true');

	const weeklyRow = yourGoals.getByRole('listitem').filter({ hasText: 'Training week' });
	await expect(weeklyRow).toBeVisible();
	await expect(weeklyRow.getByText('8h 0m / 8h', { exact: true })).toBeVisible();
	await expect(weeklyRow.getByText(/^100\s*%$/)).toBeVisible();

	await dayTab.click();
	await expect(dayTab).toHaveAttribute('aria-selected', 'true');

	const dailyRow = yourGoals.getByRole('listitem').filter({ hasText: 'Focus day' });
	await expect(dailyRow).toBeVisible();
	await expect(dailyRow.getByText('2h 0m / 4h', { exact: true })).toBeVisible();
	await expect(dailyRow.getByText(/^50\s*%$/)).toBeVisible();
	await expect(weeklyRow).not.toBeVisible();

	await monthTab.click();
	await expect(monthTab).toHaveAttribute('aria-selected', 'true');

	await expect(yourGoals.getByText('No goal per month', { exact: true })).toBeVisible();
	await expect(weeklyRow).not.toBeVisible();
	await expect(dailyRow).not.toBeVisible();

	await weekTab.click();
	await expect(weekTab).toHaveAttribute('aria-selected', 'true');

	await expect(weeklyRow).toBeVisible();
	await expect(weeklyRow.getByText(/^100\s*%$/)).toBeVisible();
	await expect(dailyRow).not.toBeVisible();
	expect(mutations).toEqual([]);
	expect(unexpectedCalls).toEqual([]);
	expect(shield.pageErrors()).toEqual([]);
	expect(shield.externalCalls()).toEqual([]);
});

test('creating a weekly goal after correcting its target keeps the fractional hours after reload', async ({
	page,
	fixture,
	shield
}) => {
	const { mutations, unexpectedCalls } = await serveGoalPeriods(page, fixture.ids);

	await signInAndVisit(page, fixture, '/goals');

	const yourGoals = page.getByRole('region', { name: 'Your goals' });
	const weeklyRow = yourGoals.getByRole('listitem').filter({ hasText: 'Training week' });

	await expect(weeklyRow.getByText('8h 0m / 8h', { exact: true })).toBeVisible({ timeout: 30_000 });

	const newGoalName = 'Personal weekly goal';

	await page.getByRole('button', { name: 'New goal', exact: true }).click();

	const dialog = page.getByRole('dialog', { name: 'New goal' });
	await dialog.getByLabel('Goal name', { exact: true }).fill(newGoalName);

	const hoursInput = dialog.getByLabel('Number of hours', { exact: true });
	await hoursInput.fill('999');
	await dialog.getByRole('button', { name: 'Create goal', exact: true }).click();

	await expect(dialog.getByText('The period does not hold that many hours.', { exact: true })).toBeVisible();
	await expect(hoursInput).toHaveAttribute('aria-invalid', 'true');

	expect(mutations).toEqual([]);
	expect(unexpectedCalls).toEqual([]);

	await hoursInput.fill('6.5');
	await dialog.getByRole('button', { name: 'Create goal', exact: true }).click();

	await expect(yourGoals.getByText(newGoalName, { exact: true })).toBeVisible();
	await expect(dialog).toHaveCount(0);
	expect(unexpectedCalls).toEqual([]);

	await page.reload({ waitUntil: 'domcontentloaded' });

	const createdRow = yourGoals.getByRole('listitem').filter({ hasText: newGoalName });

	await expect(createdRow.getByText('0h 0m / 6h 30m', { exact: true })).toBeVisible({ timeout: 30_000 });
	await expect(weeklyRow.getByText('8h 0m / 8h', { exact: true })).toBeVisible();

	expect(mutations).toEqual([
		{
			method: 'POST',
			path: '/api/time-goals',
			body: {
				name: newGoalName,
				comparison: 'AT_LEAST',
				targetHours: 6.5,
				period: 'WEEK',
				scope: 'EMPLOYEE',
				billableOnly: false,
				projectIds: [],
				organizationContactIds: [],
				organizationId: fixture.ids.organizationA,
				tenantId: fixture.ids.tenantA
			}
		}
	]);
	expect(unexpectedCalls).toEqual([]);
	expect(shield.pageErrors()).toEqual([]);
	expect(shield.externalCalls()).toEqual([]);
});

test('restoring an archived weekly goal brings its tracked hours back after reload', async ({
	page,
	fixture,
	shield
}) => {
	const { mutations, unexpectedCalls } = await serveGoalPeriods(page, fixture.ids);

	await signInAndVisit(page, fixture, '/goals');

	const yourGoals = page.getByRole('region', { name: 'Your goals' });
	const weeklyRow = yourGoals.getByRole('listitem').filter({ hasText: 'Training week' });

	await expect(weeklyRow.getByText('8h 0m / 8h', { exact: true })).toBeVisible({ timeout: 30_000 });
	await expect(weeklyRow.getByText(/^100\s*%$/)).toBeVisible();

	await weeklyRow.getByRole('button', { name: 'Actions for Training week', exact: true }).click();
	await page.getByRole('menuitem', { name: 'Archive goal', exact: true }).click();

	await expect(weeklyRow).toHaveCount(0);

	await page.reload({ waitUntil: 'domcontentloaded' });

	const archivedGoals = page.getByRole('region', { name: 'Archived goals' });
	await expect(archivedGoals).toBeVisible();

	const todayTab = page.getByRole('tab', { name: /^Today/ });
	await expect(todayTab).toHaveAttribute('aria-selected', 'true');
	await expect(yourGoals.getByRole('listitem').filter({ hasText: 'Focus day' })).toBeVisible();

	await expect(archivedGoals.getByRole('button', { name: 'Show', exact: true })).toBeVisible();
	await archivedGoals.getByRole('button', { name: 'Show', exact: true }).click();

	const archivedWeeklyRow = archivedGoals.getByRole('listitem').filter({ hasText: 'Training week' });
	await expect(archivedWeeklyRow).toBeVisible();

	await archivedWeeklyRow.getByRole('button', { name: 'Restore', exact: true }).click();
	await expect(archivedGoals).toHaveCount(0);

	await page.reload({ waitUntil: 'domcontentloaded' });

	await expect(weeklyRow.getByText('8h 0m / 8h', { exact: true })).toBeVisible({ timeout: 30_000 });
	await expect(weeklyRow.getByText(/^100\s*%$/)).toBeVisible();

	await todayTab.click();
	await expect(yourGoals.getByRole('listitem').filter({ hasText: 'Focus day' })).toBeVisible();

	const scope = { tenantId: fixture.ids.tenantA, organizationId: fixture.ids.organizationA };
	expect(mutations).toEqual([
		{ method: 'PUT', path: '/api/time-goals/weekly-training/archive', body: scope },
		{ method: 'PUT', path: '/api/time-goals/weekly-training/restore', body: scope }
	]);
	expect(unexpectedCalls).toEqual([]);
	expect(shield.pageErrors()).toEqual([]);
	expect(shield.externalCalls()).toEqual([]);
});

test('a manager assigns a daily goal to a teammate and sees it under that member after reload', async ({
	page,
	fixture,
	shield
}) => {
	const { mutations, unexpectedCalls } = await serveGoalPeriods(page, fixture.ids);
	const name = 'Daily customer follow-up';
	const teamSection = page.getByRole('region', { name: 'Members of your team', exact: true });
	const teammate = teamSection.getByRole('region', { name: fixture.names.teammate, exact: true });
	const own = page.getByRole('region', { name: 'Your goals', exact: true });
	await signInAndVisit(page, fixture, '/goals');
	await page.getByRole('button', { name: 'New goal', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'New goal' });
	await dialog.getByLabel('Goal name', { exact: true }).fill(name);
	await dialog.getByLabel('Number of hours', { exact: true }).fill('2');
	await dialog.getByRole('tab', { name: 'Per day', exact: true }).click();
	await dialog.getByRole('tab', { name: 'One member', exact: true }).click();
	await dialog.getByRole('button', { name: 'Pick a member', exact: true }).click();
	await page.getByRole('listbox').getByRole('option').filter({ hasText: fixture.names.teammate }).click();
	const saved = page.waitForResponse(
		(response) =>
			response.request().method() === 'POST' && response.url() === new URL('/api/time-goals', MOCK_ORIGIN).href
	);
	await dialog.getByRole('button', { name: 'Create goal', exact: true }).click();
	const response = await saved;
	expect(response.status()).toBe(201);
	const created = await response.json();
	expect(created).toMatchObject({ name, employeeId: fixture.ids.teammateEmployee, period: 'DAY', targetHours: 2 });
	await expect(dialog).toHaveCount(0);
	const today = page.getByRole('tab', { name: /^Today/ });
	await today.click();
	await expect(teammate.getByText(name, { exact: true })).toBeVisible();

	const progressRead = page
		.waitForEvent('framenavigated', (frame) => frame === page.mainFrame())
		.then(() =>
			page.waitForRequest((request) => {
				const url = new URL(request.url());
				return (
					request.frame() === page.mainFrame() &&
					request.method() === 'GET' &&
					url.origin === new URL(MOCK_ORIGIN).origin &&
					url.pathname === '/api/time-goals/progress' &&
					url.searchParams.get('organizationTeamId') === fixture.ids.teamA &&
					url.searchParams.get('organizationId') === fixture.ids.organizationA &&
					url.searchParams.get('tenantId') === fixture.ids.tenantA
				);
			})
		);
	await page.reload({ waitUntil: 'domcontentloaded' });
	const fresh = await (await progressRead).response();
	expect(fresh?.status()).toBe(200);
	expect(await fresh?.json()).toContainEqual(
		expect.objectContaining({
			goalId: created.id,
			employeeId: fixture.ids.teammateEmployee,
			period: 'DAY',
			targetSeconds: 7200,
			goal: expect.objectContaining({ name, employeeId: fixture.ids.teammateEmployee })
		})
	);
	await today.click();
	const row = teammate.getByRole('listitem').filter({ hasText: name });
	await expect(row.getByText('0h 0m / 2h', { exact: true })).toBeVisible();
	await expect(own.getByText('Focus day', { exact: true })).toBeVisible();
	await expect(own.getByText(name, { exact: true })).toHaveCount(0);
	expect(mutations).toEqual([
		{
			method: 'POST',
			path: '/api/time-goals',
			body: {
				name,
				comparison: 'AT_LEAST',
				targetHours: 2,
				period: 'DAY',
				scope: 'EMPLOYEE',
				employeeId: fixture.ids.teammateEmployee,
				billableOnly: false,
				projectIds: [],
				organizationContactIds: [],
				organizationId: fixture.ids.organizationA,
				tenantId: fixture.ids.tenantA
			}
		}
	]);
	expect(unexpectedCalls).toEqual([]);
	expect(shield.pageErrors()).toEqual([]);
	expect(shield.externalCalls()).toEqual([]);
});

test('changing a weekly goal to a maximum shows the tracked time over the limit after reload', async ({
	page,
	fixture,
	shield
}) => {
	const { mutations, unexpectedCalls } = await serveGoalPeriods(page, fixture.ids);
	await signInAndVisit(page, fixture, '/goals');
	const own = page.getByRole('region', { name: 'Your goals', exact: true });
	const weekly = own.getByRole('listitem').filter({ hasText: 'Training week' });
	const actions = weekly.getByRole('button', { name: 'Actions for Training week', exact: true });
	const edit = page.getByRole('menuitem', { name: 'Edit goal', exact: true });
	const dialog = page.getByRole('dialog', { name: 'Edit goal', exact: true });
	await expect(weekly.getByText('8h 0m / 8h', { exact: true })).toBeVisible({ timeout: 30_000 });
	await actions.click();
	await edit.click();
	await expect(dialog.getByRole('tab', { name: 'At least', exact: true })).toHaveAttribute('aria-selected', 'true');
	await dialog.getByRole('tab', { name: 'At most', exact: true }).click();
	await dialog.getByLabel('Number of hours', { exact: true }).fill('6');
	const [saved] = await Promise.all([
		page.waitForResponse(
			(response) =>
				response.request().frame() === page.mainFrame() &&
				response.request().method() === 'PUT' &&
				response.url() === MOCK_ORIGIN + '/api/time-goals/weekly-training'
		),
		dialog.getByRole('button', { name: 'Save changes', exact: true }).click()
	]);
	expect(saved.status()).toBe(200);
	expect(await saved.json()).toMatchObject({ id: 'weekly-training', comparison: 'AT_MOST', targetHours: 6 });
	await expect(dialog).toHaveCount(0);
	await expect(weekly.getByText('2h 0m over the limit', { exact: true })).toBeVisible();

	const progressRead = page
		.waitForEvent('framenavigated', (frame) => frame === page.mainFrame())
		.then(() =>
			page.waitForRequest((request) => {
				const url = new URL(request.url());
				return (
					request.frame() === page.mainFrame() &&
					request.method() === 'GET' &&
					url.origin === new URL(MOCK_ORIGIN).origin &&
					url.pathname === '/api/time-goals/progress' &&
					!url.searchParams.has('organizationTeamId') &&
					url.searchParams.get('organizationId') === fixture.ids.organizationA &&
					url.searchParams.get('tenantId') === fixture.ids.tenantA
				);
			})
		);
	await page.reload({ waitUntil: 'domcontentloaded' });
	const fresh = await (await progressRead).response();
	expect(fresh?.status()).toBe(200);
	expect(await fresh?.json()).toContainEqual(
		expect.objectContaining({
			goalId: 'weekly-training',
			employeeId: fixture.ids.employee,
			trackedSeconds: 28800,
			targetSeconds: 21600,
			state: 'EXCEEDED',
			goal: expect.objectContaining({ comparison: 'AT_MOST', targetHours: 6 })
		})
	);
	await expect(weekly.getByText('8h 0m / 6h', { exact: true })).toBeVisible();
	await expect(weekly.getByText('Exceeded', { exact: true })).toBeVisible();
	await expect(weekly.getByText('2h 0m over the limit', { exact: true })).toBeVisible();
	await actions.click();
	await edit.click();
	await expect(dialog.getByRole('tab', { name: 'At most', exact: true })).toHaveAttribute('aria-selected', 'true');
	await expect(dialog.getByLabel('Number of hours', { exact: true })).toHaveValue('6');
	expect(mutations).toEqual([
		{
			method: 'PUT',
			path: '/api/time-goals/weekly-training',
			body: {
				name: 'Training week',
				comparison: 'AT_MOST',
				targetHours: 6,
				period: 'WEEK',
				billableOnly: false,
				organizationId: fixture.ids.organizationA,
				tenantId: fixture.ids.tenantA
			}
		}
	]);
	expect(unexpectedCalls).toEqual([]);
	expect(shield.pageErrors()).toEqual([]);
	expect(shield.externalCalls()).toEqual([]);
});

test('retrying a teammate’s goal progress keeps the manager’s own weekly goal on screen', async ({
	page,
	fixture,
	shield
}) => {
	const { ids } = fixture;
	const { mutations, unexpectedCalls } = await serveGoalPeriods(page, ids);
	const teamProgress = (url: URL) =>
		url.origin === new URL(MOCK_ORIGIN).origin &&
		url.pathname === '/api/time-goals/progress' &&
		url.searchParams.get('organizationTeamId') === ids.teamA &&
		url.searchParams.get('organizationId') === ids.organizationA &&
		url.searchParams.get('tenantId') === ids.tenantA &&
		!url.searchParams.has('employeeId');
	const goal = {
		id: 'weekly-teammate',
		name: 'Customer research',
		employeeId: ids.teammateEmployee,
		scope: 'EMPLOYEE',
		comparison: 'AT_LEAST',
		period: 'WEEK',
		targetHours: 4,
		isArchived: false
	};
	const row = {
		goal,
		goalId: goal.id,
		employeeId: goal.employeeId,
		period: goal.period,
		timeZone: 'UTC',
		startDate: '2026-11-30',
		endDate: '2026-12-06',
		trackedSeconds: 3600,
		targetSeconds: 14400,
		state: 'IN_PROGRESS'
	};
	let retryIsVisible = false;
	let holdingRetry = false;
	let release!: () => void;
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	await page.route(teamProgress, async (route) => {
		if (route.request().method() !== 'GET') return route.fallback();
		const recovered =
			retryIsVisible &&
			(await page.evaluate(() => performance.getEntriesByName('team-goals-retry-click').length === 1));
		if (recovered) {
			holdingRetry = true;
			await gate;
		}
		return route.fulfill({
			status: recovered ? 200 : 503,
			headers: {
				'access-control-allow-origin': APP_ORIGIN,
				'access-control-allow-credentials': 'true',
				'cache-control': 'no-store'
			},
			json: recovered ? [row] : { message: 'Team progress temporarily unavailable' }
		});
	});

	const [refused] = await Promise.all([
		page.waitForResponse(
			(response) =>
				response.status() === 503 &&
				response.request().method() === 'GET' &&
				teamProgress(new URL(response.url()))
		),
		signInAndVisit(page, fixture, '/goals')
	]);
	expect(refused.request().frame()).toBe(page.mainFrame());
	const documentStart = await page.evaluate(() => performance.timeOrigin);
	const team = page.getByRole('region', { name: 'Members of your team', exact: true });
	const own = page.getByRole('region', { name: 'Your goals', exact: true });
	const training = own.getByRole('listitem').filter({ hasText: 'Training week' });
	const retry = team.getByRole('button', { name: 'Try again', exact: true });
	await expect(retry).toBeVisible({ timeout: 30_000 });
	await expect(training.getByText('8h 0m / 8h', { exact: true })).toBeVisible();
	await expect(team.getByText(goal.name, { exact: true })).toHaveCount(0);

	await retry.evaluate((button) => {
		button.addEventListener('click', () => performance.mark('team-goals-retry-click'), {
			capture: true,
			once: true
		});
	});
	retryIsVisible = true;
	const read = page.waitForRequest(
		(request) =>
			request.method() === 'GET' && request.frame() === page.mainFrame() && teamProgress(new URL(request.url()))
	);
	try {
		await retry.click();
		const request = await read;
		await expect.poll(() => holdingRetry).toBe(true);
		await expect(training.getByText('8h 0m / 8h', { exact: true })).toBeVisible();
		release();
		const success = await request.response();
		expect(success?.status()).toBe(200);
		expect(await success!.json()).toEqual([row]);
	} finally {
		release();
	}
	const teammate = team.getByRole('region', { name: fixture.names.teammate, exact: true });
	const research = teammate.getByRole('listitem').filter({ hasText: goal.name });
	await expect(research.getByText('1h 0m / 4h', { exact: true })).toBeVisible();
	await expect(training.getByText('8h 0m / 8h', { exact: true })).toBeVisible();
	await expect(own.getByText(goal.name, { exact: true })).toHaveCount(0);
	expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentStart);
	expect(mutations).toEqual([]);
	expect(unexpectedCalls).toEqual([]);
	expect(shield.pageErrors()).toEqual([]);
	expect(shield.externalCalls()).toEqual([]);
});
