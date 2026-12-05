// cspell:ignore Showable
'use client';

import { useEffect, useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/core/components/duplicated-components/_button';
import { Check, Copy, ExternalLink } from '@/core/components/icons';
import { SettingsRow, SettingsSection, SettingsSurface } from '@/core/components/settings/kit/settings-page';
import { useLicenceSummary } from '@/core/hooks/licence/use-licence-summary';
import {
	ILicenceSummary,
	LicenceAction,
	hasLicence,
	isShowable,
	licenceActionOf,
	licencePlanOf
} from '@/core/lib/licence/licence-suggestions';

/** The id the members notice links to (`/settings/workspace#licence`). */
export const LICENCE_SECTION_ID = 'licence';

/** How long the button says the address was copied. */
const COPIED_MS = 2_000;

const VALUE_TEXT = 'text-[13px] tabular-nums text-foreground';
const QUIET_VALUE_TEXT = 'text-[13px] text-muted-foreground';

type Translate = ReturnType<typeof useTranslations>;

function planTextOf(summary: ILicenceSummary, t: Translate): string {
	const plan = licencePlanOf(summary);
	if (!hasLicence(summary) || !plan) {
		return t('licence.FREE');
	}
	if (summary.licence?.status === 'expired') {
		return t('licence.PLAN_EXPIRED', { plan });
	}
	return plan;
}

function membersTextOf(summary: ILicenceSummary, t: Translate): string {
	const { used, covered } = summary.members;
	if (hasLicence(summary) && covered !== null) {
		return t('licence.MEMBERS_COVERED', { members: used, covered });
	}
	return t('licence.MEMBERS', { members: used });
}

/** An address without its scheme, as a person reads it. */
function readableAddressOf(address: string): string {
	return address.replace(/^https:\/\//, '').replace(/\/$/, '');
}

/**
 * The one action: its address as text, a button that opens it in a new tab, and a button that copies it.
 * Never a link: a self-hosted workspace's pages hold no reference to an Ever host (`tools/egress-audit`), so
 * nothing is fetched from one by showing this. The browser first names the host when a person presses Open.
 *
 * Open is the row's one outlined button and Copy a quiet icon beside it; neither is filled.
 */
function LicenceActionRow({ action }: Readonly<{ action: LicenceAction }>) {
	const t = useTranslations();
	const addressId = useId();
	const newTabHintId = useId();
	const [isCopied, setIsCopied] = useState(false);

	useEffect(() => {
		if (!isCopied) {
			return;
		}
		const timer = window.setTimeout(() => setIsCopied(false), COPIED_MS);
		return () => window.clearTimeout(timer);
	}, [isCopied]);

	const copy = async () => {
		try {
			await navigator.clipboard.writeText(action.address);
			setIsCopied(true);
		} catch {
			toast.error(t('licence.ADDRESS_NOT_COPIED'));
		}
	};

	// Only ever from a press, and only the address shown beside it (https, checked by this app's route). The
	// new tab gets no handle on this page (`noopener`) and is not told where it was opened from (`noreferrer`).
	const open = () => {
		window.open(action.address, '_blank', 'noopener,noreferrer');
	};

	const label = action.kind === 'add_members' ? t('licence.ADD_MEMBERS') : t('licence.SEE_LICENCES');
	// The button keeps its name; the copy is said in a status region next to it.
	let copyIcon = <Copy aria-hidden="true" />;
	let status = '';
	if (isCopied) {
		copyIcon = <Check aria-hidden="true" />;
		status = t('licence.ADDRESS_COPIED');
	}

	return (
		<SettingsRow
			label={label}
			description={t('licence.ADDRESS_HINT')}
			// A long address wraps inside its share of the row instead of squeezing the label
			controlClassName="max-w-full sm:max-w-[65%] sm:shrink"
		>
			{/* An address reads left to right in every language. */}
			<bdi
				id={addressId}
				dir="ltr"
				data-testid="licence-action-address"
				className="min-w-0 font-mono text-xs text-foreground select-all [overflow-wrap:anywhere]"
			>
				{readableAddressOf(action.address)}
			</bdi>
			{/* Named "Open"; a screen reader then reads the address and that it opens in a new tab. */}
			<Button
				type="button"
				variant="outline"
				onClick={open}
				title={t('licence.OPENS_IN_NEW_TAB')}
				aria-describedby={`${addressId} ${newTabHintId}`}
			>
				{t('licence.OPEN')}
				{/* The arrow points out of the page: towards the end of the line, in either direction. */}
				<ExternalLink aria-hidden="true" className="rtl:-scale-x-100" />
			</Button>
			<span id={newTabHintId} hidden>
				{t('licence.OPENS_IN_NEW_TAB')}
			</span>
			<Button
				type="button"
				variant="ghost"
				size="icon"
				className="text-muted-foreground"
				onClick={() => void copy()}
				aria-label={t('licence.COPY_ADDRESS')}
				title={t('licence.COPY_ADDRESS')}
			>
				{copyIcon}
			</Button>
			<output className="sr-only">{status}</output>
		</SettingsRow>
	);
}

/**
 * The licence of a self-hosted workspace, read only: whether it is connected to Ever Platform, its plan,
 * how many members it has against what the licence covers, and one address to act on, to open or to copy.
 * There is no key field and no form here, and nothing in the app depends on what it shows.
 */
export function WorkspaceLicenceSummary({ summary }: Readonly<{ summary: ILicenceSummary }>) {
	const t = useTranslations();
	const action = licenceActionOf(summary);
	const hasFullLicence = hasLicence(summary);

	// The members notice links here. The section arrives after the page (its answer is read first), so
	// the browser's own jump to the anchor may have found nothing to scroll to.
	useEffect(() => {
		if (window.location.hash === `#${LICENCE_SECTION_ID}`) {
			document.getElementById(LICENCE_SECTION_ID)?.scrollIntoView?.({ block: 'start' });
		}
	}, []);

	return (
		<SettingsSection id={LICENCE_SECTION_ID} title={t('licence.SECTION')} description={t('licence.OPTIONAL')}>
			<SettingsSurface>
				<SettingsRow label={t('licence.CONNECTION_LABEL')}>
					<span className={summary.connected ? VALUE_TEXT : QUIET_VALUE_TEXT}>
						{summary.connected ? t('licence.CONNECTED') : t('licence.NOT_CONNECTED')}
					</span>
				</SettingsRow>
				<SettingsRow label={t('licence.PLAN_LABEL')}>
					<span className={hasFullLicence ? VALUE_TEXT : QUIET_VALUE_TEXT}>{planTextOf(summary, t)}</span>
				</SettingsRow>
				<SettingsRow
					label={t('licence.MEMBERS_LABEL')}
					description={
						<span className="tabular-nums">
							{t('licence.MEMBERS_COUNTED', {
								employees: summary.members.employees,
								agents: summary.members.agents
							})}
						</span>
					}
				>
					<span className={VALUE_TEXT} data-testid="licence-members">
						{membersTextOf(summary, t)}
					</span>
				</SettingsRow>
				{action && <LicenceActionRow action={action} />}
			</SettingsSurface>
		</SettingsSection>
	);
}

/**
 * The Licence section of the workspace settings: for the administrators of a self-hosted workspace whose
 * Gauzy API answers the licence summary. Everyone else, and every workspace Ever operates, sees nothing.
 */
export function WorkspaceLicenceSection() {
	const reading = useLicenceSummary();
	if (!reading || !isShowable(reading.summary)) {
		return null;
	}
	return <WorkspaceLicenceSummary summary={reading.summary} />;
}
