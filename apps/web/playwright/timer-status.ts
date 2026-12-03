import type { Frame, Page, Request } from '@playwright/test';
import { MOCK_ORIGIN } from './test-servers';

/** Read the new document's timer status even if the old document has a heartbeat in flight. */
export async function reloadAndReadTimerStatus(page: Page): Promise<unknown> {
	const reads = new WeakSet<Request>();
	const trackRead = (request: Request) => {
		const url = new URL(request.url());
		if (
			request.method() === 'GET' &&
			url.origin === MOCK_ORIGIN &&
			url.pathname === '/api/timesheet/timer/status' &&
			request.frame() === page.mainFrame()
		) {
			reads.add(request);
		}
	};
	const onNavigation = (frame: Frame) => {
		if (frame === page.mainFrame()) {
			page.off('framenavigated', onNavigation);
			page.on('request', trackRead);
		}
	};
	page.on('framenavigated', onNavigation);
	try {
		const [response] = await Promise.all([
			page.waitForResponse((response) => response.ok() && reads.has(response.request())),
			page.reload({ waitUntil: 'domcontentloaded' })
		]);
		return await response.json();
	} finally {
		page.off('framenavigated', onNavigation);
		page.off('request', trackRead);
	}
}
