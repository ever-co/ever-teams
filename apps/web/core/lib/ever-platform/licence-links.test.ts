// cspell:ignore myever
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { EVER_OPERATED_DOMAINS, isEverOperatedHostname, namesEverOperatedHost, safeLicenceLink } from './licence-links';

describe('safeLicenceLink', () => {
	it.each([
		'https://ever.co/pricing',
		'https://app.ever.co/o/acme/billing',
		'https://gauzy.co/pricing',
		'https://ever.team/pricing',
		'https://app.ever.works/billing?plan=team'
	])('keeps %s: https, on an Ever domain', (address) => {
		expect(safeLicenceLink(address)).toBe(address);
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
	])('keeps nothing for %s: no address is shown, and none is made up', (_name, address) => {
		expect(safeLicenceLink(address)).toBe('');
	});

	it('writes no address of its own: what is shown comes from the Gauzy API, or is not shown', () => {
		const source = readFileSync(join(__dirname, 'licence-links.ts'), 'utf8');

		expect(source).not.toMatch(/https?:\/\/[a-z0-9]/i);
		expect(source).not.toMatch(/fallback/i);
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
