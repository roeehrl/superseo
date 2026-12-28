/**
 * What an insight rests on, and how sure that allows it to be. Chapter 15 sections 10, 11 and 12.
 * A piece of evidence is a lineage reference, `check:<id>` or `experiment:<id>`.
 */
import { type Confidence, confidenceLevels } from '@superseo/api-contract/manifest/metrics';
import { refuse } from '@superseo/api-contract/ops';
import type { SlotValue } from '@superseo/api-contract/ops/main/insight';
import type { MechanismChecks, StoreExperiments } from '@superseo/db';
import type { Selectable } from 'kysely';
import { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { isOfAnswers } from './answers.ts';
import { collectorOfPart } from './catalog.ts';
import { componentsOf } from './figures.ts';
import { isOutsideEvent, isOwnChange, type Mark } from './marks.ts';
import { parseReference, type Reference } from './reference.ts';
import type { Value } from './types.ts';
import { valuesOf } from './values.ts';

export type Check = Selectable<MechanismChecks>;
export type Experiment = Selectable<StoreExperiments>;

export type Evidence =
  | { readonly reference: string; readonly kind: 'value'; readonly value: Value | null }
  | { readonly reference: string; readonly kind: 'check'; readonly check: Check | null }
  | { readonly reference: string; readonly kind: 'experiment'; readonly experiment: Experiment | null };

type Parsed =
  | { readonly kind: 'check' | 'experiment'; readonly id: string }
  | { readonly kind: 'value'; readonly reference: Reference };

function parse(text: string): Parsed | null {
  const [, kind, id] = /^(check|experiment):(.+)$/.exec(text) ?? [];
  if (kind !== undefined) {
    return z.uuid().safeParse(id).success ? { kind: kind as 'check' | 'experiment', id: id ?? '' } : null;
  }
  const reference = parseReference(text);
  return reference === null ? null : { kind: 'value', reference };
}

/** Each piece as it is now. A record that is not there is null. */
export async function openEvidence(ctx: ReadContext, texts: readonly string[]): Promise<Evidence[]> {
  const parsed = texts.map((text) => ({ text, found: parse(text) }));
  const idsOf = (kind: 'check' | 'experiment') =>
    parsed.flatMap(({ found }) => (found !== null && found.kind === kind ? [found.id] : []));
  const checkIds = idsOf('check');
  const experimentIds = idsOf('experiment');
  const checks =
    checkIds.length === 0
      ? []
      : await ctx.trx
          .selectFrom('mechanism_checks')
          .selectAll()
          .where('org_id', '=', ctx.orgId)
          .where('id', 'in', checkIds)
          .execute();
  const experiments =
    experimentIds.length === 0
      ? []
      : await ctx.trx
          .selectFrom('store_experiments')
          .selectAll()
          .where('org_id', '=', ctx.orgId)
          .where('id', 'in', experimentIds)
          .execute();
  const values = await valuesOf(
    ctx,
    parsed.flatMap(({ found }) => (found?.kind === 'value' ? [found.reference] : [])),
  );
  return parsed.map(({ text, found }): Evidence => {
    if (found?.kind === 'check') {
      return { reference: text, kind: 'check', check: checks.find(({ id }) => id === found.id) ?? null };
    }
    if (found?.kind === 'experiment') {
      const experiment = experiments.find(({ id }) => id === found.id) ?? null;
      return { reference: text, kind: 'experiment', experiment };
    }
    return { reference: text, kind: 'value', value: values.get(text) ?? null };
  });
}

/** No result of a listing test is shown or used before its date, to anybody. */
export const isReadOn = (experiment: Experiment, today: string): boolean =>
  ['read', 'applied'].includes(experiment.state) &&
  experiment.read_after !== null &&
  experiment.read_after <= today;

const isMissing = (value: Value): boolean =>
  value.value === null && value.text === null && value.state !== 'under_floor';

/** Refuses evidence that is not there, not of this product, not read yet, or of the platform's own work. */
export function checkEvidence(
  evidence: readonly Evidence[],
  { productId, kind, surface, today }: { productId: string; kind: string; surface: string; today: string },
): void {
  const wrong = (reference: string, text: string) => refuse.invalid('evidence', `${reference}: ${text}`);
  for (const one of evidence) {
    if (one.kind === 'check') {
      if (one.check === null || one.check.product_id !== productId) throw refuse.notFound('check');
      if (one.check.checked_at === null || one.check.result === 'unknown') {
        throw wrong(one.reference, 'Nobody has looked yet whether it happened.');
      }
    } else if (one.kind === 'experiment') {
      if (one.experiment === null || one.experiment.product_id !== productId) {
        throw refuse.notFound('experiment');
      }
      if (!isReadOn(one.experiment, today)) {
        throw refuse.state(
          'not read',
          `A test is read from its date on${one.experiment.read_after === null ? '' : `, ${one.experiment.read_after}`}.`,
          'store.experiment_get',
        );
      }
    } else {
      const { value } = one;
      if (value === null) {
        throw wrong(one.reference, 'No stored number has this reference. metric.query answers them.');
      }
      if (value.product_id !== productId) throw refuse.notFound('value');
      if (value.metric.startsWith('ops.') && surface !== 'measure') {
        throw wrong(one.reference, "The platform's own work says nothing about what it did for a product.");
      }
      if (isMissing(value) && kind !== 'missing_number') {
        throw wrong(one.reference, `It has no value: ${value.state_text ?? value.state}.`);
      }
    }
  }
}

const isMove = ({ change }: Value): boolean => change === 'up' || change === 'down';
const isShown = (value: Value): boolean => value.value !== null && value.state !== 'under_floor';

/** What an insight says, as far as code can read it: which numbers its slots stand for. */
export interface Claim {
  readonly kind: string;
  readonly surface: string;
  readonly evidence: readonly Evidence[];
  readonly slots: readonly { readonly lineage: string; readonly value: SlotValue }[];
}

const valuesIn = (evidence: readonly Evidence[]): Value[] =>
  evidence.flatMap((one) => (one.kind === 'value' && one.value !== null ? [one.value] : []));

/** The numbers that stand in its words. Without a slot it speaks of all that it rests on. */
function toldBy({ evidence, slots }: Claim): Value[] {
  const values = valuesIn(evidence);
  const bound = values.filter(({ lineage }) => slots.some((slot) => slot.lineage === lineage));
  return bound.length > 0 ? bound : values;
}

/** The numbers whose two windows it sets side by side. */
const comparedBy = ({ evidence, slots }: Claim): Value[] =>
  valuesIn(evidence).filter(({ lineage }) =>
    slots.some((slot) => slot.lineage === lineage && slot.value !== 'now'),
  );

/** The kinds that say by themselves that something moved. 10 section 5, 22 section 13. */
const moves = ['change', 'answer_moved', 'source_lost'];

/**
 * Whether it says that something changed although no number shows a change: 15 section 12.2, "a change that sits
 * inside the range". What it sets side by side has to have moved, whatever the insight is called.
 */
export function saysUnshownChange(claim: Claim): boolean {
  if (claim.kind === 'no_change') return false;
  const compared = comparedBy(claim);
  if (compared.length > 0) return !compared.some(isMove);
  return moves.includes(claim.kind) && !toldBy(claim).some(isMove);
}

const isOfSearch = ({ metric, dimensions }: Value): boolean =>
  metric.startsWith('search.') ||
  metric.startsWith('bing.') ||
  (metric.startsWith('site.') && Object.values(dimensions).some((one) => /^organic( search)?$/i.test(one)));

/**
 * Whether it judges a change by a number of search, which no insight does while a ranking update settles. The
 * numbers decide it and not the word that the insight files itself under. 09 section 7.
 */
export function judgesSearch(claim: Claim): boolean {
  const judges = !['mechanism', 'missing_number'].includes(claim.kind) || comparedBy(claim).length > 0;
  return judges && (claim.surface === 'search' || valuesIn(claim.evidence).some(isOfSearch));
}

/**
 * The ways by which a number was collected. Every answer of an engine is read by one sampler, and two numbers of
 * one collector are one way: clicks and impressions of Search Console say the same thing twice.
 */
function pathsOf({ metric, parts }: Value): Set<string> {
  if (isOfAnswers(metric)) return new Set(['answers']);
  return new Set(
    parts.flatMap(({ source }) => {
      const words = componentsOf(metric).flatMap((one) => collectorOfPart(one, source) ?? []);
      return words.length === 0 ? [source] : words;
    }),
  );
}

const isApart = (a: Value, b: Value): boolean => {
  const paths = pathsOf(a);
  return [...pathsOf(b)].every((path) => !paths.has(path));
};

/** Where a thing moved: a place in the results that goes down is a better one. */
const wayOf = ({ change, unit }: Value): 'better' | 'worse' =>
  (change === 'up') === (unit === 'place') ? 'worse' : 'better';

const isSameWindow = (a: Value, b: Value): boolean =>
  a.window.from === b.window.from && a.window.to === b.window.to;

/**
 * A number of the insight's words and another one that was collected apart from it, which moved the same way in
 * the same window, while nothing there moved the other way. Undefined: there are no two. 15 section 12.2.
 */
function agreeing(claim: Claim): Value | undefined {
  const moved = valuesIn(claim.evidence).filter((value) => isShown(value) && isMove(value));
  return toldBy(claim).find((told) => {
    if (!moved.includes(told)) return false;
    const inWindow = moved.filter((value) => isSameWindow(value, told));
    return (
      inWindow.every((value) => wayOf(value) === wayOf(told)) &&
      inWindow.some((value) => isApart(value, told))
    );
  });
}

/** The dimensions that name one thing that was changed. */
const things = ['page', 'placement', 'listing', 'repository'];

/** The most changes of the organization's own on one subject in a window. Those of a bundle are one. */
function changesOnOne(marks: readonly Marked[], { window }: Value, told: readonly Value[]): number {
  const own = marks.filter(
    (mark) =>
      isOwnChange(mark.kind) &&
      mark.starts_on <= window.to &&
      // A test runs through the window. Every other change happened on the day that it began.
      (mark.kind === 'test_running'
        ? mark.ends_on === null || mark.ends_on >= window.from
        : mark.starts_on >= window.from),
  );
  const named = told.map(({ dimensions }) => things.flatMap((thing) => dimensions[thing] ?? []));
  const about = named.every((one) => one.length > 0) ? new Set(named.flat()) : null;
  const counted = (subject: string) =>
    new Set(
      own
        .filter((mark) => mark.subject === '' || mark.subject === subject)
        .map(({ bundle_id, id }) => bundle_id ?? id),
    ).size;
  const subjects = own.map(({ subject }) => subject).filter((one) => about === null || about.has(one));
  return Math.max(0, counted(''), ...subjects.map(counted));
}

type Marked = Pick<Mark, 'id' | 'kind' | 'subject' | 'starts_on' | 'ends_on' | 'bundle_id'>;

/**
 * The most that the evidence allows, by the table of 15 section 12.2, with the reason that a refusal gives.
 * `marks` are those of the product and of everything, on the windows of the evidence and the ones before.
 */
export function mostSure(claim: Claim, marks: readonly Marked[]): { level: Confidence; why: string } {
  const { evidence, kind, slots } = claim;
  const values = valuesIn(evidence);
  const told = toldBy(claim);
  const isCompared = slots.some(({ value }) => value !== 'now');
  const checks = evidence.some((one) => one.kind === 'check');
  const experiments = evidence.some((one) => one.kind === 'experiment');
  const proves = values.some((value) => value.unit === 'yes_no' && value.value !== null);
  if (kind === 'mechanism' && !isCompared && (proves || checks)) {
    return { level: 'fact', why: 'A mechanism check is a fact' };
  }
  // What a test measured is its own result: not what clicks or sessions did in the meantime.
  if (kind === 'test' && experiments && !isCompared && told.every(({ surface }) => surface === 'stores')) {
    return { level: 'measured', why: 'A test that was read on its date is measured' };
  }
  // Only a pooled multi-need answer difference whose bootstrap range leaves out zero is measured.
  const isPooledAnswerMove = (value: Value): boolean =>
    isOfAnswers(value.metric) &&
    isMove(value) &&
    value.dimensions.prompt === undefined &&
    value.value !== null &&
    value.state !== 'under_floor' &&
    value.difference_low !== null &&
    value.difference_high !== null;
  if (told.length > 0 && told.every(isPooledAnswerMove)) {
    return { level: 'measured', why: 'A paired difference whose range leaves out zero is measured' };
  }
  if (!values.some(isShown) && !checks && !experiments) {
    return { level: 'too_few_to_tell', why: 'Every number that it rests on is under its floor' };
  }
  const agreed = agreeing(claim);
  if (agreed === undefined) {
    return {
      level: 'possible',
      why: 'It rests on one source, or its sources do not move the same way in the same window',
    };
  }
  const toldSubjects = new Set(
    told.flatMap(({ dimensions }) => things.flatMap((thing) => dimensions[thing] ?? [])),
  );
  const toldMetrics = new Set(told.map(({ metric }) => metric));
  const toldSurfaces = new Set(told.map(({ surface }) => surface));
  const event = marks.find(
    (mark) =>
      isOutsideEvent(mark.kind) &&
      mark.starts_on <= agreed.window.to &&
      (mark.ends_on ?? mark.starts_on) >= agreed.window.from &&
      (mark.subject === '' ||
        toldSubjects.has(mark.subject) ||
        toldMetrics.has(mark.subject) ||
        toldSurfaces.has(mark.subject)),
  );
  if (event !== undefined) {
    return { level: 'possible', why: `An outside event is marked in the window: ${event.kind}` };
  }
  if (changesOnOne(marks, agreed, told) > 1) {
    return { level: 'possible', why: 'More than one change was made on one subject in the window' };
  }
  return { level: 'likely', why: 'Two independent sources move the same way' };
}

/** 0 is the surest. */
export const placeOfConfidence = (level: Confidence): number =>
  confidenceLevels.findIndex(({ key }) => key === level);
