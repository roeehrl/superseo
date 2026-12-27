/**
 * The hits of search crawlers and of the fetchers of assistants on a site, from the logs of its CDN. Daily. Chapter 04
 * section 5, chapter 10 section 4.4, chapter 15 sections 4.2 and 7.2.
 *
 * The CDN keeps 31 days. Today is not over when it is read, so its value is provisional and the next run reads it
 * again as yesterday. A day without a hit is zero, and one that the logs no longer have or gave in part is missing: it is
 * marked as a gap, and what was kept of it in the morning is taken back.
 *
 * The answer of the CDN holds the address of each visitor, which may be a person who only says to be a crawler. So the
 * raw answer is not kept: the raw file of a run is what the adapter made of it, with counts and without an address.
 */
import { addDays } from '../api.ts';
import { annotate, type CollectorRun, collectNumbers, UnreadableError } from '../collecting/index.ts';
import { GiveUpError } from '../define.ts';
import {
  doorsOf,
  type Hits,
  hitPoints,
  hitsMetric,
  hitsShape,
  reachOf,
  stoppedOf,
  stretchesOf,
} from '../report_numbers_jobs/hits.ts';
import { createOwnRaw, type OwnRaw } from '../report_numbers_jobs/raw.ts';
import { type Kept, keptOf, type Subject } from '../report_numbers_jobs/splits.ts';
import { keepFinding } from '../report_numbers_jobs/store_findings.ts';
import { putSettings } from '../search_numbers_jobs/rows.ts';

const kind = 'collect.site_logs';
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
  if (!read.data.truncated) return { ...read.data, cut: [] };
  // More came in one minute than the CDN gives. Only the day of it is lost.
  if (since === until) return { ...read.data, hits: [], days: [], cut: [since] };
  const each: Hits[] = [];
  for (let day = since; day <= until; day = addDays(day, 1)) {
    each.push(await readDays(run, raw, { since: day, until: day }, host));
  }
  return {
    hits: each.flatMap(({ hits }) => hits),
    days: each.flatMap((one) => one.days),
    cut: each.flatMap((one) => one.cut),
    truncated: true,
  };
}

/** Hits of a zone that nobody can say to be the product's are not counted as its own. */
const notOwn = (zone: string | null) =>
  new GiveUpError(
    `No site of this product is in ${zone === null ? 'this zone' : `the zone ${zone}`}, so nobody can say which hits are its own. Add the address of its site there to the sources of the product, or read another zone`,
  );

interface Answer {
  /** The name of the zone, where the connection gave it. */
  readonly zone: string | null;
  readonly answers: readonly Hits[];
  readonly kept: readonly Kept[];
}

export default collectNumbers<Answer>({
  kind,
  async read(run) {
    const { to } = run.days;
    const oldest = addDays(to, 1 - mostDays);
    const { from } = run.days;
    const since = from === null || from < oldest ? oldest : from;
    const which = { metrics: [hitsMetric], source: provider, subject: subjectOf(run) };
    const { reach, kept } = await run.ctx.inOrg(run.org_id, async (call) => ({
      reach: await reachOf(call, run),
      kept: await keptOf(call, run, which, { from: since, to }),
    }));
    if (reach.of === 'nobody') throw notOwn(reach.zone);
    const raw = createOwnRaw(run, provider, 'hits');
    try {
      const answers: Hits[] = [];
      for (const host of reach.of === 'zone' ? [null] : reach.hosts) {
        answers.push(await readDays(run, raw, { since, until: to }, host));
      }
      return { zone: reach.zone, answers, kept };
    } finally {
      await raw.finish();
    }
  },
  points: ({ answers, kept }, run) => hitPoints(subjectOf(run), answers, kept, run.days.to),
  async also(call, { zone, answers }, run) {
    const { to } = run.days;
    // Today is read again tomorrow, and is lost only when it does not come whole then.
    for (const { from, to: end } of stretchesOf(
      answers.flatMap(({ cut }) => cut).filter((day) => day < to),
    )) {
      await annotate(call, {
        product_id: run.product_id,
        kind: 'gap',
        subject: hitsMetric,
        starts_on: from,
        ends_on: end,
        source: kind,
        note: 'More came in one minute than the CDN gives, so the hits of the day are not known',
      });
    }
    const agents = stoppedOf(answers);
    await putSettings(call, run.source.id, {
      stopped: { to, agents: agents.filter((one) => one.stopped > 0) },
    });
    const doors = doorsOf(agents);
    if (doors === null) return;
    // The zone is what is named: a firewall stands before all of it.
    const address = zone === null ? run.source.target : `https://${zone}/`;
    await keepFinding(call, run, { engine: 'answers', address }, doors);
  },
});
