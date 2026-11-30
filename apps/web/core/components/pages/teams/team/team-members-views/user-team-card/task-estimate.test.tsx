/** @jest-environment jsdom */

import React from 'react';
import { render, screen } from '@testing-library/react';
import type { TTask } from '@/core/types/schemas/task/task.schema';
import type { I_TMCardTaskEditHook } from '@/core/hooks';

let mockAuthUser: { id: string } | null = null;

jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
jest.mock('@/core/hooks/queries/user-user.query', () => ({ useUserQuery: () => ({ data: mockAuthUser }) }));
jest.mock('@/core/hooks/organizations/teams/use-team-member', () => ({
	useTeamManagerRole: () => ({ isTeamManager: false })
}));
jest.mock('@/core/components', () => ({ SpinnerLoader: () => null, Text: () => null }));
jest.mock('assets/svg', () => ({ EditPenBoxIcon: () => null, CheckCircleTickIcon: () => null }), { virtual: true });
jest.mock('@/core/components/tasks/task-progress-bar', () => ({ TaskProgressBar: () => null }));
jest.mock('@/core/components/tasks/task-estimate', () => ({
	TaskEstimate: ({ showEditAndSaveButton }: { showEditAndSaveButton?: boolean }) => (
		<div data-testid="estimate" data-editable={String(showEditAndSaveButton)} />
	)
}));

import { TaskEstimateInfo, showsEstimateEditing } from './task-estimate';

const TASK = { id: 'task-1', estimate: 5400 } as TTask;
const EDITION = { task: TASK, setEstimateEditMode: jest.fn() } as unknown as I_TMCardTaskEditHook;
const TEAMMATE_ROW = { memberTask: TASK, isAuthUser: false, isAuthTeamManager: false };

function renderTeamCardEstimate({
	readOnly,
	memberInfo = TEAMMATE_ROW
}: { readOnly?: boolean; memberInfo?: typeof TEAMMATE_ROW } = {}) {
	render(
		<TaskEstimateInfo
			memberInfo={memberInfo}
			edition={EDITION}
			activeAuthTask={false}
			allowEmptyTask={false}
			readOnly={readOnly}
		/>
	);
	return screen.getByTestId('estimate').getAttribute('data-editable');
}

/**
 * Ada opens the public page of a team while signed out. Each member card gave her the estimate as a field with Save,
 * which sent a task write the API refuses. Signed in, the team cards keep the field as before. Signed in to her own
 * workspace, the same public page gave her the field again: the page is read-only now, whoever reads it.
 */
describe('the estimate of a member card', () => {
	afterEach(() => {
		mockAuthUser = null;
	});

	it('is plain text for a signed-out visitor of a public team page', () => {
		mockAuthUser = null;

		expect(renderTeamCardEstimate()).toBe('false');
	});

	it('stays a field on every row with a task for anyone signed in, as before', () => {
		mockAuthUser = { id: 'user-ada' };

		expect(renderTeamCardEstimate()).toBe('true');
	});

	it('is plain text on a public team page for a signed-in visitor too', () => {
		mockAuthUser = { id: 'user-ada' };

		expect(renderTeamCardEstimate({ readOnly: true })).toBe('false');
	});

	it('is plain text on a public team page even when the visitor manages their own active team', () => {
		mockAuthUser = { id: 'user-ada' };

		expect(
			renderTeamCardEstimate({ readOnly: true, memberInfo: { ...TEAMMATE_ROW, isAuthTeamManager: true } })
		).toBe('false');
	});
});

describe('showsEstimateEditing', () => {
	const SIGNED_IN = { isSignedIn: true, isAuthUser: false, isAuthTeamManager: false };

	it('keeps the rule of the cards that take empty tasks: the member themself or a manager', () => {
		expect(showsEstimateEditing({ ...SIGNED_IN, allowEmptyTask: true, hasTask: true })).toBe(false);
		expect(showsEstimateEditing({ ...SIGNED_IN, allowEmptyTask: true, hasTask: false, isAuthUser: true })).toBe(
			true
		);
		expect(
			showsEstimateEditing({ ...SIGNED_IN, allowEmptyTask: true, hasTask: false, isAuthTeamManager: true })
		).toBe(true);
	});

	it('needs a task on the cards that do not take empty tasks', () => {
		expect(showsEstimateEditing({ ...SIGNED_IN, allowEmptyTask: false, hasTask: false })).toBe(false);
		expect(showsEstimateEditing({ ...SIGNED_IN, allowEmptyTask: false, hasTask: true })).toBe(true);
	});

	it('is never a field for a signed-out visitor', () => {
		const signedOut = { ...SIGNED_IN, isSignedIn: false, isAuthUser: true, isAuthTeamManager: true };

		expect(showsEstimateEditing({ ...signedOut, allowEmptyTask: false, hasTask: true })).toBe(false);
		expect(showsEstimateEditing({ ...signedOut, allowEmptyTask: true, hasTask: true })).toBe(false);
	});
});
