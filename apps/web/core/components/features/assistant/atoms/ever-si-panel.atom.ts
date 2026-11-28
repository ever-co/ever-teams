import { atom } from 'jotai';
import { atomWithStorage } from 'jotai/utils';
import { EVER_SI_PANEL_WIDTH } from '../ever-si-panel-width';

/** The full-page view of Ever SI; the panel is not shown there, the page is Ever SI. */
export const EVER_SI_PATH = '/assistant';

/** The id of the panel, for the `aria-controls` of the buttons that open and close it. */
export const EVER_SI_PANEL_ID = 'ever-si-panel';

/** The id of the button on the sidebar's edge that opens the panel; focus goes back to it when the panel closes. */
export const EVER_SI_OPEN_BUTTON_ID = 'ever-si-open-button';

/** Where "show beside the page" leads from the full page when nobody came from another page. */
export const EVER_SI_DEFAULT_RETURN_PATH = '/';

/**
 * The page Ever SI was widened from (path and query), for the full page's "show beside the page" control to go
 * back to. Kept for the visit only: after a reload the control leads home.
 */
export const everSiReturnPathAtom = atom<string | null>(null);

/**
 * The person's own choice, remembered per browser: open, closed, or none made yet (`null`). Read on the first render
 * (the shell renders it on the client only), so a panel left open is there from the first paint instead of flashing
 * closed.
 */
const everSiPanelChoiceAtom = atomWithStorage<boolean | null>('ever-si-panel-open', null, undefined, {
	getOnInit: true
});

/**
 * The narrowest window Ever SI opens in by itself: there the sidebar, the panel at its standard width and the page
 * all have room (1280 − 256 − 384 leaves the page 640 px). A narrower desktop window shows the button on the
 * sidebar's edge instead, and a phone, where an open panel covers the whole screen, the row in its menu.
 */
const OPEN_BY_DEFAULT_MIN_WIDTH = 1280;

/**
 * Before any choice, Ever SI is open beside the page (owner, 2026-11-28: a person's first sign-in shows Ever SI at
 * its default width, the sidebar on its left and the home page on its right).
 */
function isOpenByDefault() {
	return typeof window !== 'undefined' && window.innerWidth >= OPEN_BY_DEFAULT_MIN_WIDTH;
}

/**
 * {@link isOpenByDefault}, followed across resizes while something shows the panel's state (`onMount`), so the
 * default narrows with the window: a docked default collapses below 1280 px, and a window narrowed to a phone's
 * width never opens the full-screen sheet by itself. `null` until mounted; a read before that measures once.
 */
const opensByDefaultAtom = atom<boolean | null>(null);
opensByDefaultAtom.onMount = (set) => {
	const follow = () => set(isOpenByDefault());
	follow();
	window.addEventListener('resize', follow);
	return () => window.removeEventListener('resize', follow);
};

/**
 * Whether the Ever SI panel is open: the person's choice, else open while the window is wide enough for it. A choice
 * stops the following: the default's atom is then not read, so not mounted.
 */
export const everSiPanelOpenAtom = atom(
	(get) => get(everSiPanelChoiceAtom) ?? get(opensByDefaultAtom) ?? isOpenByDefault(),
	(_get, set, isOpen: boolean) => set(everSiPanelChoiceAtom, isOpen)
);

/** The width the person gave the panel, remembered per browser; clamped to the window where it is used. */
export const everSiPanelWidthAtom = atomWithStorage<number>(
	'ever-si-panel-width',
	EVER_SI_PANEL_WIDTH.default,
	undefined,
	{ getOnInit: true }
);
