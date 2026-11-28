import type { DottedLanguageObjectStringPaths } from 'next-intl';
import { TRolePermission } from '@/core/types/schemas/role/role-permission-schema';

export type TRolePermissionsByName = Readonly<Record<string, TRolePermission | undefined>>;

/** One switch of the role page, and the Gauzy permissions it saves. */
export type TPermissionRow = Readonly<{
	id: string;
	labelKey: DottedLanguageObjectStringPaths;
	permissions: readonly string[];
}>;

export const PERMISSION_ROWS: readonly TPermissionRow[] = [
	{ id: 'track-time', labelKey: 'pages.settingsTeam.TRACK_TIME', permissions: ['TIME_TRACKER'] },
	{
		id: 'estimate-issue',
		labelKey: 'pages.settingsTeam.ESTIMATE_ISSUE',
		permissions: ['ORG_TASK_ADD', 'ORG_TASK_EDIT']
	},
	{
		id: 'epics-create-close',
		labelKey: 'pages.settingsTeam.EPICS_CREATE_CLOSE',
		permissions: ['ORG_TASK_ADD', 'ORG_TASK_EDIT']
	},
	{
		id: 'issue-create-close',
		labelKey: 'pages.settingsTeam.ISSUE_CREATE_CLOSE',
		permissions: ['ORG_TASK_ADD', 'ORG_TASK_EDIT']
	},
	{
		id: 'issue-assign-unassign',
		labelKey: 'pages.settingsTeam.ISSUE_ASSIGN_UNASSIGN',
		permissions: ['ORG_TASK_ADD', 'ORG_TASK_EDIT']
	},
	{ id: 'invite-members', labelKey: 'pages.settingsTeam.INVITE_MEMBERS', permissions: ['ORG_INVITE_EDIT'] },
	{
		id: 'remove-members',
		labelKey: 'pages.settingsTeam.REMOVE_MEMBERS',
		permissions: ['ORG_EMPLOYEES_EDIT', 'CHANGE_SELECTED_EMPLOYEE']
	},
	{
		id: 'handle-requests',
		labelKey: 'pages.settingsTeam.HANDLE_REQUESTS',
		permissions: ['ORG_TEAM_JOIN_REQUEST_EDIT']
	},
	{
		id: 'roles-positions-change',
		labelKey: 'pages.settingsTeam.ROLES_POSITIONS_CHANGE',
		permissions: ['ORG_EMPLOYEES_EDIT']
	},
	{ id: 'view-details', labelKey: 'pages.settingsTeam.VIEW_DETAILS', permissions: ['ORG_TASK_VIEW'] }
];

/** A row reads as on only when the role holds every permission it saves. */
export function isPermissionRowEnabled(row: TPermissionRow, rolePermissions: TRolePermissionsByName): boolean {
	return row.permissions.every((name) => rolePermissions[name]?.enabled === true);
}

/**
 * What a click on a row saves: every permission of the row set to the value the switch moves to. Flipping each one
 * on its own swapped them when only one was on, and the row stayed off.
 */
export function permissionWritesForSwitch(
	row: TPermissionRow,
	rolePermissions: TRolePermissionsByName
): TRolePermission[] {
	const target = !isPermissionRowEnabled(row, rolePermissions);
	const writes: TRolePermission[] = [];
	for (const name of row.permissions) {
		const held = rolePermissions[name];
		if (!held) {
			continue;
		}
		if (held.enabled === target) {
			continue;
		}
		writes.push({ ...held, enabled: target });
	}
	return writes;
}
