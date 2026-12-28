/** The three edges a handler can reach while a person or an agent waits for the answer. */
import type { PortCall } from './call.ts';

/** The live part of a browser session, in the cloud broker or in a runner. Chapter 04 and 24 section 10. */
export interface BrowserPort<Trx = unknown> {
  /**
   * Sends one command to the session's broker and waits for its answer. The commands are those of
   * packages/browser-protocol. Throws a refusal when no broker holds the session.
   */
  command(
    call: PortCall<Trx>,
    session: { session_id: string; command: string; args: Readonly<Record<string, unknown>> },
  ): Promise<Readonly<Record<string, unknown>>>;
}

/** A person's open pages: showing, marking and looking. Chapter 01 section 11. */
export interface PagePort<Trx = unknown> {
  /**
   * Hands an intent to the person's focused tab of this app and waits for what the tab answers. `accepted`
   * is false when no tab is open, or when the person paused the showing.
   */
  intend(
    call: PortCall<Trx>,
    intent: { id: string; kind: 'show' | 'mark' | 'clear' | 'look'; body: Readonly<Record<string, unknown>> },
  ): Promise<{ accepted: boolean; view_id: string | null; result: Readonly<Record<string, unknown>> | null }>;
}

/**
 * One call to an outside provider under a connection of the organization, or under the platform's own app.
 * The connector holds the credential, the rate limit and the read budget. Chapter 22 section 8.
 */
export interface ConnectorPort<Trx = unknown> {
  call(
    call: PortCall<Trx>,
    request: {
      provider: string;
      /** Null for a provider the platform itself is the customer of, such as the payment provider. */
      connection_id: string | null;
      method: string;
      args: Readonly<Record<string, unknown>>;
    },
  ): Promise<unknown>;
}
