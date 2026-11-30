/// <reference types="cypress" />

/**
 * Settings > Team > Members on a phone: one's own row carries the "You" and "Admin" chips beside the name. They kept
 * the name's line for themselves and cut "Fixture Manager" to its first letter (7 px); they now move under the name,
 * which keeps its whole line.
 */
const NAME_MIN_WIDTH_PX = 80;
describe('the members list on a phone', () => {
	beforeEach(() => {
		cy.mockReset();
		cy.syntheticLogin();
	});

	it("gives one's own name its whole line, the You chip under it", () => {
		cy.viewport(360, 640);
		cy.fixture('bootstrap').then((fixture) => {
			cy.hardVisit('/settings/team/members');

			cy.contains('li span', /^You$/, { timeout: 30_000 })
				.should('be.visible')
				.then(($chip) => {
					const nameLine = $chip[0].parentElement as Element;
					const name = Array.from(nameLine.children).find(
						(child) => child.textContent === fixture.names.user
					) as HTMLElement;

					expect(name, 'the name beside the chip').to.not.equal(undefined);
					const nameBox = name.getBoundingClientRect();
					const lineBox = nameLine.getBoundingClientRect();
					expect(nameBox.width, 'the name width').to.be.at.least(NAME_MIN_WIDTH_PX);
					expect(nameBox.width, 'the name keeps its whole line').to.be.at.least(lineBox.width - 1);
					expect($chip[0].getBoundingClientRect().top, 'the chip stands under the name').to.be.at.least(
						nameBox.bottom - 1
					);
				});
		});
	});
});
