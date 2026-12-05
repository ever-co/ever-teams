import { LICENCE_LINK_FALLBACKS, namesEverOperatedHost, safeLicenceLink } from '@/core/lib/ever-platform/licence-links';
import { readInstallSource, readPairedApiUrl } from '@/core/lib/ever-platform/stats-config';
import { ILicenceSummary, isCloudAnswer, parseLicenceSummary } from '@/core/lib/licence/licence-suggestions';

/**
 * The server side of `/api/licence-summary`: whether Ever operates this deployment (then nobody is asked and
 * nothing is shown), and the Gauzy API's answer reduced to what the two places that show it need, with every
 * address checked.
 */

type Env = Record<string, string | undefined>;

/** What the browser is told on a deployment Ever operates: enough to stop asking for an hour. */
export const CLOUD_LICENCE_ANSWER = Object.freeze({ selfHosted: false, state: 'cloud' });

/**
 * Whether Ever operates this deployment, for the one purpose of never showing a licence suggestion there
 * (Ever's cloud bills its own seats). True when any holds:
 *
 * 1. the operator declared it: `EVER_INSTALL_SOURCE=cloud`;
 * 2. the Gauzy API this app is paired with is on one of Ever's domains (the hosted API);
 * 3. this app answers on one of Ever's domains: `NEXT_PUBLIC_WEB_APP_URL`, or the request's own host.
 *
 * It only ever hides the suggestions, and no self-hosted installation can be reached on these domains.
 */
export function isEverOperatedDeployment(req: Request, env: Env = process.env as Env): boolean {
	if (readInstallSource(env) === 'cloud') return true;
	let requestHost: string | null = null;
	try {
		requestHost = new URL(req.url).host;
	} catch {
		requestHost = null;
	}
	return [
		readPairedApiUrl(env),
		env.NEXT_PUBLIC_WEB_APP_URL,
		req.headers.get('x-forwarded-host'),
		req.headers.get('host'),
		requestHost
	].some((value) => namesEverOperatedHost(value));
}

/**
 * The Gauzy API's answer as the browser gets it: only the fields of {@link ILicenceSummary} (the licence
 * certificate ids and anything unknown stay on the server), each address replaced by a known one unless it is
 * https on an Ever domain. `null` when the answer is not a summary; the cloud answer when it says so.
 */
export function checkedLicenceSummary(data: unknown): ILicenceSummary | typeof CLOUD_LICENCE_ANSWER | null {
	const summary = parseLicenceSummary(data);
	if (!summary) return null;
	if (isCloudAnswer(summary)) return CLOUD_LICENCE_ANSWER;
	return {
		...summary,
		links: {
			connect: safeLicenceLink(summary.links.connect, LICENCE_LINK_FALLBACKS.connect),
			addMembers: safeLicenceLink(summary.links.addMembers, LICENCE_LINK_FALLBACKS.addMembers),
			pricing: safeLicenceLink(summary.links.pricing, LICENCE_LINK_FALLBACKS.pricing)
		}
	};
}
