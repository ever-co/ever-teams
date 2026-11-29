/// <reference types="cypress" />

/**
 * The home task block sets the task field beside the timer. The Ever SI panel, docked by default, takes part of the
 * page's width: the block then had the room of a tablet in a wide window, and still set the two side by side, so the
 * task field shrank to a few pixels. The block now sets them side by side only when its own room fits both.
 */
const TASK_FIELD_MIN_WIDTH_PX = 240;

/** The task field, the timer's pane and the block around them, as the page draws them. */
function taskBlockParts(doc: Document) {
	const pane = doc.querySelector('[data-timer-surface]') as HTMLElement;
	const block = pane.parentElement as HTMLElement;
	const field = block.querySelector('input:not([type="checkbox"]):not([type="hidden"])') as HTMLInputElement;
	return {
		pane: pane.getBoundingClientRect(),
		block: block.getBoundingClientRect(),
		field: field.getBoundingClientRect()
	};
}

describe('the home task block in the room the page leaves it', () => {
	beforeEach(() => {
		cy.mockReset();
		cy.syntheticLogin();
	});

	it('sets the task field above the timer, at a readable width, beside the docked Ever SI panel', () => {
		cy.viewport(1280, 800);
		cy.hardVisit('/');

		cy.get('#ever-si-panel', { timeout: 30_000 }).should('be.visible');
		cy.get('[data-timer-surface]', { timeout: 30_000 }).should('be.visible');
		cy.get('[data-timer-surface]').parent().find('input:not([type="checkbox"])').should('be.visible');
		cy.document().then((doc) => {
			const { pane, field } = taskBlockParts(doc);

			expect(field.width, 'the task field width').to.be.at.least(TASK_FIELD_MIN_WIDTH_PX);
			expect(field.top, 'the task field starts under the timer').to.be.at.least(pane.bottom);
		});
	});

	it('keeps the task field beside the timer when the block has room for both', () => {
		cy.viewport(1920, 1080);
		cy.hardVisit('/');

		cy.get('#ever-si-panel', { timeout: 30_000 }).should('be.visible');
		cy.get('[data-timer-surface]', { timeout: 30_000 }).should('be.visible');
		cy.get('[data-timer-surface]').parent().find('input:not([type="checkbox"])').should('be.visible');
		cy.document().then((doc) => {
			const { pane, field, block } = taskBlockParts(doc);

			expect(block.width, 'the block has room for both').to.be.at.least(896);
			expect(field.right, 'the task field ends before the timer').to.be.at.most(pane.left);
			expect(field.top, 'the task field sits on the timer line').to.be.below(pane.bottom);
			expect(field.width, 'the task field width').to.be.at.least(TASK_FIELD_MIN_WIDTH_PX);
		});
	});
});
