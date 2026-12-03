import { IRegisterDataAPI } from '../services/interfaces/IAuthentication';
import { translate } from '../i18n/translate';
import { EARLIER_EMAILED_CODE_LENGTH, EMAILED_CODE_LENGTH } from './emailed-code';
import { EMAIL_REGEX, PHONE_REGEX, URL_REGEX } from './regex';

type Err = { [x in keyof IRegisterDataAPI]: string | undefined };

type Ks = { [x: string]: string };

export const authFormValidate = (keys: (keyof IRegisterDataAPI)[], values: IRegisterDataAPI) => {
	const err = {} as Err;
	keys.forEach((key) => {
		switch (key) {
			case 'email':
				if (!EMAIL_REGEX.test(values.email)) {
					err.email = 'Please provide a properly formatted email address';
				}
				break;
			case 'name':
				if (values.name.trim().length < 2) {
					err.name = 'You must provide a valid Name';
				}
				break;
			case 'recaptcha':
				if (values.recaptcha.trim().length < 2) {
					err.recaptcha = 'Please check the ReCaptcha checkbox before continue';
				}
				break;
			case 'team':
				if (values.team.trim().length < 2) {
					err.team = 'You must provide a valid Team Name';
				}
				break;
			case 'code':
				if (values.code.trim().length < 6) {
					// Shown on the sign-in step (the e-mailed code); the app has no join-team form that validates a code here.
					// Emailed codes have 8 characters, and 6 on an earlier server: the message names both lengths.
					err.code = translate('loginScreen.errors.signInCodeTooShort', {
						earlier: EARLIER_EMAILED_CODE_LENGTH,
						current: EMAILED_CODE_LENGTH
					});
				}
				break;
		}
	});

	return {
		valid: Object.keys(err).length === 0,
		errors: err
	};
};

export const hasErrors = (errors: { [x: string]: string }) => {
	return { errors };
};

export function validateForm<T extends Ks>(keys: (keyof T)[], data: T) {
	const errors = {} as { [k in keyof T]: string | undefined };

	keys.forEach((key) => {
		// Validate the TRIMMED value. Previously the trimmed string was written back to `data` but
		// the regexes ran against the raw one, so an email with a trailing space (" a@b.co ") was
		// rejected as invalid even though it was stored correctly. Caught by helpers.test.ts.
		const raw = data[key];
		const value = typeof raw === 'string' ? (raw.trim() as any) : raw;
		data[key] = value;
		switch (key) {
			case 'email':
				if (value && !EMAIL_REGEX.test(value)) {
					errors[key] = 'Please provide a valid email address';
				}
				break;
			case 'phone':
				if (value && !PHONE_REGEX.test(value)) {
					errors[key] = 'Please provide a valid phone number';
				}
				break;
			case 'url':
				if (value && !URL_REGEX.test(value)) {
					errors[key] = 'Please provide a valid URL';
				}
				break;
		}

		if (!value || value.trim().length < 2) {
			errors[key] = 'Please make sure to fill out this field';
		}
	});

	return {
		errors,
		isValid: Object.keys(errors).length === 0
	};
}
