'use client';

import { useMemo } from 'react';
import { useMyRolePermissionsQuery } from '@/core/hooks/roles/use-my-role-permissions-query';
import { canDeleteTasks } from '@/core/lib/utils/task-delete';

/** Whether the signed-in person may delete tasks: no until their permissions are read. */
export function useCanDeleteTasks(): boolean {
	const { myPermissions } = useMyRolePermissionsQuery();
	return useMemo(() => canDeleteTasks(myPermissions), [myPermissions]);
}
