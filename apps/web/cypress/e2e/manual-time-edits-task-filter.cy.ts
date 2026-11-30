/// <reference types="cypress" />

/**
 * #3157, Reports > Manual time edits: a manager narrows the entries to one task. The Filter menu lists the tasks the
 * period's entries point to; the picked task shows as a chip, and the share of tracked time is read for that task.
 */
// Spec files share one global scope in the Cypress typecheck: the excel export spec already declares MANUAL_TIME_EDITS
const TASK_FILTER_PAGE = '/reports/manual-time-edits';
const DAILY_REPORT = '**/timesheet/time-log/report/daily*';

/** The task ids a daily report request asks for, as Gauzy's query DTO reads them (`taskIds[0]=…`). */
function taskIdsOf(url: string) {
	const params = new URL(url).searchParams;
	const ids: string[] = [];
	params.forEach((value, key) => {
		if (key.startsWith('taskIds')) {
			ids.push(value);
		}
	});
	return ids;
}

describe('Manual time edits filtered by task', () => {
	beforeEach(() => {
		cy.mockReset();
		cy.syntheticLogin();
		cy.mockScenario({ timeLogs: true });
	});

	it('lists the tasks of the entries, and reads the tracked time of the picked one', () => {
		cy.intercept('GET', DAILY_REPORT).as('dailyReport');
		cy.fixture('bootstrap').then((fixture) => {
			const taskName = fixture.names.task;
			cy.hardVisit(TASK_FILTER_PAGE);
			cy.wait('@dailyReport', { timeout: 30_000 })
				.its('request.url')
				.then((url) => expect(taskIdsOf(String(url)), 'the first read').to.deep.equal([]));

			cy.contains('button', /^Filter/).click();
			cy.contains('[role="menuitem"]', /^Tasks$/).click();
			cy.contains('[role="menuitemcheckbox"]', taskName).click();

			cy.wait('@dailyReport', { timeout: 30_000 })
				.its('request.url')
				.then((url) =>
					expect(taskIdsOf(String(url)), 'the tracked time read').to.deep.equal([fixture.ids.task])
				);

			// The first Escape closes the Tasks list, the second the Filter menu
			cy.get('body').type('{esc}');
			cy.get('body').type('{esc}');
			cy.get('[role="menu"]').should('not.exist');
			cy.get(`button[aria-label="Remove ${taskName}"]`).should('be.visible');
		});
	});
});
