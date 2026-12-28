/** One share of AI answers as a value. `answers.ts` has the method. */
import type { Days } from '@superseo/api-contract/ops/main/metric';
import { addDays } from '../release/zone.ts';
import {
  type AnswerRow,
  answerDimensions,
  itemDimension,
  promptDifference,
  type Share,
  shareDifference,
  shareIn,
} from './answers.ts';
import { sourceName } from './catalog.ts';
import { inDays, latestOf, outside } from './figures.ts';
import { groupBy } from './groups.ts';
import { breakBetween } from './marks.ts';
import { type About, blank, joinNames, unsplit } from './recorded.ts';
import type { Dimensions, Read, Value } from './types.ts';
import { daysBefore, lengthOf } from './window.ts';
import type { World } from './world.ts';

const rowDimension = (row: AnswerRow, key: string): string | undefined =>
  key === 'engine' || key === 'prompt' || key === 'need' || key === 'country' || key === 'place'
    ? row[key]
    : undefined;

function answerValue(world: World, about: About, all: readonly AnswerRow[], dimensions: Dimensions): Read {
  const { subject, definition } = about;
  const { asked } = world;
  const itemKey = itemDimension[subject.metric];
  const item = itemKey === undefined ? '' : (dimensions[itemKey] ?? '');
  const engine = dimensions.engine ?? null;
  const ours = all.filter((row) =>
    Object.entries(dimensions).every(([key, value]) => key === itemKey || rowDimension(row, key) === value),
  );
  // A new model starts a new baseline for its engine: what was read before it is in no figure with it.
  const starts = (row: AnswerRow, days: Days): string | undefined =>
    world.marks.find(
      (mark) =>
        mark.kind === 'engine_release' &&
        (mark.product_id === null || mark.product_id === row.product_id) &&
        (mark.subject === '' || mark.subject === row.engine) &&
        inDays(mark.starts_on, days),
    )?.starts_on;
  const pick = (days: Days) =>
    ours.filter((row) => inDays(row.day, days) && row.day >= (starts(row, days) ?? days.from));
  const previous = daysBefore(asked.window.days);
  const only = { engine, prompt: dimensions.prompt ?? null };
  const nowRows = pick(asked.window.days);
  const now = shareIn(nowRows, subject.metric, item, only);
  const before = shareIn(pick(previous), subject.metric, item, only);
  const start = blank(world, { subject, definition, dimensions });
  if (now.base === 0) return { value: start, series: asked.series === undefined ? null : [], rows: [] };
  const usedEngines = [...new Set(now.cells.map((cell) => cell.engine))];
  const broken = breakBetween(
    world.marks,
    {
      metric: subject.metric,
      surface: definition.surface,
      product_id: subject.product_id,
      words: [...usedEngines, 'ai_engine'],
    },
    { from: previous.from, to: asked.window.days.to },
  );
  const compared =
    asked.compare && broken === null && before.base > 0
      ? only.prompt !== null
        ? promptDifference(now, before)
        : shareDifference(now, before)
      : null;
  const last = latestOf(nowRows);
  const fetched = nowRows.map(({ last_at }) => new Date(last_at).getTime());
  const incomplete =
    now.incomplete.length === 0 ? null : `Left out as incomplete: ${joinNames(now.incomplete)}`;
  const fetchedAt = fetched.length === 0 ? null : new Date(Math.max(...fetched));
  const engines = [...new Set(nowRows.map((row) => row.engine))].filter(
    (one) => engine !== null || usedEngines.includes(one),
  );
  const enginePart = (rows: readonly AnswerRow[], one: string): Share =>
    shareIn(rows, subject.metric, item, { engine: one, prompt: only.prompt });
  const value: Value = {
    ...start,
    value: now.value,
    count: now.count,
    base: now.base,
    low: now.range?.low ?? null,
    high: now.range?.high ?? null,
    state: now.under_floor === null ? 'ok' : 'under_floor',
    state_text: now.under_floor ?? incomplete,
    previous_window: asked.compare ? previous : null,
    previous: asked.compare ? before.value : null,
    previous_count: asked.compare && before.base > 0 ? before.count : null,
    previous_base: asked.compare && before.base > 0 ? before.base : null,
    difference: now.value === null ? null : (compared?.difference ?? null),
    difference_low: now.value === null ? null : (compared?.range?.low ?? null),
    difference_high: now.value === null ? null : (compared?.range?.high ?? null),
    change: !asked.compare
      ? null
      : broken !== null || before.base === 0
        ? 'not_compared'
        : now.value === null || compared === null || compared.range === null
          ? 'too_few'
          : outside(compared.range),
    not_compared_because: asked.compare ? (broken ?? (before.base === 0 ? 'no_earlier_data' : null)) : null,
    source: joinNames(engines.length === 0 ? ['ai_engine'] : engines),
    parts: engines.map((one) => {
      const partRows = nowRows.filter((row) => row.engine === one);
      return {
        source: one,
        source_name: sourceName(one),
        value: enginePart(partRows, one).value,
        previous: asked.compare ? enginePart(pick(previous), one).value : null,
        last_day: latestOf(partRows)?.day ?? null,
        provisional_days: 0,
        withheld_days: 0,
        fetched_at: new Date(Math.max(...partRows.map(({ last_at }) => new Date(last_at).getTime()))),
      };
    }),
    last_day: last?.day ?? null,
    days_covered: new Set(nowRows.map(({ day }) => day)).size,
    fetched_at: fetchedAt,
  };
  const { series, window } = asked;
  const slotOf = (day: string) =>
    series === 'day'
      ? day
      : addDays(window.days.from, Math.floor((lengthOf({ from: window.days.from, to: day }) - 1) / 7) * 7);
  return {
    value,
    // One round is too few runs for a share with a range: a point says what was counted, engine by engine.
    series:
      series === undefined
        ? null
        : [...groupBy(nowRows, ({ day }) => slotOf(day))]
            .sort(([a], [b]) => (a < b ? -1 : 1))
            .map(([day, found]) => {
              const countIn = (rows: readonly AnswerRow[], one: string | null) => {
                const share = shareIn(rows, subject.metric, item, { engine: one, prompt: 'any' });
                return share.base === 0 ? null : share.count / share.base;
              };
              return {
                day,
                value: countIn(found, engine),
                parts:
                  engines.length < 2
                    ? []
                    : engines.map((one) => ({ source: one, value: countIn(found, one) })),
                withheld: false,
                is_provisional: false,
              };
            }),
    rows: [],
  };
}

export function answerReads(world: World, about: About): Read[] {
  const { subject } = about;
  const { by, dimensions = {}, window } = world.asked;
  const itemKey = itemDimension[subject.metric];
  const known: readonly string[] = answerDimensions;
  const keys = [...new Set([...Object.keys(dimensions), ...(by === undefined ? [] : [by])])];
  const rows = world.answers.filter((row) => row.product_id === subject.product_id);
  const isKnown = keys.every(
    (key) => known.includes(key) && ((key !== 'host' && key !== 'product') || key === itemKey),
  );
  if (!isKnown) return [unsplit(world, about, keys)];
  const matching = rows.filter(
    (row) =>
      inDays(row.day, window.days) &&
      Object.entries(dimensions).every(([key, value]) => key === itemKey || rowDimension(row, key) === value),
  );
  // Two countries or places (cloud vs runner) are never one figure.
  const countries = new Set(matching.map(({ country }) => country));
  const places = new Set(matching.map(({ place }) => place));
  const split = [
    ...new Set([
      ...keys,
      ...(countries.size > 1 ? ['country'] : []),
      ...(places.size > 1 ? ['place'] : []),
      ...(itemKey === undefined ? [] : [itemKey]),
    ]),
  ];
  const combinations = new Map<string, Dimensions>();
  for (const row of matching) {
    const items =
      itemKey === undefined
        ? ['']
        : dimensions[itemKey] !== undefined
          ? [dimensions[itemKey]]
          : Object.keys(itemKey === 'host' ? row.hosts : row.products);
    for (const item of items) {
      const one = Object.fromEntries(
        split.map((key) => [key, key === itemKey ? item : (rowDimension(row, key) ?? '')]),
      );
      combinations.set(JSON.stringify(one), one);
    }
  }
  if (combinations.size === 0)
    return [{ value: blank(world, { ...about, dimensions }), series: null, rows: [] }];
  return [...combinations.values()].map((one) =>
    answerValue(world, about, matching.length === 0 ? [] : rows, one),
  );
}
