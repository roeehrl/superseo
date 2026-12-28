/**
 * `sample.share`: how often the answers name the product, or another one, with its range and its counts. Chapter 10
 * section 7. It is a share and a range, and never a place in a ranking.
 */
import { answerEngines, answerSampling } from '@superseo/api-contract/manifest/metrics';
import type { MainData, MainInput } from '@superseo/api-contract/ops';
import { refuse } from '@superseo/api-contract/ops';
import type { NamedProducts } from '@superseo/db';
import type { Selectable } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { breakBetween, type Mark, marksIn } from '../metrics/marks.ts';
import { writeReference } from '../metrics/reference.ts';
import { engineName, enginePlace, type Interface, isAssistant } from './engines.ts';
import {
  answersOf,
  compareFigures,
  type Figure,
  figureOf,
  type Hits,
  inScope,
  method,
  notCompared,
  partShare,
  type Scope,
} from './figure.ts';
import { findPrompt, settingFor } from './prompts.ts';
import { type Reading, readReadings, waysOf, withNames } from './readings.ts';
import { findProduct, type Product, readVersions, type ShownSetting } from './set.ts';
import { lastWindows, type Rounds, rounded, roundsOf, showWindow, windowAsked } from './window.ts';

type Answer = MainData<'sample.share'>;
type Item = Answer['items'][number];
type Asked = MainInput<'sample.share'>;
export type NamedProduct = Selectable<NamedProducts>;

export async function findNamed(ctx: ReadContext, id: string, lock = false): Promise<NamedProduct> {
  let query = ctx.trx
    .selectFrom('named_products')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id);
  if (lock) query = query.forUpdate();
  const row = await query.executeTakeFirst();
  if (row === undefined) throw refuse.notFound('named product');
  ctx.inScope(row.product_id);
  return row;
}

/** The product, or every one in use that the caller may see. */
export async function productsAsked(ctx: ReadContext, id: string | undefined): Promise<Product[]> {
  const only = id ?? ctx.productId;
  if (only !== null) return [await findProduct(ctx, only)];
  return ctx.trx
    .selectFrom('products')
    .select(['id', 'key', 'name', 'state', 'paused', 'sample_day'])
    .where('org_id', '=', ctx.orgId)
    .where('state', '!=', 'archived')
    .orderBy('name')
    .orderBy('id')
    .execute();
}

export interface Spans {
  readonly now: Rounds;
  readonly before: Rounds;
}

const assistants = answerEngines.filter(({ key }) => isAssistant(key)).map(({ key }) => key as string);

/** The mark that keeps a window apart from the one before it: a new model, a gap or a changed source. */
export function brokenBetween(
  marks: readonly Mark[],
  { now, before }: Spans,
  about: { metric: string; product_id: string; engine: string | null },
): string | null {
  if (now.to === null || before.from === null) return null;
  return breakBetween(
    marks,
    {
      metric: about.metric,
      surface: 'answers',
      product_id: about.product_id,
      words: ['sampled_answers', ...(about.engine === null ? assistants : [about.engine])],
    },
    { from: before.from, to: now.to },
  );
}

/** The marks from the first day of the window before until the last of this one. */
export const marksOf = async (
  ctx: ReadContext,
  productId: string,
  { now, before }: Spans,
): Promise<Mark[]> =>
  now.to === null || now.from === null
    ? []
    : marksIn(ctx, { from: before.from ?? now.from, to: now.to }, productId);

export const lastDayIn = (readings: readonly Reading[]): string | null =>
  readings.reduce<string | null>(
    (last, { last_day }) => (last_day !== null && (last === null || last_day > last) ? last_day : last),
    null,
  );

/** The state of a figure in one sentence. */
export function sayState({ shown, engines_left_out }: Figure, engine: string | null, rounds: Rounds) {
  switch (shown.state) {
    case 'no_answers':
      return rounds.ids.length === 0
        ? 'No round of this window is closed.'
        : 'No answer of this window was read.';
    case 'thin':
      return `Fewer than ${answerSampling.cell_thin_below_good_runs} answers to a prompt, so these are counts.`;
    case 'few_needs':
      return `Fewer than ${answerSampling.min_needs_for_pooled_range} needs, so these are counts.`;
    case 'incomplete':
      return `Incomplete: too many prompts have fewer than ${answerSampling.cell_thin_below_good_runs} answers at ${engineName(engine ?? '')}.`;
    default:
      return engines_left_out.length === 0
        ? null
        : `Without ${engines_left_out.map(engineName).join(' and ')}, where too many prompts have too few answers.`;
  }
}

/** How the answers are counted for one product. `sample.named_list` counts in the same way. */
export interface Counted {
  readonly metric: Item['metric'];
  readonly named_product_id: string | null;
  readonly name: string;
  readonly hits: Hits;
  readonly first: Hits;
  readonly byWay: (way: (typeof waysOf)[number]) => Hits;
  /** The answers that can tell: for ours the plain match is enough, and for another only the reader's list. */
  readonly base: (reading: Reading) => Reading;
}

export function countedAs(product: Pick<Product, 'name'>, named: NamedProduct | null): Counted {
  if (named === null || named.is_ours) {
    return {
      metric: 'answers.named',
      named_product_id: named?.id ?? null,
      name: named?.name ?? product.name,
      hits: (reading) => reading.named,
      first: (reading) => reading.named_first,
      byWay: (way) => (reading) => reading.ways[way].named,
      base: (reading) => reading,
    };
  }
  return {
    metric: 'answers.others',
    named_product_id: named.id,
    name: named.name,
    hits: (reading) => reading.products[named.id]?.named ?? 0,
    first: (reading) => reading.products[named.id]?.named_first ?? 0,
    byWay: (way) => (reading) => reading.products[named.id]?.ways[way] ?? 0,
    base: withNames,
  };
}

/** One line of the answer: which engine, which prompts, and which place when mixed. */
interface Line {
  readonly engine: string | null;
  readonly by: Interface;
  readonly prompt_id: string | null;
  readonly need: string | null;
  readonly kind: string | null;
  readonly place: string | null;
}

/** The lines that these answers can give, for what the shares are asked by. Runner and cloud are never pooled. */
function linesOf(input: Asked, readings: readonly Reading[]): Line[] {
  const engine = input.engine ?? null;
  const places = [...new Set(readings.map(({ place }) => place))].sort();
  const splitPlaces: readonly (string | null)[] = places.length > 0 ? places : [null];
  return splitPlaces.flatMap((place) => {
    const scoped = place === null ? readings : readings.filter((one) => one.place === place);
    const whole = { prompt_id: input.prompt_id ?? null, need: null, kind: input.kind ?? null, place };
    const own = scoped.filter(inScope({ engine, by: 'consumer', is_one_prompt: false }));
    const each = <Key>(keyOf: (reading: Reading) => Key): Key[] => [...new Set(own.map(keyOf))];
    switch (input.by ?? 'engine') {
      case 'window':
        return [{ engine, by: 'consumer', ...whole }];
      case 'prompt':
        return each(({ prompt }) => prompt).map((prompt_id) => ({
          engine,
          by: 'consumer',
          ...whole,
          prompt_id,
        }));
      case 'need':
        return each(({ need }) => need).map((need) => ({ engine, by: 'consumer', ...whole, need }));
      case 'kind':
        return each(({ kind }) => kind).map((kind) => ({ engine, by: 'consumer', ...whole, kind }));
      default: {
        const read = new Map<string, Line>();
        for (const one of scoped) {
          if (engine === null || one.engine === engine) {
            read.set(`${one.engine} ${one.by}`, { engine: one.engine, by: one.by, ...whole });
          }
        }
        const lines = [...read.values()].sort(
          (a, b) => enginePlace(a.engine ?? '') - enginePlace(b.engine ?? '') || b.by.localeCompare(a.by),
        );
        const first: Line = { engine, by: 'consumer', ...whole };
        return engine === null || lines.length === 0 ? [first, ...lines] : lines;
      }
    }
  });
}

interface World {
  readonly product: Product;
  readonly setting: ShownSetting | null;
  readonly spans: Spans;
  readonly counted: Counted;
  readonly now: readonly Reading[];
  readonly before: readonly Reading[];
  readonly marks: readonly Mark[];
  readonly compare: boolean;
}

function lineageOf(world: World, line: Line): string | null {
  const { from, to } = world.spans.now;
  // The catalog has no split by the kind of a prompt, and counts neither API answers nor prompts that name us.
  if (from === null || to === null || line.by === 'api' || line.kind !== null) return null;
  const country = world.setting?.country ?? null;
  return writeReference({
    metric: world.counted.metric,
    product_id: world.product.id,
    dimensions: {
      ...(line.engine === null ? {} : { engine: line.engine }),
      ...(line.prompt_id === null ? {} : { prompt: line.prompt_id }),
      ...(line.need === null ? {} : { need: line.need }),
      ...(country === null ? {} : { country }),
      ...(line.place === null || line.place === '' ? {} : { place: line.place }),
      ...(world.counted.metric === 'answers.others' ? { product: world.counted.name } : {}),
    },
    window: { from, to },
  });
}

function showLine(world: World, line: Line): Item {
  const { counted, spans, setting } = world;
  const scope: Scope = { engine: line.engine, by: line.by, is_one_prompt: line.prompt_id !== null };
  const ofLine = (readings: readonly Reading[]) =>
    readings.filter(
      (one) =>
        (line.place === null || one.place === line.place) &&
        (line.prompt_id === null || one.prompt === line.prompt_id) &&
        (line.need === null || one.need === line.need) &&
        (line.kind === null || one.kind === line.kind),
    );
  const read = ofLine(world.now);
  const now = read.map(counted.base);
  const figure = figureOf(now, counted.hits, scope);
  const own = now.filter(inScope(scope));
  const total = (of: Hits) => own.reduce((all, one) => all + of(one), 0);
  const goodAnswers = figure.good.reduce((all, one) => all + one.answers, 0);
  const engines = [...new Set(own.map(({ engine }) => engine))].sort(
    (a, b) => enginePlace(a) - enginePlace(b),
  );
  const about = { metric: counted.metric, product_id: world.product.id, engine: line.engine };
  return {
    product_id: world.product.id,
    metric: counted.metric,
    unit: 'share',
    named_product_id: counted.named_product_id,
    name: counted.name,
    engine: line.engine,
    engine_name: line.engine === null ? null : engineName(line.engine),
    interface: line.by,
    prompt_id: line.prompt_id,
    need: line.need,
    kind: line.kind as Item['kind'],
    setting,
    window: showWindow(spans.now, lastDayIn(own)),
    set_versions: [...spans.now.versions],
    ...figure.shown,
    state_text: sayState(figure, line.engine, spans.now),
    named_first: figureOf(now.map(withNames), counted.first, scope).shown,
    failed: total(({ failed }) => failed),
    not_read: total(({ not_read }) => not_read),
    names_not_read: read.filter(inScope(scope)).reduce((all, one) => all + one.names_not_read, 0),
    prompts: new Set(own.map(({ prompt }) => prompt)).size,
    needs: new Set(own.map(({ need }) => need)).size,
    thin_cells: own.filter((one) => answersOf(one) < answerSampling.cell_thin_below_good_runs).length,
    engines_left_out: [...figure.engines_left_out],
    mechanisms: waysOf.flatMap((key) => {
      const share = partShare(figure, ({ ways }) => ways[key].answers, counted.byWay(key), scope);
      return share.base === 0 ? [] : [{ key, of_answers: rounded(share.base / goodAnswers), ...share }];
    }),
    ...(world.compare
      ? compareFigures(
          figure,
          figureOf(ofLine(world.before).map(counted.base), counted.hits, scope),
          brokenBetween(world.marks, spans, about),
          scope,
        )
      : notCompared),
    source: (engines.length > 0 ? engines : line.engine === null ? assistants : [line.engine])
      .map(engineName)
      .join(', '),
    last_day: lastDayIn(own),
    lineage: lineageOf(world, line),
  };
}

export async function getShares(ctx: ReadContext, input: Asked): Promise<Answer> {
  const named = input.named_product_id === undefined ? null : await findNamed(ctx, input.named_product_id);
  const prompt = input.prompt_id === undefined ? null : await findPrompt(ctx, input.prompt_id);
  // A prompt or a named product says which product is meant.
  const productId = input.product_id ?? named?.product_id ?? prompt?.product_id;
  if (named !== null && named.product_id !== productId) {
    throw refuse.invalid('named_product_id', 'It was named in the answers of another product.');
  }
  if (prompt !== null && prompt.product_id !== productId) {
    throw refuse.invalid('prompt_id', 'It is a prompt of another product.');
  }
  const asked = windowAsked(input.window);
  const items: Item[] = [];
  for (const product of await productsAsked(ctx, productId)) {
    const wanted = input.setting ?? (prompt === null ? undefined : await settingFor(ctx, prompt));
    const { setting } = await readVersions(ctx, product.id, wanted);
    const windows =
      input.by === 'window'
        ? await lastWindows(ctx, product.id, setting)
        : [await roundsOf(ctx, product.id, setting, asked)];
    const read = new Map<string, Promise<Reading[]>>();
    // The window before one of a trend is the next one of the trend, so each is read once.
    const readingsOf = (rounds: Rounds) => {
      const key = rounds.ids.join();
      const found =
        read.get(key) ??
        readReadings(ctx, {
          product_id: product.id,
          setting,
          rounds,
          prompt_id: input.prompt_id,
          kind: input.kind,
        });
      read.set(key, found);
      return found;
    };
    const compare = input.compare !== 'none';
    for (const spans of windows) {
      const world: World = {
        product,
        setting,
        spans,
        counted: countedAs(product, named),
        now: await readingsOf(spans.now),
        before: compare ? await readingsOf(spans.before) : [],
        marks: compare ? await marksOf(ctx, product.id, spans) : [],
        compare,
      };
      for (const line of linesOf(input, world.now)) items.push(showLine(world, line));
    }
  }
  return { items, method };
}
