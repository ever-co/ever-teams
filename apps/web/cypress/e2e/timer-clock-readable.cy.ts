/// <reference types="cypress" />

/**
 * #5702, the home timer: a run started on another device shows where it started (a glyph beside the clock), and with
 * breaks turned on the break button joins the round controls. Neither the glyph nor a button may cover a digit of the
 * running clock, on a phone or at a desk.
 */
const PHONE_RUN_AGE_MS = 1.25 * 60 * 60 * 1000;
const WIDTHS: ReadonlyArray<[number, number]> = [
	[360, 640],
	[1440, 900]
];

interface DrawnBox {
	left: number;
	right: number;
	top: number;
	bottom: number;
}

function drawnBoxesCross(a: DrawnBox, b: DrawnBox) {
	const apartSideways = a.right <= b.left || b.right <= a.left;
	const apartUpDown = a.bottom <= b.top || b.bottom <= a.top;
	return !apartSideways && !apartUpDown;
}

/** The digits as drawn: the text's own box, which can be wider than the box of the heading around it. */
function clockDigitsOf(clock: HTMLElement): DrawnBox {
	const range = clock.ownerDocument.createRange();
	range.selectNodeContents(clock);
	return range.getBoundingClientRect();
}

function isDrawnOnPage(element: Element) {
	const box = element.getBoundingClientRect();
	return box.width > 0 && box.height > 0;
}

/** The glyph and the round buttons around the clock, by name. The clock's own trigger (its start time) is its text. */
function clockNeighboursOf(clock: HTMLElement) {
	const surface = clock.closest('[data-timer-surface]') as Element;
	const neighbours: Array<{ name: string; box: DrawnBox }> = [];
	surface.querySelectorAll('[data-timer-source] svg').forEach((glyph) => {
		neighbours.push({ name: 'the source glyph', box: glyph.getBoundingClientRect() });
	});
	surface.querySelectorAll('button').forEach((button) => {
		const isTheClock = clock.contains(button) || button.contains(clock);
		if (isTheClock || !isDrawnOnPage(button)) {
			return;
		}
		neighbours.push({ name: button.getAttribute('aria-label') ?? 'a button', box: button.getBoundingClientRect() });
	});
	return neighbours;
}

describe('the home timer with a run from the phone app', () => {
	beforeEach(() => {
		cy.mockReset();
		cy.syntheticLogin();
		cy.mockScenario({
			timerRunning: true,
			timerSource: 'MOBILE',
			timerStartedAt: new Date(Date.now() - PHONE_RUN_AGE_MS).toISOString(),
			allowBreaks: true
		});
	});

	for (const [width, height] of WIDTHS) {
		it(`leaves every digit of the clock clear of its glyph and its buttons at ${width}px`, () => {
			cy.viewport(width, height);
			cy.hardVisit('/');

			cy.get('[data-timer-surface] [aria-label="Take a break"]', { timeout: 30_000 }).should('be.visible');
			cy.get('[data-timer-surface] [data-timer-source] svg').should('be.visible');
			cy.get('[data-timer-surface] h3')
				.should('contain.text', ':')
				.then(($clock) => {
					const clock = $clock[0];
					const digits = clockDigitsOf(clock);
					const neighbours = clockNeighboursOf(clock);

					expect(neighbours.map((neighbour) => neighbour.name)).to.include.members([
						'the source glyph',
						'Take a break',
						'Stop timer'
					]);
					for (const neighbour of neighbours) {
						expect(drawnBoxesCross(digits, neighbour.box), `${neighbour.name} covers no digit`).to.equal(
							false
						);
					}
				});
		});
	}
});
