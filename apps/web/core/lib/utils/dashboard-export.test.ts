import { downloadXlsx, pdfTextOf } from './dashboard-export';

const mockExportToXLSX = jest.fn();

jest.mock('@/core/lib/utils/export-utils', () => ({
	exportToXLSX: (...args: unknown[]) => mockExportToXLSX(...args)
}));

describe('pdfTextOf', () => {
	it('writes as plain spaces the spaces the PDF font has no glyph for', () => {
		const thin = ' ';
		const narrow = ' ';
		const nonBreaking = ' ';

		expect(pdfTextOf(`Nov 1${thin}–${thin}30`)).toBe('Nov 1 – 30');
		expect(pdfTextOf(`10:12${narrow}AM`)).toBe('10:12 AM');
		expect(pdfTextOf(`1${narrow}250,00${nonBreaking}€`)).toBe('1 250,00 €');
	});

	it('leaves every other character as it is', () => {
		expect(pdfTextOf('Mise à jour – 2h 05m')).toBe('Mise à jour – 2h 05m');
	});
});

describe('downloadXlsx', () => {
	it("writes the CSV's columns to the Excel file, numbers kept as numbers", async () => {
		const rows = [{ project: 'Website', hours: 12.5 }];
		const columns = [
			{ header: 'Project', valueOf: (row: (typeof rows)[number]) => row.project },
			{ header: 'Hours', valueOf: (row: (typeof rows)[number]) => row.hours }
		];

		await downloadXlsx(rows, columns, 'project-budget.xlsx');

		const [writtenRows, sheetColumns, fileName] = mockExportToXLSX.mock.calls[0];
		expect(fileName).toBe('project-budget.xlsx');
		expect(sheetColumns.map((column: { header: string }) => column.header)).toEqual(['Project', 'Hours']);
		expect(
			sheetColumns.map((column: { value: (row: unknown) => unknown }) => column.value(writtenRows[0]))
		).toEqual(['Website', 12.5]);
	});
});
