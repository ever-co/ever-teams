import { readFile } from 'node:fs/promises';
import { expect, test, type Page, type BootstrapFixture } from '../../fixtures';
import { signInAndVisit } from '../../helpers';
import { APP_ORIGIN, MOCK_ORIGIN } from '../../test-servers';

const PAGE_SIZE = 50;
const LIVE_READ_PAGE_SIZE = 100;

const paidInvoices = Array.from({ length: PAGE_SIZE }, (_, index) => ({
	id: `paid-${index + 1}`,
	invoiceNumber: 1000 + index,
	invoiceDate: '2025-01-15T12:00:00.000Z',
	dueDate: '2025-02-14T00:00:00.000Z',
	currency: 'USD',
	totalValue: 119 + index,
	alreadyPaid: 119 + index,
	amountDue: 0,
	status: 'FULLY_PAID',
	toContactId: `client-paid-${index + 1}`,
	toContact: { id: `client-paid-${index + 1}`, name: `Paid Client ${index + 1}` },
	isArchived: false,
	isEstimate: false
}));

const overdue = {
	id: 'invoice-overdue-sent',
	invoiceNumber: 900,
	invoiceDate: '2020-01-01T00:00:00.000Z',
	dueDate: '2020-03-01T00:00:00.000Z',
	currency: 'USD',
	totalValue: 120,
	alreadyPaid: 0,
	amountDue: 120,
	status: 'SENT',
	toContactId: 'client-overdue',
	toContact: { id: 'client-overdue', name: 'Overdue Client Ltd' },
	isArchived: false,
	isEstimate: false
};

const futureOpen = {
	id: 'invoice-open-future',
	invoiceNumber: 901,
	invoiceDate: '2020-01-02T00:00:00.000Z',
	dueDate: '2099-01-01T00:00:00.000Z',
	currency: 'USD',
	totalValue: 420,
	alreadyPaid: 0,
	amountDue: 420,
	status: 'SENT',
	toContactId: 'client-future',
	toContact: { id: 'client-future', name: 'Future Open LLC' },
	isArchived: false,
	isEstimate: false
};

const allInvoices = [...paidInvoices, futureOpen, overdue];

type LedgerInvoice = Omit<(typeof allInvoices)[number], 'invoiceNumber'> & { invoiceNumber: number | null };

async function serveInvoiceDetail(page: Page, fixture: BootstrapFixture, target: LedgerInvoice) {
	const detailPath = '/api/invoices/' + target.id;
	await page.route(
		(url) => url.origin === MOCK_ORIGIN && url.pathname === detailPath,
		async (route) => {
			const headers = {
				'access-control-allow-origin': APP_ORIGIN,
				'access-control-allow-credentials': 'true',
				'access-control-allow-methods': 'GET, OPTIONS',
				'access-control-allow-headers':
					'authorization,content-type,tenant-id,organization-id,organization-team-id'
			};
			if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
			if (route.request().method() !== 'GET') return route.fallback();
			return route.fulfill({
				status: 200,
				headers,
				json: {
					...target,
					tenantId: fixture.ids.tenantA,
					organizationId: fixture.ids.organizationA,
					updatedAt: '2026-01-05T09:00:00.000Z',
					invoiceItems: [],
					terms: '',
					invoiceType: 'BY_PROJECT_HOURS'
				}
			});
		}
	);
}

async function serveInvoices(page: Page, fixture: BootstrapFixture, invoices: LedgerInvoice[]) {
	const calls: Array<{ page: number; take: number; status: string | null }> = [];
	const cors = {
		'Access-Control-Allow-Origin': APP_ORIGIN,
		'Access-Control-Allow-Credentials': 'true'
	};

	await page.route(
		(url) => url.origin === MOCK_ORIGIN && url.pathname === '/api/invoices/pagination',
		async (route) => {
			const request = route.request();
			if (request.method() === 'OPTIONS') {
				return route.fulfill({
					status: 204,
					headers: {
						...cors,
						'Access-Control-Allow-Methods': 'GET, OPTIONS',
						'Access-Control-Allow-Headers':
							'authorization,content-type,tenant-id,organization-id,organization-team-id'
					}
				});
			}

			if (request.method() !== 'GET') {
				return route.fulfill({ status: 405, body: '', headers: cors });
			}

			const query = new URLSearchParams(new URL(request.url()).search);
			const requestedPage = Number(query.get('skip') ?? '1');
			const take = Number(query.get('take') ?? '0');
			const status = query.get('where[status]');
			calls.push({ page: requestedPage, take, status });
			if (
				query.get('where[tenantId]') !== fixture.ids.tenantA ||
				query.get('where[organizationId]') !== fixture.ids.organizationA
			) {
				return route.fulfill({ status: 400, headers: cors, json: { message: 'Unexpected invoice scope' } });
			}

			if (!Number.isInteger(requestedPage) || requestedPage < 1 || !Number.isInteger(take) || take < 1) {
				return route.fulfill({ status: 400, body: '{}', headers: cors });
			}

			const source = status ? invoices.filter((invoice) => status === invoice.status) : invoices;
			const start = (requestedPage - 1) * take;

			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ items: source.slice(start, start + take), total: source.length }),
				headers: { ...cors, 'Access-Control-Allow-Methods': 'GET, OPTIONS' }
			});
		}
	);

	return calls;
}

test.describe('Invoice ledger on a phone', () => {
	test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
	test('returning from an invoice on a phone restores the overdue ledger filter', async ({ page, fixture }) => {
		const target = { ...overdue, id: '797e867f-7973-4580-827f-727540404040' };
		const detailPath = '/api/invoices/' + target.id;
		await serveInvoices(page, fixture, [target, futureOpen]);
		await serveInvoiceDetail(page, fixture, target);
		const writes: string[] = [];
		page.on('request', (req) => {
			const url = new URL(req.url());
			if (
				url.origin === MOCK_ORIGIN &&
				url.pathname.startsWith('/api/invoices') &&
				['PUT', 'POST', 'DELETE', 'PATCH'].includes(req.method())
			)
				writes.push(req.method() + ' ' + url.pathname);
		});
		await signInAndVisit(page, fixture, '/invoices', { scenario: { extraPermissions: ['INVOICES_VIEW'] } });
		const tab = page.getByRole('tab', { name: /^Overdue/ });
		const invoiceLink = (id: string) => page.getByRole('listitem').locator('a[href="/invoices/' + id + '"]');
		await expect(invoiceLink(futureOpen.id)).toBeVisible();
		await tab.tap();
		await expect(tab).toHaveAttribute('aria-selected', 'true');
		await expect(invoiceLink(futureOpen.id)).toHaveCount(0);
		const [detail] = await Promise.all([
			page.waitForResponse(
				(r) =>
					r.request().method() === 'GET' &&
					new URL(r.url()).origin + new URL(r.url()).pathname === MOCK_ORIGIN + detailPath
			),
			invoiceLink(target.id).tap()
		]);
		expect(detail.ok()).toBe(true);
		expect(await detail.json()).toMatchObject({ id: target.id, invoiceNumber: target.invoiceNumber });
		await expect(page.getByRole('heading', { level: 1 })).toContainText(String(target.invoiceNumber));
		await expect(page.getByRole('link', { name: target.toContact.name, exact: true }).first()).toHaveAttribute(
			'href',
			'/clients/' + target.toContactId
		);
		await page.goBack({ waitUntil: 'domcontentloaded' });
		await expect(page).toHaveURL(/[?&]standing=overdue/);
		await expect(tab).toHaveAttribute('aria-selected', 'true');
		await expect(invoiceLink(target.id)).toBeVisible();
		await expect(invoiceLink(futureOpen.id)).toHaveCount(0);
		expect(writes).toEqual([]);
	});

	test('downloads the selected invoice from its row menu on a phone', async ({ page, fixture }) => {
		const other = { ...futureOpen, status: 'VOID' };
		const downloadPath = '/api/invoices/download/' + overdue.id;
		// One-page PDF headed “Invoice 900 copy.”
		const pdf = Buffer.from(
			'JVBERi0xLjQKMSAwIG9iago8PCAvVHlwZSAvQ2F0YWxvZyAvUGFnZXMgMiAwIFIgPj4KZW5kb2JqCjIgMCBvYmoKPDwgL1R5cGUgL1BhZ2VzIC9Db3VudCAxIC9LaWRzIFszIDAgUl0gPj4KZW5kb2JqCjMgMCBvYmoKPDwgL1R5cGUgL1BhZ2UgL1BhcmVudCAyIDAgUiAvTWVkaWFCb3ggWzAgMCAxODAgODBdIC9SZXNvdXJjZXMgPDwgL0ZvbnQgPDwgL0YxIDQgMCBSID4+ID4+IC9Db250ZW50cyA1IDAgUiA+PgplbmRvYmoKNCAwIG9iago8PCAvVHlwZSAvRm9udCAvU3VidHlwZSAvVHlwZTEgL0Jhc2VGb250IC9IZWx2ZXRpY2EgPj4KZW5kb2JqCjUgMCBvYmoKPDwgL0xlbmd0aCA0OCA+PgpzdHJlYW0KQlQgL0YxIDEyIFRmIDEyIDYwIFRkIChJbnZvaWNlIDkwMCBjb3B5LikgVGogRVQKZW5kc3RyZWFtCmVuZG9iagp4cmVmCjAgNgowMDAwMDAwMDAwIDY1NTM1IGYgCjAwMDAwMDAwMDkgMDAwMDAgbiAKMDAwMDAwMDA1OCAwMDAwMCBuIAowMDAwMDAwMTE1IDAwMDAwIG4gCjAwMDAwMDAyNDAgMDAwMDAgbiAKMDAwMDAwMDMxMCAwMDAwMCBuIAp0cmFpbGVyCjw8IC9TaXplIDYgL1Jvb3QgMSAwIFIgPj4Kc3RhcnR4cmVmCjQwNwolJUVPRgo=',
			'base64'
		);
		const reads: string[] = [];
		const writes: string[] = [];
		page.on('request', (req) => {
			const url = new URL(req.url());
			if (url.origin !== MOCK_ORIGIN || !url.pathname.startsWith('/api/invoices/')) return;
			if (req.method() === 'GET' && url.pathname.startsWith('/api/invoices/download/')) reads.push(url.pathname);
			if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method()))
				writes.push(req.method() + ' ' + url.pathname);
		});
		await page.route(
			(url) => url.origin === MOCK_ORIGIN && url.pathname === downloadPath,
			async (route) => {
				const headers = {
					'Access-Control-Allow-Origin': APP_ORIGIN,
					'Access-Control-Allow-Credentials': 'true',
					'Access-Control-Allow-Methods': 'GET, OPTIONS',
					'Access-Control-Allow-Headers':
						'authorization,content-type,tenant-id,organization-id,organization-team-id'
				};
				if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
				if (route.request().method() !== 'GET') return route.fallback();
				return route.fulfill({ status: 200, headers, contentType: 'application/pdf', body: pdf });
			}
		);
		await serveInvoices(page, fixture, [overdue, other]);
		await signInAndVisit(page, fixture, '/invoices', {
			scenario: { extraPermissions: ['INVOICES_VIEW', 'INVOICES_EDIT'] }
		});
		const row = (id: string) =>
			page.getByRole('listitem').filter({ has: page.locator(`a[href="/invoices/${id}"]`) });
		const selected = row(overdue.id);
		const sibling = row(other.id);
		const direct = sibling.getByRole('button', {
			name: 'Download invoice ' + other.invoiceNumber + ' as a PDF',
			exact: true
		});
		await expect(direct).toBeVisible();
		await expect(sibling.getByRole('button')).toHaveCount(1);
		await expect(selected.getByRole('button')).toHaveCount(1);
		await selected.getByRole('button', { name: 'Actions for invoice ' + overdue.invoiceNumber, exact: true }).tap();
		const item = page.getByRole('menuitem', { name: 'Download PDF', exact: true });
		const [download, response] = await Promise.all([
			page.waitForEvent('download'),
			page.waitForResponse((res) => res.request().method() === 'GET' && res.url() === MOCK_ORIGIN + downloadPath),
			item.tap()
		]);
		expect(response.status()).toBe(200);
		expect(response.headers()['content-type']).toContain('application/pdf');
		expect(download.suggestedFilename()).toBe('invoice-' + overdue.invoiceNumber + '.pdf');
		const path = await download.path();
		if (!path) throw new Error('The downloaded invoice has no local file');
		expect(await readFile(path)).toEqual(pdf);
		expect(reads).toEqual([downloadPath]);
		expect(writes).toEqual([]);
		await expect(page).toHaveURL(APP_ORIGIN + '/invoices');
		await expect(selected).toBeVisible();
		await expect(direct).toBeVisible();
	});
});

test.describe('an invoice ledger viewed outside the workspace time zone', () => {
	test.use({ timezoneId: 'Europe/Madrid' });

	test('an open invoice becomes overdue when the workspace day changes while the ledger stays open', async ({
		page,
		fixture
	}) => {
		const invoiceWrites: string[] = [];
		page.on('request', (request) => {
			const url = new URL(request.url());
			if (
				url.origin === MOCK_ORIGIN &&
				url.pathname.startsWith('/api/invoices') &&
				!['GET', 'OPTIONS'].includes(request.method())
			) {
				invoiceWrites.push(`${request.method()} ${url.pathname}`);
			}
		});

		const dueToday = {
			...overdue,
			id: 'invoice-due-today',
			invoiceNumber: 902,
			invoiceDate: '2027-01-14T12:00:00.000Z',
			dueDate: '2027-01-15T00:00:00.000Z',
			toContactId: 'client-due-today',
			toContact: { id: 'client-due-today', name: 'Acme Studio' }
		};
		const orgUrl = MOCK_ORIGIN + '/api/organization/' + fixture.ids.organizationA;
		await page.route(
			(url) => url.origin + url.pathname === orgUrl,
			async (route) => {
				if (route.request().method() !== 'GET') return route.fallback();

				const response = await route.fetch();
				const organization = await response.json();
				return route.fulfill({ response, json: { ...organization, timeZone: 'Asia/Tokyo' } });
			}
		);

		await serveInvoices(page, fixture, [futureOpen, dueToday]);

		await page.clock.install({ time: new Date('2027-01-15T14:45:00.000Z') });
		const orgRead = page.waitForResponse(
			(response) =>
				response.request().method() === 'GET' &&
				response.request().frame() === page.mainFrame() &&
				response.url().split('?')[0] === orgUrl &&
				response.status() === 200
		);
		await signInAndVisit(page, fixture, '/invoices', {
			scenario: { extraPermissions: ['INVOICES_VIEW'] },
			requireShell: false
		});
		expect(await (await orgRead).json()).toMatchObject({ id: fixture.ids.organizationA, timeZone: 'Asia/Tokyo' });

		const tabs = page.getByRole('tablist', { name: 'Invoices to show' });
		const rowOf = (id: string) => page.locator('li', { has: page.locator(`a[href="/invoices/${id}"]`) });
		const dueRow = rowOf(dueToday.id);
		const futureRow = rowOf(futureOpen.id);
		const openTab = tabs.getByRole('tab', { name: /^Open/ });

		await expect(openTab).toBeVisible();
		await openTab.click();
		await expect(openTab).toHaveAttribute('aria-selected', 'true');

		await expect(dueRow).toBeVisible();
		await expect(dueRow).toContainText('Acme Studio');
		await expect(futureRow).toBeVisible();

		const browserDay = () => page.evaluate(() => new Intl.DateTimeFormat('en-CA').format(new Date()));
		expect(await browserDay()).toBe('2027-01-15');
		const documentRequests: string[] = [];
		page.on('request', (request) => {
			if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
				documentRequests.push(request.url());
			}
		});

		// Tokyo crosses midnight while the browser is still on January 15.
		await page.clock.fastForward(20 * 60_000);
		expect(await browserDay()).toBe('2027-01-15');
		await expect(openTab).toHaveAttribute('aria-selected', 'true');
		await expect(futureRow).toBeVisible();
		await expect(dueRow).toHaveCount(0);
		expect(documentRequests).toEqual([]);

		await tabs.getByRole('tab', { name: /^Overdue/ }).click();
		await expect(tabs.getByRole('tab', { name: /^Overdue/ })).toHaveAttribute('aria-selected', 'true');

		await expect(dueRow).toBeVisible();
		await expect(dueRow).toContainText('Acme Studio');
		await expect(dueRow.getByText('Overdue', { exact: true })).toBeVisible();
		await expect(futureRow).toHaveCount(0);

		const reloadedRead = page
			.waitForEvent('framenavigated', (frame) => frame === page.mainFrame())
			.then(() =>
				page.waitForRequest((request) => {
					const url = new URL(request.url());
					const status = url.searchParams.get('where[status]');
					return (
						request.frame() === page.mainFrame() &&
						request.method() === 'GET' &&
						url.origin === MOCK_ORIGIN &&
						url.pathname === '/api/invoices/pagination' &&
						url.searchParams.get('where[organizationId]') === fixture.ids.organizationA &&
						(status === null || status === 'SENT')
					);
				})
			);
		await page.reload({ waitUntil: 'domcontentloaded' });
		const ledger = await (await reloadedRead).response();
		expect(ledger?.ok()).toBe(true);
		expect((await ledger!.json()).items).toEqual(
			expect.arrayContaining([expect.objectContaining(dueToday), expect.objectContaining(futureOpen)])
		);
		await expect(dueRow.getByText('Overdue', { exact: true })).toBeVisible();
		expect(invoiceWrites).toEqual([]);
		// The reloaded shell can still be fetching the organization when the ledger rows first paint.
		await page.unrouteAll({ behavior: 'wait' });
	});
});

test('finds an overdue invoice beyond the first ledger page and keeps the filter on reload', async ({
	page,
	fixture
}) => {
	const calls = await serveInvoices(page, fixture, allInvoices);
	await signInAndVisit(page, fixture, '/invoices', { scenario: { extraPermissions: ['INVOICES_VIEW'] } });

	const tabs = page.getByRole('tablist', { name: 'Invoices to show' });
	const rowOf = (id: string) => page.locator('li', { has: page.locator(`a[href="/invoices/${id}"]`) });
	const overdueRow = rowOf(overdue.id);

	await expect(tabs.getByRole('tab', { name: /^All/ })).toBeVisible();
	await expect(rowOf(paidInvoices[0].id)).toBeVisible();
	await expect(overdueRow).toHaveCount(0);
	await tabs.getByRole('tab', { name: /^Overdue/ }).click();

	await expect(tabs.getByRole('tab', { name: /^Overdue/ })).toHaveAttribute('aria-selected', 'true');
	await expect(page).toHaveURL(/[?&]standing=overdue/);
	await expect(overdueRow).toBeVisible();
	await expect(overdueRow).toContainText('Overdue Client Ltd');
	await expect(overdueRow.getByText(/^\$120(?:\.00)?$/)).toBeVisible();
	await expect(overdueRow.getByText('Overdue', { exact: true })).toBeVisible();
	await expect(rowOf(paidInvoices[0].id)).toHaveCount(0);
	await expect(rowOf(futureOpen.id)).toHaveCount(0);
	expect(calls).toContainEqual({ page: 1, take: PAGE_SIZE, status: null });
	expect(calls).toContainEqual({ page: 1, take: LIVE_READ_PAGE_SIZE, status: 'SENT' });
	expect(calls.some((call) => !call.status && call.page > 1)).toBe(false);
	await page.reload({ waitUntil: 'domcontentloaded' });

	await expect(tabs.getByRole('tab', { name: /^Overdue/ })).toHaveAttribute('aria-selected', 'true');
	await expect(page).toHaveURL(/[?&]standing=overdue/);
	await expect(overdueRow).toBeVisible();

	await tabs.getByRole('tab', { name: /^All/ }).click();

	await expect(tabs.getByRole('tab', { name: /^All/ })).toHaveAttribute('aria-selected', 'true');
	await expect(page).not.toHaveURL(/[?&]standing=overdue/);
	await expect(overdueRow).toHaveCount(0);
	await expect(rowOf(paidInvoices[0].id)).toBeVisible();
});

test('shows the monthly billed totals once the last January invoice loads', async ({ page, fixture }) => {
	const paid = paidInvoices.slice(0, 48).map((invoice) => ({ ...invoice, totalValue: 10, alreadyPaid: 10 }));
	const draft = { ...paidInvoices[48], status: 'DRAFT', totalValue: 900, alreadyPaid: 0, amountDue: 900 };
	const voided = { ...paidInvoices[49], status: 'VOID', totalValue: 800, alreadyPaid: 0, amountDue: 0 };
	const older = {
		...paidInvoices[0],
		id: 'older-euro-invoice',
		invoiceNumber: 900,
		invoiceDate: '2025-01-01T12:00:00.000Z',
		currency: 'EUR',
		totalValue: 20,
		alreadyPaid: 20
	};
	const calls = await serveInvoices(page, fixture, [...paid, draft, voided, older]);

	await signInAndVisit(page, fixture, '/invoices', { scenario: { extraPermissions: ['INVOICES_VIEW'] } });
	const january = page.getByRole('region', { name: 'January 2025', exact: true });
	const heading = january.getByRole('heading', { level: 2 });
	const totals = january.locator('h2 + span');
	const rows = january.getByRole('listitem');
	await expect(rows).toHaveCount(50);
	await expect(heading).toHaveText('January 2025');
	await expect(totals).toHaveCount(0);

	await page.getByRole('button', { name: 'Show more invoices' }).click();
	await expect(rows).toHaveCount(51);
	expect(calls.filter((call) => call.page === 2)).toEqual([{ page: 2, take: PAGE_SIZE, status: null }]);
	await expect(heading.getByText('51 invoices', { exact: true })).toBeVisible();
	await expect(totals).toHaveText('$480.00 · €20.00');
	await expect(january.locator('a[href="/invoices/older-euro-invoice"]')).toBeVisible();
});

test('loads an older void invoice and retains the first page when showing all invoices', async ({ page, fixture }) => {
	const invoices = [
		...paidInvoices.slice(0, 49),
		{
			...paidInvoices[49],
			id: 'void-first-page',
			invoiceNumber: 801,
			toContactId: 'void-first-page-contact',
			toContact: {
				id: 'void-first-page-contact',
				name: 'Dedicated Void Contact Alpha'
			},
			status: 'VOID',
			alreadyPaid: 0
		},
		{
			...paidInvoices[0],
			id: 'void-second-page',
			invoiceNumber: 701,
			invoiceDate: '2020-01-01T00:00:00.000Z',
			toContactId: 'void-second-page-contact',
			toContact: {
				id: 'void-second-page-contact',
				name: 'Dedicated Void Contact Bravo'
			},
			status: 'VOID',
			alreadyPaid: 0
		}
	];

	const calls = await serveInvoices(page, fixture, invoices);

	await signInAndVisit(page, fixture, '/invoices', {
		scenario: { extraPermissions: ['INVOICES_VIEW'] }
	});

	const tabs = page.getByRole('tablist', { name: 'Invoices to show' });
	const invoiceRows = page.locator('li a[href^="/invoices/"]');
	const loadedOnlyDisclosure = page.getByText(/Among the 50 latest invoices\. Show more to look further back\./);
	const showMoreButton = page.getByRole('button', { name: 'Show more invoices' });
	const rowLink = (id: string) => page.locator(`a[href="/invoices/${id}"]`);

	await tabs.getByRole('tab', { name: /^Void/ }).click();

	await expect(rowLink('void-first-page')).toBeVisible();
	await expect(rowLink('void-second-page')).toHaveCount(0);
	await expect(rowLink(paidInvoices[0].id)).toHaveCount(0);

	await expect(loadedOnlyDisclosure).toBeVisible();
	await expect(showMoreButton).toBeVisible();

	expect(calls.some((call) => call.page > 1 && !call.status)).toBe(false);
	await showMoreButton.click();

	await expect
		.poll(() => calls.some((call) => call.page === 2 && call.take === 50 && call.status === null))
		.toBe(true);

	await expect(rowLink('void-first-page')).toBeVisible();
	await expect(rowLink('void-second-page')).toBeVisible();
	await expect(invoiceRows).toHaveCount(2);
	await expect(
		page
			.locator('li')
			.filter({ has: rowLink('void-second-page') })
			.getByText('Dedicated Void Contact Bravo', { exact: true })
	).toBeVisible();

	await expect(loadedOnlyDisclosure).toHaveCount(0);
	await expect(showMoreButton).toHaveCount(0);

	await tabs.getByRole('tab', { name: /^All/ }).click();

	await expect(rowLink(paidInvoices[0].id)).toBeVisible();
	await expect(rowLink('void-first-page')).toBeVisible();
	await expect(rowLink('void-second-page')).toBeVisible();
	await expect(invoiceRows).toHaveCount(51);
});

test('opening the correct invoice by keyboard when two clients have no invoice number', async ({ page, fixture }) => {
	const target = { ...futureOpen, id: '44984898-c33c-4c8b-b1b2-80e9c15ef001', invoiceNumber: null };
	const other = { ...overdue, id: '44984898-c33c-4c8b-b1b2-80e9c15ef002', invoiceNumber: null };
	await serveInvoices(page, fixture, [other, target]);
	await serveInvoiceDetail(page, fixture, target);
	const writes: string[] = [];
	page.on('request', (req) => {
		const url = new URL(req.url());
		if (
			url.origin === MOCK_ORIGIN &&
			url.pathname.startsWith('/api/invoices') &&
			['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method())
		)
			writes.push(req.method() + ' ' + url.pathname);
	});
	await signInAndVisit(page, fixture, '/invoices', { scenario: { extraPermissions: ['INVOICES_VIEW'] } });
	const linkFor = (client: string) =>
		page
			.getByRole('listitem')
			.filter({ has: page.getByText(client, { exact: true }) })
			.getByRole('link', { name: 'No number', exact: true });
	const chosen = linkFor(target.toContact.name);
	await expect(linkFor(other.toContact.name)).toHaveAttribute('href', '/invoices/' + other.id);
	await expect(chosen).toHaveAttribute('href', '/invoices/' + target.id);
	await chosen.focus();
	await expect(chosen).toBeFocused();
	const reply = page.waitForResponse(
		(resp) =>
			resp.request().method() === 'GET' && resp.url().split('?')[0] === MOCK_ORIGIN + '/api/invoices/' + target.id
	);
	await page.keyboard.press('Enter');
	const detail = await reply;
	expect(detail.status()).toBe(200);
	expect(await detail.json()).toMatchObject({
		id: target.id,
		invoiceNumber: null,
		toContactId: target.toContactId,
		totalValue: target.totalValue
	});
	await expect(page).toHaveURL(APP_ORIGIN + '/invoices/' + target.id);
	await expect(page.getByRole('heading', { level: 1, name: 'Invoice', exact: true })).toBeVisible();
	await expect(page.getByRole('link', { name: target.toContact.name, exact: true }).first()).toHaveAttribute(
		'href',
		'/clients/' + target.toContactId
	);
	await expect(page.getByRole('link', { name: other.toContact.name, exact: true })).toHaveCount(0);
	expect(writes).toEqual([]);
});
