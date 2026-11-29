import { authenticatedGuard } from '@/core/services/server/guards/authenticated-guard-app';
import { getTeamInvitationsRequest } from '@/core/services/server/requests';
import { gauzyErrorResponse } from '@/core/services/server/gauzy-error-response';
import { NextResponse } from 'next/server';

export async function GET(req: Request) {
	const res = new NextResponse();
	const { $res, user, access_token, tenantId, organizationId, teamId } = await authenticatedGuard(req, res);
	if (!user) {
		return $res('Unauthorized');
	}

	// All the team's invitations (no role filter). Read without the helper that answers an empty list on any
	// failure: a refusal of the API reaches the page as in direct mode, never as "no invitations" (#5726)
	try {
		const { data } = await getTeamInvitationsRequest({ tenantId, teamId, organizationId }, access_token);
		return $res(data);
	} catch (error) {
		return await gauzyErrorResponse(error, 'The invitations could not be read.');
	}
}
