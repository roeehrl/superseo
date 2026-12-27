/**
 * The hits of search crawlers and of the fetchers of assistants on a site, from the logs of its CDN. Daily. Chapter 04
 * section 5, chapter 10 section 4.4, chapter 15 sections 4.2 and 7.2.
 *
 * The CDN keeps 31 days. Today is not over when it is read, so its value is provisional and the next run reads it
 * again as yesterday. A day without a hit is zero, and one that the logs no longer have or gave in part is missing.
 *
 * The answer of the CDN holds the address of each visitor, which may be a person who only says to be a crawler. So the
 * raw answer is not kept: the raw file of a run is what the adapter made of it, with counts and without an address.
 */
import { addDays } from '../api.ts';
import { type CollectorRun, collectNumbers, UnreadableError } from '../collecting/index.ts';
import { type Hits, hitPoints, hitsMetric, hitsShape, hostsOf } from '../report_numbers_jobs/hits.ts';
import { createOwnRaw, type OwnRaw } from '../report_numbers_jobs/raw.ts';
import { type Kept, keptOf, type Subject } from '../report_numbers_jobs/splits.ts';

const provider = 'cdn_logs';
const address = 'https://api.cloudflare.com/client/v4/graphql';
/** What the CDN keeps, and the most that is asked at a time. */
const mostDays = 31;

const subjectOf = ({ source }: CollectorRun): Subject => ({ dimension: 'zone', name: source.target });

async function readDays(
  run: CollectorRun,
  raw: OwnRaw,
  days: { readonly since: string; readonly until: string },
  host: string | null,
): Promise<Hits> {
  const args = { zone: run.source.target, ...days, ...(host === null ? {} : { host }) };
  const { answer } = await run.ctx.ports.connectors.host.read(run.org_id, {
    provider,
    connection_id: run.connection?.id ?? null,
    method: 'hits',
    args,
    keep_raw: false,
    signal: run.ctx.signal,
  });
  await raw.put({ url: address, body: args }, answer);
  const read = hitsShape.safeParse(answer);
  if (!read.success) throw new UnreadableError('The answer of the logs has another form than expected');
  const { since, until } = days;
  if (!read.data.truncated) return read.data;
  // More came in one minute than the CDN gives. Only the day of it is lost.
  if (since === until) return { ...read.data, hits: [], days: [] };
  const each: Hits[] = [];
  for (let day = since; day <= until; day = addDays(day, 1)) {
    each.push(await readDays(run, raw, { since: day, until: day }, host));
  }
  return {
    hits: each.flatMap(({ hits }) => hits),
    days: each.flatMap((one) => one.days),
    truncated: true,
  };
}

interface Answer {
  readonly answers: readonly Hits[];
  readonly kept: readonly Kept[];
}

export default collectNumbers<Answer>({
  kind: 'collect.site_logs',
  async read(run) {
    const { to } = run.days;
    const oldest = addDays(to, 1 - mostDays);
    const { from } = run.days;
    const since = from === null || from < oldest ? oldest : from;
    const which = { metrics: [hitsMetric], source: provider, subject: subjectOf(run) };
    const { hosts, kept } = await run.ctx.inOrg(run.org_id, async (call) => ({
      hosts: await hostsOf(call, run),
      kept: await keptOf(call, run, which, { from: since, to }),
    }));
    const raw = createOwnRaw(run, provider, 'hits');
    try {
      const answers: Hits[] = [];
      for (const host of hosts.length === 0 ? [null] : hosts) {
        answers.push(await readDays(run, raw, { since, until: to }, host));
      }
      return { answers, kept };
    } finally {
      await raw.finish();
    }
  },
  points: ({ answers, kept }, run) => hitPoints(subjectOf(run), answers, kept, run.days.to),
});
