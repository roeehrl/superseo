/** One observation at a time: `sample.list` and `sample.get`. Chapter 10 section 4.3, chapter 15 section 3. */
import type { MainData, MainInput } from '@superseo/api-contract/ops';
import { refuse } from '@superseo/api-contract/ops';
import type { Samples } from '@superseo/db';
import { type RawBuilder, type Selectable, sql } from 'kysely';
import { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { addressSeconds } from '../../files/index.ts';
import { mustBeThere } from '../../named.ts';
import { readCursor, toPage } from '../../page.ts';
import { callerKey } from '../../pipeline/who.ts';
import { engineName } from './engines.ts';
import { isOwnCitation } from './own-pages.ts';
import { namesIn } from './prompts.ts';
import { findProduct } from './set.ts';

type Listed = MainData<'sample.list'>;
type Shown = Listed['items'][number];
type Got = MainData<'sample.get'>;

interface Row extends Selectable<Samples> {
  readonly prompt: string | null;
  readonly is_extra: boolean | null;
  readonly set_version: number | null;
  readonly query: string | null;
  readonly sources: number;
  readonly own_sources: number;
}

const settingShape = z.object({
  country: z.string().nullish(),
  language: z.string().nullish(),
  device: z.string().nullish(),
  signed_in: z.boolean().nullish(),
  plan: z.string().nullish(),
  model: z.string().nullish(),
  place: z.string().nullish(),
});

async function readRows(
  ctx: ReadContext,
  where: readonly RawBuilder<unknown>[],
  limit: number,
): Promise<Row[]> {
  const { rows } = await sql<Row>`
    select s.*, p.text as prompt, r.trigger = 'person' as is_extra, r.set_version, q.text as query,
      (select count(*)::integer from answer_citations c where c.org_id = s.org_id and c.sample_id = s.id) as sources,
      (select count(*)::integer from answer_citations c where c.org_id = s.org_id and c.sample_id = s.id
        and ${isOwnCitation('s')}) as own_sources
    from samples s
      left join prompts p on p.org_id = s.org_id and p.id = s.prompt_id
      left join sample_rounds r on r.org_id = s.org_id and r.id = s.round_id
      left join tracked_queries q on q.org_id = s.org_id and q.id = s.tracked_query_id
    where ${sql.join([sql`s.org_id = ${ctx.orgId}`, ...where], sql` and `)}
    order by s.sampled_at desc, s.id desc limit ${limit}`.execute(ctx.trx);
  return rows;
}

/** The first page of a web search. Below it a place says little and is not told (15 section 8.2). */
const firstPage = 10;

function showSample(row: Row, names: Awaited<ReturnType<typeof namesIn>>): Shown {
  const setting = settingShape.parse(row.setting);
  const { prompt_id, round_id, run_no, interface: by, tracked_query_id } = row;
  const isTold = row.position !== null && (row.kind !== 'web_rank' || row.position <= firstPage);
  return {
    id: row.id,
    product_id: row.product_id,
    kind: row.kind as Shown['kind'],
    state: row.state as Shown['state'],
    failed_reason: row.failed_reason,
    engine: row.engine,
    engine_name: engineName(row.engine),
    setting: {
      country: setting.country ?? null,
      language: setting.language ?? null,
      device: setting.device ?? null,
      signed_in: setting.signed_in ?? null,
      plan: setting.plan ?? null,
      model: setting.model ?? null,
    },
    planned_at: row.sampled_at.toISOString(),
    asked_at: row.asked_at?.toISOString() ?? null,
    cost_micros: Number(row.cost_micros),
    answer:
      prompt_id === null || round_id === null || run_no === null || by === null
        ? null
        : {
            prompt_id,
            prompt: row.prompt ?? '',
            round_id,
            run_no,
            interface: by as 'consumer' | 'api',
            searched: row.searched as 'yes' | 'no' | 'unknown' | null,
            named: row.named,
            named_first: row.named_first,
            named_by: row.named_by as 'match' | 'reader' | 'person' | null,
            in_headline: row.in_headline ?? false,
            is_extra: row.is_extra ?? false,
            names: names.get(row.id) ?? [],
            sources: row.sources,
            own_sources: row.own_sources,
          },
    rank:
      tracked_query_id === null
        ? null
        : {
            tracked_query_id,
            query: row.query ?? '',
            in_top10: row.in_top10,
            position: isTold ? row.position : null,
            result_url: row.result_url,
            ai_overview_shown: row.ai_overview_shown,
            confirmed: row.confirmed,
            low_confidence: row.low_confidence,
            approximate: row.approximate,
            flagged: row.flagged,
          },
  };
}

export async function listSamples(ctx: ReadContext, input: MainInput<'sample.list'>): Promise<Listed> {
  await mustBeThere(ctx, { ...input, cited_source_id: input.source_id });
  const productId = input.product_id ?? ctx.productId;
  if (productId !== null) await findProduct(ctx, productId);
  if (input.from !== undefined && input.to !== undefined && input.from > input.to) {
    throw refuse.invalid('from', 'The first day is after the last.');
  }
  const place = readCursor(input.cursor);
  const where: RawBuilder<unknown>[] = [];
  const when = <Value>(value: Value | undefined | null, condition: (value: Value) => RawBuilder<unknown>) => {
    if (value !== undefined && value !== null) where.push(condition(value));
  };
  when(productId, (id) => sql`s.product_id = ${id}`);
  when(place, ([at, id]) => sql`(s.sampled_at, s.id) < (${at}::timestamptz, ${id}::uuid)`);
  when(input.kind, (kind) => sql`s.kind = ${kind}`);
  when(input.prompt_id, (id) => sql`s.prompt_id = ${id}`);
  when(input.tracked_query_id, (id) => sql`s.tracked_query_id = ${id}`);
  when(input.engine, (engine) => sql`s.engine = ${engine}`);
  when(input.round_id, (id) => sql`s.round_id = ${id}`);
  when(input.state, (state) => sql`s.state = ${state}`);
  when(input.named, (named) => sql`s.kind = 'ai_answer' and s.named = ${named}`);
  when(
    input.named_product_id,
    (id) => sql`exists (select from answer_mentions m where m.org_id = s.org_id and m.sample_id = s.id
      and m.named_product_id = ${id})`,
  );
  when(
    input.source_id,
    (id) => sql`exists (select from answer_citations c join cited_sources o on o.org_id = c.org_id
      and o.product_id = c.product_id and (o.id = c.cited_source_id or (c.cited_source_id is null and o.url = c.url))
      where c.org_id = s.org_id and c.sample_id = s.id and o.id = ${id})`,
  );
  when(input.from, (from) => sql`s.sampled_at >= ${from}::date::timestamp at time zone 'UTC'`);
  when(input.to, (to) => sql`s.sampled_at < (${to}::date + 1)::timestamp at time zone 'UTC'`);
  const limit = input.limit ?? 50;
  const rows = await readRows(ctx, where, limit + 1);
  const names = await namesIn(
    ctx,
    rows.slice(0, limit).map(({ id }) => id),
  );
  return toPage(
    rows,
    limit,
    (row) => [row.sampled_at, row.id],
    (row) => showSample(row, names),
  );
}

/** The longest text of an answer that is given whole. */
const textCut = 60_000;

async function readText(ctx: ReadContext, key: string): Promise<{ text: string; is_cut: boolean } | null> {
  const stored = await ctx.files.get(key);
  if (stored === null) return null;
  // A character takes at most four bytes, and nothing past the cut is needed.
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of stored.body) {
    parts.push(part);
    size += part.byteLength;
    if (size > (textCut + 1) * 4) break;
  }
  const text = new TextDecoder().decode(Buffer.concat(parts));
  return { text: text.slice(0, textCut), is_cut: text.length > textCut };
}

async function captureOf(ctx: ReadContext, row: Row): Promise<Got['capture']> {
  const link = async (key: string | null, name: string) => {
    if (key === null || row.files_deleted_at !== null) return null;
    const as = { name, lasts_seconds: addressSeconds, caller: callerKey(ctx.caller) };
    return ctx.files.downloadLink(key, as);
  };
  const screenshot = await link(row.screenshot_key, `answer-${row.id}-screenshot`);
  const tree = await link(row.tree_key, `answer-${row.id}-page-tree`);
  const isKept = screenshot !== null || tree !== null;
  return {
    state: row.files_deleted_at !== null ? 'deleted' : isKept ? 'kept' : 'none',
    screenshot_link: screenshot,
    tree_link: tree,
    links_expire_at: isKept ? new Date(ctx.now.getTime() + addressSeconds * 1000).toISOString() : null,
    deleted_at: row.files_deleted_at?.toISOString() ?? null,
  };
}

export async function getSample(ctx: ReadContext, id: string): Promise<Got> {
  const [row] = await readRows(ctx, [sql`s.id = ${id}`], 1);
  if (row === undefined) throw refuse.notFound('sample');
  await findProduct(ctx, row.product_id);
  if (row.prompt_id !== null) ctx.show({ prompt: row.prompt_id });
  const read_at = row.asked_at ?? row.sampled_at;
  const quote = (source: string, text: string) => {
    if (text !== '') ctx.outside({ from: 'AI answer', source, read_at, text });
  };
  const kept = row.kind !== 'ai_answer' || row.raw === null ? null : await readText(ctx, row.raw);
  if (kept !== null) quote(`sample:${row.id}`, kept.text);
  const mentions = await ctx.trx
    .selectFrom('answer_mentions as m')
    .innerJoin('named_products as p', (join) =>
      join.onRef('p.id', '=', 'm.named_product_id').onRef('p.org_id', '=', 'm.org_id'),
    )
    .select(['m.id', 'm.order', 'm.stance', 'm.described', 'm.quote', 'p.id as named_product_id'])
    .select(['p.name', 'p.is_ours', 'p.is_competitor'])
    .where('m.org_id', '=', ctx.orgId)
    .where('m.sample_id', '=', row.id)
    .orderBy('m.order')
    .execute();
  for (const one of mentions) quote(`mention:${one.id}`, one.quote);
  const { rows: sources } = await sql<Got['sources'][number] & { title: string }>`
    select c.id, c.position, c.url, c.host, c.title, o.id as source_id, o.kind, o.names_us,
      ${isOwnCitation('s')} as is_ours
    from samples s join answer_citations c on c.org_id = s.org_id and c.sample_id = s.id
      left join cited_sources o on o.org_id = c.org_id and o.product_id = c.product_id
        and (o.id = c.cited_source_id or (c.cited_source_id is null and o.url = c.url))
    where s.org_id = ${ctx.orgId} and s.id = ${row.id} order by c.position`.execute(ctx.trx);
  for (const one of sources) quote(`citation:${one.id}`, one.title);
  const searches = z.array(z.string()).parse(row.fanout_queries);
  for (const [at, search] of searches.entries()) quote(`search:${row.id}:${at + 1}`, search);
  return {
    sample: showSample(row, await namesIn(ctx, [row.id])),
    text:
      kept !== null
        ? kept.is_cut
          ? 'cut'
          : 'whole'
        : row.kind === 'ai_answer' && row.state === 'ok'
          ? 'missing'
          : 'none',
    set_version: row.set_version,
    mentions: mentions.map(({ quote: _quote, stance, described, ...one }) => ({
      ...one,
      stance: stance as Got['mentions'][number]['stance'],
      described: described as Got['mentions'][number]['described'],
    })),
    sources: sources.map(({ title: _title, ...one }) => one),
    searches: searches.length,
    capture: await captureOf(ctx, row),
    browser_session_id: row.browser_session_id,
    duration_ms: row.duration_ms,
    adapter_version: row.adapter_version,
    reader_version: row.reader_version,
  };
}
