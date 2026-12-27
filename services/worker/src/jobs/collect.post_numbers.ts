/**
 * What X counts under a post of the organization, each day for 30 days. Chapter 13 section 4.3, chapter 15 section
 * 7.6. X takes money for each read, so a day whose numbers are written is not asked for again.
 */
import { sql } from 'kysely';
import { z } from 'zod';
import type { JobContext } from '../context.ts';
import { type AnyJob, defineJob, type Later } from '../define.ts';
import { asksOf, orWait } from '../github_jobs/reading.ts';
import { type Numbers, readerFor } from '../placements_jobs/networks.ts';
import { reactionsOf, writeNumbers } from '../placements_jobs/numbers.ts';

interface Payload {
  readonly org_id: string;
  readonly placement_id: string;
}

const count = z.number().nullish();
const numbersShape = z
  .object({ likes: count, replies: count, reposts: count, quotes: count, impressions: count })
  .nullable();

async function readNumbers(ctx: JobContext, { org_id, placement_id }: Payload): Promise<Later | undefined> {
  const today = ctx.now.toISOString().slice(0, 10);
  const found = await ctx.inOrg(org_id, async ({ trx }) => {
    const row = await trx
      .selectFrom('placements')
      .innerJoin('venues', 'venues.id', 'placements.venue_id')
      .select([
        'placements.product_id',
        'placements.account_id',
        'placements.provider_ref',
        'placements.url',
        'venues.network',
        sql<boolean>`exists (select from metric_snapshots s where s.org_id = placements.org_id
          and s.metric_key = 'placement.reactions' and s.day = ${today}::date
          and s.dimensions ->> 'placement' = placements.id::text)`.as('is_read'),
      ])
      .where('placements.org_id', '=', org_id)
      .where('placements.id', '=', placement_id)
      .where('placements.state', 'in', ['recorded', 'live'])
      .executeTakeFirst();
    return row === undefined
      ? null
      : { ...row, reader: await readerFor(trx, org_id, row.network, row.account_id) };
  });
  if (found === null || found.is_read) return undefined;
  const { reader, url, provider_ref } = found;
  const post_id = provider_ref ?? /\/status(?:es)?\/(\d+)/.exec(url)?.[1];
  if (found.network !== 'x' || reader === null || post_id === undefined) {
    ctx.log.info({ placement_id }, 'No connection reads the numbers of this post');
    return undefined;
  }
  const read = await asksOf(ctx, org_id, reader).ask('post_numbers', { post_id }, numbersShape);
  await ctx.inOrg(org_id, async (call) => {
    if (read === null) {
      // Whether it is gone is the check's to say, which looks twice.
      await call.enqueue({
        kind: 'placement.check_live',
        payload: { placement_id },
        key: `placement.check_live:${placement_id}`,
      });
      return;
    }
    const all = {
      likes: read.likes,
      comments: read.replies,
      reposts: read.reposts,
      quotes: read.quotes,
      views: read.impressions,
    };
    const shown = Object.fromEntries(Object.entries(all).filter(([, value]) => value != null)) as Numbers;
    await writeNumbers(
      call,
      { product_id: found.product_id, kind: 'collect.post_numbers', provider: 'x' },
      reactionsOf(placement_id, shown),
    );
  });
  return undefined;
}

const job: AnyJob = defineJob({
  kind: 'collect.post_numbers',
  payload: z.object({ org_id: z.uuid(), placement_id: z.uuid() }),
  run: (ctx, payload) => orWait(ctx, () => readNumbers(ctx, payload)),
  async gaveUp(ctx, { org_id, placement_id }, error) {
    ctx.log.warn(
      { alert: 'collector_missed_day', level_of_alert: 'warn', org_id, placement_id, error: String(error) },
      'The post numbers could not be read today',
    );
  },
});
export default job;
