/**
 * @jest-environment jsdom
 * @jest-environment-options {"url": "https://teams.example.org/settings/team/members"}
 */
/**
 * "Manager" in the Invite dialog makes the people managers of the team when they accept (#5739). In direct mode the
 * browser asks Gauzy for it with `isTeamManager`; in proxy mode it hands the flag to this app's route. A member
 * invitation leaves as it did, without the field.
 */
import { GAUZY_API_BASE_SERVER_URL } from '@/core/constants/config/constants';
import { inviteService } from '.';

const INVITATION = {
	emails: ['tomasz.nowak@example.com'],
	teamId: 'team-platform',
	organizationId: 'organization-1',
	roleId: 'role-employee'
};
const NO_INVITATIONS = { items: [], total: 0 };

function publishApiUrl(url: string) {
	jest.spyOn(GAUZY_API_BASE_SERVER_URL, 'value', 'get').mockReturnValue(url);
}

function answerRoleAndPost() {
	jest.spyOn(inviteService, 'get').mockResolvedValue({ data: { id: 'role-employee' } } as never);
	return jest.spyOn(inviteService, 'post').mockResolvedValue({ data: NO_INVITATIONS } as never);
}

function sentBody(post: ReturnType<typeof answerRoleAndPost>) {
	return post.mock.calls[0][1] as Record<string, unknown>;
}

afterEach(() => {
	jest.restoreAllMocks();
});

describe('inviteService.inviteByEmails, a manager of the team', () => {
	it('asks Gauzy to make the people managers of the team in direct mode, with the Member role', async () => {
		publishApiUrl('https://api.example.org');
		const post = answerRoleAndPost();

		await inviteService.inviteByEmails({ ...INVITATION, isTeamManager: true });

		expect(sentBody(post)).toMatchObject({
			roleId: 'role-employee',
			teamIds: ['team-platform'],
			isTeamManager: true
		});
	});

	it('sends a member invitation as before in direct mode, without the field', async () => {
		publishApiUrl('https://api.example.org');
		const post = answerRoleAndPost();

		await inviteService.inviteByEmails(INVITATION);

		expect(sentBody(post)).not.toHaveProperty('isTeamManager');
	});

	it("hands the flag to this app's route in proxy mode", async () => {
		publishApiUrl('');
		const post = answerRoleAndPost();

		await inviteService.inviteByEmails({ ...INVITATION, isTeamManager: true });

		expect(post).toHaveBeenCalledWith(
			'/invite/emails',
			expect.objectContaining({ roleId: 'role-employee', isTeamManager: true }),
			expect.anything()
		);
	});
});
