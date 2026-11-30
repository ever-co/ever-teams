/** @jest-environment jsdom */

/**
 * #3158, #3180: a report's Export says when the file is done, and says so only then: a file that could not be made
 * gets its own message instead.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { ExportMenu } from './export-menu';

const mockToastSuccess = jest.fn();
const mockToastError = jest.fn();

jest.mock('sonner', () => ({
	toast: {
		success: (...args: unknown[]) => mockToastSuccess(...args),
		error: (...args: unknown[]) => mockToastError(...args)
	}
}));
jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
jest.mock('@/core/components/common/dropdown-menu', () => ({
	DropdownMenu: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
	DropdownMenuTrigger: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
	DropdownMenuContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
	DropdownMenuItem: ({ children, onClick }: { children: React.ReactNode; onClick: () => void }) => (
		<button type="button" role="menuitem" onClick={onClick}>
			{children}
		</button>
	)
}));

describe('ExportMenu', () => {
	beforeEach(() => jest.clearAllMocks());

	it('says the file is exported once its option has run', async () => {
		const run = jest.fn().mockResolvedValue(undefined);
		render(<ExportMenu options={[{ key: 'xlsx', label: 'XLSX', run }]} />);

		fireEvent.click(screen.getByRole('menuitem', { name: 'XLSX' }));

		await waitFor(() => expect(mockToastSuccess).toHaveBeenCalledWith('dashboard.export.DONE'));
		expect(run).toHaveBeenCalledTimes(1);
		expect(mockToastError).not.toHaveBeenCalled();
	});

	it('says the file could not be made, and nothing about a finished export, when its option fails', async () => {
		const run = jest.fn().mockRejectedValue(new Error('no rows'));
		jest.spyOn(console, 'error').mockImplementation(() => undefined);
		render(<ExportMenu options={[{ key: 'pdf', label: 'PDF', run }]} />);

		fireEvent.click(screen.getByRole('menuitem', { name: 'PDF' }));

		await waitFor(() => expect(mockToastError).toHaveBeenCalledWith('dashboard.export.FAILED'));
		expect(mockToastSuccess).not.toHaveBeenCalled();
	});
});
