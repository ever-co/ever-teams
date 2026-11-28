'use client';

import { useCallback, useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { useStatusValue, useTaskStatusValue } from '@/core/hooks/tasks/use-task-status';
import { cn } from '@/core/lib/helpers';
import { isPaintableColor } from './task-data-color';
import { TaskPropertyMenu } from './task-property-menu';
import { TaskPropertyPill } from './task-property-trigger';
import { TaskPropertyValue, statusItemValue, statusMenuOption } from './task-status';

interface NewTaskStatusSelectProps {
	/** The status the task will be created in, by its value. */
	value: string;
	onChange: (value: string) => void;
}

/**
 * The status a task is created in, first among the create form's properties: a chip painted in the status's color,
 * with its icon and its name, that opens the team's statuses. Its accessible name says that it is the status.
 */
export function NewTaskStatusSelect({ value, onChange }: Readonly<NewTaskStatusSelectProps>) {
	const t = useTranslations();
	const statusValues = useTaskStatusValue();
	const { items, item } = useStatusValue<'status'>({ status: statusValues, value });

	const options = useMemo(() => items.map((status, index) => statusMenuOption(status, index, 'status')), [items]);
	const selectedValue = item ? statusItemValue(item) : value;
	const isSelected = useCallback((option: string | undefined) => option === selectedValue, [selectedValue]);
	const handleSelect = useCallback(
		(option: string | undefined) => {
			if (option) {
				onChange(option);
			}
		},
		[onChange]
	);

	const fieldLabel = t('taskMenus.fields.status');
	const triggerLabel = item
		? t('modals.createTask.statusPicked', { status: item.realName || item.name || selectedValue })
		: fieldLabel;
	const triggerShape = isPaintableColor(item?.bgColor) ? 'rounded-md' : 'rounded-full';

	return (
		<TaskPropertyMenu
			options={options}
			isSelected={isSelected}
			onSelect={handleSelect}
			searchPlaceholder={t('taskMenus.search.status')}
			triggerLabel={triggerLabel}
			triggerClassName={cn('block max-w-44 text-left', triggerShape)}
			optionLabelClassName="capitalize"
			align="start"
		>
			{item ? (
				<TaskPropertyValue item={item} showsChevron />
			) : (
				<TaskPropertyPill kind="status" label={fieldLabel} showsChevron />
			)}
		</TaskPropertyMenu>
	);
}
