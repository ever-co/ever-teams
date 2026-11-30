/** @jest-environment jsdom */

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';

const mockRetry = jest.fn();
let mockTeams: Record<string, unknown> = {};

jest.mock('next-intl', () => ({
	useTranslations: () => (key: string) => (key === 'pages.home.BREADCRUMB' ? '[]' : key)
}));
jest.mock('next/navigation', () => ({
	useRouter: () => ({ replace: jest.fn() }),
	useParams: () => ({ teamId: 'team-1', profileLink: 'acme-team' }),
	notFound: jest.fn()
}));
jest.mock('jotai', () => ({ ...jest.requireActual('jotai'), useAtom: () => [true, jest.fn()] }));
jest.mock('@/core/lib/helpers/index', () => ({ getActiveUserIdCookie: () => '' }));
jest.mock('@/core/hooks/organizations', () => ({ usePublicOrganizationTeams: () => mockTeams }));
jest.mock('@/core/hooks/common', () => ({ useRefreshIntervalV2: jest.fn() }));
jest.mock('@/core/components/layouts/default-layout', () => ({
	PageLayout: ({ children }: React.PropsWithChildren) => <main>{children}</main>
}));
jest.mock('@/core/components/pages/teams/team/team-members-views/team-members-header', () => ({
	UserTeamCardHeader: () => null
}));
jest.mock('@/core/components/duplicated-components/breadcrumb', () => ({ Breadcrumb: () => null }));
jest.mock('@/core/components/common/unverified-email', () => ({ UnverifiedEmail: () => null }));
jest.mock('@/core/components/pages/teams/team/team-members', () => ({
	TeamMembersView: () => <div data-testid="members" />
}));
jest.mock('@/core/components/pages/teams/team/public-team-page-skeleton', () => ({
	PublicTeamPageSkeleton: () => <div data-testid="skeleton" />
}));
jest.mock('@/core/components/icons', () => ({ Users: () => null }));
jest.mock('@/core/components/common/entity-tile', () => ({ EntityTile: () => null }));
jest.mock('@/core/components/projects/project-cells', () => ({ teamImageOf: () => undefined }));
jest.mock('@/core/components/common/empty-state', () => ({
	AnimatedEmptyState: ({
		title,
		message,
		actionLabel,
		onAction
	}: {
		title: string;
		message: string;
		actionLabel: string;
		onAction: () => void;
	}) => (
		<section>
			<h2>{title}</h2>
			<p>{message}</p>
			<button type="button" onClick={onAction}>
				{actionLabel}
			</button>
		</section>
	)
}));

import Team from './page';

function teamsState(overrides: Record<string, unknown>) {
	return {
		loadPublicTeamData: jest.fn(() => Promise.resolve(undefined)),
		loadPublicTeamMiscData: jest.fn(() => Promise.resolve(undefined)),
		loading: false,
		publicTeam: null,
		hasFailedToLoad: false,
		retryPublicTeam: mockRetry,
		...overrides
	};
}

/** Ada opens a team's public link while the API refuses it: the page said nothing and loaded forever. */
describe('the public team page when its read fails', () => {
	beforeEach(() => {
		mockRetry.mockReset();
	});

	it('says the team could not be loaded, instead of the loading skeleton', () => {
		mockTeams = teamsState({ hasFailedToLoad: true });

		render(<Team />);

		expect(screen.getByRole('heading', { name: 'team.LOAD_ERROR_TITLE' })).toBeTruthy();
		expect(screen.getByText('team.LOAD_ERROR_MESSAGE')).toBeTruthy();
		expect(screen.queryByTestId('skeleton')).toBeNull();
	});

	it('asks again when she presses Try again', () => {
		mockTeams = teamsState({ hasFailedToLoad: true });
		render(<Team />);

		fireEvent.click(screen.getByRole('button', { name: 'pages.unauthorized.TRY_AGAIN' }));

		expect(mockRetry).toHaveBeenCalledTimes(1);
	});

	it('keeps the skeleton while the first read is on its way', () => {
		mockTeams = teamsState({ loading: true });

		render(<Team />);

		expect(screen.getByTestId('skeleton')).toBeTruthy();
		expect(screen.queryByRole('heading', { name: 'team.LOAD_ERROR_TITLE' })).toBeNull();
	});
});
