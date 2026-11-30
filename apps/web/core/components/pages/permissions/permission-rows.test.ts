import { TRolePermission } from '@/core/types/schemas/role/role-permission-schema';
import { isPermissionRowEnabled, PERMISSION_ROWS, TPermissionRow } from './permission-rows';

function heldPermission(permission: string, enabled: boolean): TRolePermission {
	return { id: `id-${permission}`, permission, enabled, roleId: 'role-1' } as TRolePermission;
}

const TASK_ROW: TPermissionRow = {
	id: 'tasks',
	labelKey: 'pages.settingsTeam.ESTIMATE_ISSUE',
	permissions: ['A', 'B']
};

describe('a permission row of the role page', () => {
	it('reads as on when the role holds every permission it saves', () => {
		const held = { A: heldPermission('A', true), B: heldPermission('B', true) };

		expect(isPermissionRowEnabled(TASK_ROW, held)).toBe(true);
	});

	it('reads as off when one of its permissions is off or missing', () => {
		expect(isPermissionRowEnabled(TASK_ROW, { A: heldPermission('A', true), B: heldPermission('B', false) })).toBe(
			false
		);
		expect(isPermissionRowEnabled(TASK_ROW, { A: heldPermission('A', true) })).toBe(false);
	});

	it('saves creating and editing tasks from one switch only', () => {
		const savingCreate = PERMISSION_ROWS.filter((row) => row.permissions.includes('ORG_TASK_ADD'));
		const savingEdit = PERMISSION_ROWS.filter((row) => row.permissions.includes('ORG_TASK_EDIT'));

		expect(savingCreate).toHaveLength(1);
		expect(savingEdit).toEqual(savingCreate);
	});

	it('keeps every switch the page had, each with its own id', () => {
		const ids = PERMISSION_ROWS.map((row) => row.id);

		expect(new Set(ids).size).toBe(ids.length);
		expect(PERMISSION_ROWS.flatMap((row) => row.permissions)).toEqual(
			expect.arrayContaining([
				'TIME_TRACKER',
				'ORG_TASK_ADD',
				'ORG_TASK_EDIT',
				'ORG_INVITE_EDIT',
				'ORG_EMPLOYEES_EDIT',
				'CHANGE_SELECTED_EMPLOYEE',
				'ORG_TEAM_JOIN_REQUEST_EDIT',
				'ORG_TASK_VIEW'
			])
		);
	});
});
