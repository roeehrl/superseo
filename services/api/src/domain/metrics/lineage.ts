/** What stands behind one value, down to the rows that the source sent. Chapter 15 section 6. */
import { answerEngines, answerSampling } from '@superseo/api-contract/manifest/metrics';
import { refuse } from '@superseo/api-contract/ops';
import type { FileStore } from '@superseo/api-contract/ports';
import { type Exchange, readRaw } from '@superseo/connectors';
import { sql } from 'kysely';
import { z } from 'zod';
import { actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { managed, organizationPrefix } from '../../files/store.ts';
import { callerKey } from '../../pipeline/who.ts';
import { citesOwnPage } from '../samples/own-pages.ts';
import { namesAreRead } from '../samples/window.ts';
import { isOfAnswers, itemDimension } from './answers.ts';
import { definitionKey, definitionsOf, showDefinition, sourceName, sourcesOf } from './catalog.ts';
import { drawSeed } from './chance.ts';
import { componentsOf, ruleOf } from './figures.ts';
import { groupBy } from './groups.ts';
import { isOn, marksIn, showMarks } from './marks.ts';
import { isInOwnWords } from './recorded.ts';
import type { Reference } from './reference.ts';
import { type DayRow, dimensionsOf, isReadable } from './rows.ts';
import { type RunRow, selectRuns, showRuns } from './runs.ts';
import type { Dimensions, Read } from './types.ts';
import { readOne } from './values.ts';
import { daysBefore, timeZoneOf, windowOf } from './window.ts';

const most = { runs: 50, corrections: 100, records: 100, days: 400, rawRuns: 2, rawRows: 5, files: 10 };
const linkSeconds = 300;

/** The first rows that a source sent, exactly as it sent them. */
export function firstRows(exchanges: readonly Exchange[], limit: number): string[] {
  const rows: string[] = [];
  for (const { response } of exchanges) {
    if (rows.length >= limit) break;
    if (response.json !== undefined) {
      const list = longestList(response.json);
      rows.push(...(list ?? [response.json]).map((row) => JSON.stringify(row)));
    } else if (response.text !== undefined) {
      rows.push(...response.text.split('\n').filter((line) => line !== ''));
    }
  }
  return rows.slice(0, limit);
}

/** An answer holds its rows in a list somewhere inside: the longest one. */
function longestList(value: unknown): unknown[] | null {
  if (Array.isArray(value)) return value;
  if (value === null || typeof value !== 'object') return null;
  return Object.values(value)
    .map(longestList)
    .reduce<unknown[] | null>(
      (best, list) => (list !== null && (best === null || list.length > best.length) ? list : best),
      null,
    );
}

const indexSchema = z.object({ parts: z.array(z.string()) });

/** The stored files of one run: an index, and one part for each answer. */
async function partsOf(files: FileStore, key: string): Promise<string[]> {
  const index = await files.get(key);
  if (index === null) return [];
  const chunks: Uint8Array[] = [];
  for await (const chunk of index.body) chunks.push(chunk);
  const parsed = indexSchema.safeParse(JSON.parse(Buffer.concat(chunks).toString('utf8')));
  return parsed.success ? parsed.data.parts : [];
}

async function rawOf(ctx: ReadContext, runs: readonly RunRow[]) {
  const withFile = runs.filter(({ raw_file_key }) => raw_file_key !== null).slice(0, most.rawRuns);
  return Promise.all(
    withFile.map(async (run) => {
      const key = run.raw_file_key ?? '';
      const exchanges = run.raw_file_deleted_at === null ? await readRaw(ctx.files, key) : null;
      const rows = exchanges === null ? [] : firstRows(exchanges, most.rawRows);
      if (rows.length > 0) {
        ctx.outside({
          from: 'raw_file',
          source: `${sourceName(run.source)}, run ${run.id}`,
          read_at: run.ended_at ?? run.created_at,
          text: rows.join('\n'),
        });
      }
      const parts = exchanges === null ? [] : await partsOf(ctx.files, key);
      const prefix = organizationPrefix(ctx.orgId);
      const filesStore = managed(ctx.files);
      const caller = callerKey(ctx.caller);
      const files = await Promise.all(
        parts
          .filter((part) => part.startsWith(prefix))
          .slice(0, most.files)
          .map(async (part, n) => {
            const name = `${run.source}-${run.id}-${n + 1}.json`;
            return {
              name,
              link: await filesStore.downloadLink(part, { name, lasts_seconds: linkSeconds, caller }),
            };
          }),
      );
      return {
        run_id: run.id,
        source: run.source,
        deleted_at: run.raw_file_deleted_at,
        size_bytes: run.raw_file_bytes === null ? null : Number(run.raw_file_bytes),
        files,
        links_expire_at: files.length === 0 ? null : new Date(ctx.now.getTime() + linkSeconds * 1_000),
        rows_shown: rows.length,
      };
    }),
  );
}

interface Replaced {
  readonly at: Date;
  readonly day: string;
  readonly source: string;
  readonly dimensions: unknown;
  readonly old: string | null;
  readonly new: string | null;
  readonly old_provisional: boolean;
  readonly note: string | null;
  readonly by: string | null;
  readonly via: string | null;
  readonly total: string;
}

/** Every value of the window that a later one replaced, the newest first. */
async function replacedIn(ctx: ReadContext, read: Read, reference: Reference): Promise<Replaced[]> {
  const { today } = await windowOf(ctx, reference.window);
  const asked = JSON.stringify(reference.dimensions);
  // A rate of the stores adds the store to its rows: their snapshots have none.
  const isOwn = componentsOf(reference.metric).length === 1;
  const { rows } = await sql<Replaced>`
    select n.fetched_at as at, s.day, s.source, s.dimensions, s.value as old, n.value as new,
      s.provisional as old_provisional, n.note, n.entered_by as by, n.entered_via_login_id as via,
      count(*) over (partition by s.source) as total
    from metric_snapshots s join metric_snapshots n on n.org_id = s.org_id and n.supersedes = s.id
    where s.org_id = ${ctx.orgId} and s.metric_key = any(${componentsOf(reference.metric)}::text[])
      and s.product_id is not distinct from ${reference.product_id}::uuid
      and s.day between ${read.value.window.from}::date and ${read.value.last_day ?? read.value.window.to}::date
      and (not ${isOwn} or s.dimensions @> ${asked}::jsonb) and ${isReadable(today)}
    order by n.fetched_at desc, n.id desc limit ${most.corrections}`.execute(ctx.trx);
  return rows;
}

function whyReplaced({ by, note, old_provisional }: Replaced): string {
  if (by !== null) return note === null || note === '' ? 'Corrected by hand' : note;
  return old_provisional
    ? 'The source revised a day that was not final yet'
    : 'The source gave another value when the day was read again';
}

interface SampleRecord {
  readonly id: string;
  readonly at: Date;
  readonly value: string | number;
  readonly dimensions: unknown;
}

const pooledEngines = answerEngines
  .filter(({ in_pooled_figure }) => in_pooled_figure)
  .map(({ key }) => key as string);

/** The answers behind a share, the newest first: 1 where the answer counts. */
async function samplesOf(ctx: ReadContext, { metric, product_id, dimensions }: Reference, read: Read) {
  const timeZone = await timeZoneOf(ctx);
  const item = itemDimension[metric];
  const usesNames = metric === 'answers.named_first' || metric === 'answers.others';
  const { engine = null, prompt = null, need = null, country = null, place = null } = dimensions;
  const counted = {
    'answers.named': sql`coalesce(s.named, false)`,
    'answers.named_first': sql`coalesce(s.named_first, false)`,
    'answers.cited': citesOwnPage,
    'answers.no_search': sql`coalesce(s.searched = 'no', false)`,
    'answers.sources': sql`exists (select from answer_citations c where c.org_id = s.org_id and c.sample_id = s.id
      and c.sampled_at = s.sampled_at and c.host = ${dimensions.host ?? ''})`,
    'answers.others': sql`exists (select from answer_mentions m join named_products n on n.org_id = m.org_id
      and n.id = m.named_product_id where m.org_id = s.org_id and m.sample_id = s.id
      and m.sampled_at = s.sampled_at and n.name = ${dimensions.product ?? ''})`,
  }[metric];
  const { rows } = await sql<SampleRecord>`
    with eligible as (
      select s.id, s.sampled_at, s.engine, s.prompt_id, p.need,
        coalesce(s.setting ->> 'country', '') as country, coalesce(s.setting ->> 'place', '') as place,
        ${counted === undefined ? sql`null` : sql`(${counted})::integer`} as value
      from samples s join prompts p on p.org_id = s.org_id and p.id = s.prompt_id
      left join lateral (
        select max(a.starts_on) as since from annotations a
        where a.kind = ${answerSampling.new_model_annotation} and (a.org_id is null or a.org_id = s.org_id)
          and (a.product_id is null or a.product_id = s.product_id) and a.subject in ('', s.engine)
          and a.starts_on between ${read.value.window.from}::date and ${read.value.window.to}::date
      ) mark on true
      where s.org_id = ${ctx.orgId} and s.product_id = ${product_id}::uuid and s.kind = 'ai_answer'
        and s.state = 'ok' and s.in_headline and s.interface = 'consumer' and p.kind <> 'brand'
        and s.named is not null${usesNames ? sql` and ${namesAreRead}` : sql``}
        and (s.sampled_at at time zone ${timeZone})::date
          between ${read.value.window.from}::date and ${read.value.window.to}::date
        and (mark.since is null or (s.sampled_at at time zone ${timeZone})::date >= mark.since)
        and (${engine}::text is null and s.engine = any(${pooledEngines}::text[])
          or ${engine}::text is not null and s.engine = ${engine})
        and (${prompt}::text is null or s.prompt_id::text = ${prompt})
        and (${need}::text is null or p.need = ${need})
        and (${country}::text is null or coalesce(s.setting ->> 'country', '') = ${country})
        and (${place}::text is null or coalesce(s.setting ->> 'place', '') = ${place})
    ), cells as (
      select engine, prompt_id, country, place, count(*)::integer as answers
      from eligible group by engine, prompt_id, country, place
    ), good_engines as (
      select engine from cells
      group by engine
      having (count(*) filter (where answers < ${answerSampling.cell_thin_below_good_runs}))::double precision
        / count(*) <= ${answerSampling.engine_incomplete_over_thin_cell_share}
    )
    select e.id, e.sampled_at as at, e.value,
      jsonb_strip_nulls(jsonb_build_object('engine', e.engine, 'prompt', e.prompt_id, 'need', e.need,
        'country', nullif(e.country, ''), 'place', nullif(e.place, ''))) as dimensions
    from eligible e join cells c
      on c.engine = e.engine and c.prompt_id = e.prompt_id and c.country = e.country and c.place = e.place
    where c.answers >= ${answerSampling.cell_thin_below_good_runs}
      and (${engine}::text is not null or ${prompt}::text is not null
        or e.engine in (select engine from good_engines))
    order by e.sampled_at desc, e.id desc limit ${most.records}`.execute(ctx.trx);
  return rows.map((row) => ({
    kind: 'sample',
    id: row.id,
    at: row.at,
    value: row.value === null ? null : Number(row.value),
    dimensions: { ...dimensionsOf(row.dimensions), ...(item === undefined ? {} : pick(dimensions, item)) },
  }));
}

const pick = (dimensions: Dimensions, key: string): Record<string, string> =>
  dimensions[key] === undefined ? {} : { [key]: dimensions[key] };

interface Step {
  text: string;
  count: number | null;
}

/** What was done to the rows, in order, each step with its count. */
function stepsOf(
  read: Read,
  reference: Reference,
  rule: ReturnType<typeof ruleOf> | 'answers' | 'growth',
  rowsRead: number,
): Step[] {
  const { value, rows } = read;
  const steps: Step[] = [];
  const add = (text: string, count: number | null = null) => steps.push({ text, count });
  if (rule === 'answers') {
    add(
      'Kept the scheduled answers of the consumer apps to prompts that do not name the product',
      value.base,
    );
    add(
      `Left out each prompt on an engine with fewer than ${answerSampling.cell_thin_below_good_runs} good answers`,
    );
    if (reference.dimensions.engine === undefined)
      add('Added the four assistants, without Google AI Overviews');
    add('Counted the answers that qualify', value.count);
    if (value.low !== null) {
      add(
        `Drew the needs again with replacement and took the 5th and the 95th percentile, seed ${drawSeed}`,
        answerSampling.range_draws,
      );
    }
    return steps;
  }
  if (rowsRead > 0) add('Read the rows that the sources sent', rowsRead);
  add('Kept the current values of this product and window', rows.length);
  for (const [key, one] of Object.entries(reference.dimensions)) {
    add(`Filtered to ${key.replaceAll('_', ' ')} ${one}`);
  }
  const words: Readonly<Record<typeof rule, string>> = {
    sum: 'Added them up',
    growth: 'Took what the running total grew by each day, and added it up',
    latest: 'Took the last reading',
    latest_sum: 'Took the last reading of each series, and added them up',
    yes_of: 'Took the last reading of each, and counted those that say yes',
    rate: 'Added up both numbers over the window, and divided the first by the second',
    average: 'Averaged the days, each by its impressions',
    median: 'Took the middle one of all',
  };
  add(words[rule]);
  const provisional = new Set(rows.filter((row) => row.provisional).map(({ day }) => day)).size;
  if (provisional > 0) add('Marked the days that the source may still revise as provisional', provisional);
  const withheld = rows.filter((row) => row.withheld).length;
  if (withheld > 0) add('Left out the values that the source withheld. They are not zeros', withheld);
  if (value.parts.length > 1) add('Added the parts of the sources', value.parts.length);
  return steps;
}

export async function lineageOf(ctx: ReadContext, reference: Reference) {
  const read = await readOne(ctx, reference);
  const { value, rows } = read;
  const definitions = await definitionsOf(ctx.trx, [reference.metric]);
  const definition = definitions.get(definitionKey(reference.metric));
  if (definition === undefined) throw refuse.notFound('metric');
  const fromSnapshots = rows.filter(({ record }) => record.kind === 'metric_snapshot');
  const counted = rows.filter(({ record }) => record.kind !== 'metric_snapshot');
  const replaced = await replacedIn(ctx, read, reference);
  const named = await actorsOf(ctx, [
    ...fromSnapshots.map((row) => ({ by: row.entered_by, via: row.entered_via_login_id })),
    ...replaced.map(({ by, via }) => ({ by, via })),
  ]);

  const words = [...new Set(componentsOf(reference.metric).flatMap(sourcesOf))];
  const runIds = [...new Set(rows.flatMap(({ run_id }) => run_id ?? []))];
  // The runs that brought the days, and those that read the window and found nothing new.
  const runRows =
    reference.product_id === null || (words.length === 0 && runIds.length === 0)
      ? []
      : ((await selectRuns(ctx)
          .where('collector_runs.product_id', '=', reference.product_id)
          .where((eb) =>
            eb.or([
              ...(runIds.length === 0 ? [] : [eb('collector_runs.id', 'in', runIds)]),
              ...(words.length === 0
                ? []
                : [
                    eb.and([
                      eb('metric_sources.source', 'in', words),
                      eb('collector_runs.covered_to', '>=', value.window.from),
                      eb('collector_runs.covered_from', '<=', value.window.to),
                    ]),
                  ]),
            ]),
          )
          .orderBy('collector_runs.created_at', 'desc')
          .orderBy('collector_runs.id', 'desc')
          .execute()) as RunRow[]);
  const next =
    reference.product_id === null || words.length === 0
      ? undefined
      : await ctx.trx
          .selectFrom('metric_sources')
          .select((eb) => eb.fn.min('next_run_at').as('at'))
          .where('org_id', '=', ctx.orgId)
          .where('product_id', '=', reference.product_id)
          .where('source', 'in', words)
          .where('is_on', '=', true)
          .executeTakeFirst();
  const marks = (
    await marksIn(ctx, { from: daysBefore(value.window).from, to: value.window.to }, reference.product_id)
  ).filter((mark) =>
    isOn(mark, {
      metric: value.metric,
      surface: value.surface,
      product_id: value.product_id,
      words: [...value.parts.map(({ source }) => source), ...words, ...Object.values(value.dimensions)],
    }),
  );
  const finals = rows.filter((row) => !row.provisional && !row.withheld).map(({ day }) => day);
  const isAnswers = isOfAnswers(reference.metric);
  const rule = isAnswers
    ? 'answers'
    : definition.aggregation === 'daily_difference'
      ? 'growth'
      : ruleOf(definition);
  const rowsRead = runRows
    .filter(({ id }) => runIds.includes(id))
    .reduce((total, run) => total + Number(run.rows_read), 0);

  return {
    value,
    definition: showDefinition(definition),
    parts: [...groupBy(fromSnapshots, ({ source }) => source)].map(([source, found]) => ({
      source,
      source_name: value.parts.find((part) => part.source === source)?.source_name ?? sourceName(source),
      time_zone: found[0]?.time_zone ?? null,
      superseded: Number(replaced.find((one) => one.source === source)?.total ?? 0),
      days: found.slice(-most.days).map((row: DayRow) => ({
        id: row.record.id,
        day: row.day,
        dimensions: row.dimensions,
        value: row.value,
        text: isInOwnWords(row.metric) ? null : row.text,
        withheld: row.withheld,
        is_provisional: row.provisional,
        fetched_at: row.fetched_at,
        run_id: row.run_id,
        raw_row: row.raw_row,
        entered_by: named({ by: row.entered_by, via: row.entered_via_login_id }),
        note: row.note,
      })),
    })),
    runs: await showRuns(ctx, runRows.slice(0, most.runs)),
    runs_in_window: runRows.length,
    raw: await rawOf(ctx, runRows),
    records: isAnswers
      ? await samplesOf(ctx, reference, read)
      : counted
          .slice(-most.records)
          .reverse()
          .map((row) => ({
            kind: row.record.kind,
            id: row.record.id,
            at: row.fetched_at,
            value: row.value,
            dimensions: row.dimensions,
          })),
    steps: stepsOf(read, reference, rule, rowsRead),
    freshness: {
      last_day: value.last_day,
      final_to: isAnswers ? value.last_day : (finals.sort().at(-1) ?? null),
      fetched_at: value.fetched_at,
      next_run_at: next?.at ?? null,
    },
    corrections: replaced.map((one) => ({
      at: one.at,
      day: one.day,
      source: one.source,
      dimensions: dimensionsOf(one.dimensions),
      old: one.old === null ? null : Number(one.old),
      new: one.new === null ? null : Number(one.new),
      why: whyReplaced(one),
      by: named({ by: one.by, via: one.via }),
    })),
    marks: await showMarks(ctx, marks),
  };
}
