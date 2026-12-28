/** Shared types and word tables for Mailboxes. Chapter 18a section 11.7. */
import { emailPacing } from '@superseo/api-contract/manifest/guardrails';
import type { DataOf } from '@superseo/screens/define';
import type { State } from '@superseo/ui/theme';

export type MailboxSummary = DataOf<'main', 'outreach.mailbox_list'>['items'][number];
export type MailboxDetail = DataOf<'main', 'outreach.mailbox_get'>;
export type MailboxCheck = MailboxDetail['checks'][number];
export type MailLevel = MailboxDetail['levels'][number];
export type MailboxPause = MailboxDetail['pauses'][number];
export type StandingItem = DataOf<'main', 'standing.list'>['items'][number];
export type SuppressionItem = DataOf<'main', 'suppression.list'>['items'][number];
export type SuppressionCounts = DataOf<'main', 'suppression.list'>['counts'];
export type SuppressionSource = SuppressionItem['source'];

type Key = Parameters<ReturnType<typeof import('@superseo/screens/define').useWords>['t']>[0];

export const mailboxStateTone = {
  connecting: 'sea',
  checks_failing: 'foul',
  ramping: 'sea',
  sending: 'fair',
  paused_itself: 'watch',
  paused: 'plain',
  reconnect_needed: 'foul',
  removed: 'plain',
} as const satisfies Record<MailboxSummary['state'], State>;

export const checkResultTone = {
  passed: 'fair',
  failed: 'foul',
  warning: 'watch',
  not_run: 'plain',
} as const satisfies Record<MailboxCheck['result'], State>;

export const checkResultWords = {
  passed: 'mailboxes.checks.result.passed',
  failed: 'mailboxes.checks.result.failed',
  warning: 'mailboxes.checks.result.warning',
  not_run: 'mailboxes.checks.result.not_run',
} as const satisfies Record<MailboxCheck['result'], Key>;

export const checkNameWords = {
  spf: 'mailboxes.checks.spf',
  dkim: 'mailboxes.checks.dkim',
  dmarc: 'mailboxes.checks.dmarc',
  alignment: 'mailboxes.checks.alignment',
  replies: 'mailboxes.checks.replies',
  sender_name: 'mailboxes.checks.sender_name',
  separate_domain: 'mailboxes.checks.separate_domain',
  account_limit: 'mailboxes.checks.account_limit',
} as const satisfies Record<MailboxCheck['check'], Key>;

export const levelStateTone = {
  under: 'fair',
  warning: 'watch',
  passed: 'foul',
} as const satisfies Record<MailLevel['state'], State>;

export const levelStateWords = {
  under: 'mailboxes.limits.state.under',
  warning: 'mailboxes.limits.state.warning',
  passed: 'mailboxes.limits.state.passed',
} as const satisfies Record<MailLevel['state'], Key>;

export const suppressionSourceWords = {
  opt_out_link: 'mailboxes.dnc.source.opt_out_link',
  reply: 'mailboxes.dnc.source.reply',
  hard_bounce: 'mailboxes.dnc.source.hard_bounce',
  complaint: 'mailboxes.dnc.source.complaint',
  address_changed: 'mailboxes.dnc.source.address_changed',
  person: 'mailboxes.dnc.source.person',
} as const satisfies Record<SuppressionSource, Key>;

export const suppressionSourceTone = {
  opt_out_link: 'plain',
  reply: 'plain',
  hard_bounce: 'foul',
  complaint: 'foul',
  address_changed: 'watch',
  person: 'plain',
} as const satisfies Record<SuppressionSource, State>;

export const weekdayNumbers = [1, 2, 3, 4, 5, 6, 7] as const;

export const weekdayWords = {
  1: 'mailboxes.settings_modal.day.1',
  2: 'mailboxes.settings_modal.day.2',
  3: 'mailboxes.settings_modal.day.3',
  4: 'mailboxes.settings_modal.day.4',
  5: 'mailboxes.settings_modal.day.5',
  6: 'mailboxes.settings_modal.day.6',
  7: 'mailboxes.settings_modal.day.7',
} as const satisfies Record<(typeof weekdayNumbers)[number], Key>;

/** Matches `afterSelfPause` in packages/guardrails/src/sending.ts so paused cards never show cap.today. */
export function resumedCapAfterSelfPause(cap: {
  readonly ramp_step: number;
  readonly today: number;
  readonly ceiling: number;
}): number {
  const { ramp, ceiling_default: defaultCeiling, raised_ceiling_step_per_clean_week } = emailPacing;
  const capOfStep = (step: number): number =>
    ramp[Math.max(1, Math.min(ramp.length, step)) - 1] ?? ramp[0] ?? 5;
  if (cap.today > defaultCeiling) {
    return Math.max(defaultCeiling, cap.today - raised_ceiling_step_per_clean_week);
  }
  let step = Math.max(1, cap.ramp_step - 1);
  while (step > 1 && capOfStep(step) >= cap.today) step -= 1;
  return Math.min(capOfStep(step), cap.ceiling);
}

const dayMs = 86_400_000;
const consentWarningDays = 3;

export interface ConsentExpiry {
  readonly expired: boolean;
  readonly daysLeft: number;
  readonly warning: boolean;
}

/** Remaining whole days until connection consent expires; warns at 3 days or less and when expired. */
export function consentExpiry(accessEndsAt: string, nowMs: number): ConsentExpiry {
  const diffMs = Date.parse(accessEndsAt) - nowMs;
  if (diffMs <= 0) {
    return { expired: true, daysLeft: 0, warning: true };
  }
  const daysLeft = Math.ceil(diffMs / dayMs);
  return { expired: false, daysLeft, warning: daysLeft <= consentWarningDays };
}
