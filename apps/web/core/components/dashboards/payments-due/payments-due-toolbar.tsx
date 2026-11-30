'use client';

import { useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { ProjectDot } from '@/core/components/calendar/calendar-entry-parts';
import { SegmentedControl } from '@/core/components/common/segmented-control';
import { MemberFace } from '@/core/components/dashboards/weekly-limit/limit-cells';
import { Folder, Users } from '@/core/components/icons';
import type { PropertyFilterCategory, PropertyFilterOption } from '@/core/components/tasks/property-filter-menu';
import { useOrganizationProjectsQuery } from '@/core/hooks/organizations/projects/use-organization-projects-query';
import type { PaymentsFilterField, PaymentsGrouping, PaymentsMember } from '@/core/lib/utils/dashboards/payments-due';

export function PaymentsGroupingControl({
	grouping,
	onGroupingChange
}: Readonly<{ grouping: PaymentsGrouping; onGroupingChange: (grouping: PaymentsGrouping) => void }>) {
	const t = useTranslations();
	const items = [
		{ value: 'member' as const, label: t('dashboard.paymentsDue.GROUPING_MEMBER') },
		{ value: 'day' as const, label: t('dashboard.paymentsDue.GROUPING_DAY') }
	];
	return (
		<SegmentedControl<PaymentsGrouping>
			items={items}
			value={grouping}
			onValueChange={onGroupingChange}
			ariaLabel={t('dashboard.paymentsDue.GROUPING_LABEL')}
		/>
	);
}

interface PaymentsProjectSource {
	id: string;
	name?: string | null;
	color?: string | null;
}

function byOptionName(first: PropertyFilterOption, second: PropertyFilterOption) {
	const firstName = first.name ?? '';
	const secondName = second.name ?? '';
	return firstName.localeCompare(secondName);
}

function memberOptionsOf(members: ReadonlyArray<PaymentsMember>): PropertyFilterOption[] {
	return members.map((member) => ({
		value: member.employeeId,
		name: member.name,
		icon: <MemberFace name={member.name} imageUrl={member.imageUrl} />
	}));
}

function projectOptionsOf(projects: ReadonlyArray<PaymentsProjectSource>): PropertyFilterOption[] {
	const options = projects.map((project) => ({
		value: project.id,
		name: project.name ?? project.id,
		icon: <ProjectDot color={project.color ?? null} projectKey={project.id} />
	}));
	options.sort(byOptionName);
	return options;
}

/**
 * The report's two filters: the team's members, and the organization's projects (#3176). Gauzy's owed report takes the
 * projects as `projectIds`, so a project narrows what is owed to the time logged on it.
 */
export function usePaymentsFilterCategories(
	members: ReadonlyArray<PaymentsMember>
): PropertyFilterCategory<PaymentsFilterField>[] {
	const t = useTranslations();
	const { organizationProjects } = useOrganizationProjectsQuery();
	return useMemo<PropertyFilterCategory<PaymentsFilterField>[]>(
		() => [
			{
				field: 'members',
				keepsCase: true,
				icon: <Users />,
				label: t('common.MEMBERS'),
				options: memberOptionsOf(members)
			},
			{
				field: 'projects',
				keepsCase: true,
				icon: <Folder />,
				label: t('dashboard.timesheets.PROJECTS'),
				options: projectOptionsOf(organizationProjects)
			}
		],
		[members, organizationProjects, t]
	);
}
