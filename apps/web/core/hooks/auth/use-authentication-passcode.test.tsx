/**
 * @jest-environment jsdom
 *
 * Regression for WEB-012 / Q17 (2026-08-17): the passcode confirm used to call the Next.js
 * `/api/auth/login` (invite-code) route FIRST — with GAUZY_API_BASE_SERVER_URL set that hits Gauzy's
 * `/auth/login`, which wants {email,password}, so EVERY passcode login started with a guaranteed 400 —
 * and only then `signin.email/confirm`. Order is now: confirm first (workspace chooser for
 * multi-workspace users, straight in for one), invite-code route only as a fallback.
 */
import { act, renderHook } from '@testing-library/react';

const mockNavigateAfterSignIn = jest.fn();
const mockConfirm = jest.fn();
const mockInvite = jest.fn();
const mockSignInWorkspace = jest.fn();

jest.mock('next/navigation', () => ({
	useSearchParams: () => new URLSearchParams(''),
	usePathname: () => '/auth/passcode'
}));
jest.mock('@/core/lib/auth/navigate-after-sign-in', () => ({
	navigateAfterSignIn: () => mockNavigateAfterSignIn()
}));
const mockTranslate = jest.fn<string, [string, Record<string, unknown>?]>((key) => key);
jest.mock('next-intl', () => ({
	useTranslations: () => (key: string, values?: Record<string, unknown>) => mockTranslate(key, values)
}));
jest.mock('@/core/services/client/api/auth/auth.service', () => ({
	authService: {
		sendAuthCode: jest.fn(),
		signInEmail: jest.fn(),
		signInEmailConfirm: (...a: unknown[]) => mockConfirm(...a),
		signInWorkspace: (...a: unknown[]) => mockSignInWorkspace(...a),
		signInWithEmailAndCode: (...a: unknown[]) => mockInvite(...a)
	}
}));

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { useAuthenticationPasscode } =
	require('./use-authentication-passcode') as typeof import('./use-authentication-passcode');

const flush = () =>
	act(async () => {
		await new Promise((r) => setTimeout(r, 0));
	});

/** Drives the hook through its public surface exactly like the passcode form does. */
async function submitCode(
	result: { current: ReturnType<typeof useAuthenticationPasscode> },
	email: string,
	code: string
) {
	act(() => result.current.setFormValues({ email, code }));
	await act(async () => {
		result.current.handleCodeSubmit({ preventDefault() {} } as unknown as React.FormEvent<HTMLFormElement>);
		await new Promise((r) => setTimeout(r, 0));
	});
}

describe('useAuthenticationPasscode → verifySignInEmailConfirmRequest (Q17 order)', () => {
	beforeEach(() => {
		mockNavigateAfterSignIn.mockReset();
		mockConfirm.mockReset();
		mockInvite.mockReset();
	});

	it('calls signin.email/confirm FIRST and shows the workspace chooser for a multi-workspace user (invite route never called)', async () => {
		mockConfirm.mockResolvedValue({
			data: { workspaces: [{ user: { id: 'u1' } }, { user: { id: 'u2' } }], defaultTeamId: 't1' }
		});
		const { result } = renderHook(() => useAuthenticationPasscode());
		await submitCode(result, 'a@b.co', '12345678');
		await flush();
		expect(mockConfirm).toHaveBeenCalledTimes(1);
		expect(mockConfirm).toHaveBeenCalledWith('a@b.co', '12345678');
		expect(mockInvite).not.toHaveBeenCalled();
		expect(result.current.authScreen.screen).toBe('workspace');
		expect(result.current.workspaces).toHaveLength(2);
		expect(result.current.defaultTeamId).toBe('t1');
		expect(mockNavigateAfterSignIn).not.toHaveBeenCalled();
	});

	it('signs a single-workspace user straight in (confirm returned user, no workspaces)', async () => {
		mockConfirm.mockResolvedValue({ data: { user: { id: 'u1' } } });
		const { result } = renderHook(() => useAuthenticationPasscode());
		await submitCode(result, 'a@b.co', '12345678');
		await flush();
		expect(mockInvite).not.toHaveBeenCalled();
		expect(mockNavigateAfterSignIn).toHaveBeenCalledTimes(1);
		expect(result.current.authenticated).toBe(true);
	});

	it('falls back to the invite-code route only when confirm does not sign the user in', async () => {
		mockConfirm.mockRejectedValue({
			isAxiosError: true,
			response: { status: 400, data: { errors: { code: 'bad' } } }
		});
		mockInvite.mockResolvedValue({ data: { team: { id: 'team1' } } });
		const { result } = renderHook(() => useAuthenticationPasscode());
		await submitCode(result, 'a@b.co', 'INVITE01');
		await flush();
		expect(mockConfirm).toHaveBeenCalledTimes(1);
		expect(mockInvite).toHaveBeenCalledTimes(1);
		// order: confirm strictly before the invite route
		expect(mockConfirm.mock.invocationCallOrder[0]).toBeLessThan(mockInvite.mock.invocationCallOrder[0]);
		expect(mockNavigateAfterSignIn).toHaveBeenCalledTimes(1);
	});

	it('surfaces the confirm 400 errors when both attempts fail', async () => {
		mockConfirm.mockRejectedValue({
			isAxiosError: true,
			response: { status: 400, data: { errors: { code: 'expired' } } }
		});
		mockInvite.mockRejectedValue({
			isAxiosError: true,
			response: { status: 400, data: { errors: { code: 'other' } } }
		});
		const { result } = renderHook(() => useAuthenticationPasscode());
		await submitCode(result, 'a@b.co', '00000000');
		await flush();
		expect(result.current.status).toBe('error');
		expect(result.current.errors).toEqual({ code: 'expired' });
	});
});

describe('useAuthenticationPasscode → a code shorter than the sign-in code', () => {
	beforeEach(() => {
		mockConfirm.mockReset();
		mockInvite.mockReset();
		mockTranslate.mockClear();
	});

	it('words the refusal as a sign-in code, through the translation key with the length', async () => {
		const { result } = renderHook(() => useAuthenticationPasscode());
		await submitCode(result, 'a@b.co', '12345');
		await flush();
		expect(result.current.errors).toEqual({ code: 'pages.auth.SIGN_IN_CODE_TOO_SHORT' });
		expect(mockTranslate).toHaveBeenCalledWith('pages.auth.SIGN_IN_CODE_TOO_SHORT', { length: 8 });
		// Nothing left the browser, and the old English "invitation code" text is gone.
		expect(mockConfirm).not.toHaveBeenCalled();
		expect(mockInvite).not.toHaveBeenCalled();
		expect(JSON.stringify(result.current.errors)).not.toMatch(/invitation/i);
	});

	it('keeps an email error as it was and adds no code error when the code is long enough', async () => {
		const { result } = renderHook(() => useAuthenticationPasscode());
		await submitCode(result, 'not-an-email', '12345678');
		await flush();
		expect(result.current.errors).toEqual({ email: 'Please provide a properly formatted email address' });
		expect(mockTranslate).not.toHaveBeenCalledWith('pages.auth.SIGN_IN_CODE_TOO_SHORT', expect.anything());
	});

	it('keeps the invitation wording on the Join team form (handleSubmit), whose field is an invitation code', async () => {
		const { result } = renderHook(() => useAuthenticationPasscode());
		act(() => result.current.setFormValues({ email: 'a@b.co', code: '12345' }));
		await act(async () => {
			result.current.handleSubmit({ preventDefault() {} });
			await new Promise((r) => setTimeout(r, 0));
		});
		expect(result.current.errors).toEqual({ code: 'Your invitation code must contain 8 characters' });
		expect(mockTranslate).not.toHaveBeenCalledWith('pages.auth.SIGN_IN_CODE_TOO_SHORT', expect.anything());
		expect(mockInvite).not.toHaveBeenCalled();
	});
});

describe('useAuthenticationPasscode → handleCodeSubmit validation', () => {
	beforeEach(() => {
		mockNavigateAfterSignIn.mockReset();
		mockConfirm.mockReset();
		mockInvite.mockReset();
	});

	it('reports a too-short code as an error (the code step only shows errors in that status) and sends nothing', async () => {
		const { result } = renderHook(() => useAuthenticationPasscode());
		await submitCode(result, 'a@b.co', '12345');

		expect(result.current.status).toBe('error');
		expect(result.current.errors.code).toBe('pages.auth.SIGN_IN_CODE_TOO_SHORT');
		expect(mockConfirm).not.toHaveBeenCalled();
		expect(mockInvite).not.toHaveBeenCalled();
	});

	it('reports a malformed e-mail as an error and sends nothing', async () => {
		const { result } = renderHook(() => useAuthenticationPasscode());
		await submitCode(result, 'not-an-email', '12345678');

		expect(result.current.status).toBe('error');
		expect(result.current.errors.email).toBeTruthy();
		expect(mockConfirm).not.toHaveBeenCalled();
	});

	it('still confirms a complete code without leaving an error behind', async () => {
		mockConfirm.mockResolvedValue({ data: { user: { id: 'u1' } } });
		const { result } = renderHook(() => useAuthenticationPasscode());
		await submitCode(result, 'a@b.co', '12345678');
		await flush();

		expect(mockConfirm).toHaveBeenCalledWith('a@b.co', '12345678');
		expect(result.current.status).toBe('success');
		expect(result.current.errors).toEqual({});
	});

	it('lets the person finish a refused short code: the next submit confirms it and clears the error', async () => {
		mockConfirm.mockResolvedValue({ data: { user: { id: 'u1' } } });
		const { result } = renderHook(() => useAuthenticationPasscode());
		await submitCode(result, 'a@b.co', '12345');
		expect(result.current.status).toBe('error');

		await submitCode(result, 'a@b.co', '12345678');
		await flush();

		expect(mockConfirm).toHaveBeenCalledTimes(1);
		expect(mockConfirm).toHaveBeenCalledWith('a@b.co', '12345678');
		expect(result.current.status).toBe('success');
		expect(result.current.errors).toEqual({});
	});
});

describe('useAuthenticationPasscode → handleWorkspaceSubmit', () => {
	beforeEach(() => {
		mockNavigateAfterSignIn.mockReset();
		mockSignInWorkspace.mockReset();
	});

	it('hands a refused workspace sign-in to the chooser, which gives the list back', async () => {
		const refusal = { isAxiosError: true, response: { status: 401, data: {} } };
		mockSignInWorkspace.mockRejectedValue(refusal);
		const onError = jest.fn();
		const { result } = renderHook(() => useAuthenticationPasscode());
		act(() => result.current.setFormValues({ email: 'a@b.co', code: '' }));

		await act(async () => {
			result.current.handleWorkspaceSubmit({ preventDefault() {} }, 'workspace-token', 'team-1', onError);
			await new Promise((r) => setTimeout(r, 0));
		});

		expect(mockSignInWorkspace).toHaveBeenCalledWith(expect.objectContaining({ selectedTeam: 'team-1' }));
		expect(onError).toHaveBeenCalledWith(refusal);
		expect(mockNavigateAfterSignIn).not.toHaveBeenCalled();
	});

	it('does not report a sign-in that opened the workspace', async () => {
		mockSignInWorkspace.mockResolvedValue({ data: {} });
		const onError = jest.fn();
		const { result } = renderHook(() => useAuthenticationPasscode());
		act(() => result.current.setFormValues({ email: 'a@b.co', code: '' }));

		await act(async () => {
			result.current.handleWorkspaceSubmit({ preventDefault() {} }, 'workspace-token', 'team-1', onError);
			await new Promise((r) => setTimeout(r, 0));
		});

		expect(onError).not.toHaveBeenCalled();
		expect(mockNavigateAfterSignIn).toHaveBeenCalledTimes(1);
	});

	it('reports an invalid e-mail to the chooser without signing in', async () => {
		const onError = jest.fn();
		const { result } = renderHook(() => useAuthenticationPasscode());
		act(() => result.current.setFormValues({ email: 'not-an-email', code: '' }));

		await act(async () => {
			result.current.handleWorkspaceSubmit({ preventDefault() {} }, 'workspace-token', 'team-1', onError);
			await new Promise((r) => setTimeout(r, 0));
		});

		expect(onError).toHaveBeenCalledWith({ email: 'Please provide a properly formatted email address' });
		expect(mockSignInWorkspace).not.toHaveBeenCalled();
		expect(mockNavigateAfterSignIn).not.toHaveBeenCalled();
	});
});
