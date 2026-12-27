/**
 * Metrics, their sources and runs, samples, clicks, annotations, checks, readings, revisions and insights.
 * Chapter 27 section 13, the states of chapter 21 sections 18, 19 and 25.
 */
import type {
  Annotations,
  CollectorRuns,
  Insights,
  LinkClicks,
  MechanismChecks,
  MetricDefs,
  MetricSnapshots,
  MetricSources,
  Readings,
  Revisions,
  Samples,
} from '@superseo/db';
import type { Build, Given } from './build.ts';

const DAY_MS = 24 * 3_600_000;

/** The day of the test's clock, moved by whole days. */
const day = (build: Build, offsetDays = 0): string =>
  build
    .at(offsetDays * DAY_MS)
    .toISOString()
    .slice(0, 10);

const daysAfter = (date: string | Date, days: number): string =>
  new Date(new Date(date).getTime() + days * DAY_MS).toISOString().slice(0, 10);

/** A metric of our own making. A test database holds no seed, so a value needs its definition made first. */
export const buildMetricDef = (build: Build, values: Given<MetricDefs> = {}) =>
  build.row('metric_defs', {
    key: `sample.metric_${build.next()}`,
    surface: 'search',
    unit: 'count',
    aggregation: 'sum',
    ...values,
  });

/** A source that is on, free and up to date. */
export const buildMetricSource = (build: Build, values: Given<MetricSources, 'org_id' | 'product_id'>) =>
  build.row('metric_sources', {
    source: 'search_console',
    target: `https://target-${build.next()}.example`,
    ...values,
  });

/** A run of the schedule that waits for a worker. */
export const buildCollectorRun = (
  build: Build,
  values: Given<CollectorRuns, 'org_id' | 'product_id' | 'metric_source_id'>,
) =>
  build.row('collector_runs', {
    ...(values.state === 'running' || values.state === 'ok' || values.state === 'failed'
      ? { started_at: build.at() }
      : {}),
    ...(values.state === 'ok' || values.state === 'failed' ? { ended_at: build.at() } : {}),
    ...(values.state === 'failed' ? { error: 'The source did not answer' } : {}),
    ...values,
  });

/**
 * One final value of yesterday, counted by the platform, so it has no lineage. `metric_key` names a row of
 * `metric_defs`. `product_id` is null for a value of the whole organization.
 */
export const buildMetricSnapshot = (
  build: Build,
  values: Given<MetricSnapshots, 'org_id' | 'product_id' | 'metric_key'>,
) =>
  build.row('metric_snapshots', {
    source: 'platform',
    day: day(build, -1),
    time_zone: 'UTC',
    ...(values.withheld || values.text_value ? {} : { value: 1 }),
    ...values,
  });

/** An AI answer belongs to a prompt and a round, a rank reading to a tracked query. */
type SampleSubject =
  | { kind?: 'ai_answer'; prompt_id: string; round_id: string }
  | { kind: 'web_rank' | 'store_rank'; tracked_query_id: string };

/** A planned run that is not made yet. A later call takes a higher run number of its round. */
export const buildSample = (
  build: Build,
  values: Given<Samples, 'org_id' | 'product_id'> & SampleSubject,
) => {
  const { kind = 'ai_answer', state = 'planned' } = values;
  return build.row('samples', {
    kind,
    engine: kind === 'ai_answer' ? 'chatgpt' : kind === 'web_rank' ? 'google' : 'google_play',
    ...(kind === 'ai_answer' ? { run_no: build.next(), interface: 'consumer' } : {}),
    ...(state === 'ok' ? { asked_at: build.at() } : {}),
    ...(state === 'failed' ? { failed_reason: 'timeout' } : {}),
    ...values,
  });
};

/** One day of one short link with no click. A later call takes an earlier day. */
export const buildLinkClick = (
  build: Build,
  values: Given<LinkClicks, 'org_id' | 'product_id' | 'link_id'>,
) => build.row('link_clicks', { day: day(build, -build.next()), ...values });

/**
 * A release that a person marked today, on everything, and still running. With `org_id` null it is a mark of
 * the platform for an outside event, which names no product and no member.
 */
export const buildAnnotation = (build: Build, values: Given<Annotations, 'org_id'>) =>
  build.row('annotations', {
    kind: 'release',
    starts_on: day(build),
    source: 'person',
    // Two marks of the platform may not agree in source, kind, subject and first day.
    ...(values.org_id === null ? { subject: `outside-event-${build.next()}` } : {}),
    ...values,
  });

/** A check is of a task, of a placement, or of both. */
type CheckTarget = { task_id: string } | { placement_id: string };

/** A check that is not looked at yet, due in a week. */
export const buildMechanismCheck = (
  build: Build,
  values: Given<MechanismChecks, 'org_id' | 'product_id'> & CheckTarget,
) =>
  build.row('mechanism_checks', {
    check_key: `search.indexed.${build.next()}`,
    due_by: day(build, 7),
    ...(values.result === 'fired' || values.result === 'did_not_fire' ? { checked_at: build.at() } : {}),
    ...values,
  });

/**
 * The reading of a closed block that is still due. A later call takes an earlier block, and the end and the
 * due day follow the start.
 */
export const buildReading = (build: Build, values: Given<Readings, 'org_id' | 'product_id'>) => {
  const block_start = values.block_start ?? day(build, -29 - 28 * (build.next() - 1));
  const block_end = daysAfter(block_start, 27);
  return build.row('readings', {
    block_start,
    block_end,
    due_on: daysAfter(block_end, 7),
    ...(values.state === 'read' || values.state === 'read_again' ? { read_at: build.at() } : {}),
    ...(values.state === 'read_again' ? { read_again_at: build.at() } : {}),
    ...values,
  });
};

/**
 * A proposal of the platform that is accepted if nobody answers within a day. One that the default may not
 * take (another origin, a discarded campaign, a discussion) waits for a person.
 */
export const buildRevision = (
  build: Build,
  values: Given<Revisions, 'org_id' | 'product_id' | 'campaign_id' | 'insight_ids'>,
) => {
  const { state = 'proposed', origin = 'platform', discards_campaign = false } = values;
  const waits = origin !== 'platform' || discards_campaign === true || state === 'in_discussion';
  const decided = state === 'accepted' || state === 'applied' || state === 'rejected';
  return build.row('revisions', {
    subject: `page-${build.next()}`,
    diff: {
      added: [],
      removed: [],
      changed: [
        {
          what: 'The title of the page',
          from: 'Notes',
          to: 'A tool for keeping notes',
          part: 'setting',
          venue_id: null,
          task_id: null,
          fact_ids: [],
          route: null,
          text_tier: null,
          due_date: null,
          minutes: null,
        },
      ],
    },
    reasoning: 'People search for what the tool does, not for its name',
    expected_effect: 'More visits from search',
    answer_by: build.at(DAY_MS),
    default_action: waits ? 'wait' : 'accept',
    ...(decided && !values.defaulted_at ? { decided_at: build.at() } : {}),
    ...(state === 'rejected' ? { rejected_reason: 'Not for us' } : {}),
    ...(state === 'applied' ? { applied_at: build.at() } : {}),
    ...values,
  });
};

/** A new fact that the numbers show, which no reading wrote. */
export const buildInsight = (build: Build, values: Given<Insights, 'org_id' | 'product_id'>) =>
  build.row('insights', {
    surface: 'answers',
    kind: 'answer_gap',
    sentence: `Insight ${build.next()}`,
    confidence: 'fact',
    confidence_reason: 'Counted from the stored answers',
    ...(values.state === 'disputed' ? { objection: 'That is not right', disputed_at: build.at() } : {}),
    ...(values.state === 'dismissed' ? { dismissed_at: build.at() } : {}),
    ...(values.state === 'superseded' ? { superseded_at: build.at() } : {}),
    ...values,
  });
