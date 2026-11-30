/// <reference types="cypress" />

/**
 * The home page lists a pending team invitation as a sentence with Accept, Reject and Close beside it. On a phone the
 * sentence was squeezed into a narrow column beside the buttons and read over four lines; the buttons now take the
 * next line instead.
 */
const INVITATION_SENTENCE = "You've been invited to join";
const READABLE_SENTENCE_WIDTH_PX = 200;

/** How many lines a piece of text takes on the page. */
function invitationLinesOf(element: Element) {
	const range = element.ownerDocument.createRange();
	range.selectNodeContents(element);
	return new Set(Array.from(range.getClientRects()).map((rect) => Math.round(rect.top))).size;
}

describe('a team invitation on a phone', () => {
	beforeEach(() => {
		cy.mockReset();
		cy.syntheticLogin();
	});

	it('keeps its sentence readable and moves the buttons under it', () => {
		cy.viewport(360, 640);
		cy.hardVisit('/');

		cy.contains('li', INVITATION_SENTENCE, { timeout: 30_000 })
			.should('be.visible')
			.then(($invitation) => {
				const invitation = $invitation[0];
				const sentence = Array.from(invitation.children).find((child) =>
					child.textContent?.includes(INVITATION_SENTENCE)
				) as Element;
				const accept = Array.from(invitation.querySelectorAll('button')).find((button) =>
					button.textContent?.includes('Accept')
				) as Element;

				expect(sentence.getBoundingClientRect().width, 'the sentence width').to.be.at.least(
					READABLE_SENTENCE_WIDTH_PX
				);
				expect(invitationLinesOf(sentence), 'lines of the sentence').to.be.at.most(2);
				expect(accept.getBoundingClientRect().top, 'Accept stands under the sentence').to.be.at.least(
					sentence.getBoundingClientRect().bottom
				);
			});
	});
});
