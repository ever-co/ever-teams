'use client';

import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import {
	ILicenceNotice,
	ILicenceSummary,
	LicenceDismissals,
	dismissNotice,
	dismissalsKeyOf,
	parseDismissals,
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

/** What the browser stores of `userId`'s dismissals, as text: `null` when nothing is stored or readable. */
function storedRecordOf(userId: string | null): string | null {
	if (!userId) return null;
	try {
		return window.localStorage.getItem(dismissalsKeyOf(userId));
	} catch {
		return null;
	}
}

const subscribeToNothing = () => () => undefined;
const inBrowser = () => true;
const onServer = () => false;
const noRecord = () => null;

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
	// What was dismissed during this visit: it holds where the browser stores nothing, whatever other tabs do
	const [dismissedHere, setDismissedHere] = useState<Record<string, LicenceDismissals>>({});

	const userId = reading?.userId ?? null;
	const summary = reading?.summary ?? null;
	const notice = summary?.notice ?? null;

	// The same person may close the notice in another tab: the browser says so in this one. Only that
	// person's record is followed, and a storage cleared as a whole (announced without a key)
	const subscribeToRecord = useCallback(
		(onChange: () => void) => {
			if (!userId) return () => undefined;
			const key = dismissalsKeyOf(userId);
			const onStorage = (event: StorageEvent) => {
				if (event.key === key || event.key === null) onChange();
			};
			window.addEventListener('storage', onStorage);
			return () => window.removeEventListener('storage', onStorage);
		},
		[userId]
	);
	// Read as text, so an unchanged record is the same value on every read; nothing on the server
	const storedRecord = useSyncExternalStore(subscribeToRecord, () => storedRecordOf(userId), noRecord);
	const stored = useMemo<LicenceDismissals>(() => parseDismissals(storedRecord), [storedRecord]);

	const dismiss = useCallback(() => {
		if (!userId || !notice) return;
		const dismissals = dismissNotice(browserStorage(), userId, notice, Date.now());
		// Only the kind closed here is added to what this visit already holds. `dismissals` is the whole stored
		// record where the browser stores one: an old record of the other kind copied from it would outweigh a
		// newer one written by another tab. The other kind closed earlier in the visit stays closed
		const closed = dismissals[notice.kind];
		if (!closed) return;
		setDismissedHere((current: Record<string, LicenceDismissals>) => ({
			...current,
			[userId]: { ...current[userId], [notice.kind]: closed }
		}));
	}, [userId, notice]);

	return useMemo(() => {
		if (!isBrowser || !userId || !summary || !notice) return null;
		const dismissals = { ...stored, ...dismissedHere[userId] };
		if (!shouldShowNotice(notice, dismissals, now)) return null;
		return { notice, summary, dismiss };
	}, [isBrowser, userId, summary, notice, stored, dismissedHere, now, dismiss]);
}
