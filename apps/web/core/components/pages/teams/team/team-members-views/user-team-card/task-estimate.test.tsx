/** @jest-environment jsdom */

import { render } from '@testing-library/react';

import type { TTask } from '@/core/types/schemas/task/task.schema';

const mockEstimateProps = jest.fn();

jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
jest.mock('@/core/hooks', () => ({}));
jest.mock('@/core/hooks/queries/user-user.query', () => ({ useUserQuery: () => ({ data: undefined }) }));
jest.mock('@/core/hooks/organizations/teams/use-team-member', () => ({
	useTeamManagerRole: () => ({ isTeamManager: false })
}));
jest.mock('@/core/components', () => ({ SpinnerLoader: () => null, Text: () => null }));
jest.mock('assets/svg', () => ({ EditPenBoxIcon: () => null, CheckCircleTickIcon: () => null }), { virtual: true });
jest.mock('@/core/components/tasks/task-progress-bar', () => ({ TaskProgressBar: () => null }));
jest.mock('@/core/components/tasks/task-estimate', () => ({
	TaskEstimate: (props: { showEditAndSaveButton?: boolean }) => {
		mockEstimateProps(props);
		return null;
	}
}));

import { TaskEstimateInfo } from './task-estimate';

const TASK = { id: 'task-1', estimate: 5400 } as unknown as TTask;

type Viewer = { isAuthUser: boolean; isAuthTeamManager: boolean };

/** The estimate cell of a member card, as every team page view renders it (`allowEmptyTask={false}`). */
function estimateFieldShownFor(
	viewer: Viewer,
	{ task = TASK as TTask | null, allowEmptyTask = false, readOnly = false } = {}
) {
	mockEstimateProps.mockClear();
	const edition = { task: null, setEstimateEditMode: jest.fn() } as never;
	render(
		<TaskEstimateInfo
			memberInfo={{ memberTask: task, ...viewer }}
			edition={edition}
			activeAuthTask={false}
			allowEmptyTask={allowEmptyTask}
			readOnly={readOnly}
		/>
	);
	return mockEstimateProps.mock.calls.at(-1)?.[0]?.showEditAndSaveButton;
}

const STRANGER = { isAuthUser: false, isAuthTeamManager: false };
const OWN = { isAuthUser: true, isAuthTeamManager: false };
const MANAGER = { isAuthUser: false, isAuthTeamManager: true };

/** `TaskEstimate`: "Without the right to edit it is plain text, so a field always means editable". */
describe('TaskEstimateInfo: who gets the editable estimate field', () => {
	it('gives a signed-out visitor of the public page plain text, though the card has a task', () => {
		expect(estimateFieldShownFor(STRANGER)).toBe(false);
	});

	it('gives a teammate looking at another member card plain text', () => {
		expect(estimateFieldShownFor(STRANGER, { allowEmptyTask: true })).toBe(false);
	});

	it('gives the member the field on their own task', () => {
		expect(estimateFieldShownFor(OWN)).toBe(true);
	});

	it('gives a manager of the team the field on any member task', () => {
		expect(estimateFieldShownFor(MANAGER)).toBe(true);
	});

	it('shows no field without a task when the view allows no empty task', () => {
		expect(estimateFieldShownFor(MANAGER, { task: null })).toBe(false);
	});

	it('keeps the field without a task where the view allows it', () => {
		expect(estimateFieldShownFor(OWN, { task: null, allowEmptyTask: true })).toBe(true);
	});

	it('gives plain text on the public page even to a viewer who manages their own active team', () => {
		expect(estimateFieldShownFor(MANAGER, { readOnly: true })).toBe(false);
		expect(estimateFieldShownFor(OWN, { readOnly: true })).toBe(false);
	});
});
