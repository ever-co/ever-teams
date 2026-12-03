import { text as readText } from 'node:stream/consumers';
import { expect, test } from '../../fixtures';
import { APP_ORIGIN, MOCK_ORIGIN } from '../../test-servers';

// cspell:ignore DTEND DTSTART VCALENDAR VEVENT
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
