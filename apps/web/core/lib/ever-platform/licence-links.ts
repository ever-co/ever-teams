import { EVER_TEAMS_HOSTED_DOMAIN } from '@/core/constants/config/constants';

/**
 * The domains Ever runs its own installations on, and the check of the addresses the licence suggestions may
 * show.
 *
 * Server only: this file names Ever hosts, and browser code never does (the client bundle is scanned for
 * them, `tools/egress-audit`). The browser receives the checked addresses from `/api/licence-summary` and
 * shows them as text a person may copy, or open in a new tab from a button.
 *
 * No address is written here, as a default or otherwise: what is shown comes from the installation's own
 * Gauzy API, and an address that does not pass the check is not shown at all.
 */

/**
 * The domains Ever operates: the hosted Ever Teams, Gauzy, Ever Works and Ever Platform, with their stage,
 * demo and API hosts. Nobody else can answer on them. The domain of the hosted Ever Teams comes from the
 * constants, the one file that may write it (`test/architecture/self-hostable-docker-image.test.ts`).
 */
export const EVER_OPERATED_DOMAINS: ReadonlyArray<string> = Object.freeze([
	'ever.co',
	'gauzy.co',
	EVER_TEAMS_HOSTED_DOMAIN,
	'ever.works'
]);

const MAX_ADDRESS = 2048;

/** Whether a host name is one of Ever's domains, or under one. */
export function isEverOperatedHostname(hostname: string | null | undefined): boolean {
	const host = String(hostname ?? '')
		.trim()
		.toLowerCase()
		.replace(/\.$/, '');
	if (!host) return false;
	return EVER_OPERATED_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

/** The host name of a URL, a `host:port` or a bare host, or `null`. */
function hostnameOf(value: string): string | null {
	const text = value.trim().toLowerCase();
	if (!text) return null;
	try {
		return new URL(/^[a-z][a-z0-9+.-]*:\/\//.test(text) ? text : `http://${text}`).hostname || null;
	} catch {
		return null;
	}
}

/** Whether `value` (a URL, a `Host` header, or a list of them separated by commas) names one of Ever's hosts. */
export function namesEverOperatedHost(value: string | null | undefined): boolean {
	return String(value ?? '')
		.split(',')
		.some((part) => isEverOperatedHostname(hostnameOf(part)));
}

/**
 * `address` when it is an https address on one of Ever's domains (no credentials, no port of its own),
 * otherwise an empty string: the action that would have shown it is then not offered. An answer can
 * therefore never make this app show an address of anyone else, and the app never makes one up.
 */
export function safeLicenceLink(address: unknown): string {
	if (typeof address !== 'string' || address.length > MAX_ADDRESS) return '';
	let url: URL;
	try {
		url = new URL(address.trim());
	} catch {
		return '';
	}
	if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
	if (!isEverOperatedHostname(url.hostname)) return '';
	return url.href;
}
