/** Shared types and word tables for Sequences. Chapter 18a section 11.5. */
import type { DataOf } from '@superseo/screens/define';
import type { State } from '@superseo/ui/theme';

export type Sequence = DataOf<'main', 'outreach.sequence_list'>['items'][number];
export type SequenceState = Sequence['state'];
export type SequenceLeadKind = Sequence['lead_kind'];
export type Mailbox = DataOf<'main', 'outreach.mailbox_list'>['items'][number];
export type StandingItem = DataOf<'main', 'standing.list'>['items'][number];
export type StandingChoices = NonNullable<DataOf<'main', 'standing.list'>['choices']>;
export type ThreadCounts = DataOf<'main', 'thread.list'>['counts'];

export const sequenceStates = [
  'draft',
  'waiting_for_approval',
  'running',
  'paused_itself',
  'paused',
  'finished',
  'stopped',
] as const satisfies readonly SequenceState[];

export const sequenceStateTone = {
  draft: 'plain',
  waiting_for_approval: 'magenta',
  running: 'fair',
  paused_itself: 'watch',
  paused: 'plain',
  finished: 'plain',
  stopped: 'plain',
} as const satisfies Record<SequenceState, State>;

export const mailboxStateTone = {
  connecting: 'sea',
  checks_failing: 'foul',
  ramping: 'sea',
  sending: 'fair',
  paused_itself: 'watch',
  paused: 'plain',
  reconnect_needed: 'foul',
  removed: 'plain',
} as const satisfies Record<Mailbox['state'], State>;

export const leadKinds = [
  'buyer',
  'partner',
  'editor',
  'creator',
  'reviewer',
  'curator',
] as const satisfies readonly SequenceLeadKind[];

export const leadKindWords = {
  buyer: 'sequences.lead_kind.buyer',
  partner: 'sequences.lead_kind.partner',
  editor: 'sequences.lead_kind.editor',
  creator: 'sequences.lead_kind.creator',
  reviewer: 'sequences.lead_kind.reviewer',
  curator: 'sequences.lead_kind.curator',
} as const satisfies Record<
  SequenceLeadKind,
  Parameters<ReturnType<typeof import('@superseo/screens/define').useWords>['t']>[0]
>;
