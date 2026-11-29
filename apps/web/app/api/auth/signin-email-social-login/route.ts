import { signWithSocialLoginsRequest } from '@/core/services/server/requests';
import { EProvider } from '@/core/types/generics/enums/social-accounts';

import { gauzyErrorResponse } from '@/core/services/server/gauzy-error-response';
import { NextResponse } from 'next/server';

export async function POST(req: Request) {
	const body = (await req.json()) as { provider: EProvider; access_token: string };

	try {
		const { data } = await signWithSocialLoginsRequest(body.provider, body.access_token, {
			keepsStatusOnError: true
		});

		return NextResponse.json(data);
	} catch (error) {
		// A refused social sign-in goes back with its status and reason, as in direct mode (#5726)
		return await gauzyErrorResponse(error, 'The sign-in could not be completed.');
	}
}
