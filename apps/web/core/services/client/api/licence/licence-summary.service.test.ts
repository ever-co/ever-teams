import { CLOUD_MEMO_MS, CLOUD_MEMO_STORAGE_KEY } from '@/core/lib/licence/licence-suggestions';
import { LICENCE_SUMMARY_PATH, createLicenceSummaryService } from './licence-summary.service';

const NOW = Date.UTC(2026, 11, 5, 12);

const NO_LICENCE = {
	selfHosted: true,
	connectAvailable: false,
	connected: false,
	licence: null,
	members: { used: 31, employees: 31, agents: 0, covered: null },
	state: 'not_connected',
	notice: { kind: 'no_licence', members: 31, covered: 25, extra: 6 },
	pricing: { includedMembers: 25, additionalMemberMonthlyUsd: 5 },
	links: {
		connect: 'https://app.ever.co/connect/new?product=gauzy',
		addMembers: 'https://app.ever.co/billing',
		pricing: 'https://ever.team/pricing'
	}
};

const json = (body: unknown, status = 200) =>
	new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function memoryStorage(initial: Record<string, string> = {}) {
	const items = new Map(Object.entries(initial));
	return {
		items,
		getItem: (key: string) => items.get(key) ?? null,
		setItem: (key: string, value: string) => void items.set(key, value)
	};
}

/** A service whose clock, storage and network are the test's. */
function serviceWith(answer: () => Response | Promise<Response>, storage: ReturnType<typeof memoryStorage> | null) {
	const clock = { now: NOW };
	const fetchMock = jest.fn<Promise<Response>, [RequestInfo | URL, RequestInit?]>(async () => answer());
	const service = createLicenceSummaryService({
		fetch: fetchMock as unknown as typeof fetch,
		storage: () => storage,
		now: () => clock.now
	});
	return { service, fetchMock, clock };
}

describe('licenceSummaryService.read', () => {
	let consoleSpies: jest.SpyInstance[];

	beforeEach(() => {
		consoleSpies = (['error', 'warn', 'log', 'info'] as const).map((level) =>
			jest.spyOn(console, level).mockImplementation(() => undefined)
		);
	});

	afterEach(() => {
		consoleSpies.forEach((spy) => spy.mockRestore());
	});

	it('asks this app own route, same origin, never cached, and nothing else', async () => {
		const { service, fetchMock } = serviceWith(() => json(NO_LICENCE), memoryStorage());

		const summary = await service.read();

		expect(summary?.state).toBe('not_connected');
		expect(summary?.notice).toEqual({ kind: 'no_licence', members: 31, covered: 25, extra: 6 });
		expect(fetchMock).toHaveBeenCalledTimes(1);
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe(LICENCE_SUMMARY_PATH);
		expect(LICENCE_SUMMARY_PATH).toBe('/api/licence-summary');
		expect(init).toMatchObject({ credentials: 'same-origin', cache: 'no-store' });
		expect(init?.method).toBeUndefined();
		expect(init?.body).toBeUndefined();
	});

	it.each([
		['401', () => json({ statusCode: 401, message: 'Unauthorized' }, 401)],
		['403', () => json({ statusCode: 403 }, 403)],
		['404', () => json({ statusCode: 404, message: 'Not Found' }, 404)],
		['204 (nothing to show)', () => new Response(null, { status: 204 })],
		['500', () => json({ statusCode: 500 }, 500)],
		['502', () => json({ statusCode: 502 }, 502)],
		['a body that is not JSON', () => new Response('<html>', { status: 200 })],
		['a body that is not a summary', () => json({ ok: true })]
	])('answers null for %s: nothing thrown, nothing logged, nothing asked again', async (_name, answer) => {
		const { service, fetchMock } = serviceWith(answer, memoryStorage());

		await expect(service.read()).resolves.toBeNull();

		expect(fetchMock).toHaveBeenCalledTimes(1);
		for (const spy of consoleSpies) expect(spy).not.toHaveBeenCalled();
	});

	it('answers null for a network error, silently', async () => {
		const { service } = serviceWith(() => {
			throw new TypeError('Failed to fetch');
		}, memoryStorage());

		await expect(service.read()).resolves.toBeNull();

		for (const spy of consoleSpies) expect(spy).not.toHaveBeenCalled();
	});

	it('does not remember a refusal: the next read asks again', async () => {
		const storage = memoryStorage();
		const { service, fetchMock } = serviceWith(() => json({}, 404), storage);

		await service.read();
		await service.read();

		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(storage.items.size).toBe(0);
	});
});

describe('on Ever cloud: remembered for an hour', () => {
	it.each([
		['selfHosted: false', { selfHosted: false, state: 'cloud' }],
		["state: 'cloud'", { ...NO_LICENCE, state: 'cloud' }],
		['selfHosted: false with another state', { ...NO_LICENCE, selfHosted: false }]
	])('shows nothing for %s, and does not ask again within the hour', async (_name, body) => {
		const storage = memoryStorage();
		const { service, fetchMock, clock } = serviceWith(() => json(body), storage);

		await expect(service.read()).resolves.toBeNull();
		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(JSON.parse(storage.items.get(CLOUD_MEMO_STORAGE_KEY) ?? 'null')).toEqual({ at: NOW });

		clock.now = NOW + CLOUD_MEMO_MS - 1;
		await expect(service.read()).resolves.toBeNull();
		await expect(service.read()).resolves.toBeNull();
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('asks again once the hour has passed', async () => {
		const { service, fetchMock, clock } = serviceWith(
			() => json({ selfHosted: false, state: 'cloud' }),
			memoryStorage()
		);

		await service.read();
		clock.now = NOW + CLOUD_MEMO_MS;
		await service.read();

		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it('is remembered across page loads: a new page of the same browser does not ask', async () => {
		const storage = memoryStorage();
		await serviceWith(() => json({ selfHosted: false, state: 'cloud' }), storage).service.read();

		const next = serviceWith(() => json(NO_LICENCE), storage);
		next.clock.now = NOW + 10 * 60 * 1000;

		await expect(next.service.read()).resolves.toBeNull();
		expect(next.fetchMock).not.toHaveBeenCalled();
		expect(next.service.isCloudRemembered()).toBe(true);
	});

	it('is remembered for the visit where the browser stores nothing', async () => {
		const { service, fetchMock } = serviceWith(() => json({ selfHosted: false, state: 'cloud' }), null);

		await service.read();
		await service.read();

		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('remembers nothing for a self-hosted answer', async () => {
		const storage = memoryStorage();
		const { service, fetchMock } = serviceWith(() => json(NO_LICENCE), storage);

		await service.read();
		await service.read();

		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(storage.items.has(CLOUD_MEMO_STORAGE_KEY)).toBe(false);
		expect(service.isCloudRemembered()).toBe(false);
	});
});
