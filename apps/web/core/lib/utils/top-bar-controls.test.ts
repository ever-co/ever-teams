/** @jest-environment jsdom */

import { TOP_BAR_CONTROLS_SELECTOR, topBarShowsItsControls, watchTopBarWidth } from './top-bar-controls';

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

describe('watchTopBarWidth', () => {
	it('calls back when the window changes width, until it is stopped', () => {
		const onChange = jest.fn();
		const stop = watchTopBarWidth(onChange);

		window.dispatchEvent(new Event('resize'));
		stop();
		window.dispatchEvent(new Event('resize'));

		expect(onChange).toHaveBeenCalledTimes(1);
	});

	it('watches the bar itself, which the sidebar or Ever SI narrows without a window resize', () => {
		const observe = jest.fn();
		const disconnect = jest.fn();
		const original = window.ResizeObserver;
		window.ResizeObserver = jest.fn(() => ({
			observe,
			disconnect,
			unobserve: jest.fn()
		})) as unknown as typeof ResizeObserver;
		const header = document.createElement('header');
		header.appendChild(drawTheBarControls('flex'));
		document.body.appendChild(header);

		const stop = watchTopBarWidth(jest.fn());
		stop();
		window.ResizeObserver = original;

		expect(observe).toHaveBeenCalledWith(header);
		expect(disconnect).toHaveBeenCalled();
	});
});
