'use client';

import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import {
	ILicenceNotice,
	ILicenceSummary,
	LicenceDismissals,
	dismissNotice,
	readDismissals,
	shouldShowNotice
} from '@/core/lib/licence/licence-suggestions';
import { useLicenceSummary } from './use-licence-summary';

export interface LicenceMembersNoticeReading {
	notice: ILicenceNotice;
	summary: ILicenceSummary;
	/** Hides this kind of notice for this person: 30 days at least, and until the gap has grown. */
	dismiss: () => void;
}

/** Reading `window.localStorage` itself throws where the browser keeps no site data. */
function browserStorage(): Storage | null {
	try {
		return window.localStorage;
	} catch {
		return null;
	}
}

const subscribeToNothing = () => () => undefined;
const inBrowser = () => true;
const onServer = () => false;

/**
 * The members notice of the signed-in shell, or `null`: a self-hosted workspace whose members passed what its
 * licence covers (or what a licence includes, when it has none), shown to its administrators only, until that
 * person dismisses it. What each person dismissed is kept in their browser, per kind of notice.
 *
 * It suggests and does nothing else: no control is switched off and no page is held back, for anyone.
 */
export function useLicenceMembersNotice(): LicenceMembersNoticeReading | null {
	const reading = useLicenceSummary();
	// The browser's storage is read after hydration only: the server renders no notice
	const isBrowser = useSyncExternalStore(subscribeToNothing, inBrowser, onServer);
	// One moment per visit to a page: a notice dismissed 30 days ago is weighed against it
	const [now] = useState(() => Date.now());
	// What was dismissed during this visit, also where the browser stores nothing
	const [dismissedHere, setDismissedHere] = useState<Record<string, LicenceDismissals>>({});

	const userId = reading?.userId ?? null;
	const summary = reading?.summary ?? null;
	const notice = summary?.notice ?? null;

	const stored = useMemo<LicenceDismissals>(() => {
		if (!isBrowser || !userId) return {};
		return readDismissals(browserStorage(), userId);
	}, [isBrowser, userId]);

	const dismiss = useCallback(() => {
		if (!userId || !notice) return;
		const dismissals = dismissNotice(browserStorage(), userId, notice, Date.now());
		// Added to what this visit already holds: where the browser stores nothing, `dismissals` carries this
		// kind only, and the other kind dismissed earlier in the visit must stay dismissed
		setDismissedHere((current: Record<string, LicenceDismissals>) => ({
			...current,
			[userId]: { ...current[userId], ...dismissals }
		}));
	}, [userId, notice]);

	return useMemo(() => {
		if (!isBrowser || !userId || !summary || !notice) return null;
		const dismissals = { ...stored, ...dismissedHere[userId] };
		if (!shouldShowNotice(notice, dismissals, now)) return null;
		return { notice, summary, dismiss };
	}, [isBrowser, userId, summary, notice, stored, dismissedHere, now, dismiss]);
}
