/**
 * Reads Reddit's own keyword monitor as the member who is signed in there. Chapter 13 sections 4.1 and 4.2. It only
 * reads. A check that only a person can pass is a hand-off, tried again at most 3 times, and then it waits for a
 * person: the query says so, and is read again at its usual time.
 */
import { keepFound } from '@superseo/api/listening';
import { z } from 'zod';
import { UnreadableError } from '../collecting/index.ts';
import type { JobContext } from '../context.ts';
import { type AnyJob, defineJob, type Later, later } from '../define.ts';
import { skipBatch } from '../listening_jobs/failures.ts';
import { goalOf, understand } from '../listening_jobs/monitor.ts';
import { endPoll, hour, openPoll, type Poll } from '../listening_jobs/polls.ts';
import { handOver } from '../listening_jobs/scoring.ts';
import { isLater, type OperatorFound, readWithOperator } from '../reading/index.ts';

const kind = 'listen.keyword_monitor';
/** Each reading is a browser session of a member's account. */
const every = 6 * hour;
const triesMost = 3;
/** A person who could not take the hand-off within its hour may come some hours later. */
const afterLapseMs = 4 * hour;
/** So long a reading waits for a switch, or for an account that is busy. */
const waitsMostMs = 48 * hour;

/** How the run of an Operator and its session ended. A session that was left open is closed: an account has one. */
async function endOf(ctx: JobContext, org_id: string, run_id: string) {
  const end = await ctx.inOrg(org_id, async ({ trx }) => {
    const run = await trx
      .selectFrom('runs')
      .select('finished_at')
      .where('org_id', '=', org_id)
      .where('id', '=', run_id)
      .executeTakeFirst();
    const job = await trx
      .selectFrom('run_content')
      .select('content')
      .where('org_id', '=', org_id)
      .where('run_id', '=', run_id)
      .where('kind', '=', 'job')
      .where('is_shadow', '=', false)
      .orderBy('created_at')
      .limit(1)
      .executeTakeFirst();
    const brief = z
      .object({ request: z.object({ brief: z.object({ session_id: z.uuid() }) }) })
      .safeParse(job?.content);
    const session = brief.success
      ? await trx
          .selectFrom('browser_sessions')
          .select(['id', 'state', 'end_reason', 'ended_at'])
          .where('org_id', '=', org_id)
          .where('id', '=', brief.data.request.brief.session_id)
          .executeTakeFirst()
      : undefined;
    return { session, at: session?.ended_at ?? run?.finished_at ?? null };
  });
  const { session } = end;
  if (session !== undefined && ['queued', 'starting', 'running'].includes(session.state)) {
    const answer = await ctx.routes.asSystem({ org_id, kind }, 'browser.session_close', {
      session_id: session.id,
      note: 'Its Operator had ended',
    });
    if (answer.status === 'refused') ctx.log.info({ run_id }, 'The session of an Operator is not closed');
  }
  return end;
}

/** One reading, over the tries of its hand-off. `failed` is the health of the query. */
async function readMonitor(
  ctx: JobContext,
  { org_id, query }: Poll,
  account_id: string,
  round: Date,
): Promise<{ found: OperatorFound } | { failed: string } | Later> {
  for (let n = 1; ; n += 1) {
    const got = await readWithOperator(ctx, {
      org_id,
      product_id: query.product_id,
      account_id,
      venue_id: query.entry.id,
      goal: goalOf(query.text, query.entry.community),
      key: `${kind}:${query.id}:${round.toISOString()}:${n}`,
    });
    if (isLater(got)) {
      const isOld = ctx.clock.now().getTime() - round.getTime() >= waitsMostMs;
      return isOld ? { failed: got.because } : got;
    }
    if (got.run_id === null) return { failed: 'refused' in got ? got.refused : 'No Operator started' };
    const { session, at } = await endOf(ctx, org_id, got.run_id);
    if ('found' in got && got.found.outcome === 'goal_met') return got;
    const isLapsed = session?.end_reason === 'handoff_lapsed' || session?.end_reason === 'person_idle';
    if (session?.end_reason === 'signed_out')
      return { failed: 'The account is signed out of Reddit. A person signs in first.' };
    if (!isLapsed && !('found' in got && got.found.outcome === 'needs_person'))
      return { failed: 'found' in got ? got.found.why : got.refused };
    if (n === triesMost)
      return { failed: `Nobody took the hand-off, ${triesMost} times. It waits for a person.` };
    const again = new Date((at ?? ctx.clock.now()).getTime() + afterLapseMs);
    if (again > ctx.clock.now()) return later(again, 'Nobody took the hand-off');
  }
}

export default defineJob({
  kind,
  payload: z.object({ org_id: z.uuid(), listening_query_id: z.uuid(), account_id: z.uuid() }),
  async run(ctx, payload) {
    const { org_id, listening_query_id, account_id } = payload;
    const poll = await openPoll(ctx, payload, 'monitor');
    if (poll === null) return undefined;
    const { query, part } = poll;
    const next = (from: Date) => new Date(from.getTime() + every);
    const now = ctx.clock.now();
    if (part.round !== null || poll.is_due) {
      if (poll.is_shut || poll.route !== 'browser' || query.network !== 'reddit') {
        await ctx.inOrg(org_id, (call) =>
          endPoll(call, query.id, 'monitor', {
            next_at: next(now),
            round: null,
            error: null,
            is_read: false,
          }),
        );
        return undefined;
      }
      const round = part.round === null ? now : new Date(part.round);
      const got = await readMonitor(ctx, poll, account_id, round);
      if (isLater(got)) {
        // The reading goes on under its own round, and the sweep has nothing to wake it for before that.
        await ctx.inOrg(org_id, (call) =>
          endPoll(call, query.id, 'monitor', { next_at: next(got.later), round, is_read: false }),
        );
        return got;
      }
      const done = ctx.clock.now();
      const read = 'failed' in got ? { wrong: got.failed } : understand(got.found.value, done);
      await ctx.inOrg(org_id, async (call) => {
        const isRead = !('wrong' in read);
        if (isRead) await keepFound(call, query, read);
        await endPoll(call, query.id, 'monitor', {
          next_at: next(done),
          round: null,
          error: isRead ? null : read.wrong,
          is_read: true,
          ...(isRead ? { since: round } : {}),
        });
      });
      // The words of the run are kept with it, and the reading failed with its reason.
      if ('wrong' in read && !('failed' in got)) throw new UnreadableError(read.wrong);
      if ('wrong' in read) return undefined;
    }
    if (poll.is_shut) return undefined;
    const handed = await handOver(ctx, {
      org_id,
      product_id: query.product_id,
      of: { listening_query_id },
    });
    if ('waits' in handed) return handed.waits;
    return 'refused' in handed ? later(new Date(now.getTime() + hour), handed.refused) : undefined;
  },
  gaveUp: (ctx, payload, error) => skipBatch(ctx, payload, 'monitor', () => every, error),
}) satisfies AnyJob;
