/** Shared types and word tables for Mailboxes. Chapter 18a section 11.7. */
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
