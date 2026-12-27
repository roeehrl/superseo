/**
 * What somebody wrote goes to the Sorter: one run for each mail. Where it cannot run, or ended without a kind, a
 * person reads the mail. Chapter 14 section 8.1, chapter 22 section 12.
 */
import { findThread, sortReply } from '@superseo/api/leads';
import { runOf, startOnce } from '../agent_runs/index.ts';
import type { JobContext } from '../context.ts';
import { contextFor } from '../operation-context.ts';

export interface Unsorted {
  readonly org_id: string;
  readonly thread_id: string;
  readonly message_id: string;
  readonly product_id: string;
}

/** A run in one of these may still give the mail its kind. */
const goesOn: readonly string[] = ['queued', 'running', 'waiting'];

const keyOf = (messageId: string): string => `mail.sync:sort:${messageId}`;

/** The thread shows as "to sort", and the notice of `thread.needs_reading` tells a person. */
async function askPerson(ctx: JobContext, { org_id, thread_id, message_id }: Unsorted): Promise<void> {
  await ctx.inOrg(org_id, async (call) => {
    const context = contextFor(call, ctx);
    const held = await call.trx
      .selectFrom('mail_messages')
      .select('sorted_at')
      .where('org_id', '=', org_id)
      .where('id', '=', message_id)
      .forUpdate()
      .executeTakeFirst();
    // A person or the run was faster.
    if (held === undefined || held.sorted_at !== null) return;
    await sortReply(context, await findThread(context, thread_id, true), {
      thread_id,
      message_id,
      kind: null,
    });
    // Nobody sorted it: neither a model nor a rule.
    await call.trx
      .updateTable('mail_messages')
      .set({ sorted_by: null })
      .where('org_id', '=', org_id)
      .where('id', '=', message_id)
      .execute();
  });
}

/** Starts the Sorter on one mail, or finds what became of the run that was started on it. */
export async function askSorter(ctx: JobContext, mail: Unsorted): Promise<void> {
  const { org_id, thread_id, message_id, product_id } = mail;
  const key = keyOf(message_id);
  const run = await ctx.inOrg(org_id, (call) => runOf(call, key));
  if (run !== null) {
    if (!goesOn.includes(run.state)) await askPerson(ctx, mail);
    return;
  }
  const started = await startOnce(ctx, {
    agent_type: 'sorter',
    brief: { thread_id, message_id },
    org_id,
    product_id,
    trigger: 'rule',
    key,
  });
  if ('run_id' in started) return;
  ctx.log.info(
    { org_id, message_id, because: 'waits' in started ? started.waits.because : started.refused },
    'The Sorter cannot run, so a person reads the mail',
  );
  await askPerson(ctx, mail);
}

/** Mails of this mailbox that nobody sorted yet: a run that was not started, or that failed. */
export async function sortLeftOver(
  ctx: JobContext,
  { org_id, mailbox_id }: { readonly org_id: string; readonly mailbox_id: string },
): Promise<void> {
  const left = await ctx.inOrg(org_id, ({ trx }) =>
    trx
      .selectFrom('mail_messages as m')
      .innerJoin('mail_threads as t', (join) =>
        join.onRef('t.org_id', '=', 'm.org_id').onRef('t.id', '=', 'm.thread_id'),
      )
      .innerJoin('leads as l', (join) =>
        join.onRef('l.org_id', '=', 't.org_id').onRef('l.id', '=', 't.lead_id'),
      )
      .select(['m.id as message_id', 'm.thread_id', 'l.product_id'])
      .where('m.org_id', '=', org_id)
      .where('t.mailbox_id', '=', mailbox_id)
      .where('m.direction', '=', 'inbound')
      .where('m.sorted_at', 'is', null)
      .orderBy('m.happened_at')
      .execute(),
  );
  for (const mail of left) await askSorter(ctx, { org_id, ...mail });
}
