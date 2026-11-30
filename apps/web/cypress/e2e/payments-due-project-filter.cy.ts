/// <reference types="cypress" />

/**
 * #3176, Reports > Payments due: a manager filters what is owed by project as well as by member. The Filter menu offers
 * the organization's projects; a picked project is sent to Gauzy's owed report as `projectIds` and shows as a chip, an
 * empty result names the picked projects rather than the members, and removing the chip brings back the whole report.
 */
const PAYMENTS_DUE = '/reports/payments-due';
const OWED_REPORT = '**/timesheet/time-log/report/owed-report*';
const REMOVE_PROJECT_CHIP = 'button[aria-label="Remove Fixture Project"]';

/** The project ids an owed report request asks for, as Gauzy's query DTO reads them (`projectIds[0]=…`). */
function owedProjectIdsOf(url: string) {
	const params = new URL(url).searchParams;
	const ids: string[] = [];
	params.forEach((value, key) => {
		if (key.startsWith('projectIds')) {
			ids.push(value);
		}
	});
	return ids;
}

describe('Payments due filtered by project', () => {
	beforeEach(() => {
		cy.mockReset();
		cy.syntheticLogin();
	});

	it('asks for the picked project and shows it as a chip, until the chip removes it', () => {
		cy.intercept('GET', OWED_REPORT).as('owedReport');
		cy.fixture('bootstrap').then((fixture) => {
			cy.hardVisit(PAYMENTS_DUE);
			cy.wait('@owedReport', { timeout: 30_000 })
				.its('request.url')
				.then((url) => expect(owedProjectIdsOf(String(url)), 'the first read').to.deep.equal([]));

			cy.contains('button', /^Filter/).click();
			cy.contains('[role="menuitem"]', /^Projects$/).click();
			cy.contains('[role="menuitemcheckbox"]', 'Fixture Project').click();

			cy.wait('@owedReport', { timeout: 30_000 })
				.its('request.url')
				.then((url) =>
					expect(owedProjectIdsOf(String(url)), 'the filtered read').to.deep.equal([fixture.ids.project])
				);

			// The first Escape closes the Projects list, the second the Filter menu
			cy.get('body').type('{esc}');
			cy.get('body').type('{esc}');
			cy.get('[role="menu"]').should('not.exist');
			cy.contains('No time was tracked on the projects you picked in this period.').should('be.visible');

			// The unfiltered report is the first read again: it may come back from the cache without a new request
			cy.get(REMOVE_PROJECT_CHIP).should('be.visible').click();
			cy.get(REMOVE_PROJECT_CHIP).should('not.exist');
			cy.contains('button', /^Filter$/).should('be.visible');
		});
	});
});
