/**
 * A mailbox that a job reads: its row, one read of Gmail through its connection, and what a read that failed means.
 * Chapter 14 section 4.1, chapter 21 sections 13 and 16.
 */
import { holdPeople } from '@superseo/api/outreach';
import { isConnectorError } from '@superseo/connectors';
import type { Mailboxes } from '@superseo/db';
import type { Selectable } from 'kysely';
import type { z } from 'zod';
import { deskFor, isUsable } from '../api.ts';
import type { JobContext } from '../context.ts';
import { GiveUpError, type Later, later } from '../define.ts';

export type MailboxRow = Selectable<Mailboxes>;
export interface Mailbox extends MailboxRow {
  readonly connection_id: string;
}

/** Between two refusals of a credential, after which the connection is lost (21 section 16). */
const refusedAgainMs = 5 * 60_000;
/** Where the provider or a pause names no time. */
const looksAgainMs = 10 * 60_000;

/** Null: it was removed, or a person has to renew its access first. Nothing is read then. */
export async function openMailbox(
  ctx: JobContext,
  { org_id, mailbox_id }: { readonly org_id: string; readonly mailbox_id: string },
): Promise<Mailbox | null> {
  const row = await ctx.inOrg(org_id, ({ trx }) =>
    trx
      .selectFrom('mailboxes')
      .selectAll()
      .where('org_id', '=', org_id)
      .where('id', '=', mailbox_id)
      .where('state', 'not in', ['removed', 'reconnect_needed'])
      .executeTakeFirst(),
  );
  return row?.connection_id == null ? null : { ...row, connection_id: row.connection_id };
}

export interface AskHow {
  /** For work that nobody waits for: how long a call may wait for its turn at Google. */
  readonly longest_wait_ms?: number;
}

/**
 * One read of Gmail. No raw copy is kept: an answer may hold a mail that is no business of the platform, and of
 * those it keeps nothing.
 */
export async function askGmail<Shape extends z.ZodType>(
  ctx: JobContext,
  box: Pick<Mailbox, 'org_id' | 'connection_id'>,
  method: string,
  args: unknown,
  shape: Shape,
  how: AskHow = {},
): Promise<z.output<Shape>> {
  const { answer } = await ctx.ports.connectors.host.read(box.org_id, {
    provider: 'gmail',
    connection_id: box.connection_id,
    method,
    args,
    keep_raw: false,
    signal: ctx.signal,
    ...how,
  });
  return shape.parse(answer);
}

/** The state of the connection, after the host wrote down what the provider said. */
export const connectionState = (ctx: JobContext, box: Pick<Mailbox, 'org_id' | 'connection_id'>) =>
  ctx.inOrg(
    box.org_id,
    async ({ trx }) =>
      (
        await trx
          .selectFrom('connections')
          .select('state')
          .where('org_id', '=', box.org_id)
          .where('id', '=', box.connection_id)
          .executeTakeFirst()
      )?.state ?? 'removed',
  );

/**
 * The access is gone: nothing is sent, everybody in its sequences keeps their place, and a person signs in again.
 * The task that asks for it was raised with the loss of the connection (`raiseReconnect`).
 */
async function loseAccess(ctx: JobContext, box: Mailbox, reason: string): Promise<void> {
  await ctx.inOrg(box.org_id, async (call) => {
    const desk = deskFor(call, ctx.ports.machines, ctx.hard);
    const row = await call.trx
      .selectFrom('mailboxes')
      .select('state')
      .where('org_id', '=', box.org_id)
      .where('id', '=', box.id)
      .where('state', 'not in', ['removed', 'reconnect_needed'])
      .forUpdate()
      .executeTakeFirst();
    if (row === undefined) return;
    await holdPeople(desk, box.id, 'mailbox_stopped');
    await desk.transition({
      table: 'mailboxes',
      id: box.id,
      from: [row.state],
      to: 'reconnect_needed',
      set: { state_reason: reason },
    });
  });
}

/** Does the reading, and tells apart what a failed read asks for. A failure that another try may mend is thrown. */
export async function whileReading(
  ctx: JobContext,
  box: Mailbox,
  work: () => Promise<void>,
): Promise<Later | undefined> {
  try {
    await work();
    return undefined;
  } catch (error) {
    if (!isConnectorError(error)) throw error;
    const { kind, message, retry_at } = error;
    const now = ctx.clock.now();
    if (['credential_refused', 'connection_lost', 'not_connected'].includes(kind)) {
      const state = await connectionState(ctx, box);
      if (state === 'lost') {
        await loseAccess(ctx, box, message);
        throw new GiveUpError(message);
      }
      if (state === 'connecting') {
        return later(new Date(now.getTime() + 5_000), 'Waiting for connection check');
      }
      if (!isUsable(state)) throw new GiveUpError(message);
      if (kind === 'credential_refused') return later(new Date(now.getTime() + refusedAgainMs), message);
      throw error;
    }
    if (['rate_limited', 'quota_spent', 'paused', 'connector_off'].includes(kind)) {
      const at = retry_at !== null && retry_at > now ? retry_at : new Date(now.getTime() + looksAgainMs);
      return later(at, message);
    }
    throw error;
  }
}
