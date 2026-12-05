import { NextResponse } from 'next/server';
import {
	CLOUD_LICENCE_ANSWER,
	checkedLicenceSummary,
	isEverOperatedDeployment
} from '@/core/services/server/ever-platform/licence-summary';
import { logProxyOutcome } from '@/core/services/server/ever-platform/log';
import {
	NO_STORE_HEADERS,
	jsonAnswer,
	routeSession,
	unauthorized
} from '@/core/services/server/ever-platform/route-helpers';
import { gauzyPassThrough } from '@/core/services/server/requests/ever-platform';

export const dynamic = 'force-dynamic';

/** Nothing to show, said quietly: no body, and no failed request in the browser. */
function nothingToShow(): NextResponse {
	return new NextResponse(null, { status: 204, headers: NO_STORE_HEADERS });
}

/**
 * GET /api/licence-summary: the licence suggestions of a self-hosted workspace, for its administrators.
 *
 * It asks one thing of one place: `GET /ever-connect/licence-summary` on the Gauzy API this app is paired
 * with, with the signed-in person's own token and tenant. That API decides who may read it (administrators
 * of a self-hosted installation; everyone else gets 403 or 404) and counts the members. No Ever host is ever
 * asked, here or in the browser.
 *
 * - Nobody signed in: 401, and nobody is asked.
 * - A deployment Ever operates: `{ selfHosted: false, state: 'cloud' }`, and nobody is asked.
 * - The API's 200: the summary, reduced to what is shown, every address checked (https, on an Ever domain).
 * - Anything else (401, 403, 404 from an API without the route, 5xx, no API, an unreadable answer): 204.
 *
 * It only reports. No route of this app reads the summary to refuse or limit anything.
 */
export async function GET(req: Request) {
	const session = routeSession(req);
	if (!session) return unauthorized();
	if (isEverOperatedDeployment(req)) return jsonAnswer(200, CLOUD_LICENCE_ANSWER);

	const answer = await gauzyPassThrough({ path: '/ever-connect/licence-summary', method: 'GET', ...session });
	logProxyOutcome('licence_summary', answer.status);
	const summary = answer.status === 200 ? checkedLicenceSummary(answer.data) : null;
	if (!summary) return nothingToShow();
	return jsonAnswer(200, summary);
}
