import {
	ILicenceSummary,
	isCloudAnswer,
	isCloudMemoFresh,
	parseLicenceSummary,
	readCloudMemo,
	writeCloudMemo
} from '@/core/lib/licence/licence-suggestions';

/**
 * The licence suggestions of this workspace, read from this web app's own `/api/licence-summary` route (same
 * origin, with the session cookies, never cached), which asks the paired Gauzy API as the signed-in person.
 * The browser itself asks no other host.
 *
 * Everything that is not a summary to show is `null`, silently: 401, 403, 404, 204, a server error, a
 * network error, an answer of another shape. Nothing is thrown, nothing is logged, nothing is retried.
 *
 * An answer that says Ever operates the installation is remembered for an hour (in this browser, and in
 * memory where the browser refuses to store): during that hour no request is made at all.
 */

export const LICENCE_SUMMARY_PATH = '/api/licence-summary';

interface LicenceSummaryServiceDeps {
	fetch?: typeof globalThis.fetch;
	/** The browser's storage, or `null` where there is none (reading it can throw where the browser keeps no site data). */
	storage?: () => Pick<Storage, 'getItem' | 'setItem'> | null;
	now?: () => number;
}

function browserStorage(): Storage | null {
	try {
		return typeof window === 'undefined' ? null : window.localStorage;
	} catch {
		return null;
	}
}

export function createLicenceSummaryService(deps: LicenceSummaryServiceDeps = {}) {
	const storageOf = deps.storage ?? browserStorage;
	const now = deps.now ?? Date.now;
	/** The cloud answer of this visit, for a browser that stores nothing. */
	let cloudLearntAt: number | null = null;

	const isCloudRemembered = (): boolean =>
		isCloudMemoFresh(cloudLearntAt, now()) || isCloudMemoFresh(readCloudMemo(storageOf()), now());

	return {
		isCloudRemembered,

		async read(signal?: AbortSignal): Promise<ILicenceSummary | null> {
			if (isCloudRemembered()) return null;
			const fetchImpl = deps.fetch ?? globalThis.fetch;
			let body: unknown;
			try {
				const response = await fetchImpl(LICENCE_SUMMARY_PATH, {
					signal,
					credentials: 'same-origin',
					cache: 'no-store',
					headers: { accept: 'application/json' }
				});
				if (response.status !== 200) return null;
				body = await response.json();
			} catch {
				return null;
			}
			const summary = parseLicenceSummary(body);
			if (!summary) return null;
			if (isCloudAnswer(summary)) {
				cloudLearntAt = now();
				writeCloudMemo(storageOf(), cloudLearntAt);
				return null;
			}
			return summary;
		}
	};
}

export const licenceSummaryService = createLicenceSummaryService();
