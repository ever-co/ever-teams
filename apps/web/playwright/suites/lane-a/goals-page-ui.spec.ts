import { expect, test, type Page } from '../../fixtures';
import { signInAndVisit, type BootstrapFixture } from '../../helpers';
import { APP_ORIGIN, MOCK_ORIGIN } from '../../test-servers';

async function serveGoalPeriods(page: Page, ids: BootstrapFixture['ids']) {
	const employeeId = ids.employee;
	const listPath = '/api/time-goals';
	const progressPath = `${listPath}/progress`;
	const goals = [
		{ id: 'daily-focus', name: 'Focus day', period: 'DAY', targetHours: 4 },
		{ id: 'weekly-training', name: 'Training week', period: 'WEEK', targetHours: 8 }
	].map((goal) => ({ ...goal, scope: 'EMPLOYEE', comparison: 'AT_LEAST', employeeId }));

	const progress = goals.map((goal) => {
		const weekly = goal.period === 'WEEK';
		return {
			goal,
			goalId: goal.id,
			employeeId,
			period: goal.period,
			timeZone: 'UTC',
			startDate: weekly ? '2026-11-30' : '2026-12-03',
			endDate: weekly ? '2026-12-06' : '2026-12-03',
			targetSeconds: goal.targetHours * 3600,
			trackedSeconds: (weekly ? 8 : 2) * 3600,
			state: weekly ? 'ACHIEVED' : 'IN_PROGRESS'
		};
	});
	const headers = {
		'access-control-allow-origin': APP_ORIGIN,
		'access-control-allow-credentials': 'true',
		'access-control-allow-headers': 'authorization, content-type, tenant-id, organization-id, organization-team-id',
		'access-control-allow-methods': 'GET, OPTIONS',
		'cache-control': 'no-store'
	};
	const unexpectedCalls: string[] = [];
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
					return route.fulfill({ headers, json: url.searchParams.has('organizationTeamId') ? [] : progress });
			}
			unexpectedCalls.push(`${method} ${url.pathname}${url.search}`);
			return route.fulfill({ status: 400, headers, json: { message: 'Unexpected time goal request' } });
		}
	);
	return unexpectedCalls;
}

test('switching goal periods shows the selected target and progress', async ({ page, fixture, shield }) => {
	const unexpectedCalls = await serveGoalPeriods(page, fixture.ids);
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
	expect(unexpectedCalls).toEqual([]);
	expect(shield.pageErrors()).toEqual([]);
	expect(shield.externalCalls()).toEqual([]);
});
