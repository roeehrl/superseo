/**
 * Closes a round, and works out what follows from its answers: the cited sources, the prompts whose pilot is over and
 * the shares. Chapter 10 sections 4.2, 5.1, 5.3 and 7. It runs again when an answer is read late, and then brings the
 * same figures up to date.
 */

import {
  type AnswerRow,
  answerRows,
  itemDimension,
  shareDifference,
  shareIn,
} from '@superseo/api/domain/metrics/answers';
import { addDays, localTime } from '@superseo/api/domain/release/zone';
import { type Mark, marksIn } from '@superseo/api/metrics';
import { answerSampling } from '@superseo/api-contract/manifest/metrics';
import { json } from '@superseo/db';
import { sql } from 'kysely';
import { type Point, writePoints } from '../collecting/points.ts';
import type { JobContext } from '../context.ts';
import { type Later, later } from '../define.ts';
import { contextFor } from '../operation-context.ts';
import {
  closesAtLatest,
  countRuns,
  failRuns,
  holdRound,
  hour,
  minute,
  type OrgCall,
  orgOf,
  type Round,
  retireReplaced,
  runsLeft,
} from './rounds.ts';
import { readSortingWorld, sortSource } from './sort.ts';

/** How long a round whose runs are over waits for the reader before it closes with what was read. */
const readerPatienceMs = 3 * hour;
const looksAgainMs = 15 * minute;
const batch = 200;

export async function closeRound(
  ctx: JobContext,
  { org_id, round_id }: { org_id: string; round_id: string },
): Promise<Later | undefined> {
  return await ctx.inOrg(org_id, async (call) => {
    const round = await holdRound(call, round_id);
    if (round === undefined || round.state === 'planned' || round.state === 'skipped') return undefined;
    const wait = round.state === 'open' ? await endRound(ctx, call, round) : undefined;
    if (wait === 'goes_on') return undefined;
    if (wait !== undefined) return wait;
    const now = await holdRound(call, round_id);
    if (now === undefined) return undefined;
    const { read, failed, planned, cost_micros } = await countRuns(call, round.id);
    await call.trx
      .updateTable('sample_rounds')
      .set({ read, failed, planned, cost_micros })
      .where('org_id', '=', org_id)
      .where('id', '=', round.id)
      .execute();
    // A version that a newer one replaced while this round went on is asked no more.
    await retireReplaced(call, ctx, now.prompt_set_id);
    await foldSources(call, round, now);
    if (now.state === 'closed' && now.trigger === 'schedule') {
      await endPilots(ctx, call, round);
      await writeShares(ctx, call, now);
      await writeAnswersInsights(ctx, call, now);
    }
    return undefined;
  });
}

async function endRound(
  ctx: JobContext,
  call: OrgCall,
  round: Round,
): Promise<Later | 'goes_on' | undefined> {
  const now = call.clock.now();
  const isLast = closesAtLatest(round) <= now;
  const { left, unread, last_asked_at } = await countRuns(call, round.id);
  if (!isLast) {
    // The last run of it queues this job again.
    if (left > 0) return 'goes_on';
    const until = (last_asked_at ?? now).getTime() + readerPatienceMs;
    if (unread > 0 && until > now.getTime()) {
      const next = Math.min(now.getTime() + looksAgainMs, until, closesAtLatest(round).getTime());
      return later(new Date(next), 'Its answers are being read');
    }
  }
  await failRuns(call, ctx, await runsLeft(call, round.id), 'timeout');
  const { planned, read, failed, cost_micros } = await countRuns(call, round.id);
  await ctx.ports.machines.transition(call, {
    table: 'sample_rounds',
    id: round.id,
    to: 'closed',
    set: { planned, read, failed, cost_micros },
  });
  return undefined;
}

/** Each page that the answers cite is one source of the product. The ones that many answers cite are read. */
async function foldSources(call: OrgCall, round: Round, now: Round): Promise<void> {
  const org_id = orgOf(call);
  const { rows: fresh } = await sql<{ url: string; host: string; title: string }>`
    select c.url, min(c.host) as host, (array_agg(c.title order by length(c.title) desc))[1] as title
    from answer_citations c join samples s on s.org_id = c.org_id and s.id = c.sample_id
      and s.sampled_at = c.sampled_at
    where c.org_id = ${org_id} and s.round_id = ${round.id} and c.cited_source_id is null
      and not exists (select from cited_sources o where o.org_id = c.org_id and o.product_id = c.product_id
        and o.url = c.url)
    group by c.url order by c.url`.execute(call.trx);
  if (fresh.length > 0) {
    const world = await readSortingWorld(
      call,
      round.product_id,
      fresh.map(({ url }) => url),
    );
    for (let at = 0; at < fresh.length; at += batch) {
      await call.trx
        .insertInto('cited_sources')
        .values(
          fresh.slice(at, at + batch).map(({ url, host, title }) => ({
            org_id,
            product_id: round.product_id,
            url,
            host,
            ...sortSource({ url, title }, world),
          })),
        )
        .onConflict((conflict) => conflict.columns(['org_id', 'product_id', 'url']).doNothing())
        .execute();
    }
  }
  await sql`
    update answer_citations c set cited_source_id = o.id from cited_sources o, samples s
    where c.org_id = ${org_id} and c.cited_source_id is null and o.org_id = c.org_id
      and o.product_id = c.product_id and o.url = c.url and s.org_id = c.org_id and s.id = c.sample_id
      and s.sampled_at = c.sampled_at and s.round_id = ${round.id}`.execute(call.trx);
  const { rows: often } = await sql<{ id: string }>`
    with own as (select id, sampled_at from samples where org_id = ${org_id} and round_id = ${round.id}
      and state = 'ok')
    select o.id from own join answer_citations c on c.org_id = ${org_id} and c.sample_id = own.id
        and c.sampled_at = own.sampled_at
      join cited_sources o on o.org_id = c.org_id and o.id = c.cited_source_id
    where o.checked_at is null or o.checked_at < ${now.opened_at ?? now.opens_at}
    group by o.id
    having count(distinct own.id) >= ${answerSampling.source_fetched_from_cited_share}::numeric
      * (select count(*) from own)
    order by o.id`.execute(call.trx);
  for (const { id } of often) {
    await call.enqueue({
      kind: 'sample.read_source',
      payload: { cited_source_id: id },
      key: `sample.read_source:${id}`,
    });
  }
}

/** A new prompt is in the headline once four rounds of the schedule have asked it. */
async function endPilots({ ports }: JobContext, call: OrgCall, round: Round): Promise<void> {
  const { rows } = await sql<{ id: string }>`
    select p.id from prompts p join samples s on s.org_id = p.org_id and s.prompt_id = p.id
      join sample_rounds r on r.org_id = s.org_id and r.id = s.round_id
    where p.org_id = ${orgOf(call)} and p.product_id = ${round.product_id} and p.state = 'pilot'
      and r.trigger = 'schedule' and r.state = 'closed'
    group by p.id having count(distinct r.id) >= ${answerSampling.pilot_rounds_before_headline}
    order by p.id`.execute(call.trx);
  for (const { id } of rows) await ports.machines.transition(call, { table: 'prompts', id, to: 'active' });
}

const plainMetrics = ['answers.named', 'answers.named_first', 'answers.cited', 'answers.no_search'] as const;

/** The shares of one country and place over the window, for each engine by itself and for the four assistants together. */
export function sharePoints(rows: readonly AnswerRow[], day: string): Point[] {
  const points: Point[] = [];
  const groups = new Map<string, { country: string; place: string; rows: AnswerRow[] }>();
  for (const row of rows) {
    const key = `${row.country}\0${row.place}`;
    const group = groups.get(key) ?? { country: row.country, place: row.place, rows: [] };
    group.rows.push(row);
    groups.set(key, group);
  }
  for (const { country, place, rows: own } of groups.values()) {
    for (const engine of [null, ...new Set(own.map((row) => row.engine))]) {
      const of = own.filter((row) => engine === null || row.engine === engine);
      const add = (metric: string, item: string, more: Readonly<Record<string, string>> = {}) => {
        const { value } = shareIn(own, metric, item, { engine, prompt: null });
        // Under its floor a share is counts alone, and those are read from the answers.
        if (value === null) return;
        const dimensions = {
          ...(country === '' ? {} : { country }),
          ...(place === '' ? {} : { place }),
          ...(engine === null ? {} : { engine }),
          ...more,
        };
        points.push({ metric, day, value: Number(value.toFixed(6)), dimensions });
      };
      for (const metric of plainMetrics) add(metric, '');
      for (const [metric, dimension] of Object.entries(itemDimension)) {
        const items = new Set(
          of.flatMap((row) => Object.keys(dimension === 'host' ? row.hosts : row.products)),
        );
        for (const item of [...items].sort()) add(metric, item, { [dimension]: item });
      }
    }
  }
  return points;
}

/**
 * The answers since the last new model of each engine. A new model starts a new baseline, and the two sides of its mark
 * are never in one figure: chapter 10 section 7.3. The marks come with the latest first.
 */
export function afterNewModels(
  rows: readonly AnswerRow[],
  marks: readonly Pick<Mark, 'kind' | 'subject' | 'starts_on'>[],
): AnswerRow[] {
  return rows.filter(({ engine, day }) => {
    const mark = marks.find(
      ({ kind, subject }) =>
        kind === answerSampling.new_model_annotation && (subject === '' || subject === engine),
    );
    return mark === undefined || day >= mark.starts_on;
  });
}

async function writeShares(ctx: JobContext, call: OrgCall, round: Round): Promise<void> {
  const org_id = orgOf(call);
  const { time_zone } = await call.trx
    .selectFrom('organizations')
    .select('time_zone')
    .where('id', '=', org_id)
    .executeTakeFirstOrThrow();
  const to = localTime(round.closed_at ?? call.clock.now(), time_zone).date;
  const days = { from: addDays(to, 1 - answerSampling.rounds_per_block * 7), to };
  const rows = await answerRows(call.trx, {
    orgId: org_id,
    timeZone: time_zone,
    days,
    productIds: [round.product_id],
  });
  const marks = (await marksIn(contextFor(call, ctx), days, round.product_id)).filter(
    ({ starts_on }) => starts_on >= days.from,
  );
  await writePoints(
    call,
    { product_id: round.product_id, kind: 'sample.answer', time_zone },
    sharePoints(afterNewModels(rows, marks), to),
  );
}

/**
 * Generates deterministic answers insights (`answer_gap`, `answer_moved`, `described_wrong`,
 * `source_lost`, `engine_changed`) when a scheduled sampling round closes (10 §5.7).
 */
async function writeAnswersInsights(ctx: JobContext, call: OrgCall, round: Round): Promise<void> {
  const org_id = orgOf(call);
  const { product_id } = round;
  const { time_zone } = await call.trx
    .selectFrom('organizations')
    .select('time_zone')
    .where('id', '=', org_id)
    .executeTakeFirstOrThrow();
  const to = localTime(round.closed_at ?? call.clock.now(), time_zone).date;
  const from = localTime(round.opened_at ?? round.opens_at, time_zone).date;

  const prev = await call.trx
    .selectFrom('sample_rounds')
    .select('id')
    .where('org_id', '=', org_id)
    .where('product_id', '=', product_id)
    .where('trigger', '=', 'schedule')
    .where('state', '=', 'closed')
    .where('id', '<>', round.id)
    .orderBy('closed_at', 'desc')
    .orderBy('id', 'desc')
    .limit(1)
    .executeTakeFirst();

  const candidates: {
    readonly kind: 'answer_gap' | 'answer_moved' | 'described_wrong' | 'source_lost' | 'engine_changed';
    readonly sentence: string;
    readonly confidence: 'measured' | 'fact';
    readonly confidence_reason: string;
    readonly evidence: readonly string[];
  }[] = [];

  const { rows: gapRows } = await sql<{ prompt_id: string; text: string; runs: number }>`
    select s.prompt_id, p.text, count(*)::int as runs
    from samples s
    join prompts p on p.org_id = s.org_id and p.id = s.prompt_id
    where s.org_id = ${org_id} and s.round_id = ${round.id} and s.state = 'ok' and s.named is not null
      and s.in_headline = true and s.interface = 'consumer'
      and p.kind <> 'brand'
    group by s.prompt_id, p.text
    having bool_and(not s.named)
    order by s.prompt_id
    limit 20
  `.execute(call.trx);
  for (const row of gapRows) {
    candidates.push({
      kind: 'answer_gap',
      sentence: `The product was not named in any answer to "${row.text}".`,
      confidence: 'measured',
      confidence_reason: 'Measured across completed answers in this round.',
      evidence: [`round:${round.id}`, `prompt:${row.prompt_id}`, `runs:${row.runs}`],
    });
  }

  const { rows: wrongRows } = await sql<{ sample_id: string; engine: string; described: string }>`
    select m.sample_id, s.engine, m.described
    from answer_mentions m
    join samples s on s.org_id = m.org_id and s.id = m.sample_id and s.sampled_at = m.sampled_at
    join named_products np on np.org_id = m.org_id and np.id = m.named_product_id
    where m.org_id = ${org_id} and s.round_id = ${round.id}
      and np.is_ours = true
      and m.described in ('wrong', 'mixed_up')
    order by m.sample_id
    limit 20
  `.execute(call.trx);
  for (const row of wrongRows) {
    candidates.push({
      kind: 'described_wrong',
      sentence: `An answer from ${row.engine} described the product as ${row.described.replaceAll('_', ' ')}.`,
      confidence: 'measured',
      confidence_reason: 'Flagged by the answer reader against the confirmed fact sheet.',
      evidence: [
        `round:${round.id}`,
        `sample:${row.sample_id}`,
        `engine:${row.engine}`,
        `described:${row.described}`,
      ],
    });
  }

  const windowLength = answerSampling.rounds_per_block * 7;
  const nowDays = { from: addDays(to, 1 - windowLength), to };
  const beforeTo = addDays(nowDays.from, -1);
  const beforeDays = { from: addDays(beforeTo, 1 - windowLength), to: beforeTo };
  const windowMarks = await marksIn(
    contextFor(call, ctx),
    { from: beforeDays.from, to: nowDays.to },
    product_id,
  );
  const releaseMarks = windowMarks.filter(({ kind }) => kind === answerSampling.new_model_annotation);
  const [nowAnswerRows, beforeAnswerRows] = await Promise.all([
    answerRows(call.trx, { orgId: org_id, timeZone: time_zone, days: nowDays, productIds: [product_id] }),
    answerRows(call.trx, {
      orgId: org_id,
      timeZone: time_zone,
      days: beforeDays,
      productIds: [product_id],
    }),
  ]);
  const splitGroups = (rows: readonly AnswerRow[]) => {
    const map = new Map<string, { country: string; place: string; engine: string; rows: AnswerRow[] }>();
    for (const row of rows) {
      const key = `${row.country}\0${row.place}\0${row.engine}`;
      const existing = map.get(key) ?? {
        country: row.country,
        place: row.place,
        engine: row.engine,
        rows: [],
      };
      existing.rows.push(row);
      map.set(key, existing);
    }
    return map;
  };
  const nowGroups = splitGroups(nowAnswerRows);
  const beforeGroups = splitGroups(beforeAnswerRows);
  for (const [key, curr] of [...nowGroups.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const earlier = beforeGroups.get(key);
    if (earlier === undefined) continue;
    // Never compare across an engine release boundary (10 §7.2-7.3).
    const spannedRelease = releaseMarks.some(
      (mark) =>
        (mark.subject === '' || mark.subject === curr.engine) &&
        mark.starts_on > beforeDays.from &&
        mark.starts_on <= nowDays.to,
    );
    if (spannedRelease) continue;
    const nowShare = shareIn(curr.rows, 'answers.named', '', { engine: curr.engine, prompt: null });
    const beforeShare = shareIn(earlier.rows, 'answers.named', '', {
      engine: curr.engine,
      prompt: null,
    });
    const diff = shareDifference(nowShare, beforeShare);
    if (
      diff === null ||
      diff.range === null ||
      nowShare.value === null ||
      beforeShare.value === null ||
      (diff.range.low <= 0 && diff.range.high >= 0)
    ) {
      continue;
    }
    const direction = diff.difference > 0 ? 'rose' : 'fell';
    const scope = [curr.country, curr.place].filter((part) => part !== '').join(' ');
    candidates.push({
      kind: 'answer_moved',
      sentence: `The share of ${curr.engine}${scope === '' ? '' : ` (${scope})`} answers naming the product ${direction} compared with the previous 28-day window.`,
      confidence: 'measured',
      confidence_reason:
        'Compared paired 28-day headline consumer windows separated by country, place, and engine using the need-bootstrap interval excluding zero.',
      evidence: [
        `round:${round.id}`,
        `engine:${curr.engine}`,
        ...(curr.country === '' ? [] : [`country:${curr.country}`]),
        ...(curr.place === '' ? [] : [`place:${curr.place}`]),
        `now_window:${nowDays.from}..${nowDays.to}`,
        `before_window:${beforeDays.from}..${beforeDays.to}`,
        `now_share:${nowShare.value.toFixed(4)}`,
        `before_share:${beforeShare.value.toFixed(4)}`,
        `diff_low:${diff.range.low.toFixed(4)}`,
        `diff_high:${diff.range.high.toFixed(4)}`,
      ],
    });
  }

  if (prev !== undefined) {
    const { rows: lostRows } = await sql<{ cited_source_id: string; url: string }>`
      select distinct o.id as cited_source_id, o.url
      from answer_citations c
      join samples s on s.org_id = c.org_id and s.id = c.sample_id and s.sampled_at = c.sampled_at
      join cited_sources o on o.org_id = c.org_id and o.id = c.cited_source_id
      where c.org_id = ${org_id} and s.round_id = ${prev.id} and s.state = 'ok'
        and s.in_headline = true and s.interface = 'consumer'
        and not exists (
          select 1 from answer_citations c2
          join samples s2 on s2.org_id = c2.org_id and s2.id = c2.sample_id and s2.sampled_at = c2.sampled_at
          where c2.org_id = ${org_id} and s2.round_id = ${round.id} and s2.state = 'ok'
            and s2.in_headline = true and s2.interface = 'consumer'
            and c2.cited_source_id = c.cited_source_id
        )
      order by o.url
      limit 20
    `.execute(call.trx);
    for (const row of lostRows) {
      const { rows: planItems } = await sql<{ id: string }>`
        select id from plan_items
        where org_id = ${org_id} and product_id = ${product_id}
          and state in ('proposed', 'accepted', 'running')
          and (evidence::text like ${`%${row.cited_source_id}%`} or evidence::text like ${`%${row.url}%`})
        order by id
      `.execute(call.trx);
      candidates.push({
        kind: 'source_lost',
        sentence: `A previously cited source (${row.url}) was not cited in this round.`,
        confidence: 'measured',
        confidence_reason: 'Cited in the prior closed scheduled round and absent in this round.',
        evidence: [
          `round:${round.id}`,
          `previous_round:${prev.id}`,
          `cited_source:${row.cited_source_id}`,
          row.url,
          ...planItems.map(({ id }) => `plan_item:${id}`),
        ],
      });
    }
  }

  const marks = await marksIn(contextFor(call, ctx), { from, to }, product_id);
  for (const mark of marks.filter(({ kind }) => kind === answerSampling.new_model_annotation)) {
    candidates.push({
      kind: 'engine_changed',
      sentence: `Engine release recorded for ${mark.subject || 'an AI answer engine'} during this round.`,
      confidence: 'fact',
      confidence_reason: 'Recorded as an engine release annotation inside the round window.',
      evidence: [`round:${round.id}`, `subject:${mark.subject}`, `starts_on:${mark.starts_on}`],
    });
  }

  if (candidates.length === 0) return;
  const roundMarker = `round:${round.id}`;
  const existing = await sql<{ kind: string; sentence: string }>`
    select kind, sentence from insights
    where org_id = ${org_id} and product_id = ${product_id} and surface = 'answers'
      and evidence ? ${roundMarker}
  `.execute(call.trx);
  const seen = new Set(existing.rows.map((row) => `${row.kind}\0${row.sentence}`));
  for (const item of candidates) {
    if (seen.has(`${item.kind}\0${item.sentence}`)) continue;
    await call.trx
      .insertInto('insights')
      .values({
        id: call.ids.next(),
        org_id,
        product_id,
        surface: 'answers',
        kind: item.kind,
        sentence: item.sentence,
        confidence: item.confidence,
        confidence_reason: item.confidence_reason,
        evidence: json([...item.evidence]),
        state: 'new',
      })
      .execute();
  }
}
