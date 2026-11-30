export type TextDirection = 'ltr' | 'rtl';

const RIGHT_TO_LEFT_LANGUAGES = ['ar', 'he'];

export function textDirectionOf(languageCode: string): TextDirection {
	const isRightToLeft = RIGHT_TO_LEFT_LANGUAGES.includes(languageCode);
	if (isRightToLeft) {
		return 'rtl';
	}
	return 'ltr';
}

export function startSideOf(languageCode: string): 'left' | 'right' {
	const isRightToLeft = textDirectionOf(languageCode) === 'rtl';
	if (isRightToLeft) {
		return 'right';
	}
	return 'left';
}
