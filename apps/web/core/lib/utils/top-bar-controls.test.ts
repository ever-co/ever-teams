/** @jest-environment jsdom */

import { TOP_BAR_CONTROLS_SELECTOR, topBarShowsItsControls } from './top-bar-controls';

function drawTheBarControls(display: string) {
	const group = document.createElement('div');
	group.setAttribute('data-top-bar-controls', '');
	group.style.display = display;
	document.body.appendChild(group);
	return group;
}

afterEach(() => {
	document.body.innerHTML = '';
});

describe('topBarShowsItsControls', () => {
	it('finds the group by its marker', () => {
		const group = drawTheBarControls('flex');

		expect(document.querySelector(TOP_BAR_CONTROLS_SELECTOR)).toBe(group);
	});

	it('is true while the bar shows its controls', () => {
		drawTheBarControls('flex');

		expect(topBarShowsItsControls()).toBe(true);
	});

	it('is false once the bar is too narrow and hides them', () => {
		drawTheBarControls('none');

		expect(topBarShowsItsControls()).toBe(false);
	});

	it('is false on a page with no top bar, so the menu keeps them', () => {
		expect(topBarShowsItsControls()).toBe(false);
	});
});
