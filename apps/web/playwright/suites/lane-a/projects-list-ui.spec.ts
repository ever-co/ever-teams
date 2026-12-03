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

	return { putRequests };
};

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
