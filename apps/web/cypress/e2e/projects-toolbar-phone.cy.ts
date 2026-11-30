/// <reference types="cypress" />

/**
 * The Projects page on a phone: its search shared a line with the date, Filter and Display controls and was squeezed
 * to a few letters. It now takes a line of its own, as the Clients page's search does.
 */
const PROJECT_SEARCH_MIN_WIDTH_PX = 240;

describe('the Projects toolbar on a phone', () => {
	beforeEach(() => {
		cy.mockReset();
		cy.syntheticLogin();
	});

	it('gives the search a line of its own', () => {
		cy.viewport(360, 640);
		cy.hardVisit('/projects');

		cy.get('input[type="search"][placeholder="Search projects"]', { timeout: 30_000 })
			.should('be.visible')
			.then(($input) => {
				const field = $input[0].closest('label') as Element;

				expect(field.getBoundingClientRect().width, 'the search field width').to.be.at.least(
					PROJECT_SEARCH_MIN_WIDTH_PX
				);
			});
	});
});
