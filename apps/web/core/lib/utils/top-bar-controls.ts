/** The top bar's group of secondary controls (navbar), which the account menu carries whenever the bar hides it (#5691) */
export const TOP_BAR_CONTROLS_SELECTOR = '[data-top-bar-controls]';

/**
 * Whether the top bar shows its secondary controls now. The bar's own width decides it, and the open sidebar, the
 * Ever SI panel and the bar's padding all narrow it, so no window width can tell. No bar found counts as hidden, so
 * the controls always stay reachable from the menu.
 */
export function topBarShowsItsControls(): boolean {
	if (typeof document === 'undefined') {
		return false;
	}
	const group = document.querySelector(TOP_BAR_CONTROLS_SELECTOR);
	if (!group) {
		return false;
	}
	return getComputedStyle(group).display !== 'none';
}

/** Before the page runs there is no bar to read: the menu carries the controls. */
export function topBarShowsNoControlsYet(): boolean {
	return false;
}

/**
 * Calls `onChange` whenever the bar's width may change what it shows: the window's width, or the bar's own as the
 * sidebar or Ever SI opens beside it. The returned function stops it.
 */
export function watchTopBarWidth(onChange: () => void): () => void {
	window.addEventListener('resize', onChange);
	const bar = document.querySelector(TOP_BAR_CONTROLS_SELECTOR)?.closest('header');
	let observer: ResizeObserver | null = null;
	const canObserveBar = Boolean(bar) && typeof ResizeObserver !== 'undefined';
	if (canObserveBar && bar) {
		observer = new ResizeObserver(onChange);
		observer.observe(bar);
	}
	return () => {
		window.removeEventListener('resize', onChange);
		observer?.disconnect();
	};
}
