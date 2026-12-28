/**
 * Reads the first page of Google's results for one tracked query. Chapter 09 sections 4, 7 and 12, chapter 15
 * section 8.2. The page is read in the open-web browser, with no sign-in: a challenge there is a failed reading, and
 * only the third in a row is handed to a person.
 */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { z } from 'zod';
import { type AnyJob, defineJob, GiveUpError, later } from '../define.ts';
import { isLater, readWhole, type SessionEnd, withSession } from '../reading/index.ts';
import type { FailedReason } from '../sampling/index.ts';
import {
  isAsAsked,
  isOwn,
  keepFailure,
  keepReading,
  type Reading,
  readResults,
  resultsAddress,
  resultsPageVersion,
  standingOf,
  trackedQuery,
} from '../sampling/index.ts';

const kind = 'sample.web_search';
/** The place of the rulebook that is this page: its hosts, and how many of its pages are opened in an hour. */
const place = 'ai_overviews';
const triesMost = 3;
const tryAgainAfterMs = 4 * 3_600_000;
const challengesBeforePerson = 2;
const windowDays = 14;

type OrgCall = PortCall<Trx>;

/** The sites of the product. A page on any of them is one of its own. */
const sitesOf = async ({ trx, orgId }: OrgCall, productId: string): Promise<string[]> => {
  const rows = await trx
    .selectFrom('product_sources')
    .select('url')
    .where('org_id', '=', orgId)
    .where('product_id', '=', productId)
    .where('kind', '=', 'site')
    .where('removed_at', 'is', null)
    .where('url', 'is not', null)
    .execute();
  return rows.flatMap(({ url }) => url ?? []);
};

/** Whether the last results pages of the organization were all challenged, however many queries they were of. */
const isThirdChallenge = async ({ trx, orgId }: OrgCall): Promise<boolean> => {
  const last = await trx
    .selectFrom('samples')
    .select('failed_reason')
    .where('org_id', '=', orgId)
    .where('kind', '=', 'web_rank')
    .where('state', 'in', ['ok', 'failed'])
    .orderBy('sampled_at', 'desc')
    .orderBy('id', 'desc')
    .limit(challengesBeforePerson)
    .execute();
  return (
    last.length === challengesBeforePerson &&
    last.every(({ failed_reason }) => failed_reason === 'challenged')
  );
};

/**
 * Where Search Console says that the average position went: that of the last two weeks beside the two weeks before
 * the reading that this one differs from. Less than one place is no direction.
 */
async function movedBySearchConsole(
  { trx, orgId, clock }: OrgCall,
  productId: string,
  text: string,
  since: Date,
) {
  const { rows } = await sql<{ before: number | null; now: number | null }>`
    select sum(position * impressions) filter (where date < ${since}::timestamptz::date)
        / nullif(sum(impressions) filter (where date < ${since}::timestamptz::date), 0) as before,
      sum(position * impressions) filter (where date >= ${since}::timestamptz::date)
        / nullif(sum(impressions) filter (where date >= ${since}::timestamptz::date), 0) as now
    from search_rows
    where org_id = ${orgId} and product_id = ${productId} and source = 'search_console' and scope = 'overall'
      and search_type = 'web' and lower(query) = ${text.toLowerCase()} and position is not null
      and date >= ${since}::timestamptz::date - ${windowDays}::integer
      and (date < ${since}::timestamptz::date or date >= ${clock.now()}::timestamptz::date - ${windowDays}::integer)`.execute(
    trx,
  );
  const { before = null, now = null } = rows[0] ?? {};
  if (before === null || now === null || Math.abs(Number(before) - Number(now)) < 1) return null;
  return Number(now) < Number(before) ? 'up' : 'down';
}

type Seen =
  | {
      readonly reading: Reading;
      readonly raw: string;
      readonly screenshot_key: string;
      readonly session_id: string;
    }
  | { readonly failed: FailedReason; readonly session_id: string | null };

const failedBecause = ({ reason, session_id, detail }: SessionEnd): Seen => {
  // The rulebook closes the page, and no later try changes that.
  if (reason === 'not_allowed') throw new GiveUpError(detail);
  return { failed: reason === 'nobody_came' ? 'challenged' : 'timeout', session_id };
};

const job: AnyJob = defineJob({
  kind,
  payload: z.object({ org_id: z.uuid(), tracked_query_id: z.uuid() }),
  holds: { browser: true },
  async run(ctx, { org_id, tracked_query_id }) {
    const about = await ctx.inOrg(org_id, async (call) => {
      const query = await trackedQuery(call, tracked_query_id);
      if (query === null || query.source_id !== null) return null;
      const venue = await call.trx
        .selectFrom('venues')
        .select('id')
        .where('network', '=', place)
        .executeTakeFirst();
      return {
        query,
        sites: await sitesOf(call, query.product_id),
        venue_id: venue?.id ?? null,
        asks_person: await isThirdChallenge(call),
        ...(await standingOf(call, query)),
      };
    });
    if (about === null || about.is_read) return undefined;
    const { query, sites, venue_id, asks_person, last_try_id, failed_tries } = about;
    if (sites.length === 0) {
      ctx.log.info({ org_id, tracked_query_id }, 'The product has no site that could be on the page');
      return undefined;
    }
    if (venue_id === null) throw new GiveUpError(`The rulebook has no place ${place}`);

    const { language, country } = query.setting;
    const asked = { text: query.text, language, country };
    // The browser of the platform is that of a desk. Another device would be another page.
    const opened =
      query.setting.device !== 'desktop'
        ? { done: { failed: 'setting_mismatch', session_id: null } as Seen }
        : await withSession(
            ctx,
            {
              org_id,
              product_id: query.product_id,
              account_id: null,
              venue_id,
              goal: `Read the first page of results for "${query.text}"`,
              key: `${kind}:${query.id}:${last_try_id ?? 'first'}`,
            },
            async (session): Promise<Seen> => {
              const session_id = session.id;
              const first = await session.read({ kind: 'open', address: resultsAddress(asked) });
              if (first.wall !== null) {
                if (asks_person && first.wall === 'captcha') {
                  await session.askPerson({
                    reason: 'captcha',
                    detail:
                      'The results page of Google asks whether a person is there, for the third time in a row.',
                    address: first.url,
                  });
                }
                return { failed: 'challenged', session_id };
              }
              const isAsked = isAsAsked(first.url, asked);
              const page = isAsked ? await readWhole(session, first) : first;
              const read = isAsked ? readResults(page.text, language) : null;
              if (read === null)
                return { failed: isAsked ? 'interface_changed' : 'setting_mismatch', session_id };
              const at = read.results.findIndex(({ url }) => isOwn(url, sites));
              return {
                reading: {
                  position: at === -1 ? null : at + 1,
                  result_url: read.results[at]?.url ?? null,
                  ai_overview_shown: read.ai_overview_shown,
                },
                raw: page.text,
                screenshot_key: await session.capture('results'),
                session_id,
              };
            },
          );
    if (isLater(opened)) return opened;
    const seen = 'ended' in opened ? failedBecause(opened.ended) : opened.done;

    const how = {
      read_at: ctx.clock.now(),
      adapter_version: resultsPageVersion,
      session_id: seen.session_id,
    };
    if ('failed' in seen) {
      await ctx.inOrg(org_id, (call) => keepFailure(call, ctx, query, how, seen.failed));
      ctx.log.warn({ org_id, tracked_query_id, reason: seen.failed }, 'A results page gave no reading');
      // A setting that no browser here has is not there in four hours either.
      const isOver = seen.failed === 'setting_mismatch' || failed_tries + 1 >= triesMost;
      return isOver
        ? undefined
        : later(new Date(ctx.clock.now().getTime() + tryAgainAfterMs), 'The results page gave no reading');
    }
    const { reading, raw, screenshot_key, session_id } = seen;
    const tree_key = `${screenshot_key.slice(0, screenshot_key.lastIndexOf('/'))}/results.txt`;
    await ctx.ports.files.put({
      key: tree_key,
      body: Buffer.from(raw),
      content_type: 'text/plain; charset=utf-8',
    });
    await ctx.inOrg(org_id, (call) =>
      keepReading(call, ctx, kind, {
        query,
        reading,
        how: { ...how, session_id, tree_key, screenshot_key },
        moved: (since) => movedBySearchConsole(call, query.product_id, query.text, since),
      }),
    );
    return undefined;
  },
});
export default job;
