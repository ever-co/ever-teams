import { expect, test } from '../../fixtures';
import type { Locator, Page } from '@playwright/test';

import { MOCK_ORIGIN } from '../../test-servers';
import { mockStateWhen } from '../../helpers';

/**
 * Task work on the task's own page (`/task/<id>`), proven by what the app wrote to the mock.
 *
 * The mock witnesses a task write and only a task write:
 * `mock-gauzy-server.mjs` sets `mutationProof.updatedTask` when a `PUT`/`PATCH` on `/api/tasks/<id>` reaches it,
 * and `mutationProof.inProgressTaskStatusPreserved` only when that body carries `status: 'in-progress'` with
 * `taskStatusId` equal to the team's own in-progress status record (`ids.inProgressStatus`, the same record
 * `/api/task-statuses` answers). So "the status the person picked is the team's status record, not a word"
 * is a fact about the request the mock received.
 *
 * What the mock cannot answer, and what these tests therefore do not claim: it does not persist a task write.
 * `routeResponse` answers `PUT /api/tasks/<id>` with the fixture task merged with the body, and every later
 * `GET /api/tasks/<id>` with the fixture task as it was. So the proof here is the write the mock recorded and
 * the read that follows it — never "the page now shows the new value", which the mock would answer away.
 *
 * Selector provenance, all from the components that render them:
 *   - the rail is `aside[aria-label="Details"]` and its property rows are `TaskPropertyRow`
 *     (core/components/tasks/detail/task-detail-properties.tsx, core/components/tasks/detail/task-property-row.tsx);
 *   - the status picker is `ActiveTaskStatusDropdown` → `StatusDropdown` → `TaskPropertyMenu`, whose popup is the
 *     `data-dropdown` popover holding `input[aria-label="Change status…"]` and `[role="option"]` rows
 *     (core/components/tasks/task-status.tsx, core/components/tasks/task-property-menu.tsx,
 *     locales/en.json `taskMenus.search.status`);
 *   - the assignee picker is `TaskAssigneesField` with `triggerLabel = t('taskDetail.properties.MANAGE_ASSIGNEES')`
     ("Assign people") and options named by the teammate's name (core/components/tasks/detail/task-assignees-field.tsx);
 *   - the estimate field's trigger `aria-label` is `Estimate: <text>` and its panel holds the preset chips
 *     30m / 1h / 2h / 4h / 8h (core/components/tasks/task-estimate.tsx, rendered by
 *     core/components/tasks/detail/task-detail-time.tsx).
 * The write half of each flow is the same `useUpdateTask` → `taskService.updateTask` → `PUT /api/tasks/<id>`
 * (core/hooks/organizations/teams/use-update-task.ts, core/services/client/api/tasks/task.service.ts).
 */

type TaskMockState = {
	mutationProof: { startedTimer: boolean; updatedTask: boolean; inProgressTaskStatusPreserved: boolean };
	requests: Array<{ method: string; path: string; status: number; startMs: number; endMs: number }>;
};

type BrowserWrite = { method: string; url: string; path: string; body: Record<string, unknown> };

const asJson = (raw: string | null): Record<string, unknown> => {
	if (!raw) return {};
	try {
		return JSON.parse(raw) as Record<string, unknown>;
	} catch {
		return { notJson: raw.slice(0, 120) };
	}
};

/** Records the task writes the browser sends, without changing them (`route.fallback()` forwards as usual). */
function recordTaskWrites(page: Page): BrowserWrite[] {
	const writes: BrowserWrite[] = [];
	void page.route(/\/api\/tasks\/[0-9a-f-]+/i, (route) => {
		const request = route.request();
		const method = request.method();
		if (method === 'PUT' || method === 'PATCH') {
			writes.push({ method, url: request.url(), path: new URL(request.url()).pathname, body: asJson(request.postData()) });
		}
		return route.fallback();
	});
	return writes;
}

const summary = (requests: Array<{ method: string; path: string; status: number }>) =>
	JSON.stringify(requests.map((request) => [request.method, request.path, request.status]));

/**
 * One property row of the task page, found by the label the row renders, by walking up from that label.
 *
 * `TaskPropertyRow` is `div.grid > span > (icon span, label span)`
 * (core/components/tasks/detail/task-property-row.tsx), so the label span's grandparent *is* the row. A landmark is
 * deliberately not used: the properties grid has none — `TaskDetailProperties` is rendered straight into the task
 * column (core/components/tasks/detail/task-detail-column.tsx:33), and the `Details` section of that column
 * (core/components/tasks/detail/task-detail-section.tsx:21, `section aria-labelledby` over `TaskDetailFacts`) holds
 * the created/updated facts, not these rows. An earlier draft of this file assumed `aside[aria-label="Details"]`
 * and measured 0 elements for it.
 */
function propertyRow(page: Page, label: string): Locator {
	return page.locator(`div.grid > span > span:text-is("${label}")`).locator('xpath=../..');
}

/** The one row with that label, asserted to be the one row before anything clicks inside it. */
async function oneRow(page: Page, label: string): Promise<Locator> {
	const row = propertyRow(page, label);
	await expect(
		row,
		`the task page holds exactly one ${label} property row (${await row.count()})`
	).toHaveCount(1);
	return row;
}

/** The picker popup `TaskPropertyMenu` opens, recognised by the search field it holds. */
function openMenu(page: Page, searchLabel: string): Locator {
	return page.locator('[data-dropdown]').filter({ has: page.getByRole('combobox', { name: searchLabel }) });
}

const proofOf = async (mock: { state: () => Promise<Record<string, unknown>> }) =>
	(await mock.state()).mutationProof as TaskMockState['mutationProof'];

test.describe('a task edited in its own page', () => {
	test('picking another status writes the team’s own status record', async ({ app, mock, fixture }) => {
		const page = await app(`/task/${fixture.ids.task}`);
		const writes = recordTaskWrites(page);

		const trigger = (await oneRow(page, 'Status')).getByRole('button');
		await expect(trigger, 'the status row holds exactly one control').toHaveCount(1);
		// The task the mock answers with is 'open' (mock-gauzy-server.mjs statuses[0], the team's default).
		await expect(
			trigger,
			`the status row shows the status the mock answers with (${await trigger.textContent()})`
		).toContainText(/open/i);

		await trigger.click();
		const menu = openMenu(page, 'Change status…');
		await expect(
			menu.getByRole('option'),
			`the status picker did not list the team's statuses (${await menu.getByRole('option').count()})`
		).toHaveCount(2);

		// The row's accessible name is the status label plus what the row also renders: a selected mark and the
		// keyboard shortcut digit (`TaskPropertyMenuRow`: label span, `SelectedMark`, `<kbd>1</kbd>`), so the picker's
		// options read "open Selected 1" and "in progress 2" — measured in the failure snapshot of an earlier run.
		// An anchored or hyphenated match cannot work; the label's own words are what the name starts with.
		await menu.getByRole('option', { name: /in progress/i }).click();

		await expect
			.poll(() => writes.length, { message: `the status pick never reached the API (${JSON.stringify(writes)})` })
			.toBe(1);
		const write = writes[0];
		expect(write.method, `the status write is a PUT on the task (${write.method} ${write.path})`).toBe('PUT');
		// Direct mode, measured in suites/lane-a/timer-journey.spec.ts: with the lane's mock named as the app's
		// public API URL, the browser's axios base is `<mock origin>/api` (core/services/client/axios.ts:108-112), so
		// this PUT is the request the mock itself logged — not a request the app's Next route handler relayed.
		expect(
			new URL(write.url).origin,
			`the write left the browser for the API origin the app was configured with (${write.url})`
		).toBe(new URL(MOCK_ORIGIN).origin);
		expect(write.path, `the write names the task being edited (${write.path})`).toBe(`/api/tasks/${fixture.ids.task}`);
		expect(write.body.status, `the body carries the status picked (${JSON.stringify(write.body.status)})`).toBe(
			'in-progress'
		);
		expect(
			write.body.taskStatusId,
			`the body carries the team's in-progress status record id, not just the word (${JSON.stringify(
				write.body.taskStatusId
			)})`
		).toBe(fixture.ids.inProgressStatus);

		// The mock's own witness of the same write.
		const state = await mockStateWhen<TaskMockState>((current) => current.mutationProof.updatedTask);
		expect(state.mutationProof.updatedTask, 'the mock witnessed a task write').toBe(true);
		expect(
			state.mutationProof.inProgressTaskStatusPreserved,
			'the mock saw the canonical in-progress status id kept on the write'
		).toBe(true);

		const mockWrites = (await mock.calls(`/api/tasks/${fixture.ids.task}`)).filter(
			(request) => request.method === 'PUT' || request.method === 'PATCH'
		);
		expect(
			mockWrites.map((request) => [request.method, request.path, request.status]),
			'the mock recorded exactly the write it was handed'
		).toEqual([['PUT', `/api/tasks/${fixture.ids.task}`, 200]]);
	});

	test('picking the status the task already has asks the API for nothing', async ({ app, mock, fixture }) => {
		const page = await app(`/task/${fixture.ids.task}`);
		const writes = recordTaskWrites(page);

		const trigger = (await oneRow(page, 'Status')).getByRole('button');
		await expect(trigger, 'the status row holds exactly one control').toHaveCount(1);
		await trigger.click();
		const menu = openMenu(page, 'Change status…');
		// "open Selected 1" — see the note on the row's accessible name in the test above.
		await menu.getByRole('option', { name: /^open/i }).click();

		// `handleStatusUpdate` returns without a write when the value is the one the task already holds
		// (core/hooks/organizations/teams/use-update-task.ts: `status !== (task as any)[field]`).
		await page.waitForTimeout(1_500);
		expect(writes, `picking the current status sent a write anyway (${JSON.stringify(writes)})`).toHaveLength(0);

		const proof = await proofOf(mock);
		expect(proof.updatedTask, 'the mock was told nothing about the task').toBe(false);
		expect(
			(await mock.calls(`/api/tasks/${fixture.ids.task}`)).filter((request) => request.method === 'PUT').length,
			'no task write reached the mock'
		).toBe(0);
	});

	test('clearing the saved task estimate persists an empty estimate after reload', async ({ app, fixture }) => {
		const page = await app(`/task/${fixture.ids.task}`);
		const taskPath = `/api/tasks/${fixture.ids.task}`;
		const writes: Record<string, unknown>[] = [];
		// The loopback task GET normally returns the original seed. Replay the accepted PUT body on later reads.
		let saved: Record<string, unknown> | undefined;
		await page.route(
			(url) => url.origin === new URL(MOCK_ORIGIN).origin && url.pathname === taskPath,
			async (route) => {
				const request = route.request();
				if (request.method() === 'PUT') {
					const response = await route.fetch();
					if (response.ok()) saved = await response.json();
					writes.push(request.postDataJSON());
					return route.fulfill({ response });
				}
				if (request.method() === 'GET' && saved) {
					const response = await route.fetch();
					return route.fulfill({ response, json: saved });
				}
				return route.fallback();
			}
		);
		await page.getByRole('button', { name: 'Estimate: 1h', exact: true }).click();
		const [cleared] = await Promise.all([
			page.waitForResponse((response) => {
				const url = new URL(response.url());
				return (
					url.origin === new URL(MOCK_ORIGIN).origin &&
					url.pathname === taskPath &&
					response.request().method() === 'PUT'
				);
			}),
			page.getByRole('button', { name: 'Clear', exact: true }).click()
		]);
		expect(cleared.ok()).toBe(true);
		const empty = page.getByRole('button', { name: 'Estimate', exact: true });
		await expect(empty).toBeVisible();
		expect(writes).toEqual([expect.objectContaining({ estimate: 0, estimateHours: 0, estimateMinutes: 0 })]);
		expect(saved).toMatchObject({ id: fixture.ids.task, estimate: 0 });
		await page.reload();
		await empty.click();
		await expect(page.getByRole('textbox', { name: 'Hours', exact: true })).toHaveValue(/^0*$/);
		await expect(page.getByRole('textbox', { name: 'Minutes', exact: true })).toHaveValue(/^0*$/);
		await expect(page.getByRole('button', { name: 'Clear', exact: true })).toHaveCount(0);
		expect(writes).toHaveLength(1);
	});

	test('picking an estimate preset writes it as seconds', async ({ app, mock, fixture }) => {
		const page = await app(`/task/${fixture.ids.task}`);
		const writes = recordTaskWrites(page);

		// The fixture task's estimate is 3600 s, so the field's own label states it.
		const estimateField = page.getByRole('button', { name: /^Estimate: 1h$/i });
		await expect(
			estimateField,
			`the estimate field did not show the 1 h the mock answers with (${await estimateField.count()})`
		).toHaveCount(1);

		await estimateField.click();
		const panel = page.getByRole('button', { name: '2h', exact: true });
		await expect(
			panel,
			'the estimate panel did not offer its duration presets'
		).toBeVisible({ timeout: 10_000 });
		await panel.click();

		await expect
			.poll(() => writes.length, { message: `the estimate never reached the API (${JSON.stringify(writes)})` })
			.toBe(1);
		const write = writes[0];
		expect(write.body.estimate, `2 h was written as 7200 seconds (${JSON.stringify(write.body.estimate)})`).toBe(7200);
		expect(write.body.estimateHours, `the write names the hours typed (${JSON.stringify(write.body.estimateHours)})`).toBe(2);
		expect(
			write.body.estimateMinutes,
			`the write names the minutes typed (${JSON.stringify(write.body.estimateMinutes)})`
		).toBe(0);

		const proof = await proofOf(mock);
		expect(proof.updatedTask, 'the mock witnessed the estimate write').toBe(true);

		// After a successful write the app reads the task and the lists holding it again
		// (core/hooks/organizations/teams/task-update-refresh.ts, and useUpdateTask re-reads the task whose detail
		// is open), so the value just saved is checked against the server rather than kept only in this tab.
		// Note what the mock cannot prove: it answers `GET /api/tasks/<id>` with the fixture task as it was, so the
		// re-read does not show 2 h — the proof here is that the re-read happened, in that order.
		const taskContacts = await mock.calls(`/api/tasks/${fixture.ids.task}`);
		const landedWrites = taskContacts.filter((request) => request.method === 'PUT');
		expect(
			landedWrites.map((request) => [request.method, request.path, request.status]),
			`the write landed on the mock (${summary(landedWrites)})`
		).toEqual([['PUT', `/api/tasks/${fixture.ids.task}`, 200]]);
		const writesEndedAt = Math.max(...landedWrites.map((request) => request.endMs));
		const readsAfterWrite = taskContacts.filter((request) => request.method === 'GET' && request.startMs >= writesEndedAt);
		expect(
			readsAfterWrite.length,
			`the task was read again after the write landed (${summary(taskContacts)})`
		).toBeGreaterThanOrEqual(1);
	});

	test('assigning a teammate writes the task’s members with that teammate’s employee id', async ({
		app,
		mock,
		fixture
	}) => {
		const page = await app(`/task/${fixture.ids.task}`);
		const writes = recordTaskWrites(page);

		// The fixture task is assigned to the signed-in person only (mock-gauzy-server.mjs task.members).
		const assignTrigger = (await oneRow(page, 'Assignees')).getByRole('button', { name: 'Assign people' });
		await expect(assignTrigger, 'the assignees row holds its picker').toHaveCount(1);

		await assignTrigger.click();
		const menu = openMenu(page, 'Find a teammate');
		await expect(
			menu.getByRole('option'),
			`the assignee picker did not list the team's members (${await menu.getByRole('option').count()})`
		).toHaveCount(3);

		// Unanchored on purpose: the option's name ends with its shortcut digit ("Fixture Teammate 3").
		await menu.getByRole('option', { name: /Fixture Teammate/ }).click();

		await expect
			.poll(() => writes.length, { message: `the assignment never reached the API (${JSON.stringify(writes)})` })
			.toBe(1);
		const members = writes[0].body.members;
		expect(Array.isArray(members), `the write carries the task's members (${JSON.stringify(members)})`).toBe(true);
		const memberIds = (members as Array<Record<string, unknown>>).map((member) => member.id);
		expect(
			memberIds,
			`the members written are the teammate's employee id beside the one already assigned (${JSON.stringify(memberIds)})`
		).toEqual(expect.arrayContaining([fixture.ids.employee, fixture.ids.teammateEmployee]));
		const memberUserIds = (members as Array<Record<string, unknown>>).map((member) => member.userId);
		expect(
			memberUserIds,
			`each member written names its user (${JSON.stringify(memberUserIds)})`
		).toEqual(expect.arrayContaining([fixture.ids.user, fixture.ids.teammateUser]));

		const proof = await proofOf(mock);
		expect(proof.updatedTask, 'the mock witnessed the assignment write').toBe(true);
		expect(
			(await mock.calls(`/api/tasks/${fixture.ids.task}`))
				.filter((request) => request.method === 'PUT' || request.method === 'PATCH')
				.map((request) => [request.method, request.path, request.status]),
			'the mock recorded exactly the assignment write it was handed'
		).toEqual([['PUT', `/api/tasks/${fixture.ids.task}`, 200]]);
	});

	test('unassigning a teammate writes the members without them', async ({ app, mock, fixture }) => {
		const page = await app(`/task/${fixture.ids.task}`);
		const writes = recordTaskWrites(page);

		// The signed-in person is the task's only member, so picking them out of the same menu unassigns them
		// (TaskAssigneesField toggle → unassignMember).
		const assignTrigger = (await oneRow(page, 'Assignees')).getByRole('button', { name: 'Assign people' });
		await expect(assignTrigger, 'the assignees row holds its picker').toHaveCount(1);
		await assignTrigger.click();
		const menu = openMenu(page, 'Find a teammate');
		// Unanchored, as above: the option's name ends with its shortcut digit.
		await menu.getByRole('option', { name: /Fixture Manager/ }).click();

		await expect
			.poll(() => writes.length, { message: `the unassignment never reached the API (${JSON.stringify(writes)})` })
			.toBe(1);
		const members = writes[0].body.members as Array<Record<string, unknown>>;
		expect(
			members.map((member) => member.id),
			`the members written left the unassigned person out (${JSON.stringify(members.map((m) => m.id))})`
		).not.toContain(fixture.ids.employee);
		expect(
			writes[0].path,
			`the unassignment was written to the task being edited (${writes[0].path})`
		).toBe(`/api/tasks/${fixture.ids.task}`);
		expect(writes[0].method, `the unassignment is a PUT on the task (${writes[0].method})`).toBe('PUT');

		const proof = await proofOf(mock);
		expect(proof.updatedTask, 'the mock witnessed the unassignment write').toBe(true);
	});
});
