// cspell:ignore Adicione Gratuito Mitglieder Você cobre empresa licença membre membres membro membros miembros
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

/** A plural argument up to its first branch, and the `=0` branch that words zero on its own. */
const PLURAL = /\{\w+, plural,\s*[^{]*\{/g;
const ZERO_BRANCH = /=0\s*\{/g;

/**
 * The languages whose plural rule puts 0 with 1, and how each writes zero members:
 *
 * - Portuguese: "0 membros". The rule of `pt` is Brazil's formal one ("0 membro"); Portugal writes the plural
 *   and Brazil reads it everywhere, and this one file serves both. Every plural carries `=0`.
 * - French: "0 membre". Zero takes the singular in French (the plural starts at two), so the rule is right
 *   and nothing is added.
 */
const ZERO_WITH_ONE: Record<string, 'plural' | 'singular'> = { pt: 'plural', fr: 'singular' };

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
				'OPEN',
				'OPENS_IN_NEW_TAB',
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
		// The button beside the address, and what it does, in plain words
		expect(t('OPEN')).toBe('Open');
		expect(t('OPENS_IN_NEW_TAB')).toBe('Opens in a new tab');
		expect(t('ADDRESS_HINT')).toBe('Open the address in a new tab, or copy it');
	});

	it('name no figure of their own: the numbers and the price come from the answer', () => {
		for (const file of files) {
			for (const message of Object.values(licenceMessagesOf(file))) {
				// `=0 {…}` selects the wording of zero: it is grammar, not a figure
				expect(message.replace(ZERO_BRANCH, '{')).not.toMatch(/[0-9٠-٩]|\$/);
			}
		}
	});

	it.each(files)('lets %s count zero members the way the language does', (file) => {
		const locale = file.replace(/\.json$/, '');
		const zeroIsOne = new Intl.PluralRules(locale).select(0) === 'one';
		const plurals = Object.values(licenceMessagesOf(file)).flatMap((message) => message.match(PLURAL) ?? []);

		expect(plurals.length).toBeGreaterThan(0);
		// A plural rule that puts 0 with 1 is right for some languages only: each one is decided by name
		if (zeroIsOne) {
			expect(Object.keys(ZERO_WITH_ONE)).toContain(locale);
		}
		if (ZERO_WITH_ONE[locale] === 'plural') {
			for (const plural of plurals) expect(plural).toMatch(/plural,\s*=0 \{/);
		}
	});

	it('writes zero members as each language writes it', () => {
		const translatorOf = (locale: string) =>
			createTranslator({
				locale,
				messages: { licence: licenceMessagesOf(`${locale}.json`) },
				namespace: 'licence'
			});
		const portuguese = translatorOf('pt');
		const french = translatorOf('fr');

		expect(portuguese('MEMBERS', { members: 0 })).toBe('0 membros');
		expect(portuguese('MEMBERS', { members: 1 })).toBe('1 membro');
		expect(portuguese('MEMBERS', { members: 2 })).toBe('2 membros');
		expect(portuguese('MEMBERS_COVERED', { members: 0, covered: 25 })).toBe('0 membros, a licença cobre 25');
		expect(portuguese('NOTICE_OVER', { members: 0, covered: 0, extra: 0, price: '$5' })).toBe(
			'Você tem 0 membros. Sua licença cobre 0. Adicione 0 membros: $5 por membro por mês.'
		);
		expect(portuguese('NOTICE_NO_LICENCE', { members: 0, covered: 0, price: '$5' })).toContain(
			'Você tem 0 membros. Gratuito sob AGPL. Usa na sua empresa? Uma licença cobre 0 membros,'
		);
		expect(portuguese('NOTICE_NO_LICENCE', { members: 31, covered: 1, price: '$5' })).toContain('cobre 1 membro,');

		expect(french('MEMBERS', { members: 0 })).toBe('0 membre');
		expect(french('MEMBERS', { members: 1 })).toBe('1 membre');
		expect(french('MEMBERS', { members: 2 })).toBe('2 membres');

		expect(translatorOf('en')('MEMBERS', { members: 0 })).toBe('0 members');
		expect(translatorOf('es')('MEMBERS', { members: 0 })).toBe('0 miembros');
		expect(translatorOf('de')('MEMBERS', { members: 0 })).toBe('0 Mitglieder');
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
