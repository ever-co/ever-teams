import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const LOCALES_DIRECTORY = resolve(__dirname, '../../locales');
const TASK_SWITCH_KEYS = ['TASKS_CREATE_EDIT', 'TASKS_CREATE_EDIT_DESCRIPTION'] as const;

type TLocaleMessages = { pages: { settingsTeam: Record<string, string> } };

function readSettingsTeam(file: string): Record<string, string> {
	const content = readFileSync(resolve(LOCALES_DIRECTORY, file), 'utf8');
	const messages = JSON.parse(content) as TLocaleMessages;
	return messages.pages.settingsTeam;
}

const localeFiles = readdirSync(LOCALES_DIRECTORY).filter((file) => file.endsWith('.json'));
const english = readSettingsTeam('en.json');

/** The one switch that saves creating and editing tasks on Roles & permissions (#5729). */
describe('the task switch of the role page', () => {
	it('is offered in the 13 languages of the app', () => {
		expect(localeFiles).toHaveLength(13);
	});

	it.each(localeFiles)('has its title and its description in %s', (file) => {
		const settingsTeam = readSettingsTeam(file);

		for (const key of TASK_SWITCH_KEYS) {
			expect(settingsTeam[key]?.trim()).toBeTruthy();
		}
	});

	it.each(localeFiles.filter((file) => file !== 'en.json'))('is translated in %s', (file) => {
		const settingsTeam = readSettingsTeam(file);

		for (const key of TASK_SWITCH_KEYS) {
			expect(settingsTeam[key]).not.toBe(english[key]);
		}
	});
});
