/// <reference types="cypress" />

/**
 * #3179, Reports > Project budget: a manager who narrows the report to some projects finds the same filters on their
 * next visit in the same organization, until they remove them.
 */
const PROJECT_BUDGET = '/reports/project-budget';
const STORAGE_KEY = 'ever-teams-project-budget-filters';
const REMOVE_SAVED_PROJECT_CHIP = 'button[aria-label="Remove Fixture Project"]';

function visitWithSavedFilters(saved: unknown) {
	cy.visit(PROJECT_BUDGET, {
		onBeforeLoad(window) {
			window.localStorage.clear();
			window.sessionStorage.clear();
			window.localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
		}
	});
	cy.get('body', { timeout: 20_000 }).should('be.visible');
	cy.waitForShellReady();
}

describe('Project budget filters kept for the next visit', () => {
	beforeEach(() => {
		cy.mockReset();
		cy.syntheticLogin();
	});

	it('opens on the saved project filter, and opens unfiltered once that filter was removed', () => {
		cy.fixture('bootstrap').then((fixture) => {
			visitWithSavedFilters({
				organizationId: fixture.ids.organizationA,
				filters: { projects: [fixture.ids.project], budgetTypes: [], statuses: [] }
			});
			cy.get(REMOVE_SAVED_PROJECT_CHIP, { timeout: 30_000 }).should('be.visible').click();
			cy.get(REMOVE_SAVED_PROJECT_CHIP).should('not.exist');

			cy.reload();
			cy.waitForShellReady();
			cy.contains('button', /^Filter$/, { timeout: 30_000 }).should('be.visible');
			cy.get(REMOVE_SAVED_PROJECT_CHIP).should('not.exist');
		});
	});
});
