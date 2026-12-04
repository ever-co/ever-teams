import { text as readText } from 'node:stream/consumers';
import { expect, test } from '../../fixtures';
import { APP_ORIGIN, MOCK_ORIGIN } from '../../test-servers';

// cspell:ignore DTEND DTSTART VCALENDAR VEVENT
test('downloading an edited meeting invitation keeps the original calendar identity', async ({ app, page }) => {
	await page.clock.setFixedTime(new Date('2027-01-15T08:00:00Z'));
	await app('/meet', { requireShell: false });
	const start = new Date('2027-01-15T10:00:00Z');
	const date = start.toISOString().slice(0, 10);
	const time = start.toISOString().slice(11, 16);
	const originalTitle = 'Old, invite title';
	const updatedTitle = 'New, invite title';
	const originalDescription = 'Original notes';

	await page.getByTestId('meetings-schedule').click();
	const dialog = page.getByRole('dialog');
	await dialog.locator('#meeting-title').fill(originalTitle);
	await dialog.locator('#meeting-description').fill(originalDescription);
	await expect(dialog.getByTestId('meeting-time-zone')).toContainText('UTC');
	await dialog.locator('#meeting-date').fill(date);
	await dialog.locator('#meeting-time').fill(time);

	const saved = page.waitForResponse((response) => {
		const url = new URL(response.url());
		return (
			url.origin === MOCK_ORIGIN &&
			url.pathname === '/api/employee-appointment' &&
			response.request().method() === 'POST'
		);
	});
	await dialog.getByRole('button', { name: 'Schedule', exact: true }).click();
	const response = await saved;
	expect(response.ok()).toBe(true);
	const appointment = (await response.json()) as { id: string; location: string };
	expect(appointment.id).toBeTruthy();
	const link = new URL(appointment.location);
	expect(link.origin).toBe(APP_ORIGIN);
	expect(['/meet/livekit', '/meet/jitsi']).toContain(link.pathname);

	const uid = `UID:${appointment.id}@ever-teams`;
	const dtStart = `DTSTART:${start
		.toISOString()
		.replace(/[-:]/g, '')
		.replace(/\.\d{3}Z$/, 'Z')}`;

	await expect(dialog.getByTestId('meeting-scheduled')).toContainText(originalTitle);
	await dialog.getByRole('button', { name: 'Done', exact: true }).click();
	await expect(dialog).toBeHidden();

	const card = page.getByTestId('scheduled-meeting').filter({ hasText: originalTitle });
	await expect(card).toBeVisible();
	await card.getByRole('button', { name: `Actions for ${originalTitle}`, exact: true }).click();
	await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();

	await dialog.locator('#meeting-title').fill(updatedTitle);
	await dialog.getByRole('combobox', { name: 'Duration', exact: true }).click();
	await page.getByRole('option', { name: '60 min', exact: true }).click();
	const [updated] = await Promise.all([
		page.waitForResponse(
			(res) =>
				new URL(res.url()).origin === MOCK_ORIGIN &&
				new URL(res.url()).pathname === '/api/employee-appointment/' + appointment.id &&
				res.request().method() === 'PUT'
		),
		dialog.getByRole('button', { name: 'Save changes', exact: true }).click()
	]);
	expect(updated.ok()).toBe(true);
	const revised = await updated.json();
	expect(revised).toMatchObject({
		endDateTime: '2027-01-15T11:00:00.000Z',
		description: originalDescription,
		id: appointment.id,
		agenda: updatedTitle,
		startDateTime: start.toISOString()
	});
	await expect(dialog).toBeHidden();

	await page.reload();
	const editedCard = page.getByTestId('scheduled-meeting').filter({ hasText: updatedTitle });
	await expect(editedCard).toBeVisible();
	await editedCard.getByRole('button', { name: `Actions for ${updatedTitle}`, exact: true }).click();

	const addToCalendar = page.getByRole('menuitem', { name: 'Add to calendar', exact: true });
	await expect(addToCalendar).toBeVisible();

	const downloading = page.waitForEvent('download');
	await addToCalendar.click();
	const download = await downloading;
	expect(download.suggestedFilename()).toBe('New-invite-title.ics');

	const stream = await download.createReadStream();
	if (!stream) throw new Error('The calendar invitation has no readable download');
	const lines = (await readText(stream))
		.replace(/\r\n[ \t]/g, '')
		.trimEnd()
		.split('\r\n');
	const ics = lines.join('\r\n');

	expect(lines).toEqual(expect.arrayContaining([uid, dtStart, String.raw`SUMMARY:New\, invite title`]));
	const revisedLink = new URL(revised.location);
	expect(revisedLink.origin + revisedLink.pathname).toBe(link.origin + link.pathname);
	const roomParam = link.pathname === '/meet/livekit' ? 'roomName' : 'room';
	expect(link.searchParams.get(roomParam)).toBeTruthy();
	expect(revisedLink.searchParams.get(roomParam)).toBe(link.searchParams.get(roomParam));
	expect(revisedLink.searchParams.get('title')).toBe(updatedTitle);
	expect(lines).toContain(`DESCRIPTION:${originalDescription}\\n\\n${revisedLink.href}`);
	expect(lines).toContain('DTEND:20270115T110000Z');
	expect(lines).toContain('URL:' + revisedLink.href);
	expect(lines.filter((line) => line === 'BEGIN:VEVENT')).toHaveLength(1);
	expect(ics).not.toContain(String.raw`SUMMARY:Old\, invite title`);
});

test('a long meeting title keeps its accented text in the downloaded calendar invitation', async ({ app }) => {
	const page = await app('/meet');
	const year = new Date().getUTCFullYear() + 1;
	const title = 'Café '.repeat(13) + 'review; planning';

	await page.getByTestId('meetings-schedule').click();
	const dialog = page.getByRole('dialog');
	await dialog.locator('#meeting-title').fill(title);
	await dialog.locator('#meeting-date').fill(`${year}-01-15`);
	await dialog.locator('#meeting-time').fill('10:00');

	const [response] = await Promise.all([
		page.waitForResponse(
			(response) =>
				response.url() === `${MOCK_ORIGIN}/api/employee-appointment` && response.request().method() === 'POST'
		),
		dialog.getByRole('button', { name: 'Schedule' }).click()
	]);
	expect(response.ok()).toBe(true);
	const appointment = await response.json();
	expect(appointment.agenda).toBe(title);
	await expect(dialog.getByTestId('meeting-scheduled')).toContainText(title);

	const [download] = await Promise.all([
		page.waitForEvent('download'),
		dialog.getByRole('button', { name: 'Add to calendar', exact: true }).click()
	]);

	const stream = await download.createReadStream();
	if (!stream) throw new Error('The calendar invitation has no readable download');
	expect(download.suggestedFilename()).toMatch(/\.ics$/);
	const lines = (await readText(stream)).split('\r\n');

	const summaryStart = lines.findIndex((line) => line.startsWith('SUMMARY:'));
	expect(summaryStart).toBeGreaterThanOrEqual(0);
	const summaryLines = [lines[summaryStart]];
	for (let i = summaryStart + 1; i < lines.length && lines[i].startsWith(' '); i += 1) summaryLines.push(lines[i]);

	expect(summaryLines.length).toBeGreaterThan(1);
	for (const line of summaryLines) expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);

	const unfolded = summaryLines.map((line) => (line.startsWith(' ') ? line.slice(1) : line)).join('');
	expect(unfolded).toBe(`SUMMARY:${title.replace(/;/g, '\\;')}`);
	expect(lines).toContain(`UID:${appointment.id}@ever-teams`);
	expect(lines.filter((line) => line === 'BEGIN:VEVENT').length).toBe(1);
	expect(lines.filter((line) => line === 'END:VEVENT').length).toBe(1);
});

test('downloads a calendar invitation for the room and time just scheduled', async ({ app }) => {
	const page = await app('/meet');
	const year = new Date().getUTCFullYear() + 1;
	await page.getByTestId('meetings-schedule').click();
	const dialog = page.getByRole('dialog');
	await dialog.locator('#meeting-title').fill('Roadmap, review');
	await dialog.locator('#meeting-description').fill('Bring the release notes');
	await expect(dialog.getByTestId('meeting-time-zone')).toContainText('UTC');
	await dialog.locator('#meeting-date').fill(`${year}-01-15`);
	await dialog.locator('#meeting-time').fill('10:00');

	const saved = page.waitForResponse((response) => {
		const url = new URL(response.url());
		return (
			url.origin === MOCK_ORIGIN &&
			url.pathname === '/api/employee-appointment' &&
			response.request().method() === 'POST'
		);
	});
	await dialog.getByRole('button', { name: 'Schedule', exact: true }).click();
	const response = await saved;
	expect(response.ok()).toBe(true);
	const appointment = (await response.json()) as { id: string; location: string };
	expect(appointment.id).toBeTruthy();
	const link = new URL(appointment.location);
	expect(link.origin).toBe(APP_ORIGIN);
	expect(['/meet/livekit', '/meet/jitsi']).toContain(link.pathname);
	const roomParam = link.pathname === '/meet/livekit' ? 'roomName' : 'room';
	expect(link.searchParams.get(roomParam)).toBeTruthy();
	expect(link.searchParams.get('title')).toBe('Roadmap, review');
	await expect(dialog.getByTestId('meeting-scheduled')).toContainText('Roadmap, review');
	const downloading = page.waitForEvent('download');
	await dialog.getByRole('button', { name: 'Add to calendar', exact: true }).click();
	const download = await downloading;
	expect(download.suggestedFilename()).toBe('Roadmap-review.ics');
	const stream = await download.createReadStream();
	if (!stream) throw new Error('The calendar invitation has no readable download');
	const lines = (await readText(stream))
		.replace(/\r\n[ \t]/g, '')
		.trimEnd()
		.split('\r\n');
	expect(lines.filter((line) => line === 'BEGIN:VEVENT')).toHaveLength(1);
	expect(lines[0]).toBe('BEGIN:VCALENDAR');
	expect(lines.slice(-2)).toEqual(['END:VEVENT', 'END:VCALENDAR']);
	expect(lines).toEqual(
		expect.arrayContaining([
			`UID:${appointment.id}@ever-teams`,
			`DTSTART:${year}0115T100000Z`,
			`DTEND:${year}0115T103000Z`,
			String.raw`SUMMARY:Roadmap\, review`,
			`URL:${link.href}`,
			`DESCRIPTION:Bring the release notes\\n\\n${link.href}`
		])
	);
});
