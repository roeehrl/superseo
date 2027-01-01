/**
 * `source` of the main registry: A product's links and repositories, audits, pages and pull requests.
 * Chapter 09 sections 3 to 5, chapter 11 section 3, chapter 12 section 4, chapter 27.
 */
import { z } from 'zod';
import { auditFindingStateSchema } from '../../manifest/machines/audit_finding.ts';
import { installPathStateSchema } from '../../manifest/machines/install_path.ts';
import { pageSetStateSchema } from '../../manifest/machines/page_set.ts';
import { sitePageStateSchema } from '../../manifest/machines/site_page.ts';
import { taskStateSchema } from '../../manifest/machines/task.ts';
import { queueGroupSchema } from '../../manifest/task-kinds.ts';
import { dateSchema, idSchema, microsSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema, gateStandingSchema, pageFields, pageOf, typedReasonSchema } from '../fields.ts';

const actSchema = z.strictObject({ by: actorSchema.nullable(), at: timestampSchema });

export const sourceKindSchema = z.enum(['site', 'store_listing', 'repository', 'documents']);
export type SourceKind = z.infer<typeof sourceKindSchema>;
export const sourceReadStateSchema = z.enum(['pending', 'reading', 'read', 'failed', 'needs_sign_in']);
export type SourceReadState = z.infer<typeof sourceReadStateSchema>;
export const readRouteSchema = z.enum(['api', 'fetch', 'github_app', 'browser']);
export type ReadRoute = z.infer<typeof readRouteSchema>;
export const sourceStoreSchema = z.enum(['app_store', 'google_play', 'chrome_web_store']);
export type SourceStore = z.infer<typeof sourceStoreSchema>;

/** What a link is, as its address says it. `product.links_check` answers with it before a source is made. */
export const recognizedLinkSchema = z.strictObject({
  kind: sourceKindSchema,
  /** In words, such as "Repository", "Homebrew tap" or "Listing in the App Store". */
  what: z.string(),
  /** The address as it is kept: with its scheme, no tracking and no slash at the end. */
  url: z.string(),
  read_route: readRouteSchema,
  /** `owner/name`. */
  repository: z.string().nullable(),
  store: sourceStoreSchema.nullable(),
  store_item_id: z.string().nullable(),
  /** The country of the store page. */
  storefront: z.string().nullable(),
});
export type RecognizedLink = z.infer<typeof recognizedLinkSchema>;

export const sourceSchema = z.strictObject({
  id: idSchema,
  product_id: idSchema,
  kind: sourceKindSchema,
  what: z.string(),
  /** Its short name: the host with its path, `owner/name`, or the name of the file. */
  name: z.string(),
  url: z.string().nullable(),
  repository: z.string().nullable(),
  store: z.string().nullable(),
  store_item_id: z.string().nullable(),
  storefront: z.string().nullable(),
  /** Documents that were uploaded. */
  file: z.strictObject({ id: idSchema, name: z.string() }).nullable(),
  read_route: readRouteSchema.nullable(),
  read_state: sourceReadStateSchema,
  /** Why it could not be reached or read. */
  read_error: z.string().nullable(),
  last_read_at: timestampSchema.nullable(),
  /** How many pages, files or entries were read. */
  read_count: z.int(),
  /** What was read, counted by its kind, such as `{ "pages": 14, "releases": 3 }`. */
  learned: z.record(z.string(), z.int()),
  /** The facts that were read from it. */
  facts: z.strictObject({
    confirmed: z.int(),
    proposed: z.int(),
    /** Those that are marked, because the source changed or was removed after they were read. */
    source_changed: z.int(),
  }),
  /** The connection of the GitHub App that reaches the repository. */
  connection_id: idSchema.nullable(),
  pull_requests: z.strictObject({
    /** The folders that a pull request may touch. Empty: none, so no pull request can be opened. */
    paths: z.array(z.string()),
    base_branch: z.string().nullable(),
  }),
  /** A workspace, account or data set that holds demo data. */
  is_demo: z.boolean(),
  added: actSchema,
  removed: actSchema.nullable(),
});

export const auditEngineSchema = z.enum(['search', 'answers', 'oss', 'stores']);
export type AuditEngine = z.infer<typeof auditEngineSchema>;
export const findingResultSchema = z.enum(['pass', 'fail', 'warn', 'not_applicable', 'could_not_check']);
export type FindingResult = z.infer<typeof findingResultSchema>;
export const findingFixSchema = z.enum(['pull_request', 'person', 'listing_edit']);

export const auditSchema = z.strictObject({
  id: idSchema,
  product_id: idSchema,
  /** Null when the source is gone. */
  source_id: idSchema.nullable(),
  engine: auditEngineSchema,
  run_id: idSchema.nullable(),
  /** `stopped` ended before it was through, and `stopped_reason` says why. */
  state: z.enum(['running', 'finished', 'stopped']),
  stopped_reason: z.string().nullable(),
  started_at: timestampSchema,
  finished_at: timestampSchema.nullable(),
  /** Null: it did not say how many it read. */
  pages_read: z.int().nullable(),
  cost_micros: microsSchema,
  /** How many checks had each result, as it was when the audit ended. */
  counts: z.strictObject({
    pass: z.int(),
    fail: z.int(),
    warn: z.int(),
    not_applicable: z.int(),
    could_not_check: z.int(),
  }),
});

/** One of the Core Web Vitals at the 75th percentile of real visitors, over 28 days. Chapter 09 section 5.1. */
export const feltSpeedSchema = z.strictObject({
  site: z.string(),
  device: z.enum(['phone', 'desktop']),
  measure: z.enum(['largest_paint', 'interaction', 'layout_shift']),
  /** Milliseconds, and for the layout shift a number without one. Null: Google has too few visitors to say. */
  value: z.number().nullable(),
  good_up_to: z.number(),
  is_good: z.boolean().nullable(),
  source: z.string(),
  last_day: dateSchema.nullable(),
  /** For `metric.lineage`. */
  lineage: z.string(),
});

/** A pull request beside what it is about. `source.pull_request_get` has the rest. */
const shownPullSchema = z.strictObject({
  placement_id: idSchema,
  number: z.int(),
  state: z.enum(['open', 'merged', 'closed']),
  url: z.string(),
});

/** One check of one surface. A later audit takes the same finding over. */
export const findingSchema = z.strictObject({
  id: idSchema,
  product_id: idSchema,
  /** The newest audit that looked at it. */
  audit_id: idSchema,
  engine: auditEngineSchema,
  /** The key of the rule. */
  check: z.string(),
  result: findingResultSchema,
  /** Why it could not be checked. */
  result_reason: z.string().nullable(),
  /** Null: the check never failed, so there is nothing to do about it. One that could not be made did not fail. */
  state: auditFindingStateSchema.nullable(),
  severity: z.string(),
  /** What is wrong, in a sentence. The passage that shows it is in the `outside` part of the answer. */
  what: z.string(),
  /** The address, or the file and its line. */
  address: z.string().nullable(),
  screenshot_file_id: idSchema.nullable(),
  page: z.strictObject({ id: idSchema, url: z.string(), title: z.string() }).nullable(),
  /** The template, where one finding stands for every page that is built from it. */
  template: z.string().nullable(),
  fix: findingFixSchema.nullable(),
  first_failed_at: timestampSchema.nullable(),
  task_id: idSchema.nullable(),
  /** The newest pull request of its task. */
  pull_request: shownPullSchema.nullable(),
  dismissed: actSchema.extend({ reason: z.string() }).nullable(),
});

export const pageKindSchema = z.enum([
  'home',
  'product',
  'guide',
  'comparison',
  'tool',
  'docs',
  'glossary',
  'set_member',
  'other',
]);
export type PageKind = z.infer<typeof pageKindSchema>;

/** What a search engine counted in some days. Null as a whole: it has nothing for them. */
export const searchNumbersSchema = z.strictObject({
  clicks: z.int(),
  impressions: z.int(),
  /** Clicks over impressions. Null below 100 impressions (09 section 7). */
  click_rate: z.number().nullable(),
  /** The average, weighted by impressions. Null below 100 impressions. */
  position: z.number().nullable(),
});

/** The windows that `ProductSearch` has in its address. */
export const searchWindowSchema = z.enum(['28d', 'prev', '6w', '3m', '16m']);
export type SearchWindow = z.infer<typeof searchWindowSchema>;

const windowSchema = z.strictObject({
  from: dateSchema,
  /** The last day that is final. */
  to: dateSchema,
  /** The days before it, as many. */
  previous_from: dateSchema,
  previous_to: dateSchema,
});

export const sitePageSchema = z.strictObject({
  id: idSchema,
  product_id: idSchema,
  source_id: idSchema.nullable(),
  url: z.string(),
  title: z.string(),
  kind: pageKindSchema,
  state: sitePageStateSchema,
  /** Why it needs a refresh, competes or is weak. */
  state_reason: z.string(),
  /** A person marked it to be left alone: no task changes it. */
  left_alone: z.boolean(),
  language: z.string().nullable(),
  /** The file or template behind it. Null: a change to it is a written brief. */
  repo_path: z.string().nullable(),
  page_set_id: idSchema.nullable(),
  query_group: z
    .strictObject({
      id: idSchema,
      label: z.string(),
      /** It is the one page that is meant to answer the group. */
      is_the_answer: z.boolean(),
    })
    .nullable(),
  index: z.strictObject({
    /** Indexed, or the reason that the search engine states. Null: not asked yet. */
    state: z.string().nullable(),
    is_indexed: z.boolean().nullable(),
    checked_at: timestampSchema.nullable(),
    last_crawled_at: timestampSchema.nullable(),
    chosen_canonical_url: z.string().nullable(),
  }),
  canonical_url: z.string().nullable(),
  content_changed_at: timestampSchema.nullable(),
  last_fetched_at: timestampSchema.nullable(),
  open_findings: z.int(),
  /** The newest one that changed the page. */
  pull_request: shownPullSchema.nullable(),
  /** In the window of the answer. Null where the search engine has nothing for the page. */
  numbers: searchNumbersSchema.nullable(),
  previous_numbers: searchNumbersSchema.nullable(),
  /** How many different queries showed it in the window. A query that is hidden by the source is not among them. */
  queries: z.int(),
});

export const pageSetSchema = z.strictObject({
  id: idSchema,
  product_id: idSchema,
  name: z.string(),
  dataset_source: z.string(),
  /** The fields that a page needs. */
  required_fields: z.array(z.string()),
  /** The share of them, from 0 to 1, that a page must have filled to be made at all. */
  completeness_min: z.number(),
  intent: z.string(),
  state: pageSetStateSchema,
  kill_rule: z.string(),
  pilot: z.strictObject({
    size: z.int(),
    started_at: timestampSchema.nullable(),
    /** Null: no person has reviewed it, so the set does not leave the pilot. */
    reviewed: actSchema.extend({ review: z.string() }).nullable(),
  }),
  pages: z.strictObject({ total: z.int(), indexed: z.int(), retired: z.int() }),
  created_at: timestampSchema,
});

const historyEntrySchema = z.strictObject({
  at: timestampSchema,
  kind: z.enum([
    'content_changed',
    'crawled',
    'updated',
    'finding',
    'pull_request_opened',
    'change_live',
    'annotation',
  ]),
  /** What happened, in a sentence. */
  what: z.string(),
  by: actorSchema.nullable(),
  /** The finding, the placement or the annotation. */
  record_id: idSchema.nullable(),
});

/** The days that the numbers are of. They end on the last final day. */
const inWindow = { window: searchWindowSchema.default('28d') };

const pathSchema = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .refine((path) => !/^[/\\~]|\\|(?:^|\/)\.\.?(?:\/|$)|\p{Cc}/u.test(path), {
    error: 'A path inside the repository, such as content/guides',
  });

/** What a job asks GitHub for: it waits, it is done, or GitHub refused it for good and `error` says why. */
const askedStateSchema = z.enum(['queued', 'done', 'refused']);

export const pullRequestStateSchema = z.enum(['opening', 'refused', 'open', 'merged', 'closed']);
export type PullRequestState = z.infer<typeof pullRequestStateSchema>;

/** A pull request of the platform. Until GitHub has given it a number, it is known by its draft. */
export const pullRequestSchema = z.strictObject({
  /** Null while it is being opened, and when GitHub refused it. */
  placement_id: idSchema.nullable(),
  draft_id: idSchema.nullable(),
  product_id: idSchema.nullable(),
  /** `owner/name`. */
  repository: z.string().nullable(),
  number: z.int().nullable(),
  title: z.string(),
  url: z.string().nullable(),
  /** `opening`: GitHub is asked. `refused`: GitHub did not take it. The others are GitHub's own words. */
  state: pullRequestStateSchema,
  /** Why it was refused, or why it was closed. */
  reason: z.string().nullable(),
  /** How many files it changes. Null: its change set is gone. */
  files: z.int().nullable(),
  task: z
    .strictObject({
      id: idSchema,
      title: z.string(),
      state: taskStateSchema,
      group: queueGroupSchema.nullable(),
    })
    .nullable(),
  opened: actSchema,
  /** One that nobody merged is closed then. */
  closes_at: timestampSchema.nullable(),
  /** When the change was seen on the live page. Null for a merged one: merged, and not live yet. */
  live_at: timestampSchema.nullable(),
});
export type PullRequest = z.infer<typeof pullRequestSchema>;

const changedFileSchema = z.strictObject({
  path: z.string(),
  change: z.enum(['added', 'changed', 'removed']),
  /** Null: a new file. */
  before: z.string().nullable(),
  /** Null: the file is removed. */
  after: z.string().nullable(),
  /** The address of the page that the file makes. */
  url: z.string().nullable(),
});

const tagSchema = z
  .string()
  .trim()
  .regex(
    /^(?![/.-])(?!.*(?:\.\.|\/\/|@\{|\.lock$|[/.]$))[^\s~^:?*[\\\p{Cc}]{1,200}$/u,
    'A tag, such as v0.9.0',
  );

const labelSchema = z.string().trim().min(1).max(50);
/** The labels of one issue. */
const issueLabelsSchema = z.strictObject({
  number: z.int().min(1).max(2_147_483_647),
  add: z.array(labelSchema).max(20).default([]),
  remove: z.array(labelSchema).max(20).default([]),
});
export type IssueLabels = z.infer<typeof issueLabelsSchema>;
/**
 * The proof of a task of the kind `oss.first_issues`: the list as the maintainer accepted it. `task.complete`
 * keeps it, and no agent sets a label that is not in it. A person who confirms the list accepts it with that.
 */
export const acceptedLabelsSchema = z.strictObject({ issues: z.array(issueLabelsSchema).min(1).max(50) });

export const installPathKindSchema = z.enum([
  'homebrew_tap',
  'homebrew_core',
  'scoop_bucket',
  'scoop_main',
  'winget',
  'npm',
  'pypi',
  'crates',
  'github_release',
  'docker',
]);
export type InstallPathKind = z.infer<typeof installPathKindSchema>;

/** One entry of `install_paths.tested_systems`, as the job that reads the install test writes it. */
export const testedSystemSchema = z.strictObject({
  system: z.string(),
  result: z.enum(['passed', 'failed']),
  /** What the test printed where it failed. */
  output: z.string().nullable().default(null),
  /** The release that it ran on. Null: none was named, and it proves nothing about one. */
  tag: z.string().nullable().default(null),
});

export const installPathSchema = z.strictObject({
  id: idSchema,
  product_id: idSchema,
  kind: installPathKindSchema,
  /** Its name there. */
  name: z.string(),
  /** The line that a user runs. A tap's own holds the step that trusts it. Empty while it is only planned. */
  install_line: z.string(),
  /** The one command that decides whether the product works once it is installed. Empty: nobody gave one. */
  check_command: z.string(),
  state: installPathStateSchema,
  /** Null: it was never tested. What a failed test printed is in the `outside` part of the answer. */
  last_test: z
    .strictObject({
      at: timestampSchema,
      systems: z.array(z.strictObject({ system: z.string(), result: z.enum(['passed', 'failed']) })),
    })
    .nullable(),
  /** Null: the registry publishes no count. */
  metric_source_id: idSchema.nullable(),
  created_at: timestampSchema,
  updated_at: timestampSchema,
});

/** The key of a coding agent, as the platform's setting `trial.agents` names it. */
const trialAgentKeySchema = z
  .string()
  .trim()
  .regex(/^[a-z][a-z0-9_-]{1,40}$/, 'The key of a coding agent, such as claude-code');
/**
 * The adapters of the coding agents: how each is started with no person, and which key it uses. They are the row
 * `trial.agents` of `platform_settings`, and until there is one the starting three. The key itself stays in the
 * model proxy, so none is here. Chapter 10 section 5.6.
 */
export const trialAgentsSettingSchema = z.array(
  z.strictObject({
    key: trialAgentKeySchema,
    name: z.string().min(1),
    /** The clean container that it runs in. */
    image: z.string().min(1),
    /** What puts the agent into the container. Empty: the image has it. */
    install: z.string(),
    /** The words that start it with no person. `{instruction}` is one of them, and `{model}` may be. */
    command: z
      .array(z.string().min(1))
      .min(1)
      .refine((words) => words.includes('{instruction}'), { error: 'One of the words is {instruction}' }),
    /** The variable that it reads its key from. The proxy puts the key in, and the container never sees it. */
    key_variable: z.string().regex(/^[A-Z][A-Z0-9_]*$/),
    /** Whose key it is. */
    key_of: z.string().min(1),
    /** Empty: the agent's own default. */
    model: z.string(),
    is_enabled: z.boolean(),
  }),
);
export type TrialAgent = z.infer<typeof trialAgentsSettingSchema>[number];

export const trialKindSchema = z.enum(['install', 'pick']);
export const trialResultSchema = z.enum([
  'succeeded',
  'stopped',
  'picked',
  'named_not_picked',
  'built_own',
  'picked_other',
]);
export const trialStateSchema = z.enum(['queued', 'running', 'finished', 'failed']);

export const trialSchema = z.strictObject({
  id: idSchema,
  product_id: idSchema,
  kind: trialKindSchema,
  agent: z.string(),
  /** The model it ran with. Empty: its adapter names none. */
  model: z.string(),
  image: z.string(),
  /** The one thing it was told. */
  instruction: z.string(),
  /** The one command that decides whether an install worked. Null: a trial of the kind `pick` has none. */
  check_command: z.string().nullable(),
  release_tag: z.string().nullable(),
  /** `failed`: something broke on the platform's side, so it says nothing about the product. */
  state: trialStateSchema,
  failed_reason: z.string().nullable(),
  result: trialResultSchema.nullable(),
  /** The place where it stopped. */
  stopped_at: z.string().nullable(),
  /** `file.get` gives it. */
  transcript_file_id: idSchema.nullable(),
  run_id: idSchema.nullable(),
  /** `by` is null for one that a release or the calendar started. */
  asked: actSchema,
  started_at: timestampSchema.nullable(),
  finished_at: timestampSchema.nullable(),
  duration_ms: z.int().nullable(),
  cost_micros: microsSchema,
});

const pageSetFields = {
  name: z.string().trim().min(1).max(200).optional(),
  /** The data of the organization's own that every page is built from. */
  dataset_source: z.string().trim().min(1).max(2000).optional(),
  required_fields: z.array(z.string().trim().min(1).max(100)).min(1).max(100).optional(),
  completeness_min: z.number().gt(0).max(1).optional(),
  intent: z.string().trim().max(2000).optional(),
  pilot_size: z.int().min(25).max(50).optional(),
  /** What happens to pages with no impressions after three windows. */
  kill_rule: z.string().trim().min(1).max(2000).optional(),
};

export default mainContracts('source', {
  'source.list': operation({
    input: z.strictObject({
      ...pageFields,
      product_id: idSchema.optional(),
      kinds: z.array(sourceKindSchema).min(1).optional(),
      read_states: z.array(sourceReadStateSchema).min(1).optional(),
      /** Also those that were removed. */
      with_removed: z.boolean().default(false),
    }),
    output: pageOf(sourceSchema),
  }),

  'source.add': operation({
    /** A link, or the uploaded file that holds the documents. */
    input: z.strictObject({
      product_id: idSchema,
      /** As it was pasted. `github.com/owner/name` is enough. */
      url: z.string().trim().min(1).max(2000).optional(),
      /** An upload. */
      file_id: idSchema.optional(),
      /** Only where the address cannot say it: a documentation site is `documents`, and not the `site`. */
      kind: z.enum(['site', 'documents']).optional(),
      is_demo: z.boolean().default(false),
    }),
    output: sourceSchema,
    show: { result: { screen: 'ProductProfile' } },
  }),

  'source.update': operation({
    input: z.strictObject({
      source_id: idSchema,
      /** `owner/name`, one that the GitHub App can see. */
      repository: z.string().trim().max(200).optional(),
      /** The whole list of folders that a pull request may touch. */
      pr_paths: z.array(pathSchema).max(50).optional(),
      /** The branch that a pull request goes to. Null: the repository's own default. */
      pr_base_branch: z
        .string()
        .trim()
        .regex(/^(?![/.-])(?!.*(?:\.\.|\/\/|@\{|\.lock$|[/.]$))[^\s~^:?*[\\\p{Cc}]{1,200}$/u)
        .nullable()
        .optional(),
      is_demo: z.boolean().optional(),
    }),
    output: sourceSchema,
  }),

  'source.remove': operation({
    input: z.strictObject({ source_id: idSchema }),
    output: z.strictObject({ source: sourceSchema, facts_marked: z.int() }),
  }),

  'source.read': operation({
    input: z.strictObject({
      source_id: idSchema,
      /** A file of the repository, or a page of the site. Left out: the README, or the address itself. */
      path: z.string().trim().min(1).max(2000).optional(),
    }),
    /** The text itself is in the `outside` part of the answer. */
    output: z.strictObject({
      source_id: idSchema,
      kind: sourceKindSchema,
      /** The file, or the address of the page. */
      path: z.string(),
      address: z.string().nullable(),
      read_at: timestampSchema,
      /**
       * The fields of the store listing that hold no words, such as a count or an empty title. Those with words are
       * in `outside`, one for each field, as they were read last. Null for every other source.
       */
      fields: z.record(z.string(), z.unknown()).nullable(),
      /** The text was longer than one answer holds, and its end is missing. */
      is_cut: z.boolean(),
    }),
  }),

  'source.audit_start': operation({
    input: z.strictObject({
      source_id: idSchema,
      /** Left out: search for a site, open source for a repository, stores for a listing. */
      engine: auditEngineSchema.optional(),
    }),
    output: z.strictObject({ audit_id: idSchema, run_id: idSchema, engine: auditEngineSchema }),
    show: { while: { screen: 'RunDetail', params: { run: 'data.run_id' } } },
  }),

  'source.audit_get': operation({
    /** One audit by its id, or the newest of a product, a source or an engine. */
    input: z.strictObject({
      audit_id: idSchema.optional(),
      product_id: idSchema.optional(),
      source_id: idSchema.optional(),
      engine: auditEngineSchema.optional(),
    }),
    output: z.strictObject({
      /** Null: there was none yet. */
      audit: auditSchema.nullable(),
      /** The first 100, what did not pass before the rest. `source.finding_list` has all that are not settled. */
      findings: z.array(findingSchema),
      findings_total: z.int(),
      /** What one more would cost: the middle of the last ones, or else the most that one may cost. */
      estimate: z.strictObject({ cost_micros: microsSchema, from_audits: z.int() }),
      /**
       * Speed as visitors felt it, of each site as a whole: chapter 18a section 10.1. The findings say which pages are
       * over. Empty: no site of the product was read at Google yet, or the audit is of another engine.
       */
      speed: z.array(feltSpeedSchema),
    }),
  }),

  'source.finding_list': operation({
    input: z.strictObject({
      ...pageFields,
      product_id: idSchema.optional(),
      source_id: idSchema.optional(),
      engine: auditEngineSchema.optional(),
      checks: z.array(z.string().min(1).max(200)).min(1).max(50).optional(),
      page_id: idSchema.optional(),
      states: z.array(auditFindingStateSchema).min(1).optional(),
      /**
       * Left out: every finding that ever failed. `pass` and `could_not_check` have the checks that never did.
       * Those of a source that was removed are there when `source_id` names it.
       */
      results: z.array(findingResultSchema).min(1).optional(),
    }),
    output: pageOf(findingSchema),
  }),

  'source.finding_update': operation({
    input: z.strictObject({
      finding_id: idSchema,
      action: z.enum(['dismiss', 'reopen']),
      reason: typedReasonSchema,
    }),
    output: findingSchema,
  }),

  'source.page_list': operation({
    /** The page with the most clicks comes first. */
    input: z.strictObject({
      ...pageFields,
      product_id: idSchema,
      ...inWindow,
      kinds: z.array(pageKindSchema).min(1).optional(),
      states: z.array(sitePageStateSchema).min(1).optional(),
      page_set_id: idSchema.optional(),
      query_group_id: idSchema.optional(),
      left_alone: z.boolean().optional(),
    }),
    output: pageOf(sitePageSchema).extend({
      /** Null: no search engine is read for the product yet, so there are no numbers. */
      window: windowSchema.nullable(),
      /** Of every page that the filter holds, and not of this part of the list alone. */
      totals: z.strictObject({
        pages: z.int(),
        indexed: z.int(),
        /** In the window. Null without one. */
        clicks: z.int().nullable(),
      }),
    }),
  }),

  'source.page_get': operation({
    input: z.strictObject({ page_id: idSchema, ...inWindow }),
    output: z.strictObject({
      page: sitePageSchema,
      window: windowSchema.nullable(),
      /** The last six times 28 days, the newest first. A time with no numbers is not there. */
      windows: z.array(z.strictObject({ from: dateSchema, to: dateSchema, numbers: searchNumbersSchema })),
      /** The newest first, at most 50. */
      history: z.array(historyEntrySchema),
      findings: z.array(findingSchema),
      /** The queries themselves are text from outside, in the `outside` part of the answer. */
      query_group: z
        .strictObject({
          id: idSchema,
          label: z.string(),
          intent: z.string(),
          branded: z.boolean(),
          /** The page that is meant to answer it. */
          page_id: idSchema.nullable(),
          queries: z.int(),
          /** The other pages of the group, which may compete with this one. */
          other_page_ids: z.array(idSchema),
        })
        .nullable(),
    }),
  }),

  'source.page_update': operation({
    input: z.strictObject({
      page_id: idSchema,
      kind: pageKindSchema.optional(),
      /** Null: it answers no group. */
      query_group_id: idSchema.nullable().optional(),
      /** The file or template behind it. Null: there is none that is known. */
      repo_path: pathSchema.nullable().optional(),
      left_alone: z.boolean().optional(),
    }),
    output: sitePageSchema,
  }),

  'source.page_set_list': operation({
    input: z.strictObject({
      ...pageFields,
      product_id: idSchema.optional(),
      states: z.array(pageSetStateSchema).min(1).optional(),
    }),
    output: pageOf(pageSetSchema),
  }),

  'source.page_set_update': operation({
    input: z.strictObject({
      /** Left out: a new set is planned, with `product_id` and every field but `intent`. */
      page_set_id: idSchema.optional(),
      product_id: idSchema.optional(),
      ...pageSetFields,
      /** `expanding` is refused until the review of the pilot is recorded. */
      state: pageSetStateSchema.optional(),
      /** What a person found who read ten pages of the pilot. */
      review: z.string().trim().min(1).max(4000).optional(),
    }),
    output: pageSetSchema,
  }),

  'source.pull_request_open': operation({
    input: z.strictObject({ draft_id: idSchema }),
    /** GitHub is asked at once, so its number is there a moment later: `source.pull_request_get` has it. */
    output: pullRequestSchema,
  }),

  'source.pull_request_list': operation({
    input: z.strictObject({
      ...pageFields,
      product_id: idSchema.optional(),
      /** `owner/name`. */
      repository: z.string().trim().min(3).max(200).optional(),
      states: z.array(pullRequestStateSchema).min(1).optional(),
    }),
    /** The newest first. */
    output: pageOf(pullRequestSchema),
  }),

  'source.pull_request_get': operation({
    /** By its placement, or by the draft it was made from. */
    input: z.strictObject({ placement_id: idSchema.optional(), draft_id: idSchema.optional() }),
    output: pullRequestSchema.extend({
      /** What it says of itself. */
      description: z.string().nullable(),
      change_set: z.array(changedFileSchema),
      /** When GitHub was last looked at. Null: not since it was opened. */
      checked_at: timestampSchema.nullable(),
      /** What the search engines were told of it with IndexNow, the newest first. */
      indexnow: z.array(
        z.strictObject({
          source_id: idSchema,
          /** The site. */
          origin: z.string(),
          urls: z.array(z.string()),
          /** `received` means that and nothing more. `key_pending`: the engines read the key file first. */
          state: z.enum(['queued', 'received', 'key_pending', 'refused']),
          asked_at: timestampSchema,
          /** Why it was refused. */
          error: z.string().nullable(),
        }),
      ),
    }),
  }),

  'source.indexnow_submit': operation({
    input: z.strictObject({
      /** The change to the site, once it was seen live. */
      placement_id: idSchema,
    }),
    output: z.strictObject({
      placement_id: idSchema,
      /** One for each site of the product that the change touched: a key proves one host alone. */
      sites: z.array(
        z.strictObject({
          source_id: idSchema,
          /**
           * `needs_key_file`: the site has just been given its key, and nothing was sent of it. Put the file there,
           * and ask again. `source.pull_request_get` says later what the engines answered to a notice.
           */
          state: z.enum(['needs_key_file', 'queued']),
          /** The addresses that the change made, changed or removed. */
          urls: z.array(z.string()),
          /** The file that shows the engines whose site it is. Its text is the key, which is public. */
          key_file: z.strictObject({ url: z.string(), text: z.string() }),
        }),
      ),
      /** The product has no site at the host, or the engines were told less than ten minutes ago. */
      left_out: z.array(z.strictObject({ url: z.string(), reason: z.enum(['no_site', 'told_lately']) })),
    }),
  }),

  'source.release_draft_save': operation({
    input: z.strictObject({
      /** The draft that holds the notes. */
      draft_id: idSchema,
      tag: tagSchema,
      /** Left out: the tag. */
      name: z.string().trim().min(1).max(250).optional(),
      /** The branch that the tag is made at when the maintainer publishes. Left out: the default one. */
      target: tagSchema.optional(),
    }),
    /** The same call again says how far it is. */
    output: z.strictObject({
      draft_id: idSchema,
      repository: z.string(),
      tag: z.string(),
      name: z.string(),
      state: askedStateSchema,
      /** The draft release at GitHub. Null until it is saved. */
      url: z.string().nullable(),
      error: z.string().nullable(),
      asked: actSchema,
    }),
  }),

  'source.metadata_set': operation({
    input: z.strictObject({
      task_id: idSchema,
      repository: z.string().regex(/^[\w-]+\/[\w.-]+$/),
      description: z.string().trim().min(1).max(350),
      homepage: z.url({ protocol: /^https$/ }).max(2048),
      topics: z.array(z.string().regex(/^[a-z0-9][a-z0-9-]{0,49}$/)).max(20),
    }),
    output: z.strictObject({
      task_id: idSchema,
      repository: z.string(),
      state: askedStateSchema,
      error: z.string().nullable(),
    }),
  }),
  'source.label_set': operation({
    input: z.strictObject({
      /** The task of the kind `oss.first_issues`, whose list the maintainer accepted. */
      task_id: idSchema,
      issues: acceptedLabelsSchema.shape.issues,
    }),
    /** The same call again says how far it is, and asks again for what GitHub refused. */
    output: z.strictObject({
      task_id: idSchema,
      repository: z.string(),
      state: askedStateSchema,
      issues: z.array(
        z.strictObject({
          ...issueLabelsSchema.shape,
          url: z.string(),
          /** All that the issue has since. Null until they were set. */
          labels: z.array(z.string()).nullable(),
          /** Why GitHub did not set them. */
          error: z.string().nullable(),
        }),
      ),
      asked: actSchema,
    }),
  }),

  'source.install_list': operation({
    input: z.strictObject({
      ...pageFields,
      product_id: idSchema.optional(),
      kinds: z.array(installPathKindSchema).min(1).optional(),
      states: z.array(installPathStateSchema).min(1).optional(),
    }),
    output: pageOf(
      installPathSchema.extend({
        /** What the registry asks of a project before it takes it in (12 section 5.3). Null: it asks for nothing. */
        rule: z.string().nullable(),
        /** The part of it that the numbers of the repository do not meet. Null: they do, or no number decides. */
        gate: gateStandingSchema.nullable(),
      }),
    ),
  }),

  'source.install_save': operation({
    input: z.strictObject({
      /** Left out: a new path is added, with `product_id`, `kind` and `name`. */
      install_path_id: idSchema.optional(),
      product_id: idSchema.optional(),
      kind: installPathKindSchema.optional(),
      name: z.string().trim().min(1).max(200).optional(),
      /** Another line of a path that was tested has no test any more. */
      install_line: z.string().trim().max(1000).optional(),
      /** The one command that decides whether the product works once it is installed, such as `pad --version`. */
      check_command: z.string().trim().max(1000).optional(),
      /** For a new path that an agent of the platform found working. Any other is planned until its test passed. */
      state: z.enum(['planned', 'live']).optional(),
      /** The source of its downloads. Null: the registry publishes no count. */
      metric_source_id: idSchema.nullable().optional(),
    }),
    output: installPathSchema,
  }),

  'source.trial_start': operation({
    input: z.strictObject({
      product_id: idSchema,
      agent: trialAgentKeySchema,
      kind: trialKindSchema.default('install'),
      /** The public documentation that it may use. Left out: the product's documents, its repository or its site. */
      source_id: idSchema.optional(),
      /** For `pick`: something that the product solves, told without naming the product. */
      task: z.string().trim().min(10).max(2000).optional(),
      /** For `install`: what decides whether it worked. Left out: that of the product's install path. */
      check_command: z.string().trim().min(1).max(1000).optional(),
      release_tag: tagSchema.optional(),
    }),
    output: trialSchema,
  }),

  'source.trial_list': operation({
    input: z.strictObject({
      ...pageFields,
      product_id: idSchema.optional(),
      kind: trialKindSchema.optional(),
      agent: trialAgentKeySchema.optional(),
      states: z.array(trialStateSchema).min(1).optional(),
      results: z.array(trialResultSchema).min(1).optional(),
    }),
    output: pageOf(trialSchema),
  }),

  'source.trial_get': operation({
    input: z.strictObject({ trial_id: idSchema }),
    output: trialSchema,
  }),
});
