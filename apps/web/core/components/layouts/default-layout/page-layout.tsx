'use client';

import { cn } from '@/core/lib/helpers';
import { PropsWithChildren, ReactNode, useEffect, useRef, useState } from 'react';
import { useElementHeight } from '@/core/hooks/common';
import { useActiveTimer } from '@/core/hooks/common/use-active-timer';
import { usePathname } from 'next/navigation';
import { useAtomValue } from 'jotai';
import { APP_NAME } from '@/core/constants/config/constants';
import { isOwnTrackingOffState, isTrackingEnabledState } from '@/core/stores/timer/active-timer';
import { pathCarriesItsOwnTimer } from './timer-paths';
import GlobalHeader from './global-header';
import { DemoBanner } from './demo-banner';
import { LicenceMembersNotice } from './licence-members-notice';
import { PageContentScroller } from './page-content-scroller';
import { TimeZoneNotice } from './time-zone-notice';
import { TabOrganizationNotice } from './tab-organization-notice';

type PageLayoutProps = PropsWithChildren<{
	/** Updates the browser tab title ("title | APP_NAME"). */
	title?: string;
	/** Forces the compact timer into the top bar. */
	showTimer?: boolean;
	publicTeam?: boolean;
	notFound?: boolean;
	className?: string;
	childrenClassName?: string;
	/** No effect since the footer left the app pages (only the auth pages keep one); accepted for existing callers. */
	footerClassName?: string;
	/** What the top bar shows at its start: a breadcrumb, or a page title. */
	breadcrumb?: ReactNode;
	/** A toolbar band under the top bar: tabs, filters, a page-level timer. */
	mainHeaderSlot?: ReactNode;
	mainHeaderSlotClassName?: string;
	/** No effect, see `footerClassName`. */
	isFooterFixed?: boolean;
	/**
	 * The page is a surface of panes that scroll on their own (a list beside its detail, a conversation over its
	 * composer): its content is exactly as tall as the space under the top bar, so `h-full` resolves inside it and the
	 * page itself never scrolls.
	 */
	fill?: boolean;
}>;

/** The header height under which a page that carries its own timer still shows the compact one. */
const SHORT_HEADER_HEIGHT = 100;

/** The notices of the header stack with a gap; one alone sits as before. */
const STACKED_NOTICE = '[&:not(:first-child)]:mt-2';

/**
 * The per-page chrome inside the shell panel: a top bar, an optional toolbar band, then the single
 * scroll owner of the page content. No footer, as in Linear and Jira: language and theme live in the account menu.
 */
export function PageLayout({
	children,
	title,
	showTimer,
	publicTeam,
	notFound,
	className,
	childrenClassName,
	breadcrumb,
	mainHeaderSlot,
	mainHeaderSlotClassName = '',
	fill = false
}: PageLayoutProps) {
	const [shouldRenderTimer, setShouldRenderTimer] = useState(false);
	const { activeTimer, setActiveTimer } = useActiveTimer();
	const isTrackingEnabled = useAtomValue(isTrackingEnabledState);
	const isOwnTrackingOff = useAtomValue(isOwnTrackingOffState);
	const path = usePathname();

	const headerRef = useRef<HTMLDivElement>(null);
	const headerHeight = useElementHeight<HTMLDivElement | null>(headerRef);
	const noticeRef = useRef<HTMLDivElement>(null);
	const noticeHeight = useElementHeight<HTMLDivElement | null>(noticeRef);

	useEffect(() => {
		if (!title) return;

		const previousTitle = document.title;
		document.title = `${title} | ${APP_NAME}`;

		return () => {
			document.title = previousTitle;
		};
	}, [title]);

	useEffect(() => {
		if (!headerHeight) return;

		const hasMultipleTimers = pathCarriesItsOwnTimer(path);
		// The time zone notice sits in the header while it shows: the rule reads the page's own header
		const pageHeaderHeight = headerHeight - noticeHeight;
		const headerIsShort = pageHeaderHeight <= SHORT_HEADER_HEIGHT;
		const shouldActivateTimer = !hasMultipleTimers || headerIsShort;

		setActiveTimer((prev) => {
			if (prev !== shouldActivateTimer) {
				return shouldActivateTimer;
			}
			return prev;
		});
		setShouldRenderTimer(true);
	}, [path, headerHeight, noticeHeight, mainHeaderSlot]);

	const timerActive = shouldRenderTimer && activeTimer;
	const headerCarriesTimer = timerActive || Boolean(showTimer);
	// The automatic header timer follows the pages' own rule: none for a member who cannot track
	const headerShowsTimer = headerCarriesTimer && isTrackingEnabled;
	// In its place, a member whose tracking is turned off reads why
	const headerShowsTrackingOff = headerCarriesTimer && isOwnTrackingOff;
	// About the signed-in member's own profile and session: nothing to say on a public team page or the not-found page
	const showsTimeZoneNotice = !publicTeam && !notFound;
	let timeZoneNotice: ReactNode = null;
	if (showsTimeZoneNotice) {
		// Siblings, so that the header's notice box stays empty, and hidden, while none has anything to say
		timeZoneNotice = (
			<>
				<TabOrganizationNotice className={STACKED_NOTICE} />
				<TimeZoneNotice className={STACKED_NOTICE} />
				{/* Last and quiet: a suggestion to the workspace's administrators, never a condition of anything */}
				<LicenceMembersNotice className={STACKED_NOTICE} />
			</>
		);
	}

	return (
		<div
			className="flex h-full min-h-0 w-full flex-col overflow-clip"
			data-pane-surface={fill ? 'true' : undefined}
		>
			{/* Outside headerRef: the strip must not count towards the header height the timer logic measures. */}
			<DemoBanner />
			<GlobalHeader
				ref={headerRef}
				showTimer={headerShowsTimer}
				showTrackingOff={headerShowsTrackingOff}
				publicTeam={publicTeam || false}
				notFound={notFound || false}
				breadcrumb={breadcrumb}
				mainHeaderSlot={mainHeaderSlot}
				mainHeaderSlotClassName={mainHeaderSlotClassName}
				notice={timeZoneNotice}
				noticeRef={noticeRef}
			/>
			<PageContentScroller contentClassName={fill ? 'h-full' : undefined}>
				<main
					className={cn('relative flex min-h-full w-full flex-col p-4', fill && 'h-full min-h-0', className)}
				>
					{/* `clip`, not `hidden`: overflow-x hidden makes this a scroll container of its own. PageContentScroller owns scrolling. */}
					<div
						className={cn(
							'-mx-2 min-h-0 w-[calc(100%+1rem)] flex-1 overflow-x-clip px-2',
							fill && 'h-full',
							childrenClassName
						)}
					>
						{children}
					</div>
				</main>
			</PageContentScroller>
		</div>
	);
}
