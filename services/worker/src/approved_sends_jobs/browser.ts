/**
 * An approved item that leaves through a browser: one session, worked by an Operator. Chapter 19 sections 7 and 10,
 * chapter 21 sections 14 and 15, chapter 23 section 14.
 *
 * The write itself is made by `browser.act` in the session, which asks the release rule again, marks the item and
 * records the placement. So this job submits nothing. It opens one session when the item may leave, waits for its
 * end, and hands the item to a person when nothing left.
 */
import { asksWhetherSent, endOf } from '@superseo/api/domain/browser/settling';
import type { ApprovalRow } from '@superseo/api/release';
import { RefusedError } from '@superseo/api-contract/ops';
import type { ReleasePayload } from '@superseo/api-contract/ports';
import { sql } from 'kysely';
import { startOnce } from '../agent_runs/index.ts';
import { deskFor, mayLeave } from '../api.ts';
import type { JobContext } from '../context.ts';
import { type Later, later } from '../define.ts';
import { contextFor } from '../operation-context.ts';
import { readWithOperator } from '../reading/operator.ts';
import { buildAgain } from '../sending/index.ts';
import { recordRunning } from './experiments.ts';
import { handBack, networkName, type TextPayload } from './shared.ts';

const minute = 60_000;
const heldMs = 10 * minute;
const keyOf = (approvalId: string): string => `send.approved:${approvalId}`;

interface Works {
  readonly row: ApprovalRow;
  /** A session of the item that has not ended: ours, or that of somebody else. */
  readonly session: 'none' | 'ours' | 'another';
  readonly session_id: string | null;
  /** A person holds it: a hand-off is open or taken. */
  readonly is_held: boolean;
  /** The person handed it back after the item was refused, and it runs again. */
  readonly is_returned: boolean;
  /** How often it was tried: the runs that were started, and the sessions that have ended. */
  readonly tries: number;
  readonly run: { readonly key: string; readonly is_over: boolean; readonly finished_at: Date | null } | null;
  /** The run that asked for the write waits for its yes, and goes on with it by itself. */
  readonly asker_goes_on: boolean;
}

const over = ['done', 'failed', 'stopped_budget', 'stopped'];
const ended = ['finished', 'stopped', 'failed'];

async function look(ctx: JobContext, orgId: string, approvalId: string): Promise<Works | null> {
  return ctx.inOrg(orgId, async ({ trx }) => {
    const row = await trx
      .selectFrom('approvals')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', approvalId)
      .executeTakeFirst();
    if (row === undefined) return null;
    const sessions = await trx
      .selectFrom('browser_sessions as s')
      .leftJoin('runs as r', (join) => join.onRef('r.org_id', '=', 's.org_id').onRef('r.id', '=', 's.run_id'))
      .select([
        's.id',
        's.state',
        's.opened_by',
        's.run_id',
        sql<string | null>`r.trigger_detail ->> 'key'`.as('key'),
      ])
      .where('s.org_id', '=', orgId)
      .where('s.approval_id', '=', approvalId)
      .execute();
    const live = sessions.find(({ state }) => !ended.includes(state));
    const returned =
      live?.state !== 'running' || row.refused_at === null
        ? undefined
        : await trx
            .selectFrom('handoffs')
            .select('id')
            .where('org_id', '=', orgId)
            .where('session_id', '=', live.id)
            .where('state', '=', 'returned')
            .where('ended_at', '>=', row.refused_at)
            .limit(1)
            .executeTakeFirst();
    const isOurs =
      live !== undefined &&
      live.opened_by === null &&
      (live.run_id === null || live.key?.startsWith(keyOf(approvalId)) === true);
    const runs = await trx
      .selectFrom('runs')
      .select(['state', 'finished_at', sql<string>`trigger_detail ->> 'key'`.as('key')])
      .where('org_id', '=', orgId)
      .where(sql<boolean>`starts_with(trigger_detail ->> 'key', ${`${keyOf(approvalId)}:`})`)
      .orderBy('created_at', 'desc')
      .orderBy('id')
      .execute();
    const [run] = runs;
    const asker =
      row.asked_run_id === null
        ? undefined
        : await trx
            .selectFrom('runs')
            .select('state')
            .where('org_id', '=', orgId)
            .where('id', '=', row.asked_run_id)
            .where('agent_type', '=', 'operator')
            .executeTakeFirst();
    return {
      row,
      session: live === undefined ? 'none' : isOurs ? 'ours' : 'another',
      session_id: live?.id ?? null,
      is_held: live?.state === 'handoff',
      is_returned: returned !== undefined,
      tries: runs.length + sessions.length - (live === undefined ? 0 : 1),
      run:
        run === undefined
          ? null
          : { key: run.key, is_over: over.includes(run.state), finished_at: run.finished_at },
      asker_goes_on: row.operation === 'browser.act' && asker !== undefined && !over.includes(asker.state),
    };
  });
}

/** The Operator left its session open, or never began it. The approval may not have another one until it is gone. */
async function closeSession(ctx: JobContext, orgId: string, sessionId: string): Promise<void> {
  try {
    await ctx.routes.asSystem({ org_id: orgId, kind: ctx.kind }, 'browser.session_close', {
      session_id: sessionId,
      note: 'The Operator that worked it has ended',
    });
  } catch (error) {
    // It is closing already.
    if (!(error instanceof RefusedError) || error.refusal.reason !== 'state') throw error;
  }
}

/**
 * After the hand-off the same session goes on with the item, as the task does by then (21 sections 4 and 14). The
 * Operator that met the hurdle has ended, so another one takes the session up. Null: it does not go on, because the
 * button was pressed already, and only the word of a person frees it.
 */
async function goOn(
  ctx: JobContext,
  { row, session_id, tries }: Works,
): Promise<Later | { readonly refused: string } | null> {
  const { org_id, id: approval_id, product_id } = row;
  if (session_id === null || product_id === null) return null;
  const wasPressed = await ctx.inOrg(org_id, async (call) => {
    const before = await endOf(call.trx, org_id, session_id, approval_id);
    // On the open web the key of a write is its page and its fields, and not the item.
    return (
      (before !== null && before.is !== 'not_sent') || asksWhetherSent(contextFor(call, ctx), session_id)
    );
  });
  if (wasPressed) return null;
  const asked = await ask(ctx, row);
  if ('later' in asked || 'refused' in asked) return asked;
  if ('end' in asked) return null;
  const started = await startOnce(ctx, {
    agent_type: 'operator',
    org_id,
    product_id,
    ...(row.venue_id === null ? {} : { venue_id: row.venue_id }),
    mode: row.account_id === null ? 'open_web' : 'signed_in',
    trigger: 'schedule',
    key: `${keyOf(approval_id)}:${tries}`,
    brief: {
      session_id,
      goal: goalOf(row),
      approval_id,
      payload: row.payload,
      ...(row.task_id === null ? {} : { task_id: row.task_id }),
      ...(row.venue_id === null ? {} : { venue_id: row.venue_id }),
    },
  });
  if ('waits' in started) return started.waits;
  if ('refused' in started) return started;
  await ctx.inOrg(org_id, ({ trx }) =>
    trx
      .updateTable('approvals')
      .set({ refused_at: null, refused_reason: null })
      .where('org_id', '=', org_id)
      .where('id', '=', approval_id)
      .where('state', '=', 'approved')
      .where('sending_since', 'is', null)
      // What that Operator met since then stands.
      .where('refused_at', '<=', row.refused_at)
      .execute(),
  );
  return later(new Date(ctx.clock.now().getTime() + minute), 'An Operator goes on after the hand-off');
}

type Asked = { readonly go: true } | { readonly refused: string } | { readonly end: true } | Later;

/** Whether it may leave now. It marks nothing: the write does that, once the form is filled in. */
async function ask(ctx: JobContext, row: ApprovalRow): Promise<Asked> {
  return ctx.inOrg(row.org_id, async (call): Promise<Asked> => {
    const desk = deskFor(call, ctx.ports.machines, ctx.hard);
    const stored = row.payload as ReleasePayload;
    let payload = stored;
    let refused: string | null = null;
    // The write that an Operator asked for is its own payload, and `browser.act` builds it from the page.
    if (row.operation !== 'browser.act') {
      try {
        payload = await buildAgain(contextFor(call, ctx), row);
      } catch (error) {
        if (!(error instanceof RefusedError)) throw error;
        refused = error.message;
      }
    }
    const leave = await mayLeave(desk, { approval_id: row.id, payload });
    if (leave.outcome === 'later') return later(leave.at, leave.reason);
    if (leave.outcome === 'held') return later(new Date(ctx.now.getTime() + heldMs), leave.reason);
    if (leave.outcome !== 'go') return { end: true };
    return refused === null ? { go: true } : { refused };
  });
}

function goalOf({ operation, payload }: ApprovalRow): string {
  if (operation === 'browser.act') {
    const { address } = payload as { address: string };
    return `The approved write at ${address} is submitted once, exactly as it stands`;
  }
  if (operation.startsWith('store.')) {
    return 'The console shows the experiment as the approved payload has it: started, or stopped';
  }
  const { venue, action, answers_url } = payload as unknown as TextPayload;
  const where = answers_url ?? venue.community ?? networkName(venue.network);
  return `The approved ${action.replaceAll('_', ' ')} is submitted once at ${where}, and its address is known`;
}

export async function sendByBrowser(
  ctx: JobContext,
  { org_id, approval_id }: { readonly org_id: string; readonly approval_id: string },
): Promise<Later | undefined> {
  const works = await look(ctx, org_id, approval_id);
  if (works === null) return undefined;
  const { row, run, session } = works;
  if (row.state === 'used' && row.operation === 'store.experiment_start') {
    await ctx.inOrg(org_id, (call) => recordRunning(contextFor(call, ctx), row));
  }
  // Used, void or cancelled. One that is being sent is settled by the broker, which knows whether it left.
  if (row.state !== 'approved' || row.sending_since !== null) return undefined;
  const again = (because: string) => later(new Date(ctx.clock.now().getTime() + minute), because);
  if (run !== null && !run.is_over) return again('An Operator works on it');
  if (session === 'another') return again('Another session carries it out');
  if (works.asker_goes_on) return again('The Operator that asked for it goes on with it');
  // It was refused, by the broker or by this job, and stays with the person until `placement.send_retry` takes the
  // mark away. The task still goes to them where the broker alone marked it.
  if (session === 'ours' && works.is_held) return again('A person works in its session');
  if (session === 'ours' && works.is_returned) {
    const goes = await goOn(ctx, works);
    if (goes !== null && 'later' in goes) return goes;
    if (works.session_id !== null) await closeSession(ctx, org_id, works.session_id);
    if (goes !== null) {
      await handBack(ctx, row, goes.refused);
      return undefined;
    }
  }
  if (row.refused_at !== null) {
    await handBack(ctx, row, row.refused_reason ?? 'It could not be sent');
    return undefined;
  }
  // A run that ended since the item was last touched has not sent it. A new try by a person touches the item.
  const isOver = run?.finished_at != null && run.finished_at >= row.updated_at;
  if (row.product_id === null) {
    await handBack(ctx, row, 'It names no product, so no session is opened for it');
    return undefined;
  }
  if (!(run !== null && isOver)) {
    if (run !== null && works.session_id !== null) {
      await closeSession(ctx, org_id, works.session_id);
      return again('The session of the try before is closing');
    }
    const asked = await ask(ctx, row);
    if ('later' in asked) return asked;
    if ('end' in asked) return undefined;
    if ('refused' in asked) {
      await handBack(ctx, row, asked.refused);
      return undefined;
    }
  }
  const read = await readWithOperator(ctx, {
    org_id,
    product_id: row.product_id,
    account_id: row.account_id,
    ...(row.venue_id === null ? {} : { venue_id: row.venue_id }),
    ...(row.task_id === null ? {} : { task_id: row.task_id }),
    approval_id,
    payload: row.payload as Record<string, unknown>,
    goal: goalOf(row),
    // Each try has a session of its own, and the same try finds its own again.
    key: run !== null && isOver ? run.key : `${keyOf(approval_id)}:${works.tries}`,
  });
  if ('later' in read) return read;
  const now = await look(ctx, org_id, approval_id);
  // The run ended, and the session waits for a person: what comes of it is seen when they hand it back.
  if (now?.session === 'ours' && now.is_held) return again('A person works in its session');
  if (now?.session === 'ours' && now.session_id !== null) await closeSession(ctx, org_id, now.session_id);
  if (now?.row.state === 'used' && row.operation === 'store.experiment_start') {
    const { row: used } = now;
    await ctx.inOrg(org_id, (call) => recordRunning(contextFor(call, ctx), used));
  }
  if (now === null || now.row.state !== 'approved' || now.row.sending_since !== null) return undefined;
  const reason = 'found' in read ? read.found.why : read.refused;
  await handBack(ctx, row, reason || 'The Operator ended without sending it');
  return undefined;
}
