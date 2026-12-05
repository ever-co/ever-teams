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
 * (Ever's cloud bills its own seats). True only on evidence a self-hosted installation cannot have by
 * default:
 *
 * 1. the operator declared it: `EVER_INSTALL_SOURCE=cloud`;
 * 2. the Gauzy API this route would ask is on one of Ever's domains. This is not a default taken for proof:
 *    it is the address the request would really be sent to (`gauzyPassThrough` reads the same setting), so
 *    the workspace itself lives on Ever's cloud, and asking would only be one more call to an Ever host;
 * 3. the request itself arrived on one of Ever's domains: its host, or the host a proxy forwards.
 *
 * `NEXT_PUBLIC_WEB_APP_URL` is deliberately NOT read: `docker-compose.yml` and the samples default it to
 * Ever's hosted app, so an installation started as documented would be taken for the cloud and its
 * administrators would never see anything. Nor is any other setting that only describes the app (its link,
 * its branding). In every other case the Gauzy API is asked: it answers `state: 'cloud'` itself where Ever
 * operates it, and the browser remembers that answer for an hour.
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
	return [readPairedApiUrl(env), req.headers.get('x-forwarded-host'), req.headers.get('host'), requestHost].some(
		(value) => namesEverOperatedHost(value)
	);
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
