/** The pages that the answers cite, and the way into each. Chapter 10 section 5.3. */
import { answerEngines, answerSampling } from '@superseo/api-contract/manifest/metrics';
import { type TaskKind, taskKind } from '@superseo/api-contract/manifest/task-kinds';
import type { MainData, MainInput } from '@superseo/api-contract/ops';
import { refuse } from '@superseo/api-contract/ops';
import type { CitedSources } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';
import { findEntry, placeOf as placeHeld } from '../venues/index.ts';
import { engineName, inOrder, isAssistant } from './engines.ts';
import { answersOf, type Figure, figureOf, type Hits, inScope, method, type Scope } from './figure.ts';
import { isOwnCitation } from './own-pages.ts';
import { cursorOf, findPrompt, placeOf } from './prompts.ts';
import { judged, type Reading, type ReadingsOf, readReadings } from './readings.ts';
import { findProduct, productToChange, readVersions } from './set.ts';
import { lastDayIn } from './share.ts';
import { type Rounds, roundsOf, showWindow, windowAsked } from './window.ts';

type Listed = MainData<'sample.source_list'>;
type Got = MainData<'sample.source_get'>;
type ShownSource = Listed['items'][number];
type Filter = Omit<MainInput<'sample.source_list'>, 'cursor' | 'limit'>;
type Source = Selectable<CitedSources> & { readonly venue_name: string | null };

/** The source of a citation: the one it was sorted into, or the one with its address. */
const toSource = sql`o.org_id = c.org_id and o.product_id = c.product_id
  and (o.id = c.cited_source_id or (c.cited_source_id is null and o.url = c.url))`;

/** How many answers of each prompt on each engine and place cite something. */
type Citing = ReadonlyMap<string, ReadonlyMap<string, number>>;
const cellOf = ({ prompt, engine, place }: { prompt: string; engine: string; place: string }): string =>
  `${prompt} ${engine} ${place}`;

interface CitingRow {
  readonly what: string;
  readonly prompt: string;
  readonly engine: string;
  readonly place: string;
  readonly answers: number;
}

function citingOf(rows: readonly CitingRow[]): Citing {
  const found = new Map<string, Map<string, number>>();
  for (const row of rows) {
    const cells = found.get(row.what) ?? new Map<string, number>();
    cells.set(cellOf(row), row.answers);
    found.set(row.what, cells);
  }
  return found;
}

/** By the source, by its site, or by whether it names the product. */
export async function readCiting(
  ctx: ReadContext,
  of: ReadingsOf,
  by: 'id' | 'host' | 'names_us',
): Promise<Citing> {
  if (of.rounds.ids.length === 0) return new Map();
  const { rows } = await sql<CitingRow>`
    with ${judged(ctx.orgId, of)}
    select o.${sql.ref(by)}::text as what, j.prompt_id as prompt, j.engine,
      coalesce(j.setting->>'place', '') as place, count(distinct j.id)::integer as answers
    from judged j join answer_citations c on c.org_id = j.org_id and c.sample_id = j.id
      and c.sampled_at = j.sampled_at
    join cited_sources o on ${toSource}
    where j.is_good and j.interface = 'consumer' group by 1, 2, 3, 4`.execute(ctx.trx);
  return citingOf(rows);
}

interface World {
  readonly of: ReadingsOf;
  readonly rounds: Rounds;
  readonly readings: readonly Reading[];
  readonly scope: Scope;
  /** Every answer that the shares count, whatever it cites. */
  readonly whole: Figure;
  readonly sources: ReadonlyMap<string, Source>;
  readonly bySource: Citing;
  readonly byHost: Citing;
  readonly byPresence: Citing;
}

const readSources = (ctx: ReadContext, productId: string): Promise<Source[]> =>
  ctx.trx
    .selectFrom('cited_sources as source')
    .leftJoin('venues as venue', 'venue.id', 'source.venue_id')
    .selectAll('source')
    .select('venue.name as venue_name')
    .where('source.org_id', '=', ctx.orgId)
    .where('source.product_id', '=', productId)
    .execute();

type AskedFor = Pick<Filter, 'product_id' | 'setting' | 'window' | 'engine' | 'prompt_id'>;

async function readWorld(ctx: ReadContext, input: AskedFor): Promise<World> {
  if (input.prompt_id !== undefined) {
    const prompt = await findPrompt(ctx, input.prompt_id);
    if (prompt.product_id !== input.product_id) {
      throw refuse.invalid('prompt_id', 'It is a prompt of another product.');
    }
  }
  const { setting } = await readVersions(ctx, input.product_id, input.setting);
  const { now } = await roundsOf(ctx, input.product_id, setting, windowAsked(input.window));
  const of = { product_id: input.product_id, setting, rounds: now, prompt_id: input.prompt_id };
  const allConsumer = (await readReadings(ctx, of)).filter(({ by }) => by === 'consumer');
  const places = [...new Set(allConsumer.map(({ place }) => place))].sort();
  const primaryPlace = places.length > 1 ? (places.includes('runner') ? 'runner' : places[0]) : undefined;
  const readings =
    primaryPlace === undefined ? allConsumer : allConsumer.filter((one) => one.place === primaryPlace);
  const scope: Scope = {
    engine: input.engine ?? null,
    by: 'consumer',
    is_one_prompt: input.prompt_id !== undefined,
  };
  return {
    of,
    rounds: now,
    readings,
    scope,
    whole: figureOf(readings, answersOf, scope),
    sources: new Map((await readSources(ctx, input.product_id)).map((one) => [one.id, one])),
    bySource: await readCiting(ctx, of, 'id'),
    byHost: await readCiting(ctx, of, 'host'),
    byPresence: await readCiting(ctx, of, 'names_us'),
  };
}

const hitsIn =
  (citing: Citing, what: string): Hits =>
  (reading) =>
    citing.get(what)?.get(cellOf(reading)) ?? 0;

/** The cells that a share is made of: the good ones, or every one where all of them are thin. */
const cellsOf = ({ whole, readings, scope }: World): readonly Reading[] =>
  whole.good.length > 0 ? whole.good : readings.filter(inScope(scope));
const total = (readings: readonly Reading[], hits: Hits): number =>
  readings.reduce((all, one) => all + hits(one), 0);

/** Cited often, and it was read and does not name the product. A page that was not read is no gap. */
const isGap = (source: Source, count: number, base: number): boolean =>
  source.names_us === 'no' &&
  source.kind !== 'own_page' &&
  base > 0 &&
  count / base >= answerSampling.source_fetched_from_cited_share;

function showSource(world: World, source: Source): ShownSource {
  const { shown } = figureOf(world.readings, hitsIn(world.bySource, source.id), world.scope);
  const cells = cellsOf(world);
  const asked = world.readings.filter(
    ({ engine }) => world.scope.engine === null || engine === world.scope.engine,
  );
  return {
    id: source.id,
    product_id: source.product_id,
    url: source.url,
    host: source.host,
    kind: source.kind as ShownSource['kind'],
    names_us: source.names_us as ShownSource['names_us'],
    checked_at: source.checked_at?.toISOString() ?? null,
    way_in: source.way_in as ShownSource['way_in'],
    venue: source.venue_id === null ? null : { id: source.venue_id, name: source.venue_name ?? '' },
    ...shown,
    is_gap: isGap(source, shown.count, shown.base),
    engines: inOrder(asked.map(({ engine }) => engine)).flatMap((engine) => {
      const own = asked.filter((one) => one.engine === engine);
      const count = total(own, hitsIn(world.bySource, source.id));
      return count === 0 ? [] : [{ engine, name: engineName(engine), count, base: total(own, answersOf) }];
    }),
    site: {
      pages: [...world.sources.values()].filter(({ id, host }) => host === source.host && isCited(world, id))
        .length,
      count: total(cells, hitsIn(world.byHost, source.host)),
      base: total(cells, answersOf),
    },
  };
}

/** Whether an answer cites it, on the engine that was asked for or else on any that is read. */
export const isCited = (
  { bySource, readings, scope }: Pick<World, 'bySource' | 'readings' | 'scope'>,
  id: string,
): boolean =>
  readings.some(
    (one) =>
      one.by === 'consumer' &&
      (scope.engine === null || one.engine === scope.engine) &&
      hitsIn(bySource, id)(one) > 0,
  );

/** The sources that a filter leaves, the one that most answers cite first. */
function sourcesLike(world: World, input: Filter): Source[] {
  const cells = cellsOf(world);
  const base = total(cells, answersOf);
  const words = input.search?.toLowerCase();
  return [...world.sources.values()]
    .filter(({ id }) => isCited(world, id))
    .map((source) => {
      const hits = hitsIn(world.bySource, source.id);
      return { source, count: total(cells, hits), all: total(world.readings, hits) };
    })
    .filter(
      ({ source, count }) =>
        (input.kind === undefined || source.kind === input.kind) &&
        (input.names_us === undefined || source.names_us === input.names_us) &&
        (input.way_in === undefined || source.way_in === input.way_in) &&
        (input.gaps_only !== true || isGap(source, count, base)) &&
        (words === undefined || source.url.toLowerCase().includes(words)),
    )
    .sort((a, b) => b.count - a.count || b.all - a.all || a.source.url.localeCompare(b.source.url))
    .map(({ source }) => source);
}

/** The titles as the answers gave them: text from outside, each the newest that was seen. */
async function quoteTitles(ctx: ReadContext, sources: readonly { id: string }[]): Promise<void> {
  if (sources.length === 0) return;
  const { rows } = await sql<{ id: string; title: string; sampled_at: Date }>`
    select distinct on (o.id) o.id, c.title, c.sampled_at
    from cited_sources o join answer_citations c on ${toSource}
    where o.org_id = ${ctx.orgId} and o.id = any(${sources.map(({ id }) => id)}::uuid[]) and c.title <> ''
    order by o.id, c.sampled_at desc, c.id`.execute(ctx.trx);
  const byId = new Map(rows.map((row) => [row.id, row]));
  for (const { id } of sources) {
    const row = byId.get(id);
    if (row === undefined) continue;
    ctx.outside({
      from: 'cited page',
      source: `cited_source:${id}`,
      read_at: row.sampled_at,
      text: row.title,
    });
  }
}

/** The citations of one engine to one kind of page. An own page is `own_page`, whatever it was sorted into. */
interface CitedRow {
  readonly engine: string;
  /** Null: the page was not sorted into a source yet. */
  readonly kind: ShownSource['kind'] | null;
  readonly citations: number;
  readonly unsorted: number;
}

async function readCitations(ctx: ReadContext, { of, rounds, scope }: World): Promise<CitedRow[]> {
  if (rounds.ids.length === 0) return [];
  const { rows } = await sql<CitedRow>`
    with ${judged(ctx.orgId, of)}
    select j.engine, case when ${isOwnCitation('j')} then 'own_page' else o.kind end as kind,
      count(*)::integer as citations, count(*) filter (where o.id is null)::integer as unsorted
    from judged j join answer_citations c on c.org_id = j.org_id and c.sample_id = j.id
      and c.sampled_at = j.sampled_at
    left join lateral (select o.id, o.kind from cited_sources o where ${toSource} limit 1) o on true
    where j.is_good and j.interface = 'consumer'
      and (${scope.engine}::text is null or j.engine = ${scope.engine})
    group by 1, 2 order by citations desc, kind`.execute(ctx.trx);
  return rows;
}

export async function listSources(ctx: ReadContext, input: MainInput<'sample.source_list'>): Promise<Listed> {
  await findProduct(ctx, input.product_id);
  const limit = input.limit ?? 50;
  const world = await readWorld(ctx, input);
  const all = sourcesLike(world, input);
  const start = placeOf(input.cursor);
  const shown = all.slice(start, start + limit);
  await quoteTitles(ctx, shown);
  const cited = await readCitations(ctx, world);
  const inWindow = [...world.sources.values()].filter(({ id }) => isCited(world, id));
  const asked = world.readings.filter(
    ({ engine }) => world.scope.engine === null || engine === world.scope.engine,
  );
  return {
    items: shown.map((source) => showSource(world, source)),
    next_cursor: start + limit < all.length ? cursorOf(start + limit) : null,
    total: all.length,
    window: showWindow(world.rounds, lastDayIn(asked)),
    method,
    summary: {
      answers: total(asked, answersOf),
      searched: total(asked, ({ searched }) => searched),
      from_memory: total(asked, ({ from_memory }) => from_memory),
      citations: cited.reduce((sum, one) => sum + one.citations, 0),
      sources: inWindow.length,
      naming_us: inWindow.filter(({ names_us }) => names_us === 'yes').length,
      answers_naming_us: figureOf(world.readings, hitsIn(world.byPresence, 'yes'), world.scope).shown,
      own: inOrder(cited.map(({ engine }) => engine)).flatMap((engine) => {
        const by_kind = cited
          .filter((one) => one.engine === engine)
          .map(({ kind, citations }) => ({ kind, citations }));
        return [
          {
            engine,
            name: engineName(engine),
            citations: by_kind.reduce((sum, one) => sum + one.citations, 0),
            ours: by_kind.find(({ kind }) => kind === 'own_page')?.citations ?? 0,
            by_kind,
          },
        ];
      }),
      unsorted: cited.reduce((sum, one) => sum + one.unsorted, 0),
    },
  };
}

/** The rows of `sample.source_export`. A file holds the counts, and `sample.source_list` has each range. */
export async function sourceRows(ctx: ReadContext, input: Filter) {
  await findProduct(ctx, input.product_id);
  const world = await readWorld(ctx, input);
  const cells = cellsOf(world);
  const base = total(cells, answersOf);
  return sourcesLike(world, input).map((source) => {
    const count = total(cells, hitsIn(world.bySource, source.id));
    const byEngine = new Map(
      answerEngines.map(({ key }) => [
        key as string,
        total(
          world.readings.filter(({ engine }) => engine === key),
          hitsIn(world.bySource, source.id),
        ),
      ]),
    );
    return { source, count, base, is_gap: isGap(source, count, base), byEngine, rounds: world.rounds };
  });
}

export async function findSource(ctx: ReadContext, id: string): Promise<Source> {
  const source = await ctx.trx
    .selectFrom('cited_sources as source')
    .leftJoin('venues as venue', 'venue.id', 'source.venue_id')
    .selectAll('source')
    .select('venue.name as venue_name')
    .where('source.org_id', '=', ctx.orgId)
    .where('source.id', '=', id)
    .executeTakeFirst();
  if (source === undefined) throw refuse.notFound('source');
  ctx.inScope(source.product_id);
  return source;
}

/** What would put the product on the page: the table of 10 section 5.3. */
function wayInto(source: Source): { says: string; task_kind: TaskKind | null } {
  if (source.kind === 'own_page') {
    return { says: "It is the product's own page. Keep it current.", task_kind: 'search.page_refresh' };
  }
  if (source.names_us === 'yes') return { says: 'It names the product already.', task_kind: null };
  if (source.kind === 'video') {
    return { says: 'Record a video of the same job done with the product.', task_kind: 'answers.demo_video' };
  }
  switch (source.way_in) {
    case 'form':
      return {
        says: 'The place takes a listing through its form.',
        task_kind: 'communities.directory_submission',
      };
    case 'thread':
      return {
        says: 'Answer in the thread, inside the rules of the place.',
        task_kind: 'communities.community_reply',
      };
    case 'pull_request':
      return { says: 'The list takes changes as a pull request.', task_kind: 'oss.list_submission' };
    case 'author':
      return { says: 'Write once to the author of the page.', task_kind: 'answers.author_ask' };
    default:
      break;
  }
  if (source.kind === 'other_product') {
    return {
      says: "It is another product's own page. Answer the same question on a page of ours.",
      task_kind: 'search.comparison_page',
    };
  }
  if (source.kind === 'documentation' || source.way_in === 'ours') {
    return { says: 'Answer the same question on a page of ours.', task_kind: 'search.page_new' };
  }
  return { says: 'No way in is known.', task_kind: null };
}

async function showWayIn(ctx: ReadContext, source: Source): Promise<Got['way_in']> {
  const { says, task_kind } = wayInto(source);
  const kind = task_kind === null ? null : taskKind(task_kind);
  const held = source.venue_id === null ? null : await placeHeld(ctx, await findEntry(ctx, source.venue_id));
  const listing =
    source.venue_id === null
      ? undefined
      : await ctx.trx
          .selectFrom('venue_listings')
          .select(['id', 'state', 'url'])
          .where('org_id', '=', ctx.orgId)
          .where('product_id', '=', source.product_id)
          .where('venue_id', '=', source.venue_id)
          .executeTakeFirst();
  const route = source.way_in === 'thread' ? held?.routes.reply_route : held?.routes.post_route;
  return {
    way: source.way_in as Got['way_in']['way'],
    says,
    task_kind,
    // An answer in a place and a form of it follow the rulebook. Every other task has the route of its kind.
    routes:
      kind === null ? [] : kind.engine === 'communities' && route !== undefined ? [route] : [...kind.routes],
    text_tiers:
      kind === null
        ? []
        : kind.tier_from === 'venue' && held !== null
          ? [held.text_tier]
          : [...kind.text_tiers],
    effort: kind?.effort ?? null,
    venue:
      held === null
        ? null
        : {
            id: held.entry.id,
            name: held.entry.name,
            network: held.entry.network,
            post_route: held.routes.post_route,
            reply_route: held.routes.reply_route,
            text_tier: held.text_tier,
          },
    listing: listing ?? null,
  };
}

const answersShown = 50;

export async function getSource(ctx: ReadContext, input: MainInput<'sample.source_get'>): Promise<Got> {
  const source = await findSource(ctx, input.source_id);
  await findProduct(ctx, source.product_id);
  const world = await readWorld(ctx, {
    product_id: source.product_id,
    setting: input.setting,
    window: input.window,
  });
  await quoteTitles(ctx, [source]);
  const hits = hitsIn(world.bySource, source.id);
  const pooled = world.readings.filter(({ engine }) => isAssistant(engine));
  const byPrompt = [...new Set(world.readings.filter((one) => hits(one) > 0).map(({ prompt }) => prompt))];
  const texts =
    byPrompt.length === 0
      ? []
      : await ctx.trx
          .selectFrom('prompts')
          .select(['id', 'text'])
          .where('org_id', '=', ctx.orgId)
          .where('id', 'in', byPrompt)
          .execute();
  const { rows } =
    world.rounds.ids.length === 0
      ? { rows: [] }
      : await sql<{
          id: string;
          engine: string;
          asked_at: Date | null;
          named: boolean | null;
          position: number;
        }>`
    with ${judged(ctx.orgId, world.of)}
    select j.id, j.engine, j.asked_at, j.named, min(c.position)::integer as position
    from judged j join answer_citations c on c.org_id = j.org_id and c.sample_id = j.id
      and c.sampled_at = j.sampled_at
    join cited_sources o on ${toSource}
    where j.is_good and j.interface = 'consumer' and o.id = ${source.id}
    group by j.id, j.engine, j.asked_at, j.named, j.sampled_at
    order by j.sampled_at desc, j.id limit ${answersShown}`.execute(ctx.trx);
  return {
    source: showSource(world, source),
    window: showWindow(world.rounds, lastDayIn(world.readings)),
    way_in: await showWayIn(ctx, source),
    prompts: texts
      .map(({ id, text }) => {
        const own = (some: readonly Reading[]) => some.filter(({ prompt }) => prompt === id);
        // A prompt whose only citing answer is an AI Overview is counted over every engine that is read.
        const cells = total(own(pooled), hits) > 0 ? own(pooled) : own(world.readings);
        return { prompt_id: id, text, count: total(cells, hits), base: total(cells, answersOf) };
      })
      .sort((a, b) => b.count - a.count || a.text.localeCompare(b.text)),
    answers: rows.map((row) => ({
      sample_id: row.id,
      engine: row.engine,
      engine_name: engineName(row.engine),
      asked_at: row.asked_at?.toISOString() ?? null,
      named: row.named,
      position: row.position,
    })),
  };
}

/** `sample.source_check`: the page is read by a job, because a change calls nothing outside. */
export async function checkSource(ctx: WriteContext, id: string): Promise<MainData<'sample.source_check'>> {
  const source = await findSource(ctx, id);
  await productToChange(ctx, source.product_id);
  await ctx.enqueue({
    kind: 'sample.read_source',
    payload: { cited_source_id: source.id },
    key: `sample.read_source:${source.id}`,
  });
  ctx.record({ kind: 'cited_source', id: source.id, name: source.host, product_id: source.product_id });
  return {
    source_id: source.id,
    url: source.url,
    reading: 'queued',
    names_us: source.names_us as Got['source']['names_us'],
    checked_at: source.checked_at?.toISOString() ?? null,
  };
}
