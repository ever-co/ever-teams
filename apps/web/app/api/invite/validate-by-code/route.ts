import { validateForm } from '@/core/lib/helpers/validations';
import { IInviteVerifyCode } from '@/core/types/interfaces/user/invite';
import { verifyInviteCodeRequest } from '@/core/services/server/requests';
import { gauzyErrorResponse } from '@/core/services/server/gauzy-error-response';

import { NextResponse } from 'next/server';

export async function POST(req: Request) {
	const body = (await req.json()) as IInviteVerifyCode;

	const { errors, isValid: formValid } = validateForm(['code', 'email'], body as any);

	if (!formValid) {
		return NextResponse.json({ errors }, { status: 400 });
	}

	try {
		const { data } = await verifyInviteCodeRequest(body);
		return NextResponse.json(data, { status: 200 });
	} catch (error) {
		// A wrong or used code goes back with its status and reason, as in direct mode (#5726)
		return await gauzyErrorResponse(error, 'The invitation code could not be checked.');
	}
}
