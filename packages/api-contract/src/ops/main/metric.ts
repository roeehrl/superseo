/** `metric` of the main registry: Collected numbers with their lineage. Chapter 15, chapter 09 section 7 */
import { z } from 'zod';
import { metricSourceStateSchema } from '../../manifest/machines/metric_source.ts';
import { dateSchema, idSchema, microsSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema, pageFields, pageOf } from '../fields.ts';
import { rowsFileSchema, rowsFormatSchema } from './file.ts';
import { leadOutcomeTypeSchema } from './lead.ts';
import { searchWindowSchema } from './source.ts';

// ---------------------------------------------------------------------------------------- what is asked for

/** Of the catalog, or `outcome.<type>` for one type of outcome. */
export const metricNameSchema = z
  .string()
  .max(100)
  .regex(/^[a-z][a-z0-9_]*\.[a-z0-9_*]+$/, { error: 'The key of a metric, such as search.clicks' });

/** The windows of the screens: the last 28 days, the 28 before them, 6 and 12 weeks. */
export const namedWindows = ['28d', 'prev', '6w', '12w'] as const;
export type NamedWindow = (typeof namedWindows)[number];

/** Two days, both in it. */
export const daysSchema = z.strictObject({ from: dateSchema, to: dateSchema });
export type Days = z.infer<typeof daysSchema>;

/**
 * A named window, which ends yesterday in the time zone of the organization, or a first and a last day in one
 * text, such as `2026-12-15_2027-01-11`: a field of a query is text or it is not. 15 section 5.
 */
const twoDaysSchema = z
  .string()
  .regex(/^\d{4}-\d\d-\d\d_\d{4}-\d\d-\d\d$/, { error: 'Two days, as 2026-12-15_2027-01-11' });
export const windowSchema = z.union([z.enum(namedWindows), twoDaysSchema]);

/** What a value is split by, such as `{ "country": "de" }`. Each metric has its own. */
export const dimensionsSchema = z.record(z.string().regex(/^[a-z][a-z0-9_]*$/), z.string().max(500));

/**
 * Where a value comes from, in one string: the metric, the product, the dimensions and the window. Every value
 * has one, and `metric.get`, `metric.lineage` and `insight.save` take it. 15 section 6.
 */
export const lineageReferenceSchema = z.string().min(3).max(2_000);

/** One value: by its reference, or by what the reference is made of. */
const oneValueFields = {
  lineage: lineageReferenceSchema.optional(),
  metric: metricNameSchema.optional(),
  /** Left out for a value of the whole organization, such as `ops.runway_days`. */
  product_id: idSchema.optional(),
  dimensions: dimensionsSchema.optional(),
  window: windowSchema.optional(),
};

// ------------------------------------------------------------------------------------------------ one value

/**
 * What stands behind a value, or why there is none. 15 section 6.
 *   ok             it is shown
 *   late           it is shown and keeps its last day: the source did not answer since
 *   under_floor    counted from too little to say anything. `count` and `base` are given, and no rate
 *   withheld       the source gave it to nobody. It is never a zero
 *   no_data        the source is connected and has said nothing for this window
 *   turned_off     the source is there and a person turned it off
 *   not_connected  nothing brings this number
 */
export const valueStateSchema = z.enum([
  'ok',
  'late',
  'under_floor',
  'withheld',
  'no_data',
  'turned_off',
  'not_connected',
]);
export type ValueState = z.infer<typeof valueStateSchema>;

/**
 * What the difference may be called. 15 section 11.1.
 *   up, down        a change: more than chance would do. It is the number that went up or down, so a place in
 *                   the results that goes down is a better one
 *   within          inside the range: no change
 *   too_few         under 30 in either window, a rate with under 100 in its base, or an average of a few days
 *   not_compared    a mark lies between the two windows, named by `not_compared_because`
 */
export const changeSchema = z.enum(['up', 'down', 'within', 'too_few', 'not_compared']);
export type Change = z.infer<typeof changeSchema>;

/** One source's part of a value. A value with several always shows them. */
export const valuePartSchema = z.strictObject({
  /** The word of the source, and "person" or "platform". */
  source: z.string(),
  source_name: z.string(),
  value: z.number().nullable(),
  previous: z.number().nullable(),
  /** The last day it covers, in the source's own days. */
  last_day: dateSchema.nullable(),
  provisional_days: z.int(),
  withheld_days: z.int(),
  fetched_at: timestampSchema.nullable(),
});

export const metricValueSchema = z.strictObject({
  metric: z.string(),
  name: z.string(),
  surface: z.string(),
  unit: z.string(),
  product_id: idSchema.nullable(),
  dimensions: dimensionsSchema,
  window: daysSchema,
  /** A rate and a share are from 0 to 1. */
  value: z.number().nullable(),
  /** For a value that is words, such as a band of a store. */
  text: z.string().nullable(),
  /** For a rate and a share: what was counted, of `base`. */
  count: z.number().nullable(),
  base: z.number().nullable(),
  /** The range of a rate or a share, at the level of 90%. */
  low: z.number().nullable(),
  high: z.number().nullable(),
  state: valueStateSchema,
  /** The state in one sentence, for the cell. Null: there is nothing to say. */
  state_text: z.string().nullable(),
  /** As many days of the window before as this one covers. */
  previous_window: daysSchema.nullable(),
  previous: z.number().nullable(),
  previous_count: z.number().nullable(),
  previous_base: z.number().nullable(),
  difference: z.number().nullable(),
  /** The range of a difference between shares, on the prompts of both windows, and between two averages. */
  difference_low: z.number().nullable(),
  difference_high: z.number().nullable(),
  /** Given only when both windows hold 30 or more. */
  percent_change: z.number().nullable(),
  change: changeSchema.nullable(),
  /** The kind of the mark, such as `source_break` or `gap`. */
  not_compared_because: z.string().nullable(),
  /** The names of the sources, in one line. */
  source: z.string(),
  parts: z.array(valuePartSchema),
  /** The last day that every part covers. */
  last_day: dateSchema.nullable(),
  days_covered: z.int(),
  /** Its last days may still be revised by the source. */
  is_provisional: z.boolean(),
  fetched_at: timestampSchema.nullable(),
  /** Counts that are always read with it, such as how many decisions were undone. */
  beside: z.array(z.strictObject({ name: z.string(), value: z.number() })),
  lineage: lineageReferenceSchema,
});
export type MetricValue = z.infer<typeof metricValueSchema>;

/** One day or one week of a chart. A day with no value is left out, and drawn as missing. */
export const pointSchema = z.strictObject({
  day: dateSchema,
  value: z.number().nullable(),
  /** One for each source, where there is more than one. */
  parts: z.array(z.strictObject({ source: z.string(), value: z.number().nullable() })),
  withheld: z.boolean(),
  is_provisional: z.boolean(),
});

const queriedValueSchema = metricValueSchema.extend({ series: z.array(pointSchema).nullable() });

// ---------------------------------------------------------------------------------------------- the catalog

/** One metric of the catalog. 15 section 7. */
export const metricDefinitionSchema = z.strictObject({
  key: z.string(),
  name: z.string(),
  surface: z.string(),
  unit: z.string(),
  /** How days are added up. */
  aggregation: z.string(),
  definition: z.string(),
  sources: z.array(
    z.strictObject({ source: z.string(), name: z.string(), collector: z.string().nullable() }),
  ),
  /** Under this base no value is shown. */
  floor: z.number().nullable(),
  /** How far behind its source runs, in days and in words. */
  fresh_days: z.int().nullable(),
  fresh: z.string().nullable(),
  rules: z.array(z.string()),
  how_to_read: z.string(),
  never_conclude: z.string(),
});
export type MetricDefinition = z.infer<typeof metricDefinitionSchema>;

// ------------------------------------------------------------------------------------- sources and their runs

/** `collector_runs.state`. 15 section 3. */
export const collectorRunStateSchema = z.enum(['queued', 'running', 'ok', 'failed']);
export type CollectorRunState = z.infer<typeof collectorRunStateSchema>;

/** Where a source is read. */
export const sourceRouteSchema = z.enum(['api', 'browser']);

export const scheduleSchema = z.strictObject({
  every: z.enum(['day', 'week']),
  /** In the time zone of the organization. */
  at: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  /** For a week. 1 is Monday. */
  weekday: z.int().min(1).max(7).nullable(),
});
export type Schedule = z.infer<typeof scheduleSchema>;

export const collectorRunSchema = z.strictObject({
  id: idSchema,
  product_id: idSchema,
  metric_source_id: idSchema,
  source: z.string(),
  source_name: z.string(),
  target: z.string(),
  route: sourceRouteSchema,
  state: collectorRunStateSchema,
  /** Which try of the day it is. */
  attempt: z.int(),
  /** Null: the schedule started it. */
  requested_by: actorSchema.nullable(),
  created_at: timestampSchema,
  started_at: timestampSchema.nullable(),
  ended_at: timestampSchema.nullable(),
  duration_ms: z.int().nullable(),
  /** The days it covers. */
  covered_from: dateSchema.nullable(),
  covered_to: dateSchema.nullable(),
  rows_read: z.int(),
  /** What the source answered, as it was stored. */
  raw_file: z
    .strictObject({ size_bytes: z.int().nullable(), deleted_at: timestampSchema.nullable() })
    .nullable(),
  cost_micros: microsSchema,
  /** The words of the source stand in `outside`. */
  failed: z.boolean(),
});
export type CollectorRun = z.infer<typeof collectorRunSchema>;

/**
 * How a source does, in one word.
 *   healthy      it is read on its schedule
 *   late         a run failed, and is tried again
 *   at_risk      days are about to be lost at the source
 *   waits        its connection needs a person
 *   off          a person turned it off
 */
export const sourceStandingSchema = z.enum(['healthy', 'late', 'at_risk', 'waits', 'off']);

export const metricSourceSchema = z.strictObject({
  id: idSchema,
  product_id: idSchema,
  source: z.string(),
  source_name: z.string(),
  /** What is collected, in words. */
  what: z.string(),
  /** The property, the app or the repository. Empty: the whole product. */
  target: z.string(),
  route: sourceRouteSchema,
  metrics: z.array(z.string()),
  schedule: scheduleSchema.nullable(),
  /** The schedule in the words of the design, with the days that are read again. */
  schedule_text: z.string(),
  rereads_days: z.union([z.int(), z.literal('all_kept')]).nullable(),
  is_on: z.boolean(),
  is_paid: z.boolean(),
  state: metricSourceStateSchema,
  state_changed_at: timestampSchema,
  standing: sourceStandingSchema,
  /** What a person can do now. */
  needs: z.enum(['reconnect', 'resume_connection', 'repair', 'turn_on']).nullable(),
  connection: z.strictObject({ id: idSchema, label: z.string(), state: z.string() }).nullable(),
  last_run: collectorRunSchema.nullable(),
  last_ok_at: timestampSchema.nullable(),
  next_run_at: timestampSchema.nullable(),
  /** How long the source itself keeps its days, in words and in days. Null: it does not forget. */
  source_keeps: z.string().nullable(),
  expires_after_days: z.int().nullable(),
  /** The first day that is lost when nothing is read before it. */
  days_lost_from: dateSchema.nullable(),
  /** Estimated cost in micros for a paid collector run. Null for free sources or unknown pricing. */
  estimated_cost_micros: z.int().nonnegative().nullable(),
  /** Active browser hand-off session ID when a collector waits on a person-only browser stop. */
  handoff_session_id: idSchema.nullable(),
});
export type MetricSourceRow = z.infer<typeof metricSourceSchema>;

/** A number that nothing brings yet, and what would. "What is not known", 18a section 9.6. */
const missingSourceSchema = z.strictObject({
  product_id: idSchema,
  source: z.string(),
  source_name: z.string(),
  what: z.string(),
  metrics: z.array(z.string()),
  /**
   * The providers that have to be connected, or where an account has to be signed in for a number that stands on
   * a screen. `closes` says which. Empty: it needs none.
   */
  providers: z.array(z.string()),
  source_keeps: z.string().nullable(),
  /** What would close the gap, in one sentence. */
  closes: z.string(),
});

// --------------------------------------------------------------------------------------------------- marks

/**
 * The words of 15 section 3 and of the engines: `core_update`, `page_live`, `test_running`, `gap`. A change of the
 * organization's own is one of `page_live`, `page_refreshed`, `pages_merged`, `placement_live`, `listing_live`,
 * `release`, `price_change`, `test_running` and `lesson_applied`. Every other word but `gap` and `source_break` is
 * read as something that happened outside, and no insight beside it is more than Possible.
 */
export const annotationKindSchema = z
  .string()
  .max(60)
  .regex(/^[a-z][a-z0-9_]*$/);

/** One dated mark that numbers are read against. 15 section 3. */
export const annotationSchema = z.strictObject({
  id: idSchema,
  product_id: idSchema.nullable(),
  /** A page, a listing in one language, a repository, a metric or a source. Empty: everything. */
  subject: z.string(),
  kind: annotationKindSchema,
  starts_on: dateSchema,
  /** Null: it still runs. */
  ends_on: dateSchema.nullable(),
  source: z.string(),
  note: z.string(),
  /** Changes with the same one are judged together. */
  bundle_id: idSchema.nullable(),
  /** A mark of an outside event, which every organization has. */
  is_platform: z.boolean(),
  created_by: actorSchema.nullable(),
  created_at: timestampSchema,
});
export type Annotation = z.infer<typeof annotationSchema>;

/** One mechanism check: whether an action did what it must do first. 15 section 11.2. */
export const mechanismCheckSchema = z.strictObject({
  id: idSchema,
  product_id: idSchema,
  task_id: idSchema.nullable(),
  placement_id: idSchema.nullable(),
  /** What proves it, such as `search.indexed`. */
  check: z.string(),
  description: z.string(),
  due_by: dateSchema,
  result: z.enum(['fired', 'did_not_fire', 'unknown']),
  /** Null: nobody looked yet. */
  checked_at: timestampSchema.nullable(),
  evidence: z.array(z.unknown()),
});
export type MechanismCheck = z.infer<typeof mechanismCheckSchema>;

/** One value that a person entered, or an agent for them. 15 section 7.8. */
const recordedValueSchema = z.strictObject({
  /** `replaces_id` of a correction takes it. */
  id: idSchema,
  product_id: idSchema,
  /** `outcome.<type>`. */
  metric: metricNameSchema,
  name: z.string(),
  day: dateSchema,
  /** Whose day it is: the organization's. */
  time_zone: z.string(),
  value: z.int(),
  note: z.string(),
  entered_by: actorSchema.nullable(),
  entered_at: timestampSchema,
  replaces_id: idSchema.nullable(),
});

// ----------------------------------------------------------------------------------------------------- search

/**
 * The windows of `ProductSearch`, which end on the last final day of the search engine, or two days in one text.
 * 09 section 7.
 */
export const searchWindowOrDaysSchema = z.union([searchWindowSchema, twoDaysSchema]);
export const searchEngineSchema = z.enum(['google', 'bing']);
export type SearchEngine = z.infer<typeof searchEngineSchema>;
export const searchDimensionSchema = z.enum(['date', 'query', 'group', 'page', 'country', 'device']);
export type SearchDimension = z.infer<typeof searchDimensionSchema>;

/** One line of a search report. A rate and a position are null under 100 impressions. 09 section 7. */
export const searchNumbersSchema = z.strictObject({
  clicks: z.int(),
  impressions: z.int(),
  click_rate: z.number().nullable(),
  position: z.number().nullable(),
});
export type SearchNumbers = z.infer<typeof searchNumbersSchema>;

/** Which engine counted, and until when. Every search number is read with it. */
const searchReadingFields = {
  engine: searchEngineSchema,
  /** The name of the source, such as Google Search Console. */
  source: z.string(),
  /**
   *   ok              the source works, or its rows are there
   *   late            it did not answer since its last day
   *   no_data         it is connected and has said nothing for these days
   *   turned_off, not_connected
   */
  state: z.enum(['ok', 'late', 'no_data', 'turned_off', 'not_connected']),
  /** Null: there is no final day yet. */
  window: daysSchema.nullable(),
  /** As many days, right before it. */
  previous_window: daysSchema.nullable(),
  /**
   * Why no number of the window before is given: the kind of the mark that lies between, such as `source_break`
   * or `gap`, or `no_earlier_data` where the source did not cover it whole. Null: they are compared.
   */
  not_compared_because: z.string().nullable(),
  /** The days after the last final one. A total of a named window leaves them out. */
  not_final: daysSchema.nullable(),
  fetched_at: timestampSchema.nullable(),
};

/** What the source counted in all and gives no query for. */
export const notReportedSchema = z.strictObject({
  clicks: z.int(),
  impressions: z.int(),
  /** Of all clicks, from 0 to 1. Null: there were none. */
  share_of_clicks: z.number().nullable(),
});

export const searchReportRowSchema = z.strictObject({
  /**
   * The date, the address of the page, the id of the group, the country or the device. Null for a query, and for
   * the queries that are in no group.
   */
  key: z.string().nullable(),
  /** The label of the group, or the title of the page. */
  label: z.string().nullable(),
  /** The record of the page or of the query, where there is one. */
  id: idSchema.nullable(),
  /** The number of its line in the text of `outside`, for a query. */
  outside_line: z.int().nullable(),
  numbers: searchNumbersSchema,
  /** Null for a date, and where the window before has nothing. */
  previous: searchNumbersSchema.nullable(),
  is_provisional: z.boolean(),
});

/** `query_groups.intent`: what the searcher wants. 09 section 3. */
export const queryIntentSchema = z.enum([
  'task',
  'how_to',
  'problem',
  'comparison',
  'alternative',
  'best_of',
  'pricing',
  'definition',
  'brand',
]);
export type QueryIntent = z.infer<typeof queryIntentSchema>;

/** One query in a list. Its words are text from outside: they stand in the line `outside_line` there. */
export const searchQuerySchema = z.strictObject({
  /** `metric.query_group_update` moves it by this id. Null: it is not kept yet. */
  id: idSchema.nullable(),
  outside_line: z.int(),
  numbers: searchNumbersSchema.nullable(),
  /** The newest reading of its results page, where the query is tracked. 09 section 4. */
  results_page: z
    .strictObject({
      read_at: timestampSchema,
      in_top10: z.boolean().nullable(),
      position: z.int().nullable(),
      ai_overview_shown: z.boolean().nullable(),
      /** Whether the AI Overview cites a page of the product. Null: none was shown, or it was not read. */
      ai_overview_cites_us: z.boolean().nullable(),
    })
    .nullable(),
});

/** Queries that want the same thing, with the one page that is meant to answer them. 09 section 3. */
export const queryGroupSchema = z.strictObject({
  id: idSchema,
  product_id: idSchema,
  label: z.string(),
  intent: queryIntentSchema,
  branded: z.boolean(),
  page: z.strictObject({ id: idSchema, url: z.string(), title: z.string().nullable() }).nullable(),
  /** How many queries are in it, shown in the window or not. */
  queries: z.int(),
  numbers: searchNumbersSchema.nullable(),
  previous: searchNumbersSchema.nullable(),
  /** Of all clicks of the product in the window, from 0 to 1. */
  share_of_clicks: z.number().nullable(),
  /** Those with the most clicks. */
  top_queries: z.array(searchQuerySchema),
});

/** One link, or one mention with no link, on another site. 09 sections 3 and 5.4. */
export const earnedLinkSchema = z.strictObject({
  id: idSchema,
  product_id: idSchema,
  from_url: z.string(),
  /** Null for a mention with no link. */
  to_url: z.string().nullable(),
  is_link: z.boolean(),
  /** What the link says of itself, such as `nofollow`. */
  rel: z.string().nullable(),
  first_seen_at: timestampSchema,
  last_seen_at: timestampSchema,
  found_by: z.string(),
  /** The task that earned it. */
  task_id: idSchema.nullable(),
  /** A person's word on whether it is about this product. Null: nobody has said. */
  about_product: z.boolean().nullable(),
  marked_by: actorSchema.nullable(),
  /** A mention with no link that nobody said is about something else: its author can be asked for one. */
  to_follow_up: z.boolean(),
});
export type EarnedLink = z.infer<typeof earnedLinkSchema>;

const listedLinkSchema = earnedLinkSchema.extend({
  /** Visits from that site in the window, as Analytics counted them. Null: it says nothing of these days. */
  visits: z.int().nullable(),
});

// --------------------------------------------------------------------------------------------------- lineage

const lineageSchema = z.strictObject({
  value: metricValueSchema,
  definition: metricDefinitionSchema,
  /** One for each source: its values by day that are current, and how many they replaced. */
  parts: z.array(
    z.strictObject({
      source: z.string(),
      source_name: z.string(),
      /** Whose days they are. Days are never converted. */
      time_zone: z.string().nullable(),
      superseded: z.int(),
      days: z.array(
        z.strictObject({
          /** `metric.value_record` corrects what a person entered by this id. */
          id: idSchema,
          day: dateSchema,
          dimensions: dimensionsSchema,
          value: z.number().nullable(),
          /** The words of a person who answered stand in `outside`, and not here. */
          text: z.string().nullable(),
          withheld: z.boolean(),
          is_provisional: z.boolean(),
          fetched_at: timestampSchema,
          run_id: idSchema.nullable(),
          /** The row in the raw file. */
          raw_row: z.int().nullable(),
          /** Who typed it, for a value that a person entered. */
          entered_by: actorSchema.nullable(),
          note: z.string().nullable(),
        }),
      ),
    }),
  ),
  /** The newest first, 50 at most. `metric.runs` has the others. */
  runs: z.array(collectorRunSchema),
  runs_in_window: z.int(),
  /** The stored files behind the newest runs. Their rows stand in `outside`, exactly as they were sent. */
  raw: z.array(
    z.strictObject({
      run_id: idSchema,
      source: z.string(),
      /** Null: they are kept. Raw files are removed after the time that the organization sets. */
      deleted_at: timestampSchema.nullable(),
      size_bytes: z.int().nullable(),
      /** One for each answer of the source, 10 at most. */
      files: z.array(z.strictObject({ name: z.string(), link: z.url() })),
      links_expire_at: timestampSchema.nullable(),
      rows_shown: z.int(),
    }),
  ),
  /** The records that were counted, for a number of the platform's own and for a sample. The newest 100. */
  records: z.array(
    z.strictObject({
      kind: z.string(),
      id: idSchema,
      at: timestampSchema,
      value: z.number().nullable(),
      dimensions: dimensionsSchema,
    }),
  ),
  /** What was done to the rows, in order. */
  steps: z.array(z.strictObject({ text: z.string(), count: z.int().nullable() })),
  freshness: z.strictObject({
    last_day: dateSchema.nullable(),
    /** The last day that the source will not revise. */
    final_to: dateSchema.nullable(),
    fetched_at: timestampSchema.nullable(),
    next_run_at: timestampSchema.nullable(),
  }),
  /** Every value of the window that was replaced, the newest first, 100 at most. */
  corrections: z.array(
    z.strictObject({
      at: timestampSchema,
      day: dateSchema,
      source: z.string(),
      dimensions: dimensionsSchema,
      old: z.number().nullable(),
      new: z.number().nullable(),
      why: z.string(),
      by: actorSchema.nullable(),
    }),
  ),
  /** The marks that this number is read against. */
  marks: z.array(annotationSchema),
});

export default mainContracts('metric', {
  'metric.list': operation({
    input: z.strictObject({
      ...pageFields,
      metrics: z.array(metricNameSchema).min(1).max(200).optional(),
      surface: z.string().optional(),
    }),
    output: pageOf(metricDefinitionSchema),
  }),
  'metric.get': operation({
    input: z.strictObject(oneValueFields),
    output: metricValueSchema,
  }),
  'metric.query': operation({
    input: z.strictObject({
      ...pageFields,
      /** Left out: every product. */
      product_id: idSchema.optional(),
      /** A metric that is named is answered also when it has no value, with the reason. */
      metrics: z.array(metricNameSchema).min(1).max(100).optional(),
      surface: z.string().optional(),
      /** One value for each, such as `country`, `store` or `engine`. */
      by: z
        .string()
        .regex(/^[a-z][a-z0-9_]*$/)
        .optional(),
      dimensions: dimensionsSchema.optional(),
      window: windowSchema.default('28d'),
      compare: z.enum(['previous', 'none']).default('previous'),
      series: z.enum(['day', 'week']).optional(),
    }),
    output: z.strictObject({
      ...pageOf(queriedValueSchema).shape,
      window: daysSchema,
      previous_window: daysSchema.nullable(),
    }),
  }),
  'metric.lineage': operation({
    input: z.strictObject(oneValueFields),
    output: lineageSchema,
  }),
  'metric.source_list': operation({
    input: z.strictObject({
      ...pageFields,
      product_id: idSchema.optional(),
      states: z.array(metricSourceStateSchema).min(1).optional(),
      is_on: z.boolean().optional(),
    }),
    output: z.strictObject({
      ...pageOf(metricSourceSchema).shape,
      /** Over the whole list and not the page. */
      counts: z.strictObject({
        healthy: z.int(),
        late: z.int(),
        at_risk: z.int(),
        waits: z.int(),
        off: z.int(),
        not_connected: z.int(),
      }),
      not_connected: z.array(missingSourceSchema),
    }),
  }),
  'metric.source_set': operation({
    input: z.strictObject({
      /** One that is there. Left out: the one of this product, source and target, made when it is turned on. */
      metric_source_id: idSchema.optional(),
      product_id: idSchema.optional(),
      /** Such as `search_console`, `analytics` or `github_traffic`. */
      source: z
        .string()
        .regex(/^[a-z][a-z0-9_]*$/)
        .optional(),
      /** One of the resources that the connection selected, or a package, a site or an app. */
      target: z.string().trim().max(500).optional(),
      connection_id: idSchema.optional(),
      /** For a number that exists only on a screen: the account that is signed in there. */
      account_id: idSchema.optional(),
      is_on: z.boolean().optional(),
      schedule: z
        .strictObject({
          every: z.enum(['day', 'week']),
          at: z
            .string()
            .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/)
            .optional(),
          weekday: z.int().min(1).max(7).optional(),
        })
        .optional(),
    }),
    output: metricSourceSchema,
  }),
  'metric.runs': operation({
    input: z.strictObject({
      ...pageFields,
      product_id: idSchema.optional(),
      metric_source_id: idSchema.optional(),
      source: z.string().optional(),
      states: z.array(collectorRunStateSchema).min(1).optional(),
      /** The runs that were made on these days, in UTC. */
      from: dateSchema.optional(),
      to: dateSchema.optional(),
    }),
    output: pageOf(collectorRunSchema),
  }),
  'metric.collect': operation({
    input: z.strictObject({ metric_source_id: idSchema }),
    output: collectorRunSchema,
  }),
  'metric.collect_paid': operation({
    input: z.strictObject({
      product_id: idSchema,
      connection_id: idSchema,
      /** The volume of each query, or other queries that are near them. */
      kind: z.enum(['volumes', 'related']),
      queries: z.array(z.string().trim().min(1).max(80)).min(1).max(1_000),
      country: z
        .string()
        .regex(/^[a-z]{2}$/)
        .optional(),
      language: z
        .string()
        .regex(/^[a-z]{2}(?:-[A-Z]{2})?$/)
        .optional(),
    }),
    output: z.strictObject({
      run: collectorRunSchema,
      queries: z.int(),
      /** The most that it can cost. The run says what it did cost. */
      cost_micros: microsSchema,
    }),
  }),
  'metric.annotation_list': operation({
    input: z.strictObject({
      ...pageFields,
      /** The marks of this product, and those that are on everything. */
      product_id: idSchema.optional(),
      /** The marks on it, and those that are on everything. */
      subject: z.string().max(2_000).optional(),
      kinds: z.array(annotationKindSchema).min(1).max(50).optional(),
      /** The marks that touch these days. */
      from: dateSchema.optional(),
      to: dateSchema.optional(),
    }),
    output: pageOf(annotationSchema),
  }),
  'metric.annotation_add': operation({
    input: z.strictObject({
      /** Left out: it is on every product. */
      product_id: idSchema.optional(),
      /** A page, a listing in one language, a repository, a metric or a source. Left out: everything. */
      subject: z.string().trim().max(2_000).default(''),
      /** Such as `launch`, `press` or `source_break`. */
      kind: annotationKindSchema,
      starts_on: dateSchema,
      /** Left out: that one day. Null: it still runs. */
      ends_on: dateSchema.nullable().optional(),
      note: z.string().trim().max(1_000).default(''),
      /** Another mark that it is judged together with. */
      bundle_with_id: idSchema.optional(),
    }),
    output: annotationSchema,
  }),
  'metric.value_record': operation({
    input: z.strictObject({
      product_id: idSchema.optional(),
      /** Needed for a new entry. A correction keeps the type of the entry that it replaces. */
      outcome_type: leadOutcomeTypeSchema.optional(),
      /** How many. A correction to 0 says that it did not happen. */
      value: z.int().min(0).max(1_000_000_000).default(1),
      /** Left out: today, and for a correction the day of the entry. */
      day: dateSchema.optional(),
      note: z.string().trim().max(1_000).default(''),
      /** An entry that was wrong. It stays, as superseded. */
      replaces_id: idSchema.optional(),
    }),
    output: recordedValueSchema,
  }),
  'metric.answer_record': operation({
    input: z.strictObject({
      product_id: idSchema,
      /** Kept word for word. */
      answer: z
        .string()
        .max(2_000)
        .refine((text) => text.trim() !== '', { error: 'An answer has words' }),
      /** The day it was given. Left out: today. */
      day: dateSchema.optional(),
    }),
    output: z.strictObject({
      id: idSchema,
      product_id: idSchema,
      day: dateSchema,
      recorded_at: timestampSchema,
    }),
  }),
  'metric.check_list': operation({
    input: z.strictObject({
      ...pageFields,
      product_id: idSchema.optional(),
      campaign_id: idSchema.optional(),
      task_id: idSchema.optional(),
      placement_id: idSchema.optional(),
      /** Such as `search.indexed`. */
      check: z.string().max(200).optional(),
      results: z.array(mechanismCheckSchema.shape.result).min(1).optional(),
      /** The checks that are due on these days. */
      from: dateSchema.optional(),
      to: dateSchema.optional(),
    }),
    output: z.strictObject({
      ...pageOf(mechanismCheckSchema).shape,
      /** Over the whole list and not the page. */
      counts: z.strictObject({ fired: z.int(), did_not_fire: z.int(), unknown: z.int() }),
    }),
  }),
  'metric.export': operation({
    input: z.strictObject({
      format: rowsFormatSchema.default('csv'),
      product_id: idSchema.optional(),
      metrics: z.array(metricNameSchema).min(1).max(100).optional(),
      surface: z.string().optional(),
      by: z
        .string()
        .regex(/^[a-z][a-z0-9_]*$/)
        .optional(),
      dimensions: dimensionsSchema.optional(),
      window: windowSchema.default('28d'),
      /** One row for each day or week, in place of one for the window. */
      series: z.enum(['day', 'week']).optional(),
    }),
    output: rowsFileSchema,
  }),
  'metric.search_report': operation({
    input: z.strictObject({
      ...pageFields,
      product_id: idSchema,
      by: searchDimensionSchema.default('date'),
      window: searchWindowOrDaysSchema.default('28d'),
      /** Left out: Google, or Bing for a product that has only Bing. */
      engine: searchEngineSchema.optional(),
      /** Such as `web`, `image` or `discover`. */
      search_type: z
        .string()
        .regex(/^[a-z][a-z_]{0,39}$/)
        .default('web'),
      /** `generative_ai`: what was shown inside the AI features of the results page. */
      scope: z.enum(['overall', 'generative_ai']).default('overall'),
      query: z.string().min(1).max(2_000).optional(),
      group_id: idSchema.optional(),
      page_id: idSchema.optional(),
      /** As the engine writes it, such as `deu`. */
      country: z
        .string()
        .regex(/^[a-z]{2,3}$/)
        .optional(),
      device: z
        .string()
        .regex(/^[a-z]{1,20}$/)
        .optional(),
    }),
    output: z.strictObject({
      /** Dates in their order, and everything else by its clicks. */
      ...pageOf(searchReportRowSchema).shape,
      ...searchReadingFields,
      totals: searchNumbersSchema.nullable(),
      previous_totals: searchNumbersSchema.nullable(),
      /** For a report by query or by group: the row "Not reported". */
      not_reported: notReportedSchema.nullable(),
      /**
       * The queries that the source named in the window and with this filter, whatever page is read. Null: there is
       * no final day yet, or this scope names no query.
       */
      queries: z
        .strictObject({
          shown: z.int(),
          /** Those with an average position inside the top 20. Null: the source gives no position. */
          in_top20: z.int().nullable(),
        })
        .nullable(),
      /** The dated marks that these days are read against. */
      marks: z.array(annotationSchema),
    }),
  }),
  'metric.query_group_list': operation({
    input: z.strictObject({
      ...pageFields,
      product_id: idSchema,
      group_id: idSchema.optional(),
      intents: z.array(queryIntentSchema).min(1).optional(),
      branded: z.boolean().optional(),
      /** The groups with a page that is meant to answer them, or those without one. */
      has_page: z.boolean().optional(),
      window: searchWindowOrDaysSchema.default('28d'),
      engine: searchEngineSchema.optional(),
      /** How many queries each group shows. */
      top: z.int().min(0).max(50).default(5),
    }),
    output: z.strictObject({
      ...pageOf(queryGroupSchema).shape,
      ...searchReadingFields,
      totals: searchNumbersSchema.nullable(),
      /** The queries that are in no group yet. */
      ungrouped: z.strictObject({
        queries: z.int(),
        numbers: searchNumbersSchema.nullable(),
        top_queries: z.array(searchQuerySchema),
      }),
      not_reported: notReportedSchema.nullable(),
    }),
  }),
  'metric.query_group_update': operation({
    input: z.strictObject({
      group_id: idSchema,
      label: z.string().trim().min(1).max(200).optional(),
      /** The page of the site that is meant to answer it. Null: none is. */
      page_id: idSchema.nullable().optional(),
      /** Queries that move into it, from another group or from none. */
      add_query_ids: z.array(idSchema).min(1).max(200).optional(),
      /** Queries of it that leave it and are in no group then. */
      remove_query_ids: z.array(idSchema).min(1).max(200).optional(),
    }),
    /** With its new numbers, of the last 28 days. */
    output: queryGroupSchema,
  }),
  'metric.earned_link_list': operation({
    input: z.strictObject({
      ...pageFields,
      product_id: idSchema.optional(),
      /** Links, or mentions without one. */
      is_link: z.boolean().optional(),
      task_id: idSchema.optional(),
      /** With the mentions that a person marked as not about this product. */
      with_not_ours: z.boolean().default(false),
      /** What is new and the visits are counted in it. */
      window: windowSchema.default('28d'),
    }),
    output: z.strictObject({
      ...pageOf(listedLinkSchema).shape,
      window: daysSchema,
      /** Of the product and not of the page. There is no score of authority. 09 section 7. */
      counts: z.strictObject({
        /** Sites that link, each once. */
        sites: z.int(),
        /** Those whose first link was seen in the window. */
        new_sites: z.int(),
        links: z.int(),
        /** With no link, and without those that are not ours: one could be asked for. */
        mentions: z.int(),
        not_ours: z.int(),
      }),
    }),
  }),
  'metric.earned_link_update': operation({
    input: z.strictObject({ earned_link_id: idSchema, about_product: z.boolean() }),
    output: earnedLinkSchema,
  }),
});
