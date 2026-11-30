'use client';

import { skipToken, useQuery } from '@tanstack/react-query';
import { useAtomValue } from 'jotai';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { TimerButton } from '@/core/components/timer/timer-button';
import { useTimerActions } from '@/core/hooks/timer';
import { cn } from '@/core/lib/helpers';
import { queryKeys } from '@/core/query/keys';
import { taskService } from '@/core/services/client/api/tasks/task.service';
import { organizationTeamsState } from '@/core/stores';
import { runOfAnotherTeamState } from '@/core/stores/timer/team-timer-status';
import type { TTask } from '@/core/types/schemas/task/task.schema';

/** The task's title is read once per run: it changes too rarely to read it again while the run goes on. */
const TASK_TITLE_STALE_MS = 5 * 60_000;

/**
 * Where the active team's timer would be while the person's timer runs in another of their teams (#5731): the run's
 * task and team, and the timer's own Stop, which ends that run and keeps its time.
 */
export function RunOfAnotherTeam({ className }: Readonly<{ className?: string }>) {
	const t = useTranslations();
	const run = useAtomValue(runOfAnotherTeamState);
	const teams = useAtomValue(organizationTeamsState);
	const { stopTimer } = useTimerActions();
	const [isStopping, setIsStopping] = useState(false);
	const taskId = run?.taskId ?? null;
	const task = useQuery<TTask>({
		queryKey: queryKeys.tasks.detail(taskId),
		// A run on no task reads nothing
		queryFn: taskId ? () => taskService.getTaskById(taskId) : skipToken,
		staleTime: TASK_TITLE_STALE_MS
	});

	if (!run) {
		return null;
	}

	const teamName = teams.find((team) => team.id === run.teamId)?.name;
	let where = t('timer.RUN_OF_ANOTHER_TEAM_UNNAMED');
	if (teamName) {
		where = t('timer.RUN_OF_ANOTHER_TEAM', { team: teamName });
	}
	const taskTitle = task.data?.title;

	const stop = async () => {
		// The button only reads as disabled while the stop is on its way: a second press sends nothing
		if (isStopping) {
			return;
		}
		setIsStopping(true);
		try {
			await stopTimer();
		} finally {
			setIsStopping(false);
		}
	};

	return (
		<div className={cn('flex min-w-0 items-center gap-3', className)}>
			<TimerButton running disabled={isStopping} onClick={stop} className="size-11 shrink-0" />
			<div className="min-w-0 text-[13px] leading-5">
				{taskTitle && <p className="truncate font-medium text-foreground">{taskTitle}</p>}
				<p className="truncate text-muted-foreground">{where}</p>
			</div>
		</div>
	);
}
