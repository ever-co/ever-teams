import { authenticatedGuard } from '@/core/services/server/guards/authenticated-guard-app';
import { getTimerStatusRequest, readTodayRange, toggleTimerRequest } from '@/core/services/server/requests';
import { NextResponse } from 'next/server';
import { refuseForeignOrigin } from '@/core/services/server/same-origin-request';
import { gauzyErrorResponse } from '@/core/services/server/gauzy-error-response';

export async function POST(req: Request) {
	const foreign = refuseForeignOrigin(req);
	if (foreign) return foreign;
	const res = new NextResponse();
	const {
		$res,
		user,
		tenantId,
		access_token,
		organizationId,
		taskId,
		teamId: organizationTeamId
	} = await authenticatedGuard(req, res);
	if (!user) return $res('');

	const body = (await req.json()) as unknown as { source: any };
	const { source } = body;

	try {
		await toggleTimerRequest(
			{
				source,
				logType: 'TRACKED',
				tenantId,
				taskId,
				organizationId,
				organizationTeamId,
				tags: []
			},
			access_token
		);

		const { data: timerStatus } = await getTimerStatusRequest(
			{ tenantId, organizationId, ...readTodayRange(req) },
			access_token
		);

		return $res(timerStatus);
	} catch (error) {
		// A refusal of the API goes back with its status and reason, as in direct mode (#5726)
		return await gauzyErrorResponse(error, 'The timer could not be switched.');
	}
}
