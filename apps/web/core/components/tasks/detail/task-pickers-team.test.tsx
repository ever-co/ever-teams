/**
 * @jest-environment jsdom
 */
/**
 * On a task's page the assignee and project pickers offer the people and projects of the task's own team, whichever
 * team is active (#5719).
 */
import { render, screen, within } from '@testing-library/react';
import { Provider, createStore } from 'jotai';
import { activeTeamIdState, organizationTeamsState } from '@/core/stores';

type MenuOption = { key: string; label: string };
const mockProjects: unknown[] = [];
const mockQuickCreateModal = jest.fn();

jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
jest.mock('next/link', () => ({
	__esModule: true,
	default: ({ children }: { children: React.ReactNode }) => <a>{children}</a>
}));
jest.mock('next/image', () => ({ __esModule: true, default: () => null }));
jest.mock('@/core/components/icons', () => ({ Plus: () => null, Trash: () => null }));
jest.mock('@/core/components/tasks/task-property-menu', () => ({
	TaskPropertyMenu: ({ options }: { options: MenuOption[] }) => (
		<ul aria-label="options">
			{options.map((option) => (
				<li key={option.key}>{option.label}</li>
			))}
		</ul>
	),
	TaskPropertyMenuAction: () => null
}));
jest.mock('@/core/components/tasks/task-property-trigger', () => ({
	TASK_PROPERTY_PILL_RECIPE: '',
	TaskPropertyPill: () => null,
	TaskPropertyTriggerEnd: () => null
}));
jest.mock('@/core/components/tasks/task-property-icon', () => ({ TaskPropertyIcon: () => null }));
jest.mock('@/core/components/projects/hidden-project-mark', () => ({ HiddenProjectName: () => null }));
jest.mock('@/core/components/features/projects/quick-create-project-modal', () => ({
	QuickCreateProjectModal: (props: unknown) => {
		mockQuickCreateModal(props);
		return null;
	}
}));
jest.mock('@/core/components/teams/people-avatars', () => ({
	PersonAvatar: () => null,
	personFromTaskMember: (member: { name: string }) => ({ name: member.name }),
	personFromTeamMember: (member: { employee: { name: string } }) => ({ name: member.employee.name })
}));
jest.mock('@/core/hooks/tasks/use-task-member-management', () => ({
	useTaskMemberManagement: () => ({ assignMember: jest.fn(), unassignMember: jest.fn() })
}));
jest.mock('@/core/hooks/organizations/teams/use-task-queries', () => ({
	useTaskQueries: () => ({ getTaskById: jest.fn() })
}));
jest.mock('@/core/hooks/tasks/use-task-self-assignment', () => ({
	isAssignedTo: () => false,
	useActivateOnSelfAssign: () => jest.fn()
}));
jest.mock('@/core/hooks', () => ({
	useModal: () => ({ openModal: jest.fn(), isOpen: false, closeModal: jest.fn() }),
	useUpdateTask: () => ({ updateTask: jest.fn(), updateLoading: false })
}));
jest.mock('@/core/hooks/queries/user-user.query', () => ({
	useUserQuery: () => ({ data: { id: 'user-1', role: { name: 'EMPLOYEE' } } })
}));
jest.mock('@/core/hooks/organizations/projects/use-organization-projects-query', () => ({
	useOrganizationProjectsQuery: () => ({ organizationProjects: mockProjects })
}));

import { TaskAssigneesField } from './task-assignees-field';
import { ProjectDropDown } from '@/core/components/pages/task/details-section/blocks/task-secondary-info';

function member(name: string, isActive = true) {
	return {
		id: `member-${name}`,
		employeeId: `employee-${name}`,
		employee: { id: `employee-${name}`, name, isActive }
	};
}

function project(id: string, name: string, teamIds: string[]) {
	return {
		id,
		name,
		teams: teamIds.map((teamId) => ({ id: teamId })),
		status: null,
		billing: null,
		billingFlat: null,
		budget: null,
		currency: 'USD',
		budgetType: null,
		projectUrl: null,
		isArchived: false
	};
}

const PLATFORM = {
	id: 'platform',
	name: 'Platform',
	members: [member('Ada'), member('Bo'), member('Retired', false)]
};
const MOBILE = { id: 'mobile', name: 'Mobile', members: [member('Cy')] };
const PLATFORM_TASK = { id: 'task-1', title: 'Check the pager rotation', teams: [{ id: 'platform' }], members: [] };

function storeWithActiveTeam(activeTeamId: string) {
	const store = createStore();
	store.set(organizationTeamsState, [PLATFORM, MOBILE] as never);
	store.set(activeTeamIdState, activeTeamId);
	return store;
}

function listedLabels() {
	const items = within(screen.getByRole('list', { name: 'options' })).getAllByRole('listitem');
	return items.map((item) => item.textContent);
}

describe('the assignee picker of a task page (#5719)', () => {
	function renderAssignees(activeTeamId: string) {
		render(
			<Provider store={storeWithActiveTeam(activeTeamId)}>
				<TaskAssigneesField task={PLATFORM_TASK as never} />
			</Provider>
		);
	}

	it("lists the people of the task's team while another team is active", () => {
		renderAssignees('mobile');

		expect(listedLabels()).toEqual(['Ada', 'Bo']);
	});

	it('lists the same people while the task team is active', () => {
		renderAssignees('platform');

		expect(listedLabels()).toEqual(['Ada', 'Bo']);
	});
});

describe('the project picker of a task page (#5719)', () => {
	beforeEach(() => {
		mockQuickCreateModal.mockClear();
		mockProjects.length = 0;
		mockProjects.push(
			project('p-platform', 'Platform API', ['platform']),
			project('p-mobile', 'Mobile App', ['mobile']),
			project('p-shared', 'Shared Tools', [])
		);
	});

	function renderProjects(activeTeamId: string) {
		render(
			<Provider store={storeWithActiveTeam(activeTeamId)}>
				<ProjectDropDown task={PLATFORM_TASK as never} />
			</Provider>
		);
	}

	it("lists the projects of the task's team and the projects of no team while another team is active", () => {
		renderProjects('mobile');

		expect(listedLabels()).toEqual(['Platform API', 'Shared Tools']);
	});

	it('lists the same projects while the task team is active', () => {
		renderProjects('platform');

		expect(listedLabels()).toEqual(['Platform API', 'Shared Tools']);
	});

	it("creates a project from the picker in the task's team, so it stays in the list", () => {
		renderProjects('mobile');

		expect(mockQuickCreateModal.mock.calls[0][0].team).toMatchObject({ id: 'platform' });
	});
});
