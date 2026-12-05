import { expect, test, type Page } from '../../fixtures';
import { signInAndVisit, type BootstrapFixture } from '../../helpers';
import { APP_ORIGIN, MOCK_ORIGIN } from '../../test-servers';

type Project = Record<string, unknown>;

const CORS = {
	'Access-Control-Allow-Origin': APP_ORIGIN,
	'Access-Control-Allow-Credentials': 'true',
	'Access-Control-Allow-Methods': 'GET,PUT,OPTIONS',
	'Access-Control-Allow-Headers': 'authorization,content-type,tenant-id,organization-id,organization-team-id'
};

const IDs = {
	design: '00000000-0000-4000-8000-000000000001',
	rollout: '00000000-0000-4000-8000-000000000002',
	office: '00000000-0000-4000-8000-000000000003'
};

const project = (fixture: BootstrapFixture, id: string, name: string): Project => ({
	id,
	name,
	public: true,
	owner: null,
	code: null,
	organizationId: fixture.ids.organizationA,
	tenantId: fixture.ids.tenantA,
	status: 'open',
	billing: null,
	billingFlat: false,
	budget: 0,
	budgetType: 'hours',
	currency: 'USD',
	projectUrl: null,
	teams: [],
	members: [],
	tags: [],
	isArchived: false,
	isActive: true
});

const installProjectApi = async (page: Page, fixture: BootstrapFixture) => {
	const projects = new Map<string, Project>([
		[IDs.design, project(fixture, IDs.design, 'Launch design')],
		[IDs.rollout, project(fixture, IDs.rollout, 'Launch rollout')],
		[IDs.office, project(fixture, IDs.office, 'Office support')]
	]);
	const putRequests: { url: string; body: Record<string, unknown> }[] = [];

	await page.route(
		(url) => url.origin === MOCK_ORIGIN && url.pathname === '/api/organization-projects',
		async (route) => {
			if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
			if (route.request().method() !== 'GET') return route.fallback();
			return route.fulfill({ headers: CORS, json: { items: [...projects.values()], total: projects.size } });
		}
	);

	await page.route(
		(url) => url.origin === MOCK_ORIGIN && /^\/api\/organization-projects\/[^/]+$/.test(url.pathname),
		async (route) => {
			const request = route.request();
			if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
			if (request.method() !== 'PUT') return route.fallback();
			const id = new URL(request.url()).pathname.split('/').pop() ?? '';
			const existing = projects.get(id);
			const body = (request.postDataJSON() ?? {}) as Record<string, unknown>;
			putRequests.push({ url: request.url(), body });
			if (!existing) return route.fulfill({ status: 404, headers: CORS });
			const updated = { ...existing, ...body };
			projects.set(id, updated);

			return route.fulfill({
				status: 200,
				headers: CORS,
				contentType: 'application/json',
				body: JSON.stringify(updated)
			});
		}
	);

	return { putRequests, projects };
};

const contactsPath = '/api/organization-contact';
const projectsPath = '/api/organization-projects';
const createdClientId = '8bf12a75-10c4-4af6-93cc-d1a3e6acf037';
const projectId = 'acbef322-dd29-41e3-9de8-58be71e28c07';

async function installProjectComposerApi(
	page: Page,
	fixture: BootstrapFixture,
	existingClients: Record<string, unknown>[] = []
) {
	const { projects } = await installProjectApi(page, fixture);
	const clients: Record<string, unknown>[] = [...existingClients];
	const writes: { path: string; body: Record<string, unknown> }[] = [];
	const headers = { ...CORS, 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' };
	let release = () => {};
	const held = new Promise<void>((resolve) => {
		release = resolve;
	});
	await page.route(
		(url) =>
			url.origin === MOCK_ORIGIN &&
			[contactsPath, contactsPath + '/pagination', projectsPath].includes(url.pathname),
		async (route) => {
			const request = route.request();
			const path = new URL(request.url()).pathname;
			if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
			if (request.method() === 'GET' && path === contactsPath + '/pagination')
				return route.fulfill({ headers, json: { items: clients, total: clients.length } });
			if (request.method() !== 'POST' || (path !== projectsPath && path !== contactsPath))
				return route.fallback();
			const body = request.postDataJSON() as Record<string, unknown>;
			writes.push({ path, body });
			if (path === contactsPath) {
				await held;
				const client = { ...body, id: createdClientId };
				clients.push(client);
				return route.fulfill({ status: 201, headers, json: client });
			}
			const saved = { ...project(fixture, projectId, String(body.name)), ...body, id: projectId };
			projects.set(projectId, saved);
			return route.fulfill({ status: 201, headers, json: saved });
		}
	);
	const scopedPost = (path: string) =>
		page.waitForRequest((request) => request.method() === 'POST' && request.url() === MOCK_ORIGIN + path);
	return { writes, release, scopedPost };
}

async function reloadProjectLists(page: Page) {
	const readList = async (path: string) => {
		const request = await page.waitForRequest((request) => {
			const url = new URL(request.url());
			return (
				request.method() === 'GET' &&
				request.frame() === page.mainFrame() &&
				url.origin === MOCK_ORIGIN &&
				url.pathname === path
			);
		});
		const response = await request.response();
		if (!response) throw new Error(`The reloaded page received no response for ${path}`);
		expect(response.status()).toBe(200);
		return (await response.json()).items;
	};
	const lists = page
		.waitForEvent('framenavigated', (frame) => frame === page.mainFrame())
		.then(() => Promise.all([readList(projectsPath), readList(contactsPath + '/pagination')]));
	await page.reload({ waitUntil: 'domcontentloaded' });
	return lists;
}

test('retrying the client list loads an existing client after a failed contacts pagination request', async ({
	page,
	fixture
}) => {
	const existing = { id: '036840fd-fcc2-4c1c-899c-8a31821f233f', name: 'Acme West', contactType: 'CLIENT' };
	const projectName = 'Retryable brochure';
	const { writes, scopedPost } = await installProjectComposerApi(page, fixture, [existing]);

	let allowClientList = false;
	const headers = { ...CORS, 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' };
	await page.route(
		(url) => url.origin === MOCK_ORIGIN && url.pathname === contactsPath + '/pagination',
		async (route) => {
			const request = route.request();
			if (request.method() !== 'GET') return route.fallback();
			if (!allowClientList) {
				return route.fulfill({ status: 503, headers });
			}
			return route.fallback();
		}
	);

	await signInAndVisit(page, fixture, '/projects', {
		scenario: { extraPermissions: ['ORG_CONTACT_ADD', 'ORG_CONTACT_VIEW', 'ORG_PROJECT_ADD'] }
	});

	const main = page.getByRole('main');
	await main.getByRole('button', { name: 'Create project', exact: true }).click();

	const dialog = page.getByRole('dialog');
	await dialog.getByRole('textbox', { name: 'Project title', exact: true }).fill(projectName);

	const submit = dialog.getByRole('button', { name: 'Create project', exact: true });
	const addClient = dialog.getByRole('button', { name: 'Add client', exact: true });
	const searchClients = page.getByRole('combobox', { name: 'Search clients', exact: true });

	await addClient.click();
	await searchClients.fill(existing.name);

	await expect(page.getByRole('button', { name: `Create client “${existing.name}”`, exact: true })).toHaveCount(0);

	const retry = page.getByRole('button', { name: 'Try again', exact: true });
	await expect(retry).toBeVisible();

	allowClientList = true;
	const [recovered] = await Promise.all([
		page.waitForResponse(
			(response) =>
				response.request().method() === 'GET' &&
				new URL(response.url()).pathname === contactsPath + '/pagination' &&
				response.ok()
		),
		retry.click()
	]);
	expect((await recovered.json()).items).toContainEqual(existing);
	await addClient.click();
	await searchClients.fill(existing.name);

	const clientOption = page.getByRole('option').filter({ has: page.getByText(existing.name, { exact: true }) });
	await expect(clientOption).toBeVisible();
	await clientOption.click();

	await expect(
		dialog.getByRole('button', { name: 'Change client', exact: true }).getByText(existing.name, { exact: true })
	).toBeVisible();
	await expect(submit).toBeEnabled();

	const [request] = await Promise.all([scopedPost(projectsPath), submit.click()]);
	expect((await request.response())?.status()).toBe(201);
	expect(request.postDataJSON()).toMatchObject({
		name: projectName,
		organizationContactId: existing.id,
		organizationId: fixture.ids.organizationA,
		tenantId: fixture.ids.tenantA
	});
	await expect(dialog).toBeHidden();
	const [projects, clients] = await reloadProjectLists(page);
	expect(projects).toContainEqual(
		expect.objectContaining({ id: projectId, name: projectName, organizationContactId: existing.id })
	);
	expect(clients).toContainEqual(expect.objectContaining(existing));
	const projectLink = main.getByRole('link', { name: projectName, exact: true });
	await expect(projectLink).toHaveAttribute('href', '/projects/' + projectId);
	await expect(
		projectLink.locator('..').getByText(existing.name, { exact: true }).filter({ visible: true })
	).toBeVisible();
	expect(writes.map((write) => write.path)).toEqual([projectsPath]);
});

// cspell:ignore nonbillable
test('creating a project with an explicit nonbillable default keeps that choice after reload', async ({
	page,
	fixture
}) => {
	const name = 'Internal administration';
	const { writes, scopedPost } = await installProjectComposerApi(page, fixture);
	await signInAndVisit(page, fixture, '/projects', {
		scenario: { extraPermissions: ['ORG_PROJECT_ADD', 'ORG_CONTACT_VIEW'] }
	});
	const main = page.getByRole('main');
	await main.getByRole('button', { name: 'Create project', exact: true }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByRole('textbox', { name: 'Project title', exact: true }).fill(name);
	const billable = dialog.getByRole('switch', { name: 'Billable by default', exact: true });
	await expect(billable).not.toBeChecked();
	await billable.focus();
	await page.keyboard.press('Space');
	await expect(billable).toBeChecked();
	await page.keyboard.press('Space');
	await expect(billable).not.toBeChecked();
	expect(writes).toEqual([]);
	const [post] = await Promise.all([
		scopedPost(projectsPath),
		dialog.getByRole('button', { name: 'Create project', exact: true }).click()
	]);
	const expected = {
		name,
		billable: false,
		tenantId: fixture.ids.tenantA,
		organizationId: fixture.ids.organizationA
	};
	expect(post.postDataJSON()).toMatchObject(expected);
	expect((await post.response())?.status()).toBe(201);
	await expect(dialog).toBeHidden();
	const [projects] = await reloadProjectLists(page);
	expect(projects).toContainEqual(expect.objectContaining({ ...expected, id: projectId }));
	await expect(main.getByRole('link', { name, exact: true })).toHaveAttribute('href', '/projects/' + projectId);
	expect(writes.map((write) => write.path)).toEqual([projectsPath]);
});

test('saving a project budget in a different currency keeps the selected currency', async ({ page, fixture }) => {
	const projectName = 'Autumn brochure';
	const { writes, scopedPost } = await installProjectComposerApi(page, fixture);
	const organizationUrl = MOCK_ORIGIN + '/api/organization/' + fixture.ids.organizationA;
	await page.route(
		(url) => url.origin + url.pathname === organizationUrl,
		async (route) => {
			if (route.request().method() !== 'GET') return route.fallback();
			const response = await route.fetch();
			return route.fulfill({ response, json: { ...(await response.json()), currency: 'GBP' } });
		}
	);
	await signInAndVisit(page, fixture, '/projects', {
		scenario: { extraPermissions: ['ORG_PROJECT_ADD', 'ORG_CONTACT_VIEW'] }
	});
	const main = page.getByRole('main');
	await main.getByRole('button', { name: 'Create project', exact: true }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByRole('textbox', { name: 'Project title', exact: true }).fill(projectName);
	await dialog.getByRole('button', { name: 'Budget', exact: true }).click();
	const amount = page.getByRole('spinbutton', { name: 'Amount', exact: true });
	const cost = page.getByRole('radio', { name: /^Cost\b/ });
	await cost.locator('..').click();
	await expect(cost).toBeChecked();
	await expect(page.getByRole('button', { name: 'Currency', exact: true })).toContainText('GBP');
	await page.getByRole('button', { name: 'Currency', exact: true }).click();
	await page
		.getByRole('listbox')
		.getByRole('option', { name: /\bUSD\b/ })
		.click();
	await expect(page.getByRole('button', { name: 'Currency', exact: true })).toContainText('USD');
	await amount.fill('1475');
	await page.getByRole('button', { name: 'Done', exact: true }).click();
	await dialog.getByRole('button', { name: 'Budget', exact: true }).click();
	await expect(page.getByRole('radio', { name: /^Cost\b/ })).toBeChecked();
	await expect(page.getByRole('spinbutton', { name: 'Amount', exact: true })).toHaveValue('1475');
	await expect(page.getByRole('button', { name: 'Currency', exact: true })).toContainText('USD');
	await page.getByRole('button', { name: 'Done', exact: true }).click();
	const expected = {
		name: projectName,
		budget: 1475,
		budgetType: 'cost',
		currency: 'USD',
		organizationId: fixture.ids.organizationA,
		tenantId: fixture.ids.tenantA
	};
	const [request] = await Promise.all([
		scopedPost(projectsPath),
		dialog.getByRole('button', { name: 'Create project', exact: true }).click()
	]);
	expect(request.postDataJSON()).toMatchObject(expected);
	expect((await request.response())?.status()).toBe(201);
	await expect(dialog).toBeHidden();
	const [savedProjects] = await reloadProjectLists(page);
	expect(savedProjects).toContainEqual(expect.objectContaining({ ...expected, id: projectId }));
	await expect(main.getByRole('link', { name: projectName, exact: true })).toHaveAttribute(
		'href',
		'/projects/' + projectId
	);
	expect(writes.map((write) => write.path)).toEqual([projectsPath]);
});

test('creating a cost budget uses the workspace currency', async ({ page, fixture }) => {
	const projectName = 'Spring brochure';
	const { writes, scopedPost } = await installProjectComposerApi(page, fixture);
	const organizationUrl = MOCK_ORIGIN + '/api/organization/' + fixture.ids.organizationA;
	await page.route(
		(url) => url.origin + url.pathname === organizationUrl,
		async (route) => {
			if (route.request().method() !== 'GET') return route.fallback();
			const response = await route.fetch();
			return route.fulfill({ response, json: { ...(await response.json()), currency: 'GBP' } });
		}
	);
	await signInAndVisit(page, fixture, '/projects', {
		scenario: { extraPermissions: ['ORG_PROJECT_ADD', 'ORG_CONTACT_VIEW'] }
	});
	const main = page.getByRole('main');
	await main.getByRole('button', { name: 'Create project', exact: true }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByRole('textbox', { name: 'Project title', exact: true }).fill(projectName);
	await dialog.getByRole('button', { name: 'Budget', exact: true }).click();
	// cspell:ignore spinbutton
	const amount = page.getByRole('spinbutton', { name: 'Amount', exact: true });
	const cost = page.getByRole('radio', { name: /^Cost\b/ });
	await cost.locator('..').click();
	await expect(cost).toBeChecked();
	await expect(page.getByRole('button', { name: 'Currency', exact: true })).toContainText('GBP');
	await amount.fill('1475');
	await page.getByRole('button', { name: 'Done', exact: true }).click();
	const expected = {
		name: projectName,
		budget: 1475,
		budgetType: 'cost',
		currency: 'GBP',
		organizationId: fixture.ids.organizationA,
		tenantId: fixture.ids.tenantA
	};
	const [request] = await Promise.all([
		scopedPost(projectsPath),
		dialog.getByRole('button', { name: 'Create project', exact: true }).click()
	]);
	expect(request.postDataJSON()).toMatchObject(expected);
	expect((await request.response())?.status()).toBe(201);
	await expect(dialog).toBeHidden();
	const [savedProjects] = await reloadProjectLists(page);
	expect(savedProjects).toContainEqual(expect.objectContaining({ ...expected, id: projectId }));
	await expect(main.getByRole('link', { name: projectName, exact: true })).toHaveAttribute(
		'href',
		'/projects/' + projectId
	);
	expect(writes.map((write) => write.path)).toEqual([projectsPath]);
});

test('creating a project with an inline client keeps their association after reload', async ({ page, fixture }) => {
	const clientName = 'Studio North';
	const projectName = 'Winter brochure';
	const { writes, release, scopedPost } = await installProjectComposerApi(page, fixture);
	await signInAndVisit(page, fixture, '/projects', {
		scenario: { extraPermissions: ['ORG_CONTACT_ADD', 'ORG_CONTACT_VIEW', 'ORG_PROJECT_ADD'] }
	});
	const main = page.getByRole('main');
	await main.getByRole('button', { name: 'Create project', exact: true }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByRole('textbox', { name: 'Project title', exact: true }).fill(projectName);
	const submit = dialog.getByRole('button', { name: 'Create project', exact: true });
	await expect(submit).toBeEnabled();
	await dialog.getByRole('button', { name: 'Add client', exact: true }).click();
	await page.getByRole('combobox', { name: 'Search clients', exact: true }).fill(clientName);
	const creating = scopedPost(contactsPath);
	try {
		await page.getByRole('button', { name: `Create client “${clientName}”`, exact: true }).click();
		const request = await creating;
		expect(request.postDataJSON()).toEqual({
			name: clientName,
			primaryEmail: null,
			primaryPhone: null,
			notes: null,
			contactType: 'CLIENT',
			organizationId: fixture.ids.organizationA,
			tenantId: fixture.ids.tenantA
		});
		await expect(submit).toBeDisabled();
		expect(writes.map((write) => write.path)).toEqual([contactsPath]);
	} finally {
		release();
	}
	const clientResponse = await (await creating).response();
	expect(clientResponse?.status()).toBe(201);
	expect(await clientResponse?.json()).toMatchObject({ id: createdClientId, name: clientName });
	await expect(
		dialog.getByRole('button', { name: 'Change client', exact: true }).getByText(clientName, { exact: true })
	).toBeVisible();
	await expect(submit).toBeEnabled();
	const [projectRequest] = await Promise.all([scopedPost(projectsPath), submit.click()]);
	expect(projectRequest.postDataJSON()).toMatchObject({
		name: projectName,
		organizationContactId: createdClientId,
		organizationId: fixture.ids.organizationA,
		tenantId: fixture.ids.tenantA
	});
	expect((await projectRequest.response())?.status()).toBe(201);
	await expect(dialog).toBeHidden();
	const link = main.getByRole('link', { name: projectName, exact: true });
	await expect(link).toHaveAttribute('href', '/projects/' + projectId);
	const [savedProjects, savedClients] = await reloadProjectLists(page);
	expect(savedProjects).toContainEqual(
		expect.objectContaining({ id: projectId, name: projectName, organizationContactId: createdClientId })
	);
	expect(savedClients).toContainEqual(expect.objectContaining({ id: createdClientId, name: clientName }));
	await expect(link).toHaveAttribute('href', '/projects/' + projectId);
	await expect(main.getByText(clientName, { exact: true }).filter({ visible: true }).first()).toBeVisible();
	expect(writes.map((write) => write.path)).toEqual([contactsPath, projectsPath]);
});

test('saving with the client picked while another client is being created keeps the selected client after reload', async ({
	page,
	fixture
}) => {
	const existing = { id: '036840fd-fcc2-4c1c-899c-8a31821f233f', name: 'Acme West', contactType: 'CLIENT' };
	const newName = 'Studio North';
	const projectName = 'Autumn brochure';
	const { writes, release, scopedPost } = await installProjectComposerApi(page, fixture, [existing]);
	await signInAndVisit(page, fixture, '/projects', {
		scenario: { extraPermissions: ['ORG_CONTACT_ADD', 'ORG_CONTACT_VIEW', 'ORG_PROJECT_ADD'] }
	});
	const main = page.getByRole('main');
	await main.getByRole('button', { name: 'Create project', exact: true }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByRole('textbox', { name: 'Project title', exact: true }).fill(projectName);
	const submit = dialog.getByRole('button', { name: 'Create project', exact: true });
	const addClient = dialog.getByRole('button', { name: 'Add client', exact: true });
	const searchClients = page.getByRole('combobox', { name: 'Search clients', exact: true });
	await addClient.click();
	await searchClients.fill(newName);
	const creating = scopedPost(contactsPath);
	try {
		await page.getByRole('button', { name: `Create client “${newName}”`, exact: true }).click();
		const contactRequest = await creating;
		expect(contactRequest.postDataJSON()).toMatchObject({
			name: newName,
			contactType: 'CLIENT',
			organizationId: fixture.ids.organizationA,
			tenantId: fixture.ids.tenantA
		});
		await expect(submit).toBeDisabled();
		await addClient.click();
		await searchClients.fill(existing.name);
		await page
			.getByRole('option')
			.filter({ has: page.getByText(existing.name, { exact: true }) })
			.click();
		await expect(
			dialog.getByRole('button', { name: 'Change client', exact: true }).getByText(existing.name, { exact: true })
		).toBeVisible();
		await expect(submit).toBeEnabled();

		// The project commits while the first client's response is still held.
		const [request] = await Promise.all([scopedPost(projectsPath), submit.click()]);
		expect(request.postDataJSON()).toMatchObject({
			name: projectName,
			organizationContactId: existing.id,
			organizationId: fixture.ids.organizationA,
			tenantId: fixture.ids.tenantA
		});
		const response = await request.response();
		expect(response?.status()).toBe(201);
		expect(await response?.json()).toMatchObject({ id: projectId, organizationContactId: existing.id });
		await expect(dialog).toBeHidden();
	} finally {
		release();
	}
	const late = await (await creating).response();
	expect(late?.status()).toBe(201);
	expect(await late?.json()).toMatchObject({ id: createdClientId, name: newName });

	const [projects, clients] = await reloadProjectLists(page);
	expect(projects).toContainEqual(
		expect.objectContaining({ id: projectId, name: projectName, organizationContactId: existing.id })
	);
	expect(clients).toEqual(
		expect.arrayContaining([
			expect.objectContaining({ id: existing.id, name: existing.name }),
			expect.objectContaining({ id: createdClientId, name: newName })
		])
	);
	const link = main.getByRole('link', { name: projectName, exact: true });
	await expect(link).toHaveAttribute('href', '/projects/' + projectId);
	const row = link.locator('..');
	await expect(row.getByText(existing.name, { exact: true }).filter({ visible: true })).toBeVisible();
	await expect(row.getByText(newName, { exact: true })).toHaveCount(0);
	expect(writes.map((write) => write.path)).toEqual([contactsPath, projectsPath]);
});

test('archives selected active projects from search', async ({ page, fixture }) => {
	const api = await installProjectApi(page, fixture);
	await signInAndVisit(page, fixture, '/projects');

	const search = page.getByPlaceholder('Search projects');
	await expect(page.locator('main').getByRole('link', { name: 'Office support' })).toBeVisible();
	await search.fill('Launch');

	const main = page.locator('main');
	await expect(main.getByRole('link', { name: 'Launch design' })).toBeVisible();
	await expect(main.getByRole('link', { name: 'Launch rollout' })).toBeVisible();
	await expect(main.getByRole('link', { name: 'Office support' })).toHaveCount(0);

	await page.getByRole('checkbox', { name: 'Select all projects' }).check();

	const toolbar = page.getByRole('toolbar', { name: '2 projects selected' });
	await expect(toolbar).toBeVisible();
	await toolbar.getByRole('button', { name: 'Archive' }).click();

	const dialog = page.getByRole('dialog');
	await expect(dialog).toBeVisible();
	await expect(dialog.getByText('Launch design', { exact: true })).toBeVisible();
	await expect(dialog.getByText('Launch rollout', { exact: true })).toBeVisible();
	await expect(dialog.getByText('Office support', { exact: true })).toHaveCount(0);
	await dialog.getByRole('button', { name: 'Archive 2 projects' }).click();

	await expect.poll(() => api.putRequests.length).toBe(2);

	const expectedPaths = [IDs.design, IDs.rollout].map((id) => `/api/organization-projects/${id}`).sort();
	const paths = api.putRequests.map((request) => new URL(request.url).pathname).sort();
	expect(paths).toEqual(expectedPaths);
	api.putRequests.forEach((request) => {
		expect(request.body).toMatchObject({ isArchived: true, isActive: false });
		expect(request.body.archivedAt).toEqual(expect.any(String));
		expect(Number.isFinite(Date.parse(String(request.body.archivedAt)))).toBe(true);
	});

	await expect(dialog).toBeHidden();
	await search.fill('');
	await expect(main.getByRole('link', { name: /Launch design|Launch rollout/ })).toHaveCount(0);
	await expect(main.getByRole('link', { name: 'Office support' })).toBeVisible();

	await page.getByRole('tab', { name: /Archived/ }).click();
	await expect(page).toHaveURL(/[?&]archived=true/);
	await page.reload({ waitUntil: 'domcontentloaded' });

	await expect(main.getByRole('link', { name: 'Launch design' })).toBeVisible();
	await expect(main.getByRole('link', { name: 'Launch rollout' })).toBeVisible();
	await expect(main.getByRole('link', { name: 'Office support' })).toHaveCount(0);
	await page.getByRole('tab', { name: /^Active/ }).click();
	await expect(main.getByRole('link', { name: 'Office support' })).toBeVisible();
	await expect(main.getByRole('link', { name: /Launch design|Launch rollout/ })).toHaveCount(0);
	expect(api.putRequests).toHaveLength(2);
});

test('retrying a partial restore restores only the remaining archived project', async ({ page, fixture }) => {
	const api = await installProjectApi(page, fixture);
	for (const item of api.projects.values()) {
		Object.assign(item, { isArchived: true, isActive: false, archivedAt: '2025-01-15T12:00:00Z' });
	}
	const basePath = '/api/organization-projects/';
	let refuseRollout = true;
	await page.route(
		(url) => url.origin === MOCK_ORIGIN && url.pathname === basePath + IDs.rollout,
		async (route) => {
			if (!refuseRollout || route.request().method() !== 'PUT') return route.fallback();
			refuseRollout = false;
			return route.fulfill({ status: 422, headers: CORS, json: { message: 'Project could not be restored' } });
		}
	);
	const writes: Array<{ path: string; method: string; body: unknown; status: number }> = [];
	page.on('response', (response) => {
		const url = new URL(response.url());
		const request = response.request();
		if (
			url.origin === MOCK_ORIGIN &&
			url.pathname.startsWith(basePath) &&
			['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method())
		) {
			writes.push({
				path: url.pathname,
				method: request.method(),
				body: request.postDataJSON(),
				status: response.status()
			});
		}
	});
	await signInAndVisit(page, fixture, '/projects');
	const main = page.locator('main');
	const search = page.getByPlaceholder('Search projects');
	const projectLink = (id: string) => main.locator(`a[href="/projects/${id}"]`);
	await page.getByRole('tab', { name: /Archived/ }).click();
	await expect(projectLink(IDs.office)).toContainText('Office support');
	await search.fill('Launch');
	await expect(projectLink(IDs.design)).toContainText('Launch design');
	await expect(projectLink(IDs.rollout)).toContainText('Launch rollout');
	await expect(projectLink(IDs.office)).toHaveCount(0);
	await page.getByRole('checkbox', { name: 'Select all projects' }).check();
	await page
		.getByRole('toolbar', { name: '2 projects selected' })
		.getByRole('button', { name: 'Restore', exact: true })
		.click();
	const dialog = page.getByRole('dialog');
	await dialog.getByRole('button', { name: 'Restore 2 projects', exact: true }).click();
	await expect(dialog.getByText('Some projects could not be restored. Try again.', { exact: true })).toBeVisible();
	await expect(dialog.getByText('Launch rollout', { exact: true })).toBeVisible();
	await expect(dialog.getByText('Launch design', { exact: true })).toHaveCount(0);
	const body = {
		isArchived: false,
		isActive: true,
		archivedAt: null,
		organizationId: fixture.ids.organizationA,
		tenantId: fixture.ids.tenantA
	};
	const attempt = (id: string, status: number) => ({ path: basePath + id, method: 'PUT', body, status });
	expect(writes).toHaveLength(2);
	expect(writes).toEqual(expect.arrayContaining([attempt(IDs.design, 200), attempt(IDs.rollout, 422)]));
	await dialog.getByRole('button', { name: 'Restore 1 project', exact: true }).click();
	await expect(dialog).toHaveCount(0);
	expect(writes.slice(2)).toEqual([attempt(IDs.rollout, 200)]);

	await search.fill('');
	await expect(projectLink(IDs.office)).toBeVisible();
	await page.reload();
	await expect(page.getByRole('tab', { name: /Archived/ })).toHaveAttribute('aria-selected', 'true');
	await expect(projectLink(IDs.office)).toBeVisible();
	await expect(projectLink(IDs.design)).toHaveCount(0);
	await expect(projectLink(IDs.rollout)).toHaveCount(0);
	await page.getByRole('tab', { name: /^Active/ }).click();
	await expect(projectLink(IDs.design)).toBeVisible();
	await expect(projectLink(IDs.rollout)).toBeVisible();
	await expect(projectLink(IDs.office)).toHaveCount(0);
	expect(writes).toHaveLength(3);
});

test('sorts project grid by start date and keeps undated last', async ({ page, fixture }) => {
	const { projects, putRequests } = await installProjectApi(page, fixture);
	projects.get(IDs.design)!.startDate = '2026-01-10T12:00:00.000Z';
	projects.get(IDs.rollout)!.startDate = '2026-02-10T12:00:00.000Z';
	await signInAndVisit(page, fixture, '/projects');
	const design = { name: 'Launch design', href: `/projects/${IDs.design}` };
	const rollout = { name: 'Launch rollout', href: `/projects/${IDs.rollout}` };
	const office = { name: 'Office support', href: `/projects/${IDs.office}` };
	const display = page.getByRole('button', { name: 'Display' });
	const assertOrder = async (expected: { name: string; href: string }[]) => {
		const cards = page.locator('main').locator('article');
		await expect(cards).toHaveCount(3);
		for (let i = 0; i < expected.length; i += 1) {
			const link = cards.nth(i).locator('header').getByRole('link', { name: expected[i].name, exact: true });
			await expect(link).toBeVisible();
			await expect(link).toHaveAttribute('href', expected[i].href);
		}
	};
	await display.click();
	await page.getByRole('tablist', { name: 'View' }).getByRole('tab', { name: 'Grid' }).click();
	await page.getByText('Ordering', { exact: true }).locator('..').getByRole('combobox').click();
	await page.getByRole('option', { name: 'Start date', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Ascending', exact: true })).toBeVisible();
	await page.keyboard.press('Escape');
	await assertOrder([design, rollout, office]);
	await display.click();
	await page.getByRole('button', { name: 'Ascending', exact: true }).click();
	await page.keyboard.press('Escape');
	await assertOrder([rollout, design, office]);
	await page.reload({ waitUntil: 'domcontentloaded' });
	await assertOrder([rollout, design, office]);
	await display.click();
	await expect(page.getByRole('button', { name: 'Descending', exact: true })).toBeVisible();
	expect(putRequests).toHaveLength(0);
});

test('keeps the project grid and descending name order when returning to the list', async ({ page, fixture }) => {
	await installProjectApi(page, fixture);
	await signInAndVisit(page, fixture, '/projects');

	const main = page.locator('main');
	const display = page.getByRole('button', { name: 'Display' });
	const viewTabs = page.getByRole('tablist', { name: 'View' });
	const listTab = viewTabs.getByRole('tab', { name: 'List' });
	const gridTab = viewTabs.getByRole('tab', { name: 'Grid' });

	const reversedProjects = [
		{ href: `/projects/${IDs.office}`, name: 'Office support' },
		{ href: `/projects/${IDs.rollout}`, name: 'Launch rollout' },
		{ href: `/projects/${IDs.design}`, name: 'Launch design' }
	];

	const expectCardOrder = async () => {
		const cards = main.locator('article');
		await expect(cards).toHaveCount(reversedProjects.length);

		for (let i = 0; i < reversedProjects.length; i += 1) {
			const link = cards
				.nth(i)
				.locator('header')
				.getByRole('link', { name: reversedProjects[i].name, exact: true });
			await expect(link).toHaveText(reversedProjects[i].name);
			await expect(link).toHaveAttribute('href', reversedProjects[i].href);
		}
	};

	await display.click();
	await gridTab.click();

	await expect(gridTab).toHaveAttribute('aria-selected', 'true');
	await expect(listTab).toHaveAttribute('aria-selected', 'false');

	await page.getByRole('button', { name: 'Ascending', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Descending', exact: true })).toBeVisible();
	await page.keyboard.press('Escape');
	await expectCardOrder();

	await page.reload({ waitUntil: 'domcontentloaded' });
	await expectCardOrder();
	await display.click();
	await expect(gridTab).toHaveAttribute('aria-selected', 'true');
	await expect(page.getByRole('button', { name: 'Descending', exact: true })).toBeVisible();

	await listTab.click();

	await expect(listTab).toHaveAttribute('aria-selected', 'true');
	await expect(gridTab).toHaveAttribute('aria-selected', 'false');

	await page.keyboard.press('Escape');
	await expect(main.getByRole('checkbox', { name: 'Select all projects' })).toBeVisible();
	const listLinks = main.getByRole('link', { name: /Launch design|Launch rollout|Office support/ });
	await expect(listLinks).toHaveCount(reversedProjects.length);

	for (let i = 0; i < reversedProjects.length; i += 1) {
		const link = listLinks.nth(i);
		await expect(link).toHaveAttribute('href', reversedProjects[i].href);
		await expect(link).toContainText(reversedProjects[i].name);
	}
});

test('a manager creates a private project and sees its private listing after reload', async ({ page, fixture }) => {
	const name = 'Internal audit';
	const privateHint = 'Listed only to its members and managers, and to admins.';
	const { writes, scopedPost } = await installProjectComposerApi(page, fixture);
	const organizationUrl = MOCK_ORIGIN + '/api/organization/' + fixture.ids.organizationA;
	await page.route(
		(url) => url.origin + url.pathname === organizationUrl,
		async (route) => {
			if (route.request().method() !== 'GET') return route.fallback();
			const response = await route.fetch();
			return route.fulfill({ response, json: { ...(await response.json()), enforcePrivateProjects: true } });
		}
	);
	await signInAndVisit(page, fixture, '/projects', {
		scenario: { extraPermissions: ['ORG_PROJECT_ADD', 'ORG_CONTACT_VIEW'] }
	});
	const main = page.getByRole('main');
	await main.getByRole('button', { name: 'Create project', exact: true }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByRole('textbox', { name: 'Project title', exact: true }).fill(name);
	const visibility = dialog.getByRole('group', { name: 'Visibility', exact: true });
	const everyone = visibility.getByRole('radio', { name: /^Everyone in the organization/ });
	const members = visibility.getByRole('radio', { name: /^Members and managers only/ });
	await expect(everyone).toBeChecked();
	await members.focus();
	await members.press('Space');
	await expect(members).toBeChecked();
	await expect(everyone).not.toBeChecked();
	expect(writes).toEqual([]);
	const [request] = await Promise.all([
		scopedPost(projectsPath),
		dialog.getByRole('button', { name: 'Create project', exact: true }).click()
	]);
	const expected = { name, public: false, tenantId: fixture.ids.tenantA, organizationId: fixture.ids.organizationA };
	expect(request.postDataJSON()).toMatchObject(expected);
	const response = await request.response();
	expect(response?.status()).toBe(201);
	expect(await response?.json()).toMatchObject({ ...expected, id: projectId });
	await expect(dialog).toBeHidden();
	const [projects] = await reloadProjectLists(page);
	expect(projects).toContainEqual(expect.objectContaining({ ...expected, id: projectId }));
	expect(projects).toContainEqual(expect.objectContaining({ id: IDs.design, name: 'Launch design', public: true }));
	const privateLink = main.locator('a[href="/projects/' + projectId + '"]');
	const publicLink = main.locator('a[href="/projects/' + IDs.design + '"]');
	await expect(privateLink).toContainText(name);
	await expect(privateLink.getByRole('img', { name: privateHint, exact: true })).toBeVisible();
	await expect(publicLink).toContainText('Launch design');
	await expect(publicLink.getByRole('img', { name: privateHint, exact: true })).toHaveCount(0);
	expect(writes.map((write) => write.path)).toEqual([projectsPath]);
});
