/**
 * Stand-ins shared by the tests of the task menus: a dropdown menu that opens on its trigger and renders every item,
 * and the Delete entry and flow, which say which task they act on. Used from `jest.mock` factories through
 * `jest.requireActual('@/test/doubles/task-menu-doubles')`.
 */
import { cloneElement, createContext, isValidElement, useCallback, useContext, type ReactNode } from 'react';
import type { TTask } from '@/core/types/schemas/task/task.schema';

const OpenMenu = createContext<() => void>(() => undefined);

function Passthrough({ children }: Readonly<{ children?: ReactNode }>) {
	return <div>{children}</div>;
}

function MenuDouble({
	children,
	onOpenChange
}: Readonly<{ children?: ReactNode; onOpenChange?: (open: boolean) => void }>) {
	const open = useCallback(() => onOpenChange?.(true), [onOpenChange]);
	return <OpenMenu.Provider value={open}>{children}</OpenMenu.Provider>;
}

function TriggerDouble({
	children,
	asChild,
	...props
}: Readonly<{ children?: ReactNode; asChild?: boolean; 'aria-label'?: string; className?: string }>) {
	const open = useContext(OpenMenu);
	// With `asChild` the child is the button itself: it opens the menu
	const isOwnButton = asChild && isValidElement<{ onClick?: () => void }>(children);
	if (isOwnButton) {
		return cloneElement(children, { onClick: open });
	}
	return (
		<button type="button" {...props} onClick={open}>
			{children}
		</button>
	);
}

export const dropdownMenuDouble = {
	DropdownMenu: MenuDouble,
	DropdownMenuTrigger: TriggerDouble,
	DropdownMenuContent: Passthrough,
	DropdownMenuItem: Passthrough,
	DropdownMenuCheckboxItem: Passthrough,
	DropdownMenuSeparator: () => null,
	DropdownMenuShortcut: () => null,
	DropdownMenuSub: Passthrough,
	DropdownMenuSubContent: Passthrough,
	DropdownMenuSubTrigger: Passthrough
};

export const taskDeleteMenuItemDouble = {
	TaskDeleteMenuItem: ({ task, onDelete }: Readonly<{ task: TTask; onDelete: (task: TTask) => void }>) => (
		<button type="button" onClick={() => onDelete(task)}>
			delete {task.id}
		</button>
	)
};

let finishDelete: () => void = () => undefined;

/** What the delete flow does once its delete is through; callable after its host changed or was removed. */
export function finishTheDelete() {
	finishDelete();
}

export const taskDeleteFlowDouble = {
	TaskDeleteFlow: ({
		task,
		onClose,
		onDeleted
	}: Readonly<{ task: TTask; onClose: () => void; onDeleted?: () => void }>) => {
		finishDelete = () => {
			onDeleted?.();
			onClose();
		};
		return (
			<dialog open aria-label={`deleting ${task.id}`}>
				<button type="button" onClick={() => finishDelete()}>
					done
				</button>
			</dialog>
		);
	}
};
