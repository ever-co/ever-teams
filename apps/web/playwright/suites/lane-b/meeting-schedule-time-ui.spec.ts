import { expect, test } from '../../fixtures';
import { APP_ORIGIN, MOCK_ORIGIN } from '../../test-servers';

const missingSpringForwardAlert =
	'This time does not exist in this time zone: the clocks change then. Pick another time.';

type AppointmentPost = {
	startDateTime: string;
	endDateTime: string;
};

test.describe('meeting time on the Madrid agenda', () => {
	test.use({ timezoneId: 'Europe/Madrid' });
	test('scheduling after midnight in Kathmandu puts the meeting on the preceding Madrid agenda day', async ({
		app,
		page,
		fixture
	}) => {
		const title = 'Morning handover';
		const collection = MOCK_ORIGIN + '/api/employee-appointment';
		await page.clock.setFixedTime(new Date('2027-01-15T10:00:00Z'));
		await app('/meet', { requireShell: false });
		await page.getByTestId('meetings-schedule').click();
		const dialog = page.getByRole('dialog');
		await dialog.locator('#meeting-title').fill(title);
		await dialog.getByTestId('meeting-time-zone').click();
		await page.locator('input[placeholder="Search by city or region"]').fill('Asia/Kat');
		await page.getByRole('option', { name: /^Asia\/Kat\S+ UTC \+05:45$/ }).click();
		await dialog.locator('#meeting-date').fill('2027-01-16');
		await dialog.locator('#meeting-time').fill('00:15');
		const expectedStart = '2027-01-15T18:30:00.000Z';
		const localTime = await page.evaluate(
			(iso) => new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)),
			expectedStart
		);
		await expect(dialog.getByTestId('meeting-local-time')).toHaveText('Where you are: ' + localTime);
		const [created] = await Promise.all([
			page.waitForResponse((r) => r.url() === collection && r.request().method() === 'POST'),
			dialog.getByRole('button', { name: 'Schedule', exact: true }).click()
		]);
		expect(created.ok()).toBe(true);
		const expected = {
			agenda: title,
			employeeId: fixture.ids.employee,
			organizationId: fixture.ids.organizationA,
			tenantId: fixture.ids.tenantA,
			startDateTime: expectedStart,
			endDateTime: '2027-01-15T19:00:00.000Z'
		};
		expect(created.request().postDataJSON()).toMatchObject(expected);
		expect(await created.json()).toMatchObject({ ...expected, id: expect.any(String) });
		await expect(page.getByTestId('meeting-scheduled')).toContainText(title);
		await dialog.getByRole('button', { name: 'Done', exact: true }).click();
		const card = page.getByTestId('scheduled-meeting').filter({ hasText: title });
		await expect(card).toBeVisible();
		await page.getByRole('button', { name: /next day/i }).click();
		await expect(card).toHaveCount(0);
	});
});

test('rejects a skipped spring-forward time, keeps the form, then accepts the corrected time', async ({
	app,
	page
}) => {
	await page.clock.setFixedTime(new Date('2027-03-20T12:00:00Z'));

	const appointmentPosts: AppointmentPost[] = [];

	page.on('request', (request) => {
		const url = new URL(request.url());
		if (request.method() === 'POST' && url.origin === MOCK_ORIGIN && url.pathname === '/api/employee-appointment') {
			appointmentPosts.push(request.postDataJSON() as AppointmentPost);
		}
	});
	await app('/meet', { requireShell: false });

	await page.getByTestId('meetings-schedule').click();

	await page.locator('#meeting-title').fill('Madrid sync');

	await page.getByTestId('meeting-time-zone').click();
	await page.locator('input[placeholder="Search by city or region"]').fill('Europe/Madrid');
	await page.getByRole('option', { name: 'Europe/Madrid' }).click();
	await expect(page.getByTestId('meeting-time-zone')).toContainText('Europe/Madrid');

	await page.locator('#meeting-date').fill('2027-03-28');
	await page.locator('#meeting-time').fill('02:30');

	await page.getByRole('button', { name: /^Schedule$/ }).click();

	await expect(page.getByRole('dialog').getByRole('alert')).toHaveText(missingSpringForwardAlert);

	await expect(page.locator('#meeting-title')).toHaveValue('Madrid sync');
	await expect(page.locator('#meeting-date')).toHaveValue('03/28/2027');
	await expect(page.locator('#meeting-time')).toHaveValue(/^0?2:30(?:\s*AM)?$/i);

	expect(appointmentPosts).toHaveLength(0);

	await page.locator('#meeting-time').fill('03:30');
	await page.getByRole('button', { name: /^Schedule$/ }).click();

	await expect
		.poll(() => appointmentPosts.length, {
			message: 'the corrected time did not create an appointment'
		})
		.toBe(1);

	await expect(page.getByTestId('meeting-scheduled')).toContainText('Madrid sync');
	expect(appointmentPosts).toHaveLength(1);

	const [scheduledAppointment] = appointmentPosts;

	expect(new Date(scheduledAppointment.startDateTime).toISOString()).toBe('2027-03-28T01:30:00.000Z');
	expect(new Date(scheduledAppointment.endDateTime).toISOString()).toBe('2027-03-28T02:00:00.000Z');
});

test('renames a meeting in the later Madrid hour without changing its original instant', async ({
	app,
	fixture,
	page
}) => {
	const originalTitle = 'Autumn review';
	const renamedTitle = 'Autumn review renamed';
	const startDateTime = '2027-10-31T01:30:27.000Z';
	const endDateTime = '2027-10-31T02:00:27.000Z';

	const seeded = await page.request.post(`${MOCK_ORIGIN}/api/employee-appointment`, {
		data: {
			employeeId: fixture.ids.employee,
			organizationId: fixture.ids.organizationA,
			tenantId: fixture.ids.tenantA,
			agenda: originalTitle,
			location: `${APP_ORIGIN}/meet/jitsi?room=${encodeURIComponent(
				Buffer.from('autumn-room').toString('base64')
			)}`,
			startDateTime,
			endDateTime
		}
	});

	expect(seeded.ok()).toBe(true);
	const { id } = (await seeded.json()) as { id: string };
	expect(id).toBeTruthy();

	await page.clock.setFixedTime(new Date('2027-10-31T00:00:00Z'));

	await page.route(
		(url) => url.origin === MOCK_ORIGIN && url.pathname === '/api/user/me',
		async (route) => {
			if (route.request().method() !== 'GET') return route.fallback();
			const response = await route.fetch();
			const user = await response.json();
			return route.fulfill({ response, json: { ...user, timeZone: 'Europe/Madrid' } });
		}
	);
	const collection = MOCK_ORIGIN + '/api/employee-appointment';
	const updates: Record<string, unknown>[] = [];
	page.on('request', (req) => {
		if (req.method() === 'PUT' && new URL(req.url()).origin + new URL(req.url()).pathname === collection + '/' + id)
			updates.push(req.postDataJSON());
	});
	await app('/meet', { requireShell: false });
	const cards = page.getByTestId('scheduled-meeting');
	const card = cards.filter({ hasText: originalTitle });
	await card.getByRole('button', { name: `Actions for ${originalTitle}`, exact: true }).click();
	await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
	const dialog = page.getByRole('dialog');
	await expect(dialog.getByTestId('meeting-time-zone')).toContainText('Europe/Madrid');
	await expect(dialog.locator('#meeting-time')).toHaveValue(/^0?2:30(?:\s*AM)?$/i);
	const title = dialog.locator('#meeting-title');
	await expect(title).toHaveValue(originalTitle);
	await title.fill(renamedTitle);
	await dialog.getByRole('button', { name: 'Save changes', exact: true }).click();
	await expect(dialog).toBeHidden();
	await expect(cards.filter({ hasText: renamedTitle })).toBeVisible();
	expect(updates).toEqual([expect.objectContaining({ agenda: renamedTitle, startDateTime, endDateTime })]);

	const reread = page.waitForResponse((response) => {
		const url = new URL(response.url());
		return url.origin + url.pathname === collection && response.request().method() === 'GET';
	});
	await page.reload({ waitUntil: 'domcontentloaded' });
	const response = await reread;
	expect(response.ok()).toBe(true);
	const stored = (await response.json()) as { items: Array<{ id: string }> };
	expect(stored.items.filter((item) => item.id === id)).toEqual([
		expect.objectContaining({
			agenda: renamedTitle,
			startDateTime,
			endDateTime
		})
	]);
	await expect(cards).toHaveCount(1);
	await expect(cards.getByRole('button', { name: `Actions for ${renamedTitle}`, exact: true })).toBeVisible();
	expect(updates).toHaveLength(1);
});

test('keeps a second meeting draft editable when an earlier booking finishes', async ({ app, page }) => {
	const firstTitle = 'Design review';
	const nextTitle = 'Planning follow-up';
	const collection = MOCK_ORIGIN + '/api/employee-appointment';
	const posted: string[] = [];
	let release!: () => void;
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	await page.route(
		(url) => url.origin + url.pathname === collection,
		async (route) => {
			const request = route.request();
			if (request.method() !== 'POST') return route.fallback();
			const { agenda } = request.postDataJSON() as { agenda: string };
			posted.push(agenda);
			if (agenda === firstTitle) await gate;
			return route.continue();
		}
	);
	await page.clock.setFixedTime(new Date('2027-03-22T12:00:00Z'));
	await app('/meet', { requireShell: false });
	const open = page.getByTestId('meetings-schedule');
	const dialog = page.getByRole('dialog');
	const title = dialog.locator('#meeting-title');
	const schedule = dialog.getByRole('button', { name: 'Schedule', exact: true });
	const cancel = dialog.getByRole('button', { name: 'Cancel', exact: true });
	await open.click();
	await title.fill(firstTitle);
	try {
		await schedule.click();
		await expect.poll(() => posted).toEqual([firstTitle]);
		await cancel.click();
		await expect(dialog).toBeHidden();
		await open.click();
		await expect(title).toHaveValue('');
		await title.fill(nextTitle);
		await expect(schedule).toBeDisabled();
		const reply = page.waitForResponse(
			(response) => response.url() === collection && response.request().method() === 'POST'
		);
		release();
		expect((await reply).ok()).toBe(true);
	} finally {
		release();
	}
	await expect(schedule).toBeEnabled();
	await expect(title).toHaveValue(nextTitle);
	await expect(title).toBeEditable();
	await expect(page.getByTestId('meeting-scheduled')).toHaveCount(0);
	await cancel.click();
	await page.reload({ waitUntil: 'domcontentloaded' });
	const cards = page.getByTestId('scheduled-meeting');
	await expect(cards).toHaveCount(1);
	await expect(cards.getByRole('button', { name: 'Actions for ' + firstTitle, exact: true })).toBeVisible();
	expect(posted).toEqual([firstTitle]);
});

test('scheduling from the selected agenda day saves the meeting on that day', async ({ app, page, fixture }) => {
	await page.clock.setFixedTime(new Date('2027-04-12T12:00:00Z'));
	const title = 'Tuesday team review';
	const collection = MOCK_ORIGIN + '/api/employee-appointment';
	const posts: Record<string, unknown>[] = [];
	page.on('request', (request) => {
		if (request.method() === 'POST' && request.url() === collection) posts.push(request.postDataJSON());
	});
	await app('/meet', { requireShell: false, scenario: { manager: false } });
	const previous = page.getByRole('button', { name: 'Previous day', exact: true });
	const next = page.getByRole('button', { name: 'Next day', exact: true });
	const schedule = page.getByRole('button', { name: 'Schedule a meeting this day', exact: true });
	const card = page.getByTestId('scheduled-meeting').filter({ hasText: title });
	await previous.click();
	await expect(schedule).toBeDisabled();
	expect(posts).toHaveLength(0);
	await page.getByRole('button', { name: 'Today', exact: true }).click();
	await next.click();
	await schedule.click();
	const dialog = page.getByRole('dialog');
	await expect(dialog.locator('#meeting-date')).toHaveValue('04/13/2027');
	await expect(dialog.getByTestId('meeting-time-zone')).toContainText('UTC');
	await dialog.locator('#meeting-title').fill(title);
	await dialog.locator('#meeting-time').fill('14:30');
	const [created] = await Promise.all([
		page.waitForResponse((res) => res.request().method() === 'POST' && res.url() === collection),
		dialog.getByRole('button', { name: 'Schedule', exact: true }).click()
	]);
	expect(created.ok()).toBe(true);
	const expected = {
		agenda: title,
		employeeId: fixture.ids.employee,
		tenantId: fixture.ids.tenantA,
		organizationId: fixture.ids.organizationA,
		startDateTime: '2027-04-13T14:30:00.000Z',
		endDateTime: '2027-04-13T15:00:00.000Z'
	};
	expect(posts).toEqual([{ ...expected, location: expect.any(String) }]);
	const room = new URL(String(posts[0].location));
	expect(room.origin).toBe(APP_ORIGIN);
	const appointment = await created.json();
	expect(appointment).toMatchObject({ ...expected, id: expect.any(String), location: room.href });
	await expect(page.getByTestId('meeting-scheduled')).toContainText(title);
	await dialog.getByRole('button', { name: 'Done', exact: true }).click();
	await expect(card).toBeVisible();
	await previous.click();
	await expect(card).toHaveCount(0);
	const fresh = page
		.waitForEvent('framenavigated', (frame) => frame === page.mainFrame())
		.then(() =>
			page.waitForRequest((req) => {
				const url = new URL(req.url());
				return (
					req.frame() === page.mainFrame() &&
					req.method() === 'GET' &&
					url.origin + url.pathname === collection
				);
			})
		);
	await page.reload({ waitUntil: 'domcontentloaded' });
	const req = await fresh;
	expect(JSON.parse(new URL(req.url()).searchParams.get('data') ?? '{}').findInput).toEqual({
		employeeId: fixture.ids.employee,
		organizationId: fixture.ids.organizationA
	});
	const read = await req.response();
	expect(read?.ok()).toBe(true);
	expect((await read!.json()).items).toEqual([
		expect.objectContaining({ ...expected, id: appointment.id, location: room.href })
	]);
	await expect(card).toHaveCount(0);
	await next.click();
	await expect(card.getByRole('button', { name: 'Actions for ' + title, exact: true })).toBeVisible();
	expect(posts).toHaveLength(1);
});

test('scheduling from a page left open proposes midnight on the following day', async ({ app, page }) => {
	const title = 'Overnight handover';
	const appointments: AppointmentPost[] = [];
	page.on('request', (request) => {
		const url = new URL(request.url());
		if (request.method() === 'POST' && url.origin === MOCK_ORIGIN && url.pathname === '/api/employee-appointment') {
			appointments.push(request.postDataJSON());
		}
	});
	await page.clock.setFixedTime(new Date('2027-02-08T19:05:00Z'));
	await app('/meet', { requireShell: false, scenario: { manager: false } });
	const schedule = page.getByTestId('meetings-schedule');
	await expect(schedule).toBeVisible();
	await page.clock.setFixedTime(new Date('2027-02-08T23:46:00Z'));
	await schedule.click();
	const dialog = page.getByRole('dialog');
	await expect(dialog.getByTestId('meeting-time-zone')).toContainText('UTC');
	await expect(dialog.locator('#meeting-date')).toHaveValue('02/09/2027');
	await expect(dialog.locator('#meeting-time')).toHaveValue(/^12:00\s*AM$/i);
	await dialog.locator('#meeting-title').fill(title);
	await dialog.getByRole('button', { name: 'Schedule', exact: true }).click();
	await expect(page.getByTestId('meeting-scheduled')).toContainText(title);
	expect(appointments).toHaveLength(1);
	expect(new Date(appointments[0].startDateTime).toISOString()).toBe('2027-02-09T00:00:00.000Z');
	expect(new Date(appointments[0].endDateTime).toISOString()).toBe('2027-02-09T00:30:00.000Z');

	await page.clock.setFixedTime(new Date('2027-02-09T00:01:00Z'));
	await page.reload();
	await expect(
		page.getByTestId('meetings-agenda-day').getByTestId('scheduled-meeting').getByText(title, { exact: true })
	).toBeVisible();
	expect(appointments).toHaveLength(1);
});

for (const example of [
	{
		name: 'scheduling with a teammate and a guest stores the member invitation and guest email separately',
		supportsMemberInvitations: true
	},
	{
		name: 'scheduling on an email only workspace keeps both the teammate and guest invitations',
		supportsMemberInvitations: false
	}
]) {
	test(example.name, async ({ app, page, fixture, mock }) => {
		const title = 'Teammate plus guest scheduling';
		const capabilityStatus = example.supportsMemberInvitations ? 200 : 404;
		const capabilityBody = example.supportsMemberInvitations
			? []
			: { statusCode: 404, message: 'Invitations are unavailable' };
		const guestEmail = 'guest@example.test';
		await page.clock.setFixedTime(new Date('2027-03-22T12:00:00Z'));
		const appointments = MOCK_ORIGIN + '/api/employee-appointment';
		const invitedPath = appointments + '/invited';
		await page.route(
			(url) => url.origin + url.pathname === invitedPath,
			async (route) => {
				if (route.request().method() !== 'GET') return route.fallback();
				const response = await route.fetch();
				return route.fulfill({ response, status: capabilityStatus, json: capabilityBody });
			}
		);
		const [capability] = await Promise.all([
			page.waitForResponse(
				(response) => response.request().method() === 'GET' && response.url().split('?')[0] === invitedPath
			),
			app('/meet', { requireShell: false })
		]);
		expect(capability.status()).toBe(capabilityStatus);
		expect(await capability.json()).toEqual(capabilityBody);
		await page.getByTestId('meetings-schedule').click();
		const dialog = page.getByRole('dialog');
		await dialog.locator('#meeting-title').fill(title);

		await dialog.getByTestId('meeting-team-members').click();
		await page.getByRole('option').filter({ hasText: fixture.names.teammate }).click();

		const address = dialog.getByRole('textbox', { name: 'Participants', exact: true });
		const chips = dialog.getByRole('list', { name: 'Participants', exact: true }).getByRole('listitem');
		await address.click();
		await address.fill(guestEmail);
		await address.press('Enter');
		await expect(chips).toHaveText([fixture.names.teammate, guestEmail]);

		const responsePromise = page.waitForResponse((response) => {
			const url = new URL(response.url());
			return (
				response.request().method() === 'POST' &&
				url.origin === MOCK_ORIGIN &&
				url.pathname === '/api/employee-appointment'
			);
		});
		await dialog.getByRole('button', { name: 'Schedule', exact: true }).click();
		const response = await responsePromise;
		expect(response.ok()).toBe(true);
		const recipientFields = {
			agenda: title,
			employeeId: fixture.ids.employee,
			...(example.supportsMemberInvitations
				? { inviteeEmployeeIds: [fixture.ids.teammateEmployee], emails: guestEmail }
				: { emails: 'teammate@example.test, ' + guestEmail })
		};
		const posted = response.request().postDataJSON();
		expect(posted).toMatchObject(recipientFields);
		if (!example.supportsMemberInvitations) expect(posted).not.toHaveProperty('inviteeEmployeeIds');
		const appointmentId = (await response.json()).id;
		expect(appointmentId).toBeTruthy();

		const confirmation = dialog.getByTestId('meeting-scheduled');
		await expect(confirmation).toBeVisible();
		await expect(confirmation).toContainText(title);
		await expect(confirmation).toContainText('The people you added get a short email');

		await dialog.getByRole('button', { name: 'Done', exact: true }).click();
		const read = page
			.waitForEvent('framenavigated', (frame) => frame === page.mainFrame())
			.then(() =>
				page.waitForRequest((request) => {
					const url = new URL(request.url());
					return (
						request.method() === 'GET' &&
						request.frame() === page.mainFrame() &&
						url.origin === MOCK_ORIGIN &&
						url.pathname === '/api/employee-appointment'
					);
				})
			);
		const [request] = await Promise.all([read, page.reload()]);
		const stored = await request.response();
		if (!stored) throw new Error('The reloaded page received no appointments response');
		expect(stored.status()).toBe(200);
		expect((await stored.json()).items).toContainEqual(
			expect.objectContaining({ ...recipientFields, id: appointmentId })
		);
		await expect(
			page.getByTestId('scheduled-meeting').getByRole('button', { name: `Actions for ${title}`, exact: true })
		).toBeVisible();
		expect(
			(await mock.calls('/api/employee-appointment')).filter(
				(call) => call.method === 'POST' && call.path === '/api/employee-appointment'
			)
		).toHaveLength(1);
	});
}

test('removing a guest before scheduling keeps only the intended participants', async ({ app, page }) => {
	const title = 'Guest cleanup';
	const first = 'guest-one@example.test';
	const middle = 'guest-two@example.test';
	const last = 'guest-three@example.test';
	await page.clock.setFixedTime(new Date('2027-03-22T12:00:00Z'));

	const posts: Record<string, unknown>[] = [];
	page.on('request', (request) => {
		const url = new URL(request.url());
		if (request.method() === 'POST' && url.origin === MOCK_ORIGIN && url.pathname === '/api/employee-appointment') {
			posts.push(request.postDataJSON());
		}
	});

	await app('/meet', { requireShell: false });
	await page.getByTestId('meetings-schedule').click();

	const dialog = page.getByRole('dialog');
	await dialog.locator('#meeting-title').fill(title);

	const address = dialog.getByRole('textbox', { name: 'Participants', exact: true });
	const chips = dialog.getByRole('list', { name: 'Participants', exact: true }).getByRole('listitem');

	for (const email of [first, middle, last]) {
		await address.fill(email);
		await address.press('Enter');
	}
	await expect(chips).toHaveText([first, middle, last]);

	await chips.nth(1).getByRole('button').click();
	await expect(chips).toHaveText([first, last]);

	const appointmentResponse = page.waitForResponse((response) => {
		const url = new URL(response.url());
		return (
			response.request().method() === 'POST' &&
			url.origin === MOCK_ORIGIN &&
			url.pathname === '/api/employee-appointment'
		);
	});
	await dialog.getByRole('button', { name: 'Schedule', exact: true }).click();

	const response = await appointmentResponse;
	expect(response.ok()).toBe(true);
	expect(posts).toEqual([expect.objectContaining({ agenda: title, emails: first + ', ' + last })]);
	await expect(page.getByTestId('meeting-scheduled')).toContainText(title);
	await dialog.getByRole('button', { name: 'Done', exact: true }).click();
	const read = page
		.waitForEvent('framenavigated', (frame) => frame === page.mainFrame())
		.then(() =>
			page.waitForRequest((request) => {
				const url = new URL(request.url());
				return (
					request.method() === 'GET' &&
					request.frame() === page.mainFrame() &&
					url.origin === MOCK_ORIGIN &&
					url.pathname === '/api/employee-appointment'
				);
			})
		);
	const [request] = await Promise.all([read, page.reload()]);
	const stored = await request.response();
	if (!stored) throw new Error('The reloaded page received no appointments response');
	expect(stored.status()).toBe(200);
	expect((await stored.json()).items).toContainEqual(
		expect.objectContaining({ agenda: title, emails: first + ', ' + last })
	);
	await expect(
		page.getByTestId('scheduled-meeting').getByRole('button', { name: 'Actions for ' + title, exact: true })
	).toBeVisible();
});

test('correcting a guest address keeps the participants already added', async ({ app, page }) => {
	const title = 'Client review';
	const first = 'alex@example.test';
	const second = 'sam@example.test';
	await page.clock.setFixedTime(new Date('2027-03-22T12:00:00Z'));
	const posts: Record<string, unknown>[] = [];
	page.on('request', (request) => {
		const url = new URL(request.url());
		if (request.method() === 'POST' && url.origin === MOCK_ORIGIN && url.pathname === '/api/employee-appointment')
			posts.push(request.postDataJSON());
	});
	await app('/meet', { requireShell: false });
	await page.getByTestId('meetings-schedule').click();
	const dialog = page.getByRole('dialog');
	await dialog.locator('#meeting-title').fill(title);
	const address = dialog.getByRole('textbox', { name: 'Participants', exact: true });
	const chips = dialog.getByRole('list', { name: 'Participants', exact: true }).getByRole('listitem');
	await address.fill(first);
	await address.press('Enter');
	await expect(chips).toHaveText([first]);
	await address.fill('sam');
	const schedule = dialog.getByRole('button', { name: 'Schedule', exact: true });
	await schedule.click();
	await expect(dialog.getByRole('alert')).toHaveText('Type an email address, or pick a team member.');
	await expect(address).toHaveValue('sam');
	await expect(chips).toHaveText([first]);
	expect(posts).toHaveLength(0);

	await address.fill(second);
	await schedule.click();
	await expect(page.getByTestId('meeting-scheduled')).toContainText(title);
	expect(posts).toEqual([expect.objectContaining({ agenda: title, emails: first + ', ' + second })]);
	await dialog.getByRole('button', { name: 'Done', exact: true }).click();
	await page.reload({ waitUntil: 'domcontentloaded' });
	const cards = page.getByTestId('scheduled-meeting');
	await expect(cards).toHaveCount(1);
	await expect(cards.getByRole('button', { name: 'Actions for ' + title, exact: true })).toBeVisible();
	const stored = await page.request.get(MOCK_ORIGIN + '/api/employee-appointment');
	expect(stored.ok()).toBe(true);
	expect((await stored.json()).items).toEqual([
		expect.objectContaining({ agenda: title, emails: first + ', ' + second })
	]);
	expect(posts).toHaveLength(1);
});

test('a host can rename an ongoing meeting after correcting a past reschedule', async ({ app, fixture, page }) => {
	const originalTitle = 'January ongoing review';
	const renamedTitle = 'January ongoing review renamed';
	const startDateTime = '2028-01-15T10:00:27.000Z';
	const endDateTime = '2028-01-15T10:30:27.000Z';

	const seeded = await page.request.post(`${MOCK_ORIGIN}/api/employee-appointment`, {
		data: {
			employeeId: fixture.ids.employee,
			organizationId: fixture.ids.organizationA,
			tenantId: fixture.ids.tenantA,
			agenda: originalTitle,
			location: `${APP_ORIGIN}/meet/jitsi?room=${encodeURIComponent(
				Buffer.from('january-room').toString('base64')
			)}`,
			startDateTime,
			endDateTime
		}
	});

	expect(seeded.ok()).toBe(true);
	const { id } = (await seeded.json()) as { id: string };
	expect(id).toBeTruthy();

	await page.clock.setFixedTime(new Date('2028-01-15T10:11:00.000Z'));

	await page.route(
		(url) => url.origin === MOCK_ORIGIN && url.pathname === '/api/user/me',
		async (route) => {
			if (route.request().method() !== 'GET') return route.fallback();
			const response = await route.fetch();
			const user = await response.json();
			return route.fulfill({ response, json: { ...user, timeZone: 'Europe/Madrid' } });
		}
	);

	const collection = MOCK_ORIGIN + '/api/employee-appointment';
	const collectionPath = new URL(collection).pathname;
	const writes: Array<{ method: string; path: string; body: Record<string, unknown> | null }> = [];

	page.on('request', (request) => {
		const url = new URL(request.url());
		if (
			url.origin !== MOCK_ORIGIN ||
			!(url.pathname === collectionPath || url.pathname.startsWith(collectionPath + '/'))
		)
			return;
		const method = request.method();
		if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
			writes.push({ method, path: url.pathname, body: request.postDataJSON() });
		}
	});

	await app('/meet', { requireShell: false });

	const cards = page.getByTestId('scheduled-meeting');
	const card = cards.filter({ hasText: originalTitle });
	await expect(card.getByRole('button', { name: `Join ${originalTitle}`, exact: true })).toBeVisible();
	await card.getByRole('button', { name: `Actions for ${originalTitle}`, exact: true }).click();
	await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();

	const dialog = page.getByRole('dialog');
	await expect(dialog.getByTestId('meeting-time-zone')).toContainText('Europe/Madrid');
	await expect(dialog.locator('#meeting-time')).toHaveValue(/^0?11:00(?:\s*AM)?$/i);

	const title = dialog.locator('#meeting-title');
	await expect(title).toHaveValue(originalTitle);

	await title.fill(renamedTitle);
	await dialog.locator('#meeting-time').fill('11:10');
	await dialog.getByRole('button', { name: 'Save changes', exact: true }).click();

	await expect(dialog.getByRole('alert')).toHaveText('Pick a time that has not passed.');
	expect(writes).toEqual([]);
	await expect(title).toHaveValue(renamedTitle);
	await expect(dialog.locator('#meeting-time')).toHaveValue(/^0?11:10(?:\s*AM)?$/i);

	await dialog.locator('#meeting-time').fill('11:00');
	await dialog.getByRole('button', { name: 'Save changes', exact: true }).click();
	await expect(dialog).toBeHidden();
	await expect(cards.filter({ hasText: renamedTitle })).toBeVisible();

	expect(writes).toEqual([
		{
			method: 'PUT',
			path: collectionPath + '/' + id,
			body: expect.objectContaining({ agenda: renamedTitle, startDateTime, endDateTime })
		}
	]);

	let reloaded = false;
	page.on('framenavigated', (frame) => {
		if (frame === page.mainFrame()) reloaded = true;
	});
	const reread = page.waitForRequest(
		(req) =>
			reloaded &&
			req.frame() === page.mainFrame() &&
			req.method() === 'GET' &&
			req.url().split('?')[0] === collection
	);
	await page.reload({ waitUntil: 'domcontentloaded' });
	const response = await (await reread).response();
	expect(response?.status()).toBe(200);
	const stored = (await response!.json()) as { items: Array<Record<string, unknown>> };
	expect(stored.items.filter((item) => item.id === id)).toEqual([
		expect.objectContaining({
			id,
			agenda: renamedTitle,
			startDateTime,
			endDateTime
		})
	]);

	expect(writes).toHaveLength(1);
	await expect(cards.getByRole('button', { name: `Actions for ${originalTitle}`, exact: true })).toHaveCount(0);
	await expect(cards).toHaveCount(1);
	await expect(cards.getByRole('button', { name: `Actions for ${renamedTitle}`, exact: true })).toBeVisible();
});
