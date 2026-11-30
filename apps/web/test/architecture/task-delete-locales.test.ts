import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const LOCALES_DIRECTORY = resolve(__dirname, '../../locales');
const DELETE_KEYS = ['MOVED_TO_TRASH', 'OPEN_TRASH', 'TRACKED_BY', 'TRACKED_BY_YOU', 'TRACKED_BY_TEAMMATE'] as const;
const PLACEHOLDER_PATTERN = /\{\w+\}/g;

type TLocaleMessages = { taskTrash: Record<string, string> };

function readTaskTrash(file: string): Record<string, string> {
	const content = readFileSync(resolve(LOCALES_DIRECTORY, file), 'utf8');
	const messages = JSON.parse(content) as TLocaleMessages;
	return messages.taskTrash;
}

function placeholdersOf(message: string): string[] {
	const found = message.match(PLACEHOLDER_PATTERN);
	if (!found) {
		return [];
	}
	return found.sort();
}

const localeFiles = readdirSync(LOCALES_DIRECTORY).filter((file) => file.endsWith('.json'));
const english = readTaskTrash('en.json');

/** Deleting a task from its menu (#5624): the trash toast, its action, and the refusals while a timer runs. */
describe('the words of deleting a task', () => {
	it('are offered in the 13 languages of the app', () => {
		expect(localeFiles).toHaveLength(13);
	});

	it.each(localeFiles)('are in %s, with the English placeholders', (file) => {
		const taskTrash = readTaskTrash(file);

		for (const key of DELETE_KEYS) {
			const message = taskTrash[key];
			expect(message?.trim()).toBeTruthy();
			expect(placeholdersOf(message)).toEqual(placeholdersOf(english[key]));
		}
	});

	it.each(localeFiles.filter((file) => file !== 'en.json'))('are translated in %s', (file) => {
		const taskTrash = readTaskTrash(file);

		for (const key of DELETE_KEYS) {
			expect(taskTrash[key]).not.toBe(english[key]);
		}
	});
});
