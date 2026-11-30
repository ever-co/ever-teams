import { updateUserAvatarRequest } from '@/core/services/server/requests';
import { signupZoneNameOf } from '@/core/lib/utils/signup-time-zone';

interface SignupProfileTimeZone {
	userId: string;
	tenantId: string;
	token: string;
	sentTimeZone: unknown;
	currentTimeZone?: unknown;
}

function hasText(value: unknown): boolean {
	return typeof value === 'string' && value.trim() !== '';
}

/** Gauzy's user creation drops `timeZone`, its profile update takes it. A failed save never stops the sign-up. */
export async function saveSignupProfileTimeZone(input: SignupProfileTimeZone): Promise<void> {
	const zone = signupZoneNameOf(input.sentTimeZone);
	if (!zone) {
		return;
	}
	if (hasText(input.currentTimeZone)) {
		return;
	}
	try {
		await updateUserAvatarRequest(
			{ data: { timeZone: zone }, id: input.userId, tenantId: input.tenantId },
			input.token
		);
	} catch {
		return;
	}
}
