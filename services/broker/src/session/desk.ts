/** What the parts of one session share: its page, its line to the platform, its log, and whose hands are on it. */
import type { Clock } from '@superseo/api-contract/primitives';
import {
  FaultError,
  type HandOffReason,
  type Hands,
  type MachineLink,
  type SentActionLine,
  type SessionToOpen,
} from '@superseo/browser-protocol';
import type { HandsOnPage } from '../page/hands.ts';
import type { Page } from '../page/page.ts';
import type { Tabs } from '../page/tabs.ts';
import type { VaultEntry } from '../place/place.ts';
import type { Veil } from '../veil.ts';

export interface HandOff {
  readonly reason: HandOffReason;
  readonly detail: string;
  readonly origin: string | null;
}
type Line = Pick<SentActionLine, 'what'> & Partial<Omit<SentActionLine, 'n' | 'at' | 'what'>>;

export interface Desk {
  readonly open: SessionToOpen;
  readonly page: Page;
  readonly tabs: Tabs;
  readonly hands: HandsOnPage;
  readonly link: Pick<MachineLink, 'ask' | 'report'>;
  readonly vault: readonly VaultEntry[];
  mailedCode(sealed: string): string;
  readonly veil: Veil;
  readonly clock: Clock;
  readonly pace: Clock;
  /** Aborted when the session ends or somebody takes the keyboard. */
  readonly signal: () => AbortSignal;
  /** Throws `state` when the hands on the keyboard are not the agent's. */
  gate(): void;
  /** Writes a line of the action log. `n` again: the end of a line that was written before. */
  line(line: Line, given?: { n?: number; is_progress?: boolean }): { n: number; sent: Promise<unknown> };
  /** A sign-in begins: the broker types it, or a person is asked for it. */
  signingIn(): Promise<void>;
  /**
   * `work` waits for something from outside, such as the mail with a code. That time is neither work nor a lack of
   * progress (24 section 10.1).
   */
  waiting<Result>(work: () => Promise<Result>): Promise<Result>;
  /** Nothing is filmed or shown while `work` types a secret. */
  unseen<Result>(why: 'vault_fill' | 'code', work: () => Promise<Result>): Promise<Result>;
}

export const gateOf = (hands: () => Hands, isOver: () => boolean) => () => {
  if (isOver()) throw new FaultError('no_session', 'The session is over');
  if (hands() !== 'agent') throw new FaultError('state', 'A person is asked, or has the keyboard');
};
