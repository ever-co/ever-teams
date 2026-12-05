/**
 * GET /api/licence-summary: asks the paired Gauzy API as the signed-in person, and only it; says nothing
 * (204) for every refusal; never asks anybody on a deployment Ever operates; hands the browser only
 * addresses that are https on an Ever domain.
 */
let mockSession: { token: string | null; tenant: string | null } = { token: 'person-token', tenant: 'tenant-1' };

/** The cookies the sign-in sets, from `mockSession` (none when signed out). */
function sessionCookies(): Record<string, string> {
	const parts = [
		mockSession.token ? `auth-token=${mockSession.token}` : null,
		mockSession.tenant ? `auth-tenant-id=${mockSession.tenant}` : null
	].filter(Boolean);
	return parts.length ? { cookie: parts.join('; ') } : {};
}

import * as route from './route';

const { GET } = route;
const ORIGINAL_ENV = process.env;
const ORIGINAL_FETCH = global.fetch;

const OVER = {
	selfHosted: true,
	connectAvailable: true,
	connected: true,
	licence: { ids: ['lic_secret_1'], planCode: 'team', tier: 'team', status: 'valid' },
	members: { used: 27, employees: 25, agents: 2, covered: 25 },
	state: 'over',
	notice: { kind: 'over_licence', members: 27, covered: 25, extra: 2 },
	pricing: { includedMembers: 25, additionalMemberMonthlyUsd: 5 },
	links: {
		connect: 'https://app.ever.co/connect/new?product=gauzy',
		addMembers: 'https://app.ever.co/o/acme/billing',
		pricing: 'https://ever.team/pricing'
	}
};

let fetchMock: jest.Mock;
let info: jest.SpyInstance;

const json = (body: unknown, status = 200) =>
	new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function gauzyAnswers(answer: () => Response | Promise<Response>) {
	fetchMock = jest.fn(async () => answer());
	global.fetch = fetchMock as unknown as typeof fetch;
}

const request = (host = 'teams.example.test', headers: Record<string, string> = {}) =>
	new Request(`https://${host}/api/licence-summary`, { headers: { ...headers, ...sessionCookies() } });

beforeEach(() => {
	process.env = { ...ORIGINAL_ENV, GAUZY_API_SERVER_URL: 'http://api.example.test' };
	delete process.env.NEXT_PUBLIC_GAUZY_API_SERVER_URL;
	delete process.env.NEXT_PUBLIC_WEB_APP_URL;
	delete process.env.EVER_INSTALL_SOURCE;
	delete process.env.EVER_STATS_ENABLED;
	delete process.env.NEXT_PUBLIC_EVER_CONNECT_ENABLED;
	mockSession = { token: 'person-token', tenant: 'tenant-1' };
	info = jest.spyOn(console, 'info').mockImplementation(() => undefined);
	gauzyAnswers(() => json(OVER));
});

afterEach(() => {
	process.env = ORIGINAL_ENV;
	global.fetch = ORIGINAL_FETCH;
	info.mockRestore();
});

describe('GET /api/licence-summary', () => {
	it('answers 401 without a signed-in person, and asks nobody', async () => {
		mockSession = { token: null, tenant: null };

		const answer = await GET(request());

		expect(answer.status).toBe(401);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('asks the paired Gauzy API once, with the person own token and tenant, and nobody else', async () => {
		const answer = await GET(request());

		expect(answer.status).toBe(200);
		expect(fetchMock).toHaveBeenCalledTimes(1);
		const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
		expect(url).toBe('http://api.example.test/api/ever-connect/licence-summary');
		expect(init.method).toBe('GET');
		expect(init.body).toBeUndefined();
		expect(init.redirect).toBe('manual');
		expect(init.headers).toMatchObject({ authorization: 'Bearer person-token', 'tenant-id': 'tenant-1' });
	});

	it('works with both Ever Platform switches off: it is not one of their routes', async () => {
		process.env.EVER_STATS_ENABLED = 'false';
		delete process.env.NEXT_PUBLIC_EVER_CONNECT_ENABLED;

		const answer = await GET(request());

		expect(answer.status).toBe(200);
		expect((await answer.json()).state).toBe('over');
	});

	it('answers the summary with its figures, never cached, without the certificate ids', async () => {
		const answer = await GET(request());
		const body = await answer.json();

		expect(answer.headers.get('cache-control')).toBe('no-store');
		expect(body.members).toEqual({ used: 27, employees: 25, agents: 2, covered: 25 });
		expect(body.notice).toEqual({ kind: 'over_licence', members: 27, covered: 25, extra: 2 });
		expect(body.pricing).toEqual({ includedMembers: 25, additionalMemberMonthlyUsd: 5 });
		expect(body.licence).toEqual({ planCode: 'team', tier: 'team', status: 'valid' });
		expect(JSON.stringify(body)).not.toContain('lic_secret_1');
	});

	it('keeps an address that is https on an Ever domain', async () => {
		const body = await (await GET(request())).json();

		expect(body.links).toEqual(OVER.links);
	});

	it('hands on no other address, and makes none up: the rest of the summary still arrives', async () => {
		gauzyAnswers(() =>
			json({
				...OVER,
				links: {
					connect: 'https://evil.example/connect',
					addMembers: 'http://app.ever.co/billing',
					pricing: 'javascript:alert(1)'
				}
			})
		);

		const answer = await GET(request());
		const body = await answer.json();

		expect(answer.status).toBe(200);
		expect(body.links).toEqual({ connect: '', addMembers: '', pricing: '' });
		expect(body.state).toBe('over');
		expect(body.notice).toEqual({ kind: 'over_licence', members: 27, covered: 25, extra: 2 });
	});

	it('answers a summary without addresses when the API names none', async () => {
		gauzyAnswers(() => json({ ...OVER, links: undefined }));

		const body = await (await GET(request())).json();

		expect(body.links).toEqual({ connect: '', addMembers: '', pricing: '' });
	});

	it.each([
		['401 (the session ended)', () => json({ statusCode: 401 }, 401)],
		['403 (not an administrator)', () => json({ statusCode: 403 }, 403)],
		['404 (an API without the route, or a tenant that does not run the installation)', () => json({}, 404)],
		['500', () => json({ statusCode: 500 }, 500)],
		['a redirect', () => new Response(null, { status: 302, headers: { location: 'https://example.com/' } })],
		['a body that is not a summary', () => json({ ok: true })],
		['a body that is not JSON', () => new Response('<html>', { status: 200 })]
	])('says nothing (204, no body) when the API answers %s', async (_name, gauzy) => {
		gauzyAnswers(gauzy);

		const answer = await GET(request());

		expect(answer.status).toBe(204);
		expect(await answer.text()).toBe('');
		expect(answer.headers.get('cache-control')).toBe('no-store');
	});

	it('says nothing when the API cannot be reached', async () => {
		fetchMock = jest.fn(async () => {
			throw new TypeError('fetch failed');
		});
		global.fetch = fetchMock as unknown as typeof fetch;

		expect((await GET(request())).status).toBe(204);
	});

	it('says nothing, and asks nobody, when no Gauzy API is configured', async () => {
		delete process.env.GAUZY_API_SERVER_URL;

		expect((await GET(request())).status).toBe(204);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('hands on the cloud answer of the API as the short one', async () => {
		gauzyAnswers(() => json({ ...OVER, selfHosted: false, state: 'cloud', notice: null }));

		const answer = await GET(request());

		expect(answer.status).toBe(200);
		expect(await answer.json()).toEqual({ selfHosted: false, state: 'cloud' });
	});

	it('logs the outcome as a machine token only: no address, no count, no id', async () => {
		await GET(request());

		expect(info.mock.calls.map((call) => String(call[0]))).toEqual([
			'ever_platform.proxy path_class=licence_summary status=200'
		]);
	});
});

describe('on a deployment Ever operates', () => {
	const CLOUD = { selfHosted: false, state: 'cloud' };

	it('answers cloud and asks nobody when the operator declared it (EVER_INSTALL_SOURCE=cloud)', async () => {
		process.env.EVER_INSTALL_SOURCE = 'cloud';

		const answer = await GET(request());

		expect(answer.status).toBe(200);
		expect(await answer.json()).toEqual(CLOUD);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('answers cloud and asks nobody when the paired API is the hosted one', async () => {
		process.env.GAUZY_API_SERVER_URL = 'https://api.ever.team';

		expect(await (await GET(request())).json()).toEqual(CLOUD);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it.each([
		['the request host', () => request('app.ever.team')],
		['the Host header, with a port', () => request('10.0.0.7', { host: 'app.ever.team:8443' })],
		['the forwarded host', () => request('10.0.0.7', { 'x-forwarded-host': 'demo.ever.team' })]
	])('answers cloud and asks nobody when the request arrives on an Ever domain (%s)', async (_name, req) => {
		expect(await (await GET(req())).json()).toEqual(CLOUD);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('still answers 401 first: a signed-out visitor learns nothing', async () => {
		process.env.EVER_INSTALL_SOURCE = 'cloud';
		mockSession = { token: null, tenant: null };

		expect((await GET(request())).status).toBe(401);
	});
});

describe('on a self-hosted deployment started as documented', () => {
	/**
	 * What `docker compose up` gives the web app with no `.env` (`docker-compose.yml`): its own Gauzy API, and
	 * settings that describe the app with the addresses of Ever's hosted one. None of them says who runs it.
	 */
	const COMPOSE_DEFAULTS = {
		GAUZY_API_SERVER_URL: 'http://api:3000',
		NEXT_PUBLIC_GAUZY_API_SERVER_URL: 'http://localhost:3000',
		NEXT_PUBLIC_WEB_APP_URL: 'https://app.ever.team/',
		APP_LINK: 'https://app.ever.team',
		COMPANY_LINK: 'https://ever.co',
		TERMS_LINK: 'https://ever.team/tos',
		PRIVACY_POLICY_LINK: 'https://ever.team/privacy',
		NEXT_PUBLIC_DEMO: 'false',
		EVER_INSTALL_SOURCE: ''
	};

	it.each([['localhost:3030'], ['teams.example.test'], ['192.168.1.20:3030']])(
		'asks its own Gauzy API and answers the summary (reached on %s)',
		async (host) => {
			Object.assign(process.env, COMPOSE_DEFAULTS);

			const answer = await GET(request(host));

			expect(answer.status).toBe(200);
			expect((await answer.json()).state).toBe('over');
			expect(fetchMock).toHaveBeenCalledTimes(1);
			expect(fetchMock.mock.calls[0][0]).toBe('http://api:3000/api/ever-connect/licence-summary');
		}
	);

	it('does not take the configured address of the app for proof: its default is the hosted app', async () => {
		process.env.NEXT_PUBLIC_WEB_APP_URL = 'https://app.ever.team';

		const answer = await GET(request());

		expect((await answer.json()).state).toBe('over');
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('takes the declared source for what it says: only "cloud" is the cloud', async () => {
		process.env.EVER_INSTALL_SOURCE = 'self-hosted';

		expect((await (await GET(request())).json()).state).toBe('over');
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('lets its own Gauzy API say "cloud": that answer is handed on, not guessed', async () => {
		Object.assign(process.env, COMPOSE_DEFAULTS);
		gauzyAnswers(() => json({ selfHosted: false, state: 'cloud' }));

		expect(await (await GET(request('localhost:3030'))).json()).toEqual({ selfHosted: false, state: 'cloud' });
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});
});

describe('the route only reports', () => {
	it('exports GET and nothing that writes', () => {
		expect(Object.keys(route).sort()).toEqual(['GET', 'dynamic']);
	});
});
