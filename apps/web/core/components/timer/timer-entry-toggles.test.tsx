/** @jest-environment jsdom */

/**
 * The entry's toggles sit in one row before the clock. A toggle the timer hides on a phone (Billable while the break
 * button shows) must leave that row whole: an empty slot keeps its gap and pushes the clock under its neighbours
 * (#5702).
 */
import { render, screen } from '@testing-library/react';

import { TimerEntryToggles } from './timer-entry-toggles';

jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
jest.mock('@/core/hooks/timer/use-timer-billable', () => ({
	useTimerBillable: () => ({ isBillable: false, isLocked: false, setIsBillable: jest.fn() })
}));
jest.mock('./timer-notes-button', () => ({
	TimerNotesButton: ({ className }: { className?: string }) => (
		<button type="button" className={className}>
			Notes
		</button>
	)
}));
jest.mock('./timer-labels-control', () => ({
	TimerLabelsControl: ({ className }: { className?: string }) => (
		<button type="button" className={className}>
			Labels
		</button>
	)
}));

/** The element of the toggles' row that holds the given control: what takes its room and its gap in the row. */
function rowSlotOf(row: Element, control: HTMLElement) {
	return Array.from(row.children).find((slot) => slot.contains(control));
}

describe('the entry toggles of a timer', () => {
	it("hides Billable's whole slot when a phone gives its room to the break button", () => {
		const { container } = render(
			<TimerEntryToggles locked={true} toggleClassName="size-11" billableClassName="max-sm:hidden" />
		);
		const row = container.firstElementChild as Element;
		const billable = screen.getByRole('button', { name: 'timer.BILLABLE' });

		const slot = rowSlotOf(row, billable);

		expect(slot?.classList).toContain('max-sm:hidden');
	});

	it('keeps the diameter of the start button on the Billable button itself', () => {
		render(<TimerEntryToggles locked={false} toggleClassName="size-11" billableClassName="max-sm:hidden" />);

		const billable = screen.getByRole('button', { name: 'timer.BILLABLE' });

		expect(billable.classList).toContain('size-11');
	});

	it('shows every toggle at every width when the timer hides none', () => {
		const { container } = render(<TimerEntryToggles locked={false} toggleClassName="size-11" />);
		const row = container.firstElementChild as Element;

		const hiddenSlots = Array.from(row.children).filter((slot) => slot.classList.contains('max-sm:hidden'));

		expect(hiddenSlots).toHaveLength(0);
	});
});
