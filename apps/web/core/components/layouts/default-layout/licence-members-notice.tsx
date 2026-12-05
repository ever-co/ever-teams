'use client';

import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Notice } from '@/core/components/common/notice';
import { Button } from '@/core/components/duplicated-components/_button';
import { Users } from '@/core/components/icons';
import { useLicenceMembersNotice } from '@/core/hooks/licence/use-licence-members-notice';
import { cn } from '@/core/lib/helpers';
import {
	ILicenceNotice,
	ILicenceSummary,
	formatUsdPrice,
	licenceActionOf,
	noticeActionKindOf
} from '@/core/lib/licence/licence-suggestions';

/** Where the notice's one action leads: the Licence section of the workspace settings, which shows the address. */
export const LICENCE_SECTION_HREF = '/settings/workspace#licence';

type Translate = ReturnType<typeof useTranslations>;

/** The whole message, every figure from the answer. */
function messageOf(notice: ILicenceNotice, summary: ILicenceSummary, locale: string, t: Translate): string {
	const price = formatUsdPrice(summary.pricing.additionalMemberMonthlyUsd, locale);
	if (notice.kind === 'over_licence') {
		return t('licence.NOTICE_OVER', {
			members: notice.members,
			covered: notice.covered,
			extra: notice.extra,
			price
		});
	}
	return t('licence.NOTICE_NO_LICENCE', { members: notice.members, covered: notice.covered, price });
}

/**
 * Tells the administrators of a self-hosted workspace, once and quietly, that it has more members than its
 * licence covers, or more than a licence includes when it has none. One sentence, one action (when the
 * answer names its address), and a close button that keeps it away for 30 days at least. It sits in the page's flow with the other notices and
 * blocks nothing: every page and every action works the same with or without it.
 */
export function LicenceMembersNotice({ className }: Readonly<{ className?: string }>) {
	const t = useTranslations();
	const locale = useLocale();
	const reading = useLicenceMembersNotice();
	if (!reading) {
		return null;
	}

	const { notice, summary, dismiss } = reading;
	const actionKind = noticeActionKindOf(notice);
	const actionLabel = actionKind === 'add_members' ? t('licence.ADD_MEMBERS') : t('licence.SEE_LICENCES');
	// The action is offered only when the Licence section has its address to show. Without a usable address
	// from the Gauzy API the notice keeps its sentence and its close button, and offers no action
	const hasAction = licenceActionOf(summary)?.kind === actionKind;

	return (
		<Notice
			tone="neutral"
			glyph={<Users />}
			title={<span className="font-normal tabular-nums">{messageOf(notice, summary, locale, t)}</span>}
			actions={
				hasAction ? (
					<Button asChild variant="outline" size="sm" className="min-w-0 max-w-full">
						<Link href={LICENCE_SECTION_HREF}>
							<span className="truncate">{actionLabel}</span>
						</Link>
					</Button>
				) : undefined
			}
			onDismiss={dismiss}
			dismissLabel={t('common.CLOSE')}
			className={cn('w-full', className)}
		/>
	);
}
