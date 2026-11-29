import { authFormValidate } from '@/core/lib/helpers/validations';
import { verifyUserEmailByTokenRequest } from '@/core/services/server/requests';
import { gauzyErrorResponse } from '@/core/services/server/gauzy-error-response';
import { NextResponse } from 'next/server';

export async function POST(req: Request) {
	const body = (await req.json()) as unknown as { email: string; token: string };

	const { errors, valid: formValid } = authFormValidate(['email', 'token'], body as any);

	if (!formValid) {
		return NextResponse.json({ errors });
	}

	try {
		const { data } = await verifyUserEmailByTokenRequest(
			{
				token: body.token,
				email: body.email
			},
			{ keepsStatusOnError: true }
		);

		return NextResponse.json(data);
	} catch (error) {
		// A wrong or used link goes back with its status and reason, as in direct mode (#5726)
		return await gauzyErrorResponse(error, 'The e-mail could not be verified.');
	}
}
