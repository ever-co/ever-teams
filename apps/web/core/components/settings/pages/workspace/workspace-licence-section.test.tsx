/**
 * @jest-environment jsdom
 */
/**
 * The Licence section of the workspace settings as a person reads it, in the real English words: the
 * connection, the plan, the members against what the licence covers, and one address to open or to copy.
 * Read only: no link out of the app, no field, no form, nothing disabled. The address is opened by a press of
 * its button and by nothing else.
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import english from '@/locales/en.json';
import { safeLicenceLink } from '@/core/lib/ever-platform/licence-links';
import { ILicenceSummary, parseLicenceSummary } from '@/core/lib/licence/licence-suggestions';

let mockReading: { userId: string; summary: ILicenceSummary } | null = null;
const mockToastError = jest.fn();

jest.mock('@/core/hooks/licence/use-licence-summary', () => ({
	useLicenceSummary: () => mockReading
}));
jest.mock('sonner', () => ({ toast: { error: (...args: unknown[]) => mockToastError(...args) } }));

import { LICENCE_SECTION_ID, WorkspaceLicenceSection } from './workspace-licence-section';

const LINKS = {
	connect: 'https://app.ever.co/connect/new?product=gauzy',
	addMembers: 'https://app.ever.co/o/acme/billing',
	pricing: 'https://ever.team/pricing'
};
const PRICING = { includedMembers: 25, additionalMemberMonthlyUsd: 5 };

const NOT_CONNECTED = {
	selfHosted: true,
	connectAvailable: false,
	connected: false,
	licence: null,
	members: { used: 31, employees: 29, agents: 2, covered: null },
	state: 'not_connected',
	notice: { kind: 'no_licence', members: 31, covered: 25, extra: 6 },
	pricing: PRICING,
	links: LINKS
};

const OVER = {
	...NOT_CONNECTED,
	connectAvailable: true,
	connected: true,
	licence: { ids: ['lic_1'], planCode: 'team', tier: 'team', status: 'valid' },
	members: { used: 27, employees: 27, agents: 0, covered: 25 },
	state: 'over',
	notice: { kind: 'over_licence', members: 27, covered: 25, extra: 2 }
};

function show(answer: unknown) {
	const summary = answer ? parseLicenceSummary(answer) : null;
	mockReading = summary ? { userId: 'user-1', summary } : null;
	return render(
		<NextIntlClientProvider locale="en" messages={english as unknown as Record<string, never>}>
			<WorkspaceLicenceSection />
		</NextIntlClientProvider>
	);
}

function rowOf(label: string): HTMLElement {
	const row = screen.getByText(label).closest('div[class*="min-h-14"]');
	if (!(row instanceof HTMLElement)) {
		throw new Error(`No settings row is labelled ${label}`);
	}
	return row;
}

/** What a screen reader says after the name of a control: the text of what `aria-describedby` points to. */
function descriptionOf(control: HTMLElement): string {
	return (control.getAttribute('aria-describedby') ?? '')
		.split(' ')
		.map((id) => document.getElementById(id)?.textContent ?? '')
		.join(' ');
}

let writeText: jest.Mock;
let openTab: jest.SpyInstance;

beforeEach(() => {
	mockToastError.mockReset();
	writeText = jest.fn(async () => undefined);
	Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: { writeText } });
	openTab = jest.spyOn(window, 'open').mockImplementation(() => null);
	window.location.hash = '';
});

afterEach(() => {
	openTab.mockRestore();
});

describe('WorkspaceLicenceSection', () => {
	it('shows a workspace without a licence: not connected, free under AGPL, its members, and "See licences"', () => {
		const { container } = show(NOT_CONNECTED);

		expect(screen.getByRole('heading', { name: 'Licence' })).toBeTruthy();
		expect(container.querySelector(`section#${LICENCE_SECTION_ID}`)).toBeTruthy();
		expect(
			screen.getByText('A licence is optional. Every feature works without one, for any number of members.')
		).toBeTruthy();
		expect(within(rowOf('Ever Platform connection')).getByText('Not connected')).toBeTruthy();
		expect(within(rowOf('Current plan')).getByText('Free under AGPL')).toBeTruthy();
		expect(within(rowOf('Members')).getByText('31 members')).toBeTruthy();
		expect(within(rowOf('Members')).getByText('Active people: 29 · Active agents: 2')).toBeTruthy();
		expect(within(rowOf('See licences')).getByText('ever.team/pricing')).toBeTruthy();
		expect(screen.queryByText('Add members')).toBeNull();
	});

	it('shows a workspace over its licence: connected, its plan, "N members, licence covers M", and "Add members"', () => {
		show(OVER);

		expect(within(rowOf('Ever Platform connection')).getByText('Connected')).toBeTruthy();
		expect(within(rowOf('Current plan')).getByText('team')).toBeTruthy();
		expect(within(rowOf('Members')).getByText('27 members, licence covers 25')).toBeTruthy();
		expect(within(rowOf('Add members')).getByText('app.ever.co/o/acme/billing')).toBeTruthy();
		expect(screen.queryByText('See licences')).toBeNull();
	});

	it('shows a workspace within its licence the same way, with nothing to add yet but the same action', () => {
		show({ ...OVER, state: 'covered', notice: null, members: { used: 12, employees: 12, agents: 0, covered: 25 } });

		expect(within(rowOf('Members')).getByText('12 members, licence covers 25')).toBeTruthy();
		expect(within(rowOf('Add members')).getByText('app.ever.co/o/acme/billing')).toBeTruthy();
	});

	it('says when the plan expired, and counts one member as one', () => {
		show({
			...OVER,
			state: 'covered',
			notice: null,
			licence: { ids: [], planCode: 'team', tier: 'team', status: 'expired' },
			members: { used: 1, employees: 1, agents: 0, covered: null }
		});

		expect(within(rowOf('Current plan')).getByText('team (expired)')).toBeTruthy();
		expect(within(rowOf('Members')).getByText('1 member')).toBeTruthy();
		// What the licence covers is not known: no number is claimed, and no action is offered
		expect(screen.queryByText('Add members')).toBeNull();
		expect(screen.queryByText('See licences')).toBeNull();
	});

	it('shows a licence that counts no members by its plan and its members: no "licence covers", no action', () => {
		// `covered: null` with a licence: an unlimited plan, or a document that names no number
		const { container } = show({
			...OVER,
			state: 'covered',
			notice: null,
			licence: { ids: [], planCode: 'enterprise', tier: 'enterprise', status: 'valid' },
			members: { used: 400, employees: 380, agents: 20, covered: null }
		});

		expect(within(rowOf('Current plan')).getByText('enterprise')).toBeTruthy();
		expect(within(rowOf('Members')).getByText('400 members')).toBeTruthy();
		expect(container.textContent).not.toMatch(/licence covers/i);
		expect(screen.queryByText('Add members')).toBeNull();
		expect(screen.queryByText('See licences')).toBeNull();
		expect(screen.queryByRole('button')).toBeNull();
	});

	it('offers no action when the answer names no usable address: the rest is shown as it is', () => {
		show({ ...OVER, links: { ...LINKS, addMembers: '' } });

		expect(within(rowOf('Members')).getByText('27 members, licence covers 25')).toBeTruthy();
		expect(screen.queryByText('Add members')).toBeNull();
		expect(screen.queryByTestId('licence-action-address')).toBeNull();
		expect(screen.queryByRole('button')).toBeNull();
	});

	it('shows a connected workspace on the free plan as free under AGPL', () => {
		show({
			...NOT_CONNECTED,
			connected: true,
			state: 'no_licence',
			notice: null,
			licence: { ids: [], planCode: '', tier: 'free', status: 'valid' },
			members: { used: 8, employees: 8, agents: 0, covered: null }
		});

		expect(within(rowOf('Ever Platform connection')).getByText('Connected')).toBeTruthy();
		expect(within(rowOf('Current plan')).getByText('Free under AGPL')).toBeTruthy();
		expect(within(rowOf('Members')).getByText('8 members')).toBeTruthy();
	});

	it('is read only: two buttons (open, copy), no link, no field, no form, nothing disabled', () => {
		const { container } = show(OVER);

		expect(screen.getAllByRole('button')).toHaveLength(2);
		expect(screen.getByRole('button', { name: 'Open' })).toBeTruthy();
		expect(screen.getByRole('button', { name: 'Copy address' })).toBeTruthy();
		expect(container.querySelector('a, [href], [src], form, input, textarea, select')).toBeNull();
		expect(container.querySelector('[disabled], [aria-disabled="true"]')).toBeNull();
		expect(container.querySelector('[role="dialog"], [role="alertdialog"], dialog')).toBeNull();
	});

	it('offers "Open" beside the address, and says where it leads and that it opens in a new tab', () => {
		show(OVER);

		const row = rowOf('Add members');
		const open = within(row).getByRole('button', { name: 'Open' });

		// The address stays in view, between the label and the buttons
		expect(within(row).getByTestId('licence-action-address').textContent).toBe('app.ever.co/o/acme/billing');
		expect(within(row).getByText('Open the address in a new tab, or copy it')).toBeTruthy();
		expect(descriptionOf(open)).toBe('app.ever.co/o/acme/billing Opens in a new tab');
		expect(open.getAttribute('title')).toBe('Opens in a new tab');
		expect(open.getAttribute('type')).toBe('button');
	});

	it.each([
		['over its licence', OVER],
		['without a licence', NOT_CONNECTED]
	])(
		'fills neither button on a workspace %s: "Open" and "Copy" never both weigh as the main action',
		(_name, answer) => {
			show(answer);

			const filled = screen
				.getAllByRole('button')
				.filter((button) => /\bbg-(primary|destructive)\b/.test(button.className));

			expect(screen.getAllByRole('button')).toHaveLength(2);
			expect(filled).toEqual([]);
		}
	);

	it.each([
		['Add members', OVER, 'https://app.ever.co/o/acme/billing'],
		['See licences', NOT_CONNECTED, 'https://ever.team/pricing']
	])('opens the address of "%s" in a new tab that gets no handle on this page', (_label, answer, address) => {
		show(answer);

		fireEvent.click(screen.getByRole('button', { name: 'Open' }));

		expect(openTab).toHaveBeenCalledTimes(1);
		expect(openTab).toHaveBeenCalledWith(address, '_blank', 'noopener,noreferrer');
	});

	it('opens nothing without a press of "Open": not when it shows, not when the address is copied', async () => {
		show(OVER);
		expect(openTab).not.toHaveBeenCalled();

		await act(async () => {
			fireEvent.click(screen.getByRole('button', { name: 'Copy address' }));
		});
		fireEvent.click(screen.getByTestId('licence-action-address'));

		expect(writeText).toHaveBeenCalledTimes(1);
		expect(openTab).not.toHaveBeenCalled();
	});

	it.each([
		['no address', ''],
		['plain http', 'http://app.ever.co/o/acme/billing'],
		['a script', 'javascript:alert(1)'],
		['a script dressed as https', 'javascript:https://app.ever.co/o/acme/billing'],
		['a data address', 'data:text/html,<p>billing</p>'],
		['a path of this app', '/settings/workspace'],
		['a protocol-relative address', '//app.ever.co/o/acme/billing'],
		['credentials', 'https://user:secret@app.ever.co/o/acme/billing'],
		['a port of its own', 'https://app.ever.co:8443/o/acme/billing'],
		['something that is not an address', 'see the website']
	])(
		'offers no "Open" when the answer names %s: nothing is shown, and nothing can be opened',
		(_name, addMembers) => {
			show({ ...OVER, links: { ...LINKS, addMembers } });

			expect(within(rowOf('Members')).getByText('27 members, licence covers 25')).toBeTruthy();
			expect(screen.queryByRole('button', { name: 'Open' })).toBeNull();
			expect(screen.queryByTestId('licence-action-address')).toBeNull();
			expect(screen.queryByRole('button')).toBeNull();
			expect(openTab).not.toHaveBeenCalled();
		}
	);

	it.each([
		['another host', 'https://example.com/o/acme/billing'],
		['a host that only starts like one of Ever', 'https://ever.co.example.com/o/acme/billing'],
		['a host that only ends like one of Ever', 'https://notever.co/o/acme/billing']
	])('offers no "Open" for %s: the route empties the address before the browser reads it', (_name, address) => {
		// `/api/licence-summary` hands an address on only as `safeLicenceLink` keeps it (`route.test.ts`)
		show({ ...OVER, links: { ...LINKS, addMembers: safeLicenceLink(address) } });

		expect(within(rowOf('Members')).getByText('27 members, licence covers 25')).toBeTruthy();
		expect(screen.queryByRole('button')).toBeNull();
		expect(openTab).not.toHaveBeenCalled();
	});

	it('opens the address the route kept, as it was given', () => {
		show({ ...OVER, links: { ...LINKS, addMembers: safeLicenceLink(LINKS.addMembers) } });

		fireEvent.click(screen.getByRole('button', { name: 'Open' }));

		expect(openTab).toHaveBeenCalledTimes(1);
		expect(openTab).toHaveBeenCalledWith('https://app.ever.co/o/acme/billing', '_blank', 'noopener,noreferrer');
	});

	it('copies the whole address, and says so beside the button', async () => {
		show(OVER);

		await act(async () => {
			fireEvent.click(screen.getByRole('button', { name: 'Copy address' }));
		});

		expect(writeText).toHaveBeenCalledWith('https://app.ever.co/o/acme/billing');
		expect(screen.getByText('Address copied')).toBeTruthy();
		expect(mockToastError).not.toHaveBeenCalled();
	});

	it('says how to copy by hand when the browser refuses', async () => {
		writeText.mockRejectedValue(new Error('denied'));
		show(OVER);

		await act(async () => {
			fireEvent.click(screen.getByRole('button', { name: 'Copy address' }));
		});

		expect(mockToastError).toHaveBeenCalledWith('The address could not be copied. Select it and copy it by hand.');
		expect(screen.queryByText('Address copied')).toBeNull();
	});

	it('shows nothing to anyone else: a member, Ever cloud, an API without the route', () => {
		expect(show(null).container.innerHTML).toBe('');
		expect(show({ selfHosted: false, state: 'cloud' }).container.innerHTML).toBe('');
	});

	it('comes into view when the members notice led here', () => {
		const scrollIntoView = jest.fn();
		Element.prototype.scrollIntoView = scrollIntoView;
		window.location.hash = `#${LICENCE_SECTION_ID}`;

		show(NOT_CONNECTED);

		expect(scrollIntoView).toHaveBeenCalledTimes(1);
	});
});
