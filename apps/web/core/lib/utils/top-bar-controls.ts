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
