/**
 * How found conversations come to the Listener, and what code says of each before a model reads it. Chapter 13
 * section 5.1, steps 2, 4 and 5, and chapter 22 section 8.
 */

import { freshnessAt } from '@superseo/api/listening';
import { RefusedError } from '@superseo/api-contract/ops';
import { type JsonArray, json } from '@superseo/db';
import { sql } from 'kysely';
import { startInCall } from '../agent_runs/index.ts';
import type { JobContext } from '../context.ts';
import { type Later, later } from '../define.ts';
import { minute } from './polls.ts';
import { contextRisks } from './risks.ts';

/** The most that one run is given (22 section 8). */
export const batchMost = 50;
/** Of all the texts of one run, so that a batch of long threads is read inside its budget. */
const lettersMost = 100_000;

export type HandedOver =
  | { readonly started: number }
  /** An agents switch holds it: the same conversations are handed over later. */
  | { readonly waits: Later }
  /** The budget for agents is used up. The conversations stay as they are, without a score. */
  | { readonly refused: string };

interface Which {
  readonly org_id: string;
  readonly product_id: string;
  /** What one query found. Or one conversation, and with it the others of the product that wait for a score. */
  readonly of: { readonly listening_query_id: string } | { readonly opportunity_id: string };
}

/**
 * Starts a run of the Listener for the conversations that none was started for, up to 50 in each. The run and the
 * mark on its conversations are one transaction, so a second try starts no second one.
 */
export async function handOver(ctx: JobContext, { org_id, product_id, of }: Which): Promise<HandedOver> {
  const one = 'opportunity_id' in of ? of.opportunity_id : '';
  let started = 0;
  for (;;) {
    let count: number;
    try {
      count = await ctx.inOrg(org_id, async (call) => {
        const { trx } = call;
        await sql`select pg_advisory_xact_lock(hashtext('listener.handOver'), hashtext(${product_id}))`.execute(
          trx,
        );
        const now = call.clock.now();
        const rows = await trx
          .selectFrom('opportunities')
          .selectAll()
          .where('org_id', '=', org_id)
          .where('product_id', '=', product_id)
          .where('state', '=', 'new')
          .where('scored_at', 'is', null)
          .where('scored_run_id', 'is', null)
          .where((eb) => eb.or([eb('title', '!=', ''), eb('extract', '!=', '')]))
          .$if('listening_query_id' in of, (query) =>
            query
              .where('listening_query_id', '=', 'listening_query_id' in of ? of.listening_query_id : '')
              // One that a member added is scored also when it is old.
              .where((eb) => eb.or([eb('stale_at', 'is', null), eb('stale_at', '>', now)])),
          )
          .$if('opportunity_id' in of, (query) =>
            query
              .where((eb) =>
                eb.or([
                  eb('id', '=', one),
                  // A batch that a run left without scores comes back as one job for each, and is one run again.
                  eb.and([
                    eb('origin', '!=', 'reply'),
                    eb('extract', '!=', ''),
                    eb.or([eb('stale_at', 'is', null), eb('stale_at', '>', now)]),
                  ]),
                ]),
              )
              .orderBy((eb) => eb('id', '=', one), 'desc'),
          )
          .orderBy('posted_at', (order) => order.desc().nullsLast())
          .orderBy('id')
          .limit(batchMost)
          .forUpdate()
          .skipLocked()
          .execute();
        const [first] = rows;
        if (first === undefined || ('opportunity_id' in of && first.id !== one)) return 0;
        const letters = Math.floor(lettersMost / rows.length);
        const candidates = [];
        for (const row of rows) {
          const { account_id, risks } = await contextRisks(ctx, call, row);
          const freshness = freshnessAt(row.posted_at ?? row.seen_at, row.stale_at, now);
          await trx
            .updateTable('opportunities')
            .set({ risks: json(risks as unknown as JsonArray), freshness })
            .where('org_id', '=', org_id)
            .where('id', '=', row.id)
            .execute();
          candidates.push({
            opportunity_id: row.id,
            venue_id: row.venue_id,
            url: row.url,
            title: row.title,
            text: row.extract.slice(0, letters),
            posted_at: row.posted_at?.toISOString() ?? null,
            read_at: row.seen_at.toISOString(),
            freshness,
            account_id,
            risks,
          });
        }
        const { run_id } = await startInCall(call, ctx.agents, {
          agent_type: 'listener',
          product_id,
          trigger: 'rule',
          // The mark on the row lets no second run start for it. A later try after a run without scores has to.
          key: `listener:${first.id}:${now.toISOString()}`,
          brief: { candidates },
        });
        await trx
          .updateTable('opportunities')
          .set({ scored_run_id: run_id })
          .where('org_id', '=', org_id)
          .where(
            'id',
            'in',
            rows.map(({ id }) => id),
          )
          .execute();
        return rows.length;
      });
    } catch (error) {
      if (!(error instanceof RefusedError)) throw error;
      if (error.refusal.reason === 'switch') {
        return { waits: later(new Date(ctx.clock.now().getTime() + 10 * minute), error.message) };
      }
      return { refused: error.message };
    }
    started += count;
    if (count < batchMost) return { started };
  }
}
