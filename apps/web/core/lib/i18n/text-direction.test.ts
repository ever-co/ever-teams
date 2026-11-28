import { startSideOf, textDirectionOf } from './text-direction';

const APPLICATION_LANGUAGES = ['en', 'fr', 'ar', 'bg', 'zh', 'nl', 'de', 'he', 'it', 'pl', 'pt', 'ru', 'es'];

describe('textDirectionOf (#5625)', () => {
	it.each(['ar', 'he'])('reads %p from right to left', (languageCode) => {
		expect(textDirectionOf(languageCode)).toBe('rtl');
	});

	it.each(['en', 'fr', 'de', 'zh'])('reads %p from left to right', (languageCode) => {
		expect(textDirectionOf(languageCode)).toBe('ltr');
	});

	it('reads exactly two of the 13 languages of the app from right to left', () => {
		const rightToLeft = APPLICATION_LANGUAGES.filter((code) => textDirectionOf(code) === 'rtl');
		expect(rightToLeft).toEqual(['ar', 'he']);
	});

	it('reads an unknown code from left to right', () => {
		expect(textDirectionOf('xx')).toBe('ltr');
	});
});

describe('startSideOf (#5625)', () => {
	it.each(['ar', 'he'])('puts the start of a %p page on the right', (languageCode) => {
		expect(startSideOf(languageCode)).toBe('right');
	});

	it.each(['en', 'fr', 'zh', 'xx'])('puts the start of a %p page on the left', (languageCode) => {
		expect(startSideOf(languageCode)).toBe('left');
	});
});
