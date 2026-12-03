import { expect, test } from '../../fixtures';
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

test('finds an overdue invoice beyond the first ledger page and keeps the filter on reload', async ({
	page,
	fixture
}) => {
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

			const source = status ? allInvoices.filter((invoice) => status === invoice.status) : allInvoices;
			const start = (requestedPage - 1) * take;

			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ items: source.slice(start, start + take), total: source.length }),
				headers: { ...cors, 'Access-Control-Allow-Methods': 'GET, OPTIONS' }
			});
		}
	);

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
