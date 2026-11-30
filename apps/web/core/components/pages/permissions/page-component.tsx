'use client';

import { activeTeamManagersState } from '@/core/stores';
import { useRolesQuery } from '@/core/hooks/roles/use-roles-query';
import NotFound from '@/core/components/pages/404';
import { withAuthentication } from '@/core/components/layouts/app/authenticator';
import { CommonToggle, Text } from '@/core/components';
import { PageLayout } from '@/core/components/layouts/default-layout';
import { useCallback, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useAtomValue } from 'jotai';
import { useIsMemberManager } from '@/core/hooks/organizations';
import { useRolePermissionsQuery } from '@/core/hooks/roles/use-role-permissions-query';
import { useUpdateRolePermission } from '@/core/hooks/roles/use-update-role-permission';
import { Breadcrumb } from '../../duplicated-components/breadcrumb';
import { ShieldUser } from '@/core/components/icons';
import { TRole } from '@/core/types/schemas';
import { useUserQuery } from '@/core/hooks/queries/user-user.query';
import { clsxm } from '@/core/lib/utils';
import { isTenantAdminRole } from '@/core/lib/utils/roles';
import {
	PERMISSIONS_GRID,
	PermissionsPageSkeleton,
	PermissionsToolbar,
	ROLE_LIST,
	RoleListSkeleton,
	SelectRolePrompt
} from './permissions-page-skeleton';
import { isPermissionRowEnabled, PERMISSION_ROWS, permissionWritesForSwitch, TPermissionRow } from './permission-rows';

const ROLE_ITEM =
	'flex h-8 w-full shrink-0 cursor-pointer items-center rounded-md px-3 text-sm text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground';
const ROLE_ITEM_ACTIVE = 'bg-foreground/5 font-medium text-foreground';
const PERMISSION_ROW = 'flex w-full items-center justify-between gap-6 py-1';
const PERMISSION_LABEL = 'min-w-0 text-sm font-medium text-foreground';
const PERMISSION_TEXT = 'flex min-w-0 flex-col gap-0.5';
const PERMISSION_DESCRIPTION = 'text-xs text-muted-foreground text-pretty';
const PERMISSION_CONTROL = 'flex shrink-0 items-center';

const Permissions = () => {
	// Translations
	const t = useTranslations();

	// Global state
	const { data: user } = useUserQuery();

	// Local state
	const [selectedRole, setSelectedRole] = useState<TRole | null>(null);

	// Hooks with data fetching
	const activeTeamManagers = useAtomValue(activeTeamManagersState);
	const selectedRoleId = selectedRole?.id;
	const { rolePermissionsFormated, isLoading: isRolePermissionsLoading } = useRolePermissionsQuery(selectedRoleId);
	const { updateRolePermission } = useUpdateRolePermission(selectedRoleId);
	const { isTeamManager } = useIsMemberManager(user);
	const isOrganizationAdmin = isTenantAdminRole(user?.role?.name);
	const { roles, isLoading: isRolesLoading } = useRolesQuery({ adminOnly: true });

	// Memoized values
	const canAccessPermissions = useMemo(() => {
		if (isOrganizationAdmin) {
			return true;
		}
		return !(activeTeamManagers && activeTeamManagers.length && !isTeamManager);
	}, [activeTeamManagers, isOrganizationAdmin, isTeamManager]);

	// Callbacks
	const handleSwitchRow = useCallback(
		(row: TPermissionRow) => {
			if (!selectedRoleId) return;

			permissionWritesForSwitch(row, rolePermissionsFormated).forEach((permission) => {
				updateRolePermission(permission);
			});
		},
		[rolePermissionsFormated, selectedRoleId, updateRolePermission]
	);

	if (!canAccessPermissions) {
		return (
			<PageLayout className="items-start">
				<NotFound
					labels={{
						title: t('pages.page404.HEADING_TITLE'),
						description: t('pages.page404.HEADING_DESCRIPTION'),
						action: t('pages.taskDetails.GO_BACK_HOME')
					}}
				/>
			</PageLayout>
		);
	}

	return (
		<PageLayout
			className="items-start"
			breadcrumb={
				<div className="flex min-w-0 items-center gap-2">
					<ShieldUser className="size-4 shrink-0 text-muted-foreground" />
					<Breadcrumb
						paths={[t('sidebar.DASHBOARD'), t('pages.permissions.TITLE')]}
						className="min-w-0 text-sm"
					/>
				</div>
			}
			mainHeaderSlot={<PermissionsToolbar isUpdating={isRolePermissionsLoading} />}
		>
			<div className={PERMISSIONS_GRID}>
				<div className={ROLE_LIST}>
					{isRolesLoading && <RoleListSkeleton />}
					{roles.map((role) => {
						const isSelected = Boolean(selectedRole) && selectedRole?.id === role.id;
						return (
							<div
								className={clsxm(ROLE_ITEM, isSelected && ROLE_ITEM_ACTIVE)}
								key={role?.id}
								onClick={() => {
									setSelectedRole(role);
								}}
							>
								{role?.name}
							</div>
						);
					})}
				</div>

				<div className="flex w-full min-w-0 flex-col">
					{selectedRole && (
						<div className="flex flex-col hairline-divide-y divide-border">
							{PERMISSION_ROWS.map((row) => (
								<div className={PERMISSION_ROW} key={row.id}>
									<div className={PERMISSION_TEXT}>
										<Text className={PERMISSION_LABEL}>{t(row.labelKey)}</Text>
										{row.descriptionKey && (
											<Text className={PERMISSION_DESCRIPTION}>{t(row.descriptionKey)}</Text>
										)}
									</div>
									<div className={PERMISSION_CONTROL}>
										<CommonToggle
											enabledText={t('common.ACTIVATED')}
											disabledText={t('common.DEACTIVATED')}
											enabled={isPermissionRowEnabled(row, rolePermissionsFormated)}
											onChange={() => {
												handleSwitchRow(row);
											}}
										/>
									</div>
								</div>
							))}
						</div>
					)}
					{!selectedRole && <SelectRolePrompt />}
				</div>
			</div>
		</PageLayout>
	);
};

export default withAuthentication(Permissions, {
	displayName: 'PermissionPage',
	skeleton: PermissionsPageSkeleton
});
