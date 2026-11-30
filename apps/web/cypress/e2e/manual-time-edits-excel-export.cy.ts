/// <reference types="cypress" />

/**
 * #3158, Reports > Manual time edits: the Export menu offers an Excel file beside CSV and PDF, and picking it saves a
 * real .xlsx (a zip archive) named for the period.
 */
const EXCEL_EXPORT_PAGE = '/reports/manual-time-edits';
const ZIP_SIGNATURE = 'PK';

describe('Manual time edits exported as an Excel file', () => {
	beforeEach(() => {
		cy.mockReset();
		cy.syntheticLogin();
		cy.mockScenario({ timeLogs: true });
	});

	it('saves an .xlsx file of the entries', () => {
		cy.hardVisit(EXCEL_EXPORT_PAGE);
		cy.window().then((window) => {
			cy.spy(window.HTMLAnchorElement.prototype, 'click').as('linkClick');
		});

		cy.contains('button', /^Export/, { timeout: 30_000 })
			.should('not.be.disabled')
			.click();
		cy.contains('[role="menuitem"]', /^XLSX$/).click();

		cy.get('@linkClick')
			.should('have.been.called')
			.then((spy) => {
				const links = (spy as unknown as { thisValues: HTMLAnchorElement[] }).thisValues;
				const sheetLink = links.find((link) => link.download.endsWith('.xlsx'));
				const fileName = sheetLink?.download ?? '';
				expect(fileName).to.match(/^manual-time-edits-\d{4}-\d{2}-\d{2}-\d{4}-\d{2}-\d{2}\.xlsx$/);
				const filePath = `${Cypress.config('downloadsFolder')}/${fileName}`;
				cy.readFile(filePath, 'binary', { timeout: 15_000 }).should((content: string) => {
					expect(content.slice(0, ZIP_SIGNATURE.length)).to.equal(ZIP_SIGNATURE);
				});
			});
	});
});
