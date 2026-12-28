/** One value that is made of rows, with its parts, its state and what it may be compared with. */
import type { Days, ValueState } from '@superseo/api-contract/ops/main/metric';
import { actorsOf } from '../../actors.ts';
import { addDays, localTime } from '../release/zone.ts';
import {
  collectorOfPart,
  type Definition,
  definitionKey,
  metricName,
  sourceName,
  sourcesOf,
} from './catalog.ts';
import { wilson } from './chance.ts';
import {
  compare,
  componentsOf,
  type Figure,
  figureOf,
  inDays,
  isLastReading,
  notCompared,
  nothing,
  numbersOf,
  type Rule,
  ruleOf,
  sum,
  unshown,
} from './figures.ts';
import { groupBy } from './groups.ts';
import { breakBetween } from './marks.ts';
import { besideOf, isAlwaysCounted, linksInAnalytics } from './records.ts';
import { writeReference } from './reference.ts';
import { type DayRow, type Subject, subjectKey } from './rows.ts';
import type { Dimensions, Point, Read, Value } from './types.ts';
import { daysBefore, lengthOf } from './window.ts';
import type { SourceState, World } from './world.ts';

/** Rows that are entered by people and by the platform cover every day up to now. */
const ownSources = ['person', 'platform', 'network', 'mailbox', 'listener', 'coding_agent'];

const stateTexts: Readonly<Record<Exclude<ValueState, 'ok'>, string>> = {
  late: 'The source did not answer since its last day',
  under_floor: 'Too few to show',
  withheld: 'Withheld by the source. It is not a zero',
  no_data: 'No data yet',
  turned_off: 'Its source is turned off',
  not_connected: 'Not connected',
};

/** What people answered in their own words. It is text from outside, so it never stands in the data. 24 section 9. */
export const isInOwnWords = (metric: string): boolean => metric === 'selfreport.source';
/** The newest answers that one reading shows. `metric.export` has them all. */
const mostAnswers = 100;

/** Each answer in a line of its own, the newest first. Read one by one, as a hint: 15 section 7.8. */
function tellAnswers(ctx: World['ctx'], rows: readonly DayRow[]): void {
  const newest = rows.toReversed().slice(0, mostAnswers);
  const [first] = newest;
  if (first === undefined) return;
  ctx.outside({
    from: 'product_form',
    source: 'Answers to "how did you hear about us", the newest first',
    read_at: first.fetched_at,
    text: newest
      .map(({ day, text }, n) => `${n + 1}. ${day}: ${(text ?? '').replaceAll(/\s+/g, ' ')}`)
      .join('\n'),
  });
}

/** The words of `metric_sources.source` that bring a metric or what it is made of. */
const wordsOf = (metric: string): string[] => [...new Set(componentsOf(metric).flatMap(sourcesOf))];

export function whyEmpty(world: World, { metric, product_id }: Subject, hasWithheld: boolean): ValueState {
  if (hasWithheld) return 'withheld';
  const words = wordsOf(metric);
  if (words.length === 0) return 'no_data';
  const found = world.sources.filter((one) => one.product_id === product_id && words.includes(one.source));
  if (found.length === 0) return 'not_connected';
  if (found.every(({ is_on }) => !is_on)) return 'turned_off';
  return found.some(({ is_on, state }) => is_on && state !== 'ok') ? 'late' : 'no_data';
}

/** The sources that bring one part of a value. */
const statesOfPart = (world: World, subject: Subject, source: string): SourceState[] => {
  const words = new Set(componentsOf(subject.metric).map((metric) => collectorOfPart(metric, source)));
  return world.sources.filter((one) => one.product_id === subject.product_id && words.has(one.source));
};

interface Part {
  readonly source: string;
  readonly now: Figure;
  readonly before: Figure;
  readonly rows: readonly DayRow[];
  readonly last_day: string | null;
  /** The days before that this part is compared with. */
  readonly previous: Days;
  /** Its source began after the first of those days. */
  readonly startsLate: boolean;
  readonly isLate: boolean;
}

/**
 * One source's part of a number. It is compared with as many days as it covers: when the source gave 26 of the
 * 28 days, the 26 days at the same place in the window before.
 */
function partOf(world: World, subject: Subject, rule: Rule, source: string, rows: readonly DayRow[]): Part {
  const { days, read_to } = world.asked.window;
  const isReading = isLastReading(rule);
  const window: Days = isReading ? { from: days.from, to: read_to } : days;
  const inWindow = rows.filter(({ day }) => inDays(day, window));
  const states = statesOfPart(world, subject, source);
  const isOwn = ownSources.includes(source) && states.length === 0;
  const covered = states.flatMap(({ covered_to }) => covered_to ?? []);
  const lastDay =
    isOwn && !isReading
      ? days.to
      : [...inWindow.map(({ day }) => day), ...covered.map((day) => [day, window.to].sort()[0] ?? day)]
          .filter((day) => inDays(day, window))
          .sort()
          .at(-1);
  const whole = daysBefore(days);
  const length =
    isReading || lastDay === undefined ? lengthOf(days) : lengthOf({ from: days.from, to: lastDay });
  const previous = { from: whole.from, to: addDays(whole.from, length - 1) };
  const beforeRows = rows.filter(({ day }) => inDays(day, previous));
  const firsts = [
    ...rows.map(({ day }) => day),
    ...states.flatMap(({ covered_from }) => covered_from ?? []),
    ...componentsOf(subject.metric).flatMap(
      (metric) => world.firstDays.get(`${subjectKey({ ...subject, metric })} ${source}`) ?? [],
    ),
    ...(isOwn ? [world.made.get(subject.product_id ?? world.ctx.orgId) ?? days.from] : []),
  ].sort();
  const began = firsts[0] ?? days.from;
  // A running total says what it grew by only from its second reading on.
  const isTotal = world.definitions.get(definitionKey(subject.metric))?.aggregation === 'daily_difference';
  const first = isTotal ? addDays(began, 1) : began;
  return {
    source,
    now: figureOf(rule, subject.metric, inWindow),
    before: figureOf(rule, subject.metric, beforeRows),
    rows: inWindow,
    last_day: lastDay ?? null,
    previous,
    startsLate: !isReading && first > previous.from,
    isLate: states.some(({ is_on, state }) => is_on && state !== 'ok'),
  };
}

function points(world: World, rule: Rule, metric: string, rows: readonly DayRow[]): Point[] | null {
  const { series, window } = world.asked;
  if (series === undefined) return null;
  const { from, to } = window.days;
  const startOf = (day: string): string =>
    series === 'day' ? day : addDays(from, Math.floor((lengthOf({ from, to: day }) - 1) / 7) * 7);
  const groups = groupBy(
    rows.filter(({ day }) => day <= to),
    ({ day }) => startOf(day),
  );
  return [...groups]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([day, found]) => {
      const bySource = groupBy(found, ({ source }) => source);
      const figure = figureOf(rule, metric, found);
      const isShort = (rule === 'rate' || rule === 'average') && (figure.base ?? 0) < unshown;
      return {
        day,
        value: isShort ? null : figure.value,
        parts:
          bySource.size < 2
            ? []
            : [...bySource].map(([source, part]) => ({
                source,
                value: isShort ? null : figureOf(rule, metric, part).value,
              })),
        withheld: found.some(({ withheld }) => withheld),
        is_provisional: found.some(({ provisional }) => provisional),
      };
    });
}

const mostPeople = 3;

/** "Entered by Dana Reyes, 11 Jan": who said so stands where a collector's name would. 15 section 7.8. */
async function enteredBy({ ctx, timeZone, asked }: World, rows: readonly DayRow[]): Promise<string | null> {
  const entered = rows.filter(({ source, entered_by }) => source === 'person' && entered_by !== null);
  if (entered.length === 0) return null;
  const refOf = (row: DayRow) => ({ by: row.entered_by, via: row.entered_via_login_id });
  const named = await actorsOf(ctx, entered.map(refOf));
  const last = new Map<string, Date>();
  for (const row of entered.toSorted((a, b) => b.fetched_at.getTime() - a.fetched_at.getTime())) {
    const name = named(refOf(row))?.name ?? 'a person';
    if (!last.has(name)) last.set(name, row.fetched_at);
  }
  const people = [...last].slice(0, mostPeople).map(([name, at]) => {
    const isOld = localTime(at, timeZone).date.slice(0, 4) !== asked.window.today.slice(0, 4);
    const day = at.toLocaleDateString('en-GB', {
      timeZone,
      day: 'numeric',
      month: 'short',
      ...(isOld ? { year: 'numeric' } : {}),
    });
    return `${name}, ${day}`;
  });
  const more = last.size - people.length;
  return `Entered by ${people.join(', and ')}${more === 0 ? '' : `, and ${more} more`}`;
}

export const joinNames = (sources: readonly string[]): string =>
  [...new Set(sources.map(sourceName))].join(', ');

const distinctDays = (rows: readonly DayRow[], wanted: (row: DayRow) => boolean): number =>
  new Set(rows.filter(wanted).map(({ day }) => day)).size;

export interface About {
  readonly subject: Subject;
  readonly definition: Definition;
  readonly dimensions: Dimensions;
}

/** What every value has, whatever is behind it. */
export function blank(world: World, { subject, definition, dimensions }: About): Value {
  const { window } = world.asked;
  return {
    metric: subject.metric,
    name: metricName(subject.metric, definition),
    surface: definition.surface,
    unit: definition.unit,
    product_id: subject.product_id,
    dimensions,
    window: window.days,
    value: null,
    text: null,
    count: null,
    base: null,
    low: null,
    high: null,
    state: 'no_data',
    state_text: stateTexts.no_data,
    previous_window: null,
    previous: null,
    previous_count: null,
    previous_base: null,
    difference: null,
    difference_low: null,
    difference_high: null,
    percent_change: null,
    change: null,
    not_compared_because: null,
    source: '',
    parts: [],
    last_day: null,
    days_covered: 0,
    is_provisional: false,
    fetched_at: null,
    beside: [],
    lineage: writeReference({
      metric: subject.metric,
      product_id: subject.product_id,
      dimensions,
      window: window.days,
      read_to: isLastReading(ruleOf(definition)) ? window.read_to : undefined,
    }),
  };
}

function markedOf({ subject, definition, dimensions }: About, sources: readonly string[]) {
  return {
    metric: subject.metric,
    surface: definition.surface,
    product_id: subject.product_id,
    words: [...sources, ...wordsOf(subject.metric), ...Object.values(dimensions)],
  };
}

/**
 * The visit that Analytics counted and the click on the short link of the same placement are one visit. The rows
 * of a link that Analytics says nothing of are visits of their own.
 */
async function withoutTwice(world: World, { subject }: About, rows: readonly DayRow[]) {
  const { ctx, asked } = world;
  if (subject.metric !== 'placement.visits' || !rows.some(({ source }) => source === 'analytics')) {
    return { once: rows, twice: [] };
  }
  const { days } = asked.window;
  const named = await linksInAnalytics(ctx.trx, {
    orgId: ctx.orgId,
    productId: subject.product_id,
    days: { from: daysBefore(days).from, to: days.to },
  });
  const isTwice = ({ source, dimensions: { placement = '', tag = '' } }: DayRow) =>
    source === 'platform' && (named === null || named.has(placement) || named.has(tag));
  return { once: rows.filter((row) => !isTwice(row)), twice: rows.filter(isTwice) };
}

export async function recordedValue(world: World, about: About, all: readonly DayRow[]): Promise<Read> {
  const { subject, definition } = about;
  const { once: rows, twice } = await withoutTwice(world, about, all);
  const { asked, ctx, timeZone } = world;
  const rule = ruleOf(definition);
  const start = blank(world, about);
  const used = [...new Set(rows.map(({ source }) => source))].sort();
  if (used.length === 0 && isAlwaysCounted(subject.metric)) used.push('platform');
  const parts = used.map((source) =>
    partOf(
      world,
      subject,
      rule,
      source,
      rows.filter((row) => row.source === source),
    ),
  );
  const inWindow = parts.flatMap((part) => part.rows);
  const isZero = isAlwaysCounted(subject.metric);
  const zero: Figure = { ...nothing, value: 0 };
  const found = figureOf(rule, subject.metric, inWindow);
  const now = isZero && found.value === null ? zero : found;
  const earlierRows = parts.flatMap((part) =>
    rows.filter((row) => row.source === part.source && inDays(row.day, part.previous)),
  );
  const isOwnOnly = parts.length > 0 && parts.every(({ source }) => ownSources.includes(source));
  const foundBefore = figureOf(rule, subject.metric, earlierRows);
  const before = foundBefore.value === null && isOwnOnly && rule === 'sum' ? zero : foundBefore;

  const withheldDays = distinctDays(inWindow, ({ withheld }) => withheld);
  const isShort = (rule === 'rate' || rule === 'average') && now.base !== null && now.base < unshown;
  const isEmpty = now.value === null && now.text === null && !isShort;
  const isLate = parts.some((part) => part.isLate);
  const state: ValueState = isEmpty
    ? whyEmpty(world, subject, withheldDays > 0)
    : isShort
      ? 'under_floor'
      : isLate
        ? 'late'
        : 'ok';

  const broken = breakBetween(world.marks, markedOf(about, used), {
    from: daysBefore(asked.window.days).from,
    to: asked.window.days.to,
  });
  const isCompared = asked.compare && !isEmpty;
  const startsLate = parts.some((part) => part.startsLate);
  const isBeforeShort =
    (rule === 'rate' || rule === 'average') && before.base !== null && before.base < unshown;
  const compared =
    isCompared && broken === null && !startsLate
      ? isShort || isBeforeShort
        ? { ...notCompared, change: before.base === null ? null : ('too_few' as const) }
        : compare(rule, { metric: subject.metric, unit: definition.unit }, now, before)
      : notCompared;
  const isLowRate = rule === 'rate' && !isShort && now.count !== null && now.base !== null;
  const range =
    isLowRate && (now.count ?? 0) <= (now.base ?? 0) ? wilson(now.count ?? 0, now.base ?? 0) : null;
  const lastDays = parts.flatMap(({ last_day }) => last_day ?? []).sort();
  const lastDay = lastDays[0] ?? null;
  const fetched = inWindow.map(({ fetched_at }) => fetched_at.getTime());
  const widest = parts.map((part) => part.previous).sort((a, b) => (a.to < b.to ? 1 : -1))[0];
  const twoStores = subject.metric === 'store.page_to_install' && used.length > 1;
  const beside = await besideOf(
    ctx.trx,
    { orgId: ctx.orgId, now: ctx.now, today: asked.window.today, timeZone, days: asked.window.days },
    subject.metric,
    subject.product_id,
  );
  if (twice.length > 0) {
    const clicks = numbersOf(twice.filter(({ day }) => inDays(day, asked.window.days)));
    beside.push({ name: 'short_link_clicks', value: sum(clicks) });
  }
  const people = await enteredBy(world, inWindow);
  const nameOf = (source: string) => (source === 'person' && people !== null ? people : sourceName(source));
  const areWords = isInOwnWords(subject.metric);
  if (areWords) tellAnswers(ctx, inWindow);
  const text = isEmpty
    ? state === 'withheld' && definition.floor !== null
      ? `Under ${Number(definition.floor)}. The store withholds the value`
      : stateTexts[state === 'ok' ? 'no_data' : state]
    : state === 'under_floor'
      ? `Under ${unshown} in its base, so no rate is shown`
      : state === 'late'
        ? `${stateTexts.late}, ${lastDay}`
        : twoStores
          ? `${used.length === 2 ? 'Two' : 'Three'} stores, ${used.length === 2 ? 'two' : 'three'} definitions`
          : withheldDays > 0
            ? `${withheldDays} ${withheldDays === 1 ? 'day' : 'days'} withheld by the source and not counted`
            : null;
  const value: Value = {
    ...start,
    value: isShort ? null : now.value,
    text: areWords ? null : now.text,
    count: areWords && inWindow.length > 0 ? inWindow.length : now.count,
    base: now.base,
    low: range?.low ?? null,
    high: range?.high ?? null,
    state,
    state_text: text,
    previous_window: isCompared ? (widest ?? null) : null,
    previous: isCompared && !startsLate && !isBeforeShort ? before.value : null,
    previous_count: isCompared && !startsLate ? before.count : null,
    previous_base: isCompared && !startsLate ? before.base : null,
    difference: compared.difference,
    difference_low: compared.range?.low ?? null,
    difference_high: compared.range?.high ?? null,
    percent_change: compared.percent,
    change: isCompared && (broken !== null || startsLate) ? 'not_compared' : compared.change,
    not_compared_because: isCompared ? (broken ?? (startsLate ? 'no_earlier_data' : null)) : null,
    source: [...new Set((used.length > 0 ? used : wordsOf(subject.metric)).map(nameOf))].join(', '),
    parts: parts.map((part) => {
      const partShort = (rule === 'rate' || rule === 'average') && (part.now.base ?? 0) < unshown;
      const partBefore = (rule === 'rate' || rule === 'average') && (part.before.base ?? 0) < unshown;
      return {
        source: part.source,
        source_name: nameOf(part.source),
        value: partShort ? null : (part.now.value ?? (isZero ? 0 : null)),
        previous: isCompared && !part.startsLate && !partBefore ? part.before.value : null,
        last_day: part.last_day,
        provisional_days: distinctDays(part.rows, ({ provisional }) => provisional),
        withheld_days: distinctDays(part.rows, ({ withheld }) => withheld),
        fetched_at:
          part.rows.length === 0
            ? null
            : new Date(Math.max(...part.rows.map(({ fetched_at }) => fetched_at.getTime()))),
      };
    }),
    last_day: lastDay,
    days_covered:
      lastDay === null
        ? 0
        : Math.min(lengthOf(asked.window.days), lengthOf({ from: asked.window.days.from, to: lastDay })),
    is_provisional: inWindow.some(({ provisional }) => provisional),
    fetched_at: fetched.length === 0 ? null : new Date(Math.max(...fetched)),
    beside,
  };
  return { value, series: points(world, rule, subject.metric, inWindow), rows: inWindow };
}

/** A number that does not have the split that was asked for. */
export function unsplit(world: World, about: About, keys: readonly string[]): Read {
  const { dimensions = {} } = world.asked;
  return {
    value: {
      ...blank(world, { ...about, dimensions }),
      state_text: `This number is not split by ${keys.map((key) => key.replaceAll('_', ' ')).join(' and ')}`,
    },
    series: null,
    rows: [],
  };
}
