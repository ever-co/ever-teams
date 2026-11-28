import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const LOCALES_DIRECTORY = resolve(__dirname, '../../locales');

type TLocaleMessages = { modals: { createTask: Record<string, string> } };

function createTaskMessagesOf(file: string): Record<string, string> {
	const messages = JSON.parse(readFileSync(resolve(LOCALES_DIRECTORY, file), 'utf8')) as TLocaleMessages;
	return messages.modals.createTask;
}

const localeFiles = readdirSync(LOCALES_DIRECTORY).filter((file) => file.endsWith('.json'));

describe('translations of the create form status', () => {
	it('covers the 13 languages of the app', () => {
		expect(localeFiles).toHaveLength(13);
	});

	it.each(localeFiles)('names the status picker with the status it shows in %s', (file) => {
		const statusPicked = createTaskMessagesOf(file).statusPicked;

		expect(statusPicked).toBeTruthy();
		expect(statusPicked).toContain('{status}');
	});
});
