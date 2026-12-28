/** Shared types and labels for PhoneHandoff. Chapter 18b section 6.3. */
import type { DataOf } from '@superseo/screens/define';

export type Session = DataOf<'main', 'browser.session_get'>;
export type Handoff = NonNullable<Session['handoff']>;
export type BrowserAction = Session['actions'][number];

export const handoffEvents = ['handoff.*', 'session.*', 'browser.code_entered'] as const;
export const handoffRefresh = ['browser.session_get'] as const;

export const reasonTitles = {
  sign_in: 'phoneHandoff.title.sign_in',
  sms_code: 'phoneHandoff.title.sms_code',
  captcha: 'phoneHandoff.title.captcha',
  device_approval: 'phoneHandoff.title.device_approval',
  passkey: 'phoneHandoff.title.passkey',
  code_without_source: 'phoneHandoff.title.code_without_source',
  code_refused: 'phoneHandoff.title.code_refused',
  outside_payload: 'phoneHandoff.title.outside_payload',
} as const satisfies Record<Handoff['reason'], string>;

export const actionLabels = {
  open: 'phoneHandoff.action.open',
  look: 'phoneHandoff.action.look',
  scroll: 'phoneHandoff.action.scroll',
  expand: 'phoneHandoff.action.expand',
  change_tab: 'phoneHandoff.action.change_tab',
  type: 'phoneHandoff.action.type',
  press: 'phoneHandoff.action.press',
  vault_fill: 'phoneHandoff.action.vault_fill',
  code_from_authenticator: 'phoneHandoff.action.code_from_authenticator',
  code_from_mailbox: 'phoneHandoff.action.code_from_mailbox',
  handoff: 'phoneHandoff.action.handoff',
  handed_back: 'phoneHandoff.action.handed_back',
  person_worked: 'phoneHandoff.action.person_worked',
} as const satisfies Record<BrowserAction['what'], string>;

export const actorKindLabels = {
  agent: 'phoneHandoff.timeline.step_by.agent',
  broker: 'phoneHandoff.timeline.step_by.broker',
  person: 'phoneHandoff.timeline.step_by.person',
} as const satisfies Record<BrowserAction['by'], string>;

export const isSessionOver = (session: Session): boolean =>
  session.state === 'finished' || session.state === 'stopped' || session.state === 'failed';

export const runnerOfflineSince = (session: Session): string | null =>
  session.runner?.offline_since ?? session.runner_offline_since;

export const isRunnerOffline = (session: Session): boolean =>
  (session.runner !== null && session.runner.offline_since !== null) ||
  (session.place !== 'cloud' && session.runner_offline_since !== null);

export const heldMinutes = (openedAt: string, nowMs: number): number =>
  Math.max(0, Math.floor((nowMs - new Date(openedAt).getTime()) / 60_000));
