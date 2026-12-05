import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createTranslator } from 'next-intl';

const LOCALES_DIRECTORY = resolve(__dirname, '../../locales');

type TLicenceMessages = Record<string, string>;

function licenceMessagesOf(file: string): TLicenceMessages {
	const content = readFileSync(resolve(LOCALES_DIRECTORY, file), 'utf8');
	const parsed = JSON.parse(content) as { licence?: TLicenceMessages };
	return parsed.licence ?? {};
}

/** The arguments of a message (`{name}`, `{name, number}`, `{name, plural, …}`), each once, sorted. */
function argumentsOf(message: string): string[] {
	const found = [...message.matchAll(/\{(\w+)\s*(?:,|\})/g)].map((match) => match[1]);
	return [...new Set(found)].sort();
}

/** A word that is the same in English and in the language: not an untranslated message. */
const SAME_WORD_AS_ENGLISH: Record<string, string[]> = {
	// "Licence" is the French word too
	SECTION: ['fr.json']
};

/** Every argument a licence message may take, with a value of its kind. */
const VALUES = { members: 27, covered: 25, extra: 2, employees: 25, agents: 2, price: '$5', plan: 'team' };
const COUNTS = [0, 1, 2, 3, 5, 11, 21, 25, 100, 1000];

const files = readdirSync(LOCALES_DIRECTORY).filter((file) => file.endsWith('.json'));
const english = licenceMessagesOf('en.json');

/** The licence suggestions of a self-hosted workspace, in every language: there is no fallback to English. */
describe('licence messages', () => {
	it('exist in English, in the exact words of the two notices', () => {
		expect(Object.keys(english).sort()).toEqual(
			[
				'ADDRESS_COPIED',
				'ADDRESS_HINT',
				'ADDRESS_NOT_COPIED',
				'ADD_MEMBERS',
				'CONNECTED',
				'CONNECTION_LABEL',
				'COPY_ADDRESS',
				'FREE',
				'MEMBERS',
				'MEMBERS_COUNTED',
				'MEMBERS_COVERED',
				'MEMBERS_LABEL',
				'NOTICE_NO_LICENCE',
				'NOTICE_OVER',
				'NOT_CONNECTED',
				'OPTIONAL',
				'PLAN_EXPIRED',
				'PLAN_LABEL',
				'SECTION',
				'SEE_LICENCES'
			].sort()
		);
		const t = createTranslator({ locale: 'en', messages: { licence: english }, namespace: 'licence' });
		expect(t('NOTICE_OVER', { members: 27, covered: 25, extra: 2, price: '$5' })).toBe(
			'You have 27 members. Your licence covers 25. Add 2 members: $5 per member per month.'
		);
		expect(t('NOTICE_NO_LICENCE', { members: 31, covered: 25, price: '$5' })).toBe(
			'You have 31 members. Free under AGPL. Running it for your business? A licence covers 25 members, and $5 per additional member per month.'
		);
		expect(t('ADD_MEMBERS')).toBe('Add members');
		expect(t('SEE_LICENCES')).toBe('See licences');
		expect(t('FREE')).toBe('Free under AGPL');
		expect(t('MEMBERS_COVERED', { members: 27, covered: 25 })).toBe('27 members, licence covers 25');
	});

	it('name no figure of their own: the numbers and the price come from the answer', () => {
		for (const file of files) {
			for (const message of Object.values(licenceMessagesOf(file))) {
				expect(message).not.toMatch(/[0-9٠-٩]|\$/);
			}
		}
	});

	it.each(files)('gives %s every message with the English arguments', (file) => {
		const messages = licenceMessagesOf(file);

		expect(Object.keys(messages).sort()).toEqual(Object.keys(english).sort());
		for (const [key, englishMessage] of Object.entries(english)) {
			expect(messages[key]).toBeTruthy();
			expect(argumentsOf(messages[key])).toEqual(argumentsOf(englishMessage));
			// An apostrophe before a brace would quote the placeholder and show it raw
			expect(messages[key]).not.toMatch(/'[{}#]/);
		}
	});

	it.each(files)('writes %s in messages that format for any number of members', (file) => {
		const locale = file.replace(/\.json$/, '');
		const messages = licenceMessagesOf(file);
		const t = createTranslator({
			locale,
			messages: { licence: messages },
			namespace: 'licence',
			onError: (error) => {
				throw error;
			}
		});

		for (const key of Object.keys(english)) {
			for (const count of COUNTS) {
				const text = t(key, { ...VALUES, members: count, covered: count, extra: count });
				expect(text.trim()).not.toBe('');
				expect(text).not.toMatch(/[{}]/);
				expect(text).not.toContain(`licence.${key}`);
			}
		}
	});

	it.each(files.filter((file) => file !== 'en.json'))('speaks the language of %s', (file) => {
		const messages = licenceMessagesOf(file);

		for (const key of Object.keys(english)) {
			if (SAME_WORD_AS_ENGLISH[key]?.includes(file)) continue;
			expect(messages[key]).not.toBe(english[key]);
		}
	});
});
