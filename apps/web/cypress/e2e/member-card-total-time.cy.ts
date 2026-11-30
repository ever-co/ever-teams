/// <reference types="cypress" />

/**
 * On a phone, a member's own card shows how long they worked today beside their name and e-mail. The name kept a
 * fixed three quarters of the card, so "Total time:" broke over two lines and the card's header read on three.
 */

/** How many lines a piece of text takes on the page. */
function drawnLinesOf(element: Element) {
	const range = element.ownerDocument.createRange();
	range.selectNodeContents(element);
	const tops = Array.from(range.getClientRects()).map((rect) => Math.round(rect.top));
	return new Set(tops).size;
}

describe("one's own member card on a phone", () => {
	beforeEach(() => {
		cy.mockReset();
		cy.syntheticLogin();
	});

	it('reads the total time on one line for its label and one for its value', () => {
		cy.viewport(360, 640);
		cy.hardVisit('/');

		cy.contains('span', /^Total time:$/, { timeout: 30_000 })
			.filter(':visible')
			.first()
			.then(($label) => {
				const label = $label[0];
				const value = label.nextElementSibling as Element;

				expect(drawnLinesOf(label), 'lines of "Total time:"').to.equal(1);
				expect(drawnLinesOf(value), 'lines of the total').to.equal(1);
			});
	});
});
