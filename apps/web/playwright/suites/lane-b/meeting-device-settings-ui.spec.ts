import { expect, test } from '../../fixtures';

test('saving the recovered meeting camera keeps the default device on reopening', async ({ app, page }) => {
	const oldCamera = 'former-camera';
	const key = 'ever-teams:meeting-devices';
	const requests: unknown[] = [];
	await page.exposeFunction('recordCameraRequest', (video: unknown) => requests.push(video));
	await page.addInitScript((missingId) => {
		if (!('recordCameraRequest' in window) || typeof window.recordCameraRequest !== 'function') {
			throw new Error('Missing capture request recorder');
		}
		const record = window.recordCameraRequest;
		navigator.mediaDevices.getUserMedia = async (constraints) => {
			const video = constraints?.video;
			await record(video);
			const device = typeof video === 'object' && video.deviceId;
			if (device && typeof device === 'object' && 'exact' in device && device.exact === missingId) {
				throw new DOMException('Camera no longer connected', 'OverconstrainedError');
			}
			if (video !== true) throw new DOMException('Unknown camera request', 'NotFoundError');
			const canvas = document.createElement('canvas');
			canvas.width = 320;
			canvas.height = 180;
			const stream = canvas.captureStream(5);
			const brush = canvas.getContext('2d')!;
			const track = stream.getVideoTracks()[0];
			const interval = window.setInterval(() => {
				if (track.readyState === 'ended') return window.clearInterval(interval);
				brush.fillStyle = '#294c71';
				brush.fillRect(0, 0, canvas.width, canvas.height);
			}, 200);
			return stream;
		};
	}, oldCamera);
	await app('/meet', { requireShell: false });
	const stored = {
		audioEnabled: true,
		videoEnabled: true,
		audioInputId: '',
		videoInputId: oldCamera,
		audioOutputId: '',
		noiseFilter: false,
		hdVideo: true
	};
	await page.evaluate(({ key, stored }) => localStorage.setItem(key, JSON.stringify(stored)), { key, stored });
	const choices = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), key);
	const open = () => page.getByTestId('meetings-settings').click();
	const dialog = page.getByRole('dialog', { name: 'Audio and video', exact: true });
	const preview = dialog.getByRole('region', { name: 'Camera preview', exact: true }).locator('video');
	const camera = dialog.getByRole('combobox', { name: 'Camera', exact: true });
	const expectRecovered = async () => {
		const from = requests.length;
		await open();
		await expect(preview).toBeVisible();
		await expect(preview).toHaveJSProperty('videoWidth', 320);
		const selection = { deviceId: { exact: oldCamera } };
		const reads = requests.slice(from);
		expect(reads).toContainEqual(selection);
		expect(reads.at(-1)).toBe(true);
		await expect(camera).toHaveText('System default');
		await expect(dialog.getByTestId('meeting-noise-filter')).toHaveAttribute('aria-checked', 'false');
	};
	await expectRecovered();
	await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
	await expect(dialog).toBeHidden();
	expect(await choices()).toEqual(stored);
	await expectRecovered();
	await dialog.getByRole('button', { name: 'Save changes', exact: true }).click();
	await expect(dialog).toBeHidden();
	expect(await choices()).toEqual({ ...stored, videoInputId: '' });
	await page.reload({ waitUntil: 'domcontentloaded' });
	const from = requests.length;
	await open();
	await expect(preview).toBeVisible();
	await expect(preview).toHaveJSProperty('videoWidth', 320);
	expect(new Set(requests.slice(from))).toEqual(new Set([true]));
	await expect(camera).toHaveText('System default');
	await expect(dialog.getByTestId('meeting-noise-filter')).toHaveAttribute('aria-checked', 'false');
	await expect(dialog.getByTestId('meeting-hd-video')).toHaveAttribute('aria-checked', 'true');
});
