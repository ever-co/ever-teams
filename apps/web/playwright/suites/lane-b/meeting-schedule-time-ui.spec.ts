import { expect, test } from '../../fixtures';
import { MOCK_ORIGIN } from '../../test-servers';

const missingSpringForwardAlert =
	'This time does not exist in this time zone: the clocks change then. Pick another time.';

type AppointmentPost = {
	startDateTime: string;
	endDateTime: string;
};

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
