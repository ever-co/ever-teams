// cspell:ignore Showable
'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/core/components/duplicated-components/_button';
import { Check, Copy } from '@/core/components/icons';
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
 * The one action, as an address to copy and never as a link: a self-hosted workspace's pages hold no
 * reference to an Ever host (`tools/egress-audit`), so nothing is ever fetched from one by showing this.
 */
function LicenceActionRow({ action }: Readonly<{ action: LicenceAction }>) {
	const t = useTranslations();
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
				dir="ltr"
				data-testid="licence-action-address"
				className="min-w-0 font-mono text-xs text-foreground select-all [overflow-wrap:anywhere]"
			>
				{readableAddressOf(action.address)}
			</bdi>
			<Button
				type="button"
				variant="outline"
				size="icon"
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
 * how many members it has against what the licence covers, and one address to act on. There is no key
 * field and no form here, and nothing in the app depends on what it shows.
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
