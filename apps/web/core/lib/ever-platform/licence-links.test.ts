import {
	EVER_OPERATED_DOMAINS,
	LICENCE_LINK_FALLBACKS,
	isEverOperatedHostname,
	namesEverOperatedHost,
	safeLicenceLink
} from './licence-links';

const FALLBACK = LICENCE_LINK_FALLBACKS.pricing;

describe('safeLicenceLink', () => {
	it.each([
		'https://ever.co/pricing',
		'https://app.ever.co/o/acme/billing',
		'https://gauzy.co/pricing',
		'https://ever.team/pricing',
		'https://app.ever.works/billing?plan=team'
	])('keeps %s: https, on an Ever domain', (address) => {
		expect(safeLicenceLink(address, FALLBACK)).toBe(address);
	});

	it.each([
		['plain http', 'http://app.ever.co/billing'],
		['another host', 'https://example.com/pricing'],
		['an Ever domain as a prefix of another', 'https://ever.co.example.com/pricing'],
		['an Ever domain as a suffix of another name', 'https://notever.co/pricing'],
		['an Ever domain in the path', 'https://example.com/ever.co/pricing'],
		['an Ever domain as the user name', 'https://ever.co@example.com/pricing'],
		['credentials', 'https://user:pass@app.ever.co/billing'],
		['a port of its own', 'https://app.ever.co:8443/billing'],
		['a script', 'javascript:alert(1)'],
		['a data address', 'data:text/html,<p>ever.co</p>'],
		['a path', '/billing'],
		['a protocol-relative address', '//app.ever.co/billing'],
		['nothing', ''],
		['a number', 7],
		['no value', undefined],
		['an address too long to be one', `https://app.ever.co/${'a'.repeat(3000)}`]
	])('falls back to the known address for %s', (_name, address) => {
		expect(safeLicenceLink(address, FALLBACK)).toBe(FALLBACK);
	});

	it('has a fallback that is itself https on an Ever domain, for each address', () => {
		for (const address of Object.values(LICENCE_LINK_FALLBACKS)) {
			expect(safeLicenceLink(address, 'https://example.invalid/')).toBe(address);
		}
	});
});

describe('the domains Ever operates', () => {
	it('are ever.co, gauzy.co, ever.team and ever.works', () => {
		expect([...EVER_OPERATED_DOMAINS].sort()).toEqual(['ever.co', 'ever.team', 'ever.works', 'gauzy.co']);
	});

	it('cover a domain and every host under it, in any letter case', () => {
		expect(isEverOperatedHostname('ever.team')).toBe(true);
		expect(isEverOperatedHostname('app.ever.team')).toBe(true);
		expect(isEverOperatedHostname('API.Stage.Gauzy.CO.')).toBe(true);
		expect(isEverOperatedHostname('teams.example.test')).toBe(false);
		expect(isEverOperatedHostname('myever.team')).toBe(false);
		expect(isEverOperatedHostname('')).toBe(false);
		expect(isEverOperatedHostname(null)).toBe(false);
	});

	it('are recognised in a URL, a Host header with a port, and a list of forwarded hosts', () => {
		expect(namesEverOperatedHost('https://api.ever.team/api')).toBe(true);
		expect(namesEverOperatedHost('app.ever.team:443')).toBe(true);
		expect(namesEverOperatedHost('proxy.internal, app.gauzy.co')).toBe(true);
		expect(namesEverOperatedHost('http://localhost:3030')).toBe(false);
		expect(namesEverOperatedHost('teams.acme.example')).toBe(false);
		expect(namesEverOperatedHost(undefined)).toBe(false);
	});
});
