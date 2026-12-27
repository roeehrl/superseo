/** Shared types and label tables for BrowserSession. Chapter 18b section 3.3. */
import type { DataOf } from '@superseo/screens/define';
import type { State } from '@superseo/ui';

export type SessionFull = DataOf<'main', 'browser.session_get'>;
export type ActionRow = SessionFull['actions'][number];
export type RecordingFull = DataOf<'main', 'browser.recording_get'>;
export type Handoff = NonNullable<SessionFull['handoff']>;

export const sessionRefresh = ['browser.session_get', 'browser.frame_get', 'browser.recording_get'] as const;

export const sessionStateColor = {
  queued: 'plain',
  starting: 'sea',
  running: 'sea',
  handoff: 'magenta',
  closing: 'watch',
  finished: 'fair',
  stopped: 'plain',
  failed: 'foul',
} as const satisfies Record<SessionFull['state'], State>;

export const reasonWords = {
  sign_in: 'browserSession.reason.sign_in',
  sms_code: 'browserSession.reason.sms_code',
  captcha: 'browserSession.reason.captcha',
  device_approval: 'browserSession.reason.device_approval',
  passkey: 'browserSession.reason.passkey',
  code_without_source: 'browserSession.reason.code_without_source',
  code_refused: 'browserSession.reason.code_refused',
  outside_payload: 'browserSession.reason.outside_payload',
} as const satisfies Record<Handoff['reason'], string>;

export const reasonOptions = [
  'sign_in',
  'sms_code',
  'captcha',
  'device_approval',
  'passkey',
  'code_without_source',
  'code_refused',
  'outside_payload',
] as const satisfies readonly Handoff['reason'][];

export const actionWhatWords = {
  open: 'browserSession.steps.what.open',
  look: 'browserSession.steps.what.look',
  scroll: 'browserSession.steps.what.scroll',
  expand: 'browserSession.steps.what.expand',
  change_tab: 'browserSession.steps.what.change_tab',
  type: 'browserSession.steps.what.type',
  press: 'browserSession.steps.what.press',
  vault_fill: 'browserSession.steps.what.vault_fill',
  code_from_authenticator: 'browserSession.steps.what.code_from_authenticator',
  code_from_mailbox: 'browserSession.steps.what.code_from_mailbox',
  handoff: 'browserSession.steps.what.handoff',
  handed_back: 'browserSession.steps.what.handed_back',
  person_worked: 'browserSession.steps.what.person_worked',
} as const satisfies Record<ActionRow['what'], string>;

export const actionByWords = {
  agent: 'browserSession.steps.by.agent',
  broker: 'browserSession.steps.by.broker',
  person: 'browserSession.steps.by.person',
} as const satisfies Record<ActionRow['by'], string>;

export const outcomeWords = {
  done: 'browserSession.steps.outcome.done',
  blocked: 'browserSession.steps.outcome.blocked',
  failed: 'browserSession.steps.outcome.failed',
} as const satisfies Record<ActionRow['outcome'], string>;

export const outcomeColor = {
  done: 'fair',
  blocked: 'watch',
  failed: 'foul',
} as const satisfies Record<ActionRow['outcome'], State>;

export const gapWords = {
  person: 'browserSession.recording.gap.person',
  vault_fill: 'browserSession.recording.gap.vault_fill',
  code: 'browserSession.recording.gap.code',
} as const satisfies Record<SessionFull['gaps'][number]['why'], string>;

export const codeSourceWords = {
  none: 'browserSession.code_source.none',
  authenticator: 'browserSession.code_source.authenticator',
  mailbox_rule: 'browserSession.code_source.mailbox_rule',
  both: 'browserSession.code_source.both',
} as const;

export const endReasonWords = {
  person_stopped: 'browserSession.end_reason.person_stopped',
  operator_closed: 'browserSession.end_reason.operator_closed',
  goal_met: 'browserSession.end_reason.goal_met',
  waits_for_approval: 'browserSession.end_reason.waits_for_approval',
  browser_not_started: 'browserSession.end_reason.browser_not_started',
  signed_out: 'browserSession.end_reason.signed_out',
  pass_refused: 'browserSession.end_reason.pass_refused',
  no_progress: 'browserSession.end_reason.no_progress',
  crashed: 'browserSession.end_reason.crashed',
  place_lost: 'browserSession.end_reason.place_lost',
  switch: 'browserSession.end_reason.switch',
  deadline: 'browserSession.end_reason.deadline',
  task_cancelled: 'browserSession.end_reason.task_cancelled',
} as const;

export const isLiveState = (state: SessionFull['state']): boolean =>
  state === 'queued' ||
  state === 'starting' ||
  state === 'running' ||
  state === 'handoff' ||
  state === 'closing';
