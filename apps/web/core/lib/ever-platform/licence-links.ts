/**
 * The addresses the licence suggestions may show, and the domains Ever runs its own installations on.
 *
 * Server only: this file names Ever hosts, and browser code never does (the client bundle is scanned for
 * them, `tools/egress-audit`). The browser receives the checked addresses from `/api/licence-summary` and
 * shows them as text a person may copy.
 */

/**
 * The domains Ever operates (app.ever.team, app.gauzy.co, app.ever.works, app.ever.co and their stage, demo
 * and API hosts). Nobody else can answer on them.
 */
export const EVER_OPERATED_DOMAINS: ReadonlyArray<string> = Object.freeze([
	'ever.co',
	'gauzy.co',
	'ever.team',
	'ever.works'
]);

/** Where each action leads when the Gauzy API's answer names no usable address. */
export const LICENCE_LINK_FALLBACKS = Object.freeze({
	connect: 'https://app.ever.co/connect/new?product=gauzy',
	addMembers: 'https://app.ever.co/billing',
	pricing: 'https://ever.team/pricing'
});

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
 * otherwise `fallback`. An answer can therefore never make this app show an address of anyone else.
 */
export function safeLicenceLink(address: unknown, fallback: string): string {
	if (typeof address !== 'string' || address.length > MAX_ADDRESS) return fallback;
	let url: URL;
	try {
		url = new URL(address.trim());
	} catch {
		return fallback;
	}
	if (url.protocol !== 'https:' || url.username || url.password || url.port) return fallback;
	if (!isEverOperatedHostname(url.hostname)) return fallback;
	return url.href;
}
