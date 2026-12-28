/** `org` of the main registry: The organization itself, its pause switches, its logs, exports and deletion */
import { z } from 'zod';
import { loginLevelSchema, mainRoleSchema } from '../../manifest/access.ts';
import { agentTypeSchema } from '../../manifest/agents.ts';
import { observabilityLevelSchema, observabilitySubjectSchema } from '../../manifest/guardrails.ts';
import { fileStateSchema } from '../../manifest/machines/file.ts';
import { refusalReasonSchema } from '../../primitives/answer.ts';
import { dateSchema, idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema, pageFields, pageOf, typedReasonSchema } from '../fields.ts';
import { fileFields } from './file.ts';

const orgNameSchema = z.string().trim().min(1).max(120);

/** A language tag of BCP 47: `en`, `pt-BR`. */
const languageSchema = z.string().regex(/^[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|\d{3}))?$/, {
  error: 'A language tag such as "en" or "pt-BR"',
});

/** One of the organization's two pauses: whether it is on, and who set or lifted it last. */
export const orgPauseSchema = z.strictObject({
  is_on: z.boolean(),
  /** Null: it was never set. */
  changed_by: actorSchema.nullable(),
  changed_at: timestampSchema.nullable(),
});

/** A stop of the platform that holds for this organization now. Nobody of the organization can lift it. */
export const platformStopSchema = z.strictObject({
  stops: z.enum(['outbound', 'agents', 'browser', 'changes', 'connector_calls', 'everything']),
  what: z.string(),
  /** One mailbox alone. Null: all of that work. */
  mailbox_id: idSchema.nullable(),
  /** Null for a stop that is part of the platform's configuration. */
  since: timestampSchema.nullable(),
});

export const organizationSchema = z.strictObject({
  org_id: idSchema,
  name: z.string(),
  plan: z.string(),
  time_zone: z.string(),
  default_language: z.string(),
  other_languages: z.array(z.string()),
  created_at: timestampSchema,
  pauses: z.strictObject({ agents: orgPauseSchema, outbound: orgPauseSchema }),
  platform_stops: z.array(platformStopSchema),
});

const membershipSchema = z.strictObject({
  org_id: idSchema,
  name: z.string(),
  /** The caller's own membership and role there. Null for an agent of the platform. */
  membership_id: idSchema.nullable(),
  role: mainRoleSchema.nullable(),
  /** The one that this session or login works in. */
  is_current: z.boolean(),
});

/** The kinds of record that `org.search` looks through, in the order in which they are shown. */
export const searchedKindSchema = z.enum(['product', 'task', 'draft', 'lead', 'venue', 'run']);
export type SearchedKind = z.infer<typeof searchedKindSchema>;

const searchHitSchema = z.strictObject({
  kind: searchedKindSchema,
  id: idSchema,
  title: z.string(),
  /** What tells it from another of the same title: a lead's site, a place's network, the kind of a task. */
  detail: z.string().nullable(),
  state: z.string(),
  /** Null for a place of the rulebook, which belongs to no product, and for a run about all of them. */
  product: z.strictObject({ id: idSchema, key: z.string(), name: z.string() }).nullable(),
  changed_at: timestampSchema,
  /** The screen that opens it, for the page and for `gui.navigate`. */
  open: z.strictObject({ screen: z.string(), params: z.record(z.string(), z.string()) }),
});

export const callerKindSchema = z.enum(['person', 'person_agent', 'platform_agent', 'job', 'support']);
const callerKindsSchema = z.array(callerKindSchema).min(1).max(callerKindSchema.options.length);
export const auditOutcomeSchema = z.enum([
  'ok',
  'released',
  'pending_approval',
  'needs_confirm',
  'refused',
  'failed',
]);

/** Who is behind a row of a log. Both identities where there are two. */
export const loggedCallerSchema = z.strictObject({
  kind: callerKindSchema,
  /** The person, "The drafter", or "The platform" for a job. */
  name: z.string(),
  membership_id: idSchema.nullable(),
  /** The person's role in the organization today. Null for whoever is not in it. */
  role: mainRoleSchema.nullable(),
  /** The coding agent that acted for the person, and its login. */
  client: z.string().nullable(),
  login_id: idSchema.nullable(),
  agent_type: z.string().nullable(),
  /** The product that an agent of the platform worked for: "the supervisor of Pad". Null for anyone else. */
  product: z.strictObject({ id: idSchema, key: z.string(), name: z.string() }).nullable(),
  run_id: idSchema.nullable(),
  job_kind: z.string().nullable(),
  support_session_id: idSchema.nullable(),
});

const loggedRecordSchema = z.strictObject({
  kind: z.string(),
  id: idSchema.nullable(),
  name: z.string(),
  product_id: idSchema.nullable(),
});

const auditRowSchema = z.strictObject({
  id: idSchema,
  at: timestampSchema,
  operation: z.string(),
  effect: z.enum(['READ', 'WRITE', 'DANGER']).nullable(),
  outcome: auditOutcomeSchema,
  caller: loggedCallerSchema,
  /** For a call of a coding agent: what its login held, and how long the call took. Left out for anyone else. */
  call: z
    .strictObject({
      /** The level that the login or the token was given. The role of the person may hold it lower. */
      level: loginLevelSchema.nullable(),
      /** Null where the log of the calls has none, or more than one that it could be. */
      duration_ms: z.int().nullable(),
    })
    .optional(),
  /** Where the call came in. Null for an agent of the platform and for a job. */
  channel: z.enum(['app', 'phone', 'approval_page', 'connector', 'ops']).nullable(),
  record: loggedRecordSchema.nullable(),
  /** With the level or the role that was missing. After a refusal nothing had changed. */
  refusal: z.strictObject({ reason: refusalReasonSchema, needs: z.string().nullable() }).nullable(),
  /** The approval under which it ran, or that it waits for, and who gave it. Nobody did before a yes. */
  approval: z
    .strictObject({
      approval_id: idSchema.nullable(),
      standing_approval_id: idSchema.nullable(),
      given_by: actorSchema.nullable(),
    })
    .nullable(),
  reason: z.string().nullable(),
  /** Ids, names, dates and counts: a value before and after, the trip of a pause, a default action. */
  details: z.record(z.string(), z.unknown()),
});

/** The lanes of "Who was at work". A refused call is in its own lane, whoever made it. */
export const workLaneSchema = z.enum(['people', 'platform', 'coding_agents', 'support', 'refused']);
export type WorkLane = z.infer<typeof workLaneSchema>;

const activitySchema = z.strictObject({
  /** An hour with nothing in a lane is left out. `hour` is its beginning, in UTC. */
  by_hour: z.array(z.strictObject({ hour: timestampSchema, lane: workLaneSchema, count: z.int() })),
  by_caller: z.array(z.strictObject({ kind: callerKindSchema, count: z.int() })),
  by_outcome: z.array(z.strictObject({ outcome: auditOutcomeSchema, count: z.int() })),
  total: z.int(),
});

/** Both logs take a range: from `from` on, and before `to`. */
const rangeFields = { from: timestampSchema.optional(), to: timestampSchema.optional() };

export const readKindSchema = z.enum([
  'repository_file',
  'mail_thread',
  'recording',
  'support_session',
  'admin_operation',
  'sign_in_code',
]);

const accessRowSchema = z.strictObject({
  id: idSchema,
  at: timestampSchema,
  kind: readKindSchema,
  operation: z.string().nullable(),
  caller: loggedCallerSchema,
  record: z.strictObject({ kind: z.string(), id: idSchema.nullable() }).nullable(),
  /** What was read, in one name: the path of a file, the sender of a code, a screen. Never its content. */
  subject: z.string(),
  /** For a sign-in code. */
  account: z.strictObject({ id: idSchema, name: z.string().nullable() }).nullable(),
  site: z.string().nullable(),
  /** For a step of a support session. */
  support_step: z.enum(['started', 'screen_opened', 'writing_enabled', 'ended']).nullable(),
  reason: z.string().nullable(),
  duration_seconds: z.int().nullable(),
});

const supportSessionSchema = z.strictObject({
  id: idSchema,
  /** The person of the platform's team. */
  name: z.string(),
  reason: z.string(),
  is_open: z.boolean(),
  reads_as: z.strictObject({ role: mainRoleSchema, member: actorSchema.nullable() }),
  started_at: timestampSchema,
  /** When it ended, or the latest it can. */
  ends_at: timestampSchema,
  how_ended: z.enum(['by_hand', 'ran_out']).nullable(),
  duration_seconds: z.int(),
  /** Null: it could only read. */
  writing: z.strictObject({ enabled_at: timestampSchema, reason: z.string() }).nullable(),
  /** The screens that were opened, and the operations that read the organization. */
  screens: z.array(z.string()),
  operations: z.array(z.string()),
});

// ------------------------------------------------------------------------------------- the query console

/** One SELECT over the reporting views, with no parameter. */
const querySchema = z.string().trim().min(1).max(20_000);

const queryColumnSchema = z.strictObject({
  name: z.string(),
  type: z.enum(['text', 'number', 'time', 'date', 'boolean', 'list']),
  /** Set for a column whose subject is above the level in force. Its values are then this mark. */
  hidden: z
    .strictObject({ subject: observabilitySubjectSchema, level_needed: observabilityLevelSchema })
    .nullable(),
});

/** One reporting view of the organization's own records. */
const queryTableSchema = z.strictObject({
  name: z.string(),
  what: z.string(),
  /** How many rows it has now. It is counted up to 100,000, which then means "that many or more". */
  row_count: z.int(),
  columns: z.array(queryColumnSchema),
});

const savedQuerySchema = z.strictObject({
  query_id: idSchema,
  name: z.string(),
  sql: z.string(),
  saved_by: actorSchema.nullable(),
  created_at: timestampSchema,
  updated_at: timestampSchema,
});

const queryRunSchema = z.strictObject({
  id: idSchema,
  at: timestampSchema,
  sql: z.string(),
  /** The caller, with the coding agent it ran through. */
  ran_by: actorSchema.nullable(),
  /** The rows it answered. Null: it answered none, because it failed. */
  row_count: z.int().nullable(),
  duration_ms: z.int(),
});

// ----------------------------------------------------------------------------------------------- exports

/**
 * What an export may hold: the organization's own records, by the names of their tables. Chapter 19 section
 * 24. What is one member's own, secrets, the content of runs and what only makes the program work is not here.
 */
export const exportRecords = [
  'products',
  'product_sources',
  'product_profile',
  'facts',
  'never_say',
  'named_products',
  'install_paths',
  'opportunities',
  'plans',
  'plan_items',
  'campaigns',
  'audits',
  'audit_findings',
  'site_pages',
  'search_rows',
  'prompt_sets',
  'prompts',
  'tracked_queries',
  'samples',
  'answer_mentions',
  'answer_citations',
  'store_listings',
  'store_reviews',
  'store_experiments',
  'metric_sources',
  'metric_snapshots',
  'annotations',
  'insights',
  'revisions',
  'weekly_reviews',
  'assets',
  'links',
  'link_clicks',
  'drafts',
  'draft_versions',
  'guardrail_checks',
  'approvals',
  'standing_approvals',
  'placements',
  'accounts',
  'handoffs',
  'tasks',
  'audiences',
  'leads',
  'lead_people',
  'lead_facts',
  'lead_events',
  'sequences',
  'sequence_steps',
  'sequence_enrollments',
  'sequence_messages',
  'suppression',
  'org_lessons',
  'runs',
  'run_steps',
  'model_calls',
  'audit_log',
  'access_log',
  'mcp_calls',
  'memberships',
] as const;
export const exportRecordSchema = z.enum(exportRecords);

/** `csv` holds one kind of record, for a spreadsheet. `json` and `jsonl` hold any number of them. */
export const exportFormatSchema = z.enum(['csv', 'json', 'jsonl']);
export type ExportFormat = z.infer<typeof exportFormatSchema>;
export const exportWindowDaysSchema = z.union([z.literal(7), z.literal(28), z.literal(90), z.literal(365)]);
export type ExportWindowDays = z.infer<typeof exportWindowDaysSchema>;
export const exportEverySchema = z.enum(['day', 'week', 'month']);

const exportNameSchema = z.string().trim().min(1).max(120);
const recordsSchema = z.array(exportRecordSchema).min(1).max(exportRecords.length);

const exportSchema = z.strictObject({
  ...fileFields,
  format: exportFormatSchema.nullable(),
  /** The repeating export that made it, and how often it does. */
  schedule: z.strictObject({ id: idSchema, name: z.string(), every: exportEverySchema }).nullable(),
});

/** What each run of a repeating export holds: the records as they are then. */
const scheduleHoldsSchema = z.strictObject({
  records: recordsSchema,
  /** The first day, in UTC. Null: everything that is kept, or a moving window when `window_days` is set. */
  from: dateSchema.nullable(),
  /** Moving window ending today in the organization's time zone (filtered by UTC day boundaries). Null: fixed `from` or everything kept. */
  window_days: exportWindowDaysSchema.nullable(),
  product_id: idSchema.nullable(),
});

const exportScheduleSchema = z.strictObject({
  schedule_id: idSchema,
  name: z.string(),
  holds: scheduleHoldsSchema,
  format: exportFormatSchema,
  every: exportEverySchema,
  last_run_at: timestampSchema.nullable(),
  next_run_at: timestampSchema,
  /** The newest export that it made. */
  last_file: z.strictObject({ file_id: idSchema, state: fileStateSchema }).nullable(),
  set_by: actorSchema.nullable(),
  updated_at: timestampSchema,
});

// ---------------------------------------------------------------------------------------------- deletion

/**
 * The classes of data that an owner can delete, as `Data` lists what is kept. The model calls and the two logs
 * are not here: their time is fixed. The do-not-contact list is not here either: it has to outlive the leads.
 */
export const dataClasses = [
  { key: 'recordings', name: 'Browser recordings' },
  { key: 'raw_files', name: 'Raw responses of collectors' },
  { key: 'answers', name: 'AI answers and search results, as sampled' },
  { key: 'numbers', name: 'Collected numbers' },
  { key: 'run_content', name: 'What went into runs and came out' },
  { key: 'mail', name: 'Mail threads with leads' },
  { key: 'leads', name: 'Leads, their people and their mail' },
  { key: 'chats', name: 'Chats of every member with the agents' },
  { key: 'files', name: 'Exports, traces and uploads that nothing uses' },
] as const satisfies readonly { key: string; name: string }[];
export const dataClassSchema = z.enum(dataClasses.map(({ key }) => key));
export type DataClass = z.infer<typeof dataClassSchema>;

const deletedCountSchema = z.strictObject({
  kind: z.string(),
  row_count: z.int(),
  /** The size of its files. Null for a kind that has none. */
  size_bytes: z.int().nullable(),
});

/** What the owner is shown and approves: the organization, what is deleted and the counts (24 section 7). */
export const dataDeletionSchema = z.strictObject({
  deletes: z.literal('data_class'),
  org_id: idSchema,
  organization: z.string(),
  data_class: dataClassSchema,
  what: z.string(),
  counts: z.array(deletedCountSchema),
});
export const organizationDeletionSchema = z.strictObject({
  deletes: z.literal('organization'),
  org_id: idSchema,
  organization: z.string(),
  what: z.string(),
  counts: z.array(deletedCountSchema),
});

const pauseInput = z.strictObject({ reason: typedReasonSchema.optional() });

export default mainContracts('org', {
  'org.list': operation({
    input: z.strictObject({ ...pageFields }),
    output: pageOf(membershipSchema),
  }),
  'org.get': operation({ input: z.strictObject({}), output: organizationSchema }),
  'org.create': operation({
    input: z.strictObject({
      name: orgNameSchema,
      /** Left out: the time zone of the person, or UTC. */
      time_zone: z.string().optional(),
      default_language: languageSchema.default('en'),
    }),
    output: z.strictObject({
      org_id: idSchema,
      name: z.string(),
      time_zone: z.string(),
      default_language: z.string(),
      membership_id: idSchema,
      role: z.literal('owner'),
      /** True for an agent: its login is bound to the organization it was approved for (D41). */
      needs_new_login: z.boolean(),
    }),
  }),
  'org.update': operation({
    input: z
      .strictObject({
        name: orgNameSchema.optional(),
        time_zone: z.string().optional(),
        default_language: languageSchema.optional(),
      })
      .refine((input) => Object.values(input).some((value) => value !== undefined), {
        error: 'Name at least one thing to change',
      }),
    output: organizationSchema,
  }),
  'org.search': operation({
    input: z.strictObject({
      /** Every word has to be found, in any order. The beginning of an id finds the record too. */
      words: z.string().trim().min(2).max(200),
      kinds: z.array(searchedKindSchema).min(1).optional(),
      product_id: idSchema.optional(),
      limit: z.int().min(1).max(50).default(20),
    }),
    output: z.strictObject({
      hits: z.array(searchHitSchema),
      /** How many there are of each kind, those beyond the limit too. */
      counts: z.array(z.strictObject({ kind: searchedKindSchema, count: z.int() })),
      total: z.int(),
    }),
  }),
  'org.agents_pause': operation({
    input: pauseInput,
    output: z.strictObject({ agents: orgPauseSchema, runs_stopped: z.int() }),
  }),
  'org.agents_resume': operation({
    input: pauseInput,
    output: z.strictObject({ agents: orgPauseSchema, runs_resumed: z.int() }),
  }),
  'org.outbound_pause': operation({
    input: pauseInput,
    output: z.strictObject({ outbound: orgPauseSchema, items_waiting: z.int() }),
  }),
  'org.outbound_resume': operation({
    input: pauseInput,
    output: z.strictObject({ outbound: orgPauseSchema, items_waiting: z.int() }),
  }),
  'org.audit_list': operation({
    input: z.strictObject({
      ...pageFields,
      ...rangeFields,
      /** One row, such as the one that the address of the screen names. */
      id: idSchema.optional(),
      lane: workLaneSchema.optional(),
      caller_kind: callerKindSchema.optional(),
      /** Several kinds at once: the platform's own work is that of its agents and of its jobs. */
      caller_kinds: callerKindsSchema.optional(),
      membership_id: idSchema.optional(),
      login_id: idSchema.optional(),
      agent_type: z.union([agentTypeSchema, z.literal('custom')]).optional(),
      run_id: idSchema.optional(),
      outcome: auditOutcomeSchema.optional(),
      refusal: refusalReasonSchema.optional(),
      /** Its whole name, such as `draft.save`. */
      operation: z.string().max(100).optional(),
      product_id: idSchema.optional(),
      record_kind: z.string().max(100).optional(),
      record_id: idSchema.optional(),
      /** Counts by hour, by caller and by outcome over the whole range, which is then at most 31 days. */
      with_activity: z.boolean().default(false),
    }),
    output: z.strictObject({
      ...pageOf(auditRowSchema).shape,
      activity: activitySchema.nullable(),
    }),
  }),
  'org.access_list': operation({
    input: z.strictObject({
      ...pageFields,
      ...rangeFields,
      kind: readKindSchema.optional(),
      caller_kind: callerKindSchema.optional(),
      caller_kinds: callerKindsSchema.optional(),
      membership_id: idSchema.optional(),
      login_id: idSchema.optional(),
      agent_type: z.union([agentTypeSchema, z.literal('custom')]).optional(),
      run_id: idSchema.optional(),
      support_session_id: idSchema.optional(),
    }),
    output: z.strictObject({
      ...pageOf(accessRowSchema).shape,
      /**
       * With the first page: every session of the range, one that is open now first. Empty where the filter asks
       * for other callers than the platform's team, or for one member, login, run or type of agent.
       */
      support_sessions: z.array(supportSessionSchema),
    }),
  }),
  'org.query_run': operation({
    input: z.strictObject({
      sql: querySchema,
      /** The most rows of the answer. */
      limit: z.int().min(1).max(1000).default(200),
    }),
    output: z.strictObject({
      columns: z.array(z.string()),
      /** Each row in the order of the columns. */
      rows: z.array(z.array(z.unknown())),
      /** Null: the query answered none, because it was refused or failed. */
      row_count: z.int().nullable(),
      /**
       * Why there is no answer: the query is wrong, or it was stopped at a limit. It is in the history all the
       * same, so that its writer can mend it. Null: it ran.
       */
      failure: z.strictObject({ reason: z.enum(['invalid', 'limit']), text: z.string() }).nullable(),
      /** There were more rows than the answer holds, and how to get to them. */
      is_cut: z.boolean(),
      how_to_narrow: z.string().nullable(),
      duration_ms: z.int(),
      /** How many stored rows were read to answer it. */
      rows_scanned: z.int(),
      read_at: timestampSchema,
      /** The columns of the views it named whose subject is above the level in force. */
      hidden: z.array(
        z.strictObject({
          table: z.string(),
          column: z.string(),
          subject: observabilitySubjectSchema,
          level_needed: observabilityLevelSchema,
        }),
      ),
    }),
  }),
  'org.query_list': operation({
    input: z.strictObject({ ...pageFields }),
    output: z.strictObject({
      /** The caller's own history, the newest first. */
      ...pageOf(queryRunSchema).shape,
      /** With the first page: the saved queries of the organization, by name. */
      saved: z.array(savedQuerySchema),
      /** With the first page: the views that a query can read. */
      tables: z.array(queryTableSchema),
    }),
  }),
  'org.query_save': operation({
    input: z
      .strictObject({
        /** The saved query to change. Left out: a new one. */
        query_id: idSchema.optional(),
        name: z.string().trim().min(1).max(120).optional(),
        sql: querySchema.optional(),
      })
      .refine(
        ({ query_id, name, sql }) =>
          query_id === undefined ? name !== undefined && sql !== undefined : (name ?? sql) !== undefined,
        { error: 'A new query needs a name and its text. A change needs one of them' },
      ),
    output: savedQuerySchema,
  }),
  'org.query_remove': operation({
    input: z.strictObject({ query_id: idSchema }),
    output: z.strictObject({ query_id: idSchema, name: z.string() }),
  }),
  'org.export_start': operation({
    input: z
      .strictObject({
        /** A failed export, to try it again as it was asked for. Then nothing else is given. */
        file_id: idSchema.optional(),
        records: recordsSchema.optional(),
        /** Left out: `csv` for one kind of record, and `json` for more. */
        format: exportFormatSchema.optional(),
        name: exportNameSchema.optional(),
        /** The first and the last day, in UTC, by the record's own time. Left out: everything that is kept. */
        from: dateSchema.optional(),
        to: dateSchema.optional(),
        product_id: idSchema.optional(),
      })
      .refine(({ file_id, records }) => (file_id === undefined) !== (records === undefined), {
        path: ['records'],
        error: 'Name the records to export, or the failed export to try again',
      }),
    output: exportSchema,
  }),
  'org.export_list': operation({
    input: z.strictObject({
      ...pageFields,
      state: fileStateSchema.exclude(['deleted']).optional(),
      schedule_id: idSchema.optional(),
      product_id: idSchema.optional(),
    }),
    output: pageOf(exportSchema),
  }),
  'org.export_schedule_list': operation({
    input: z.strictObject({ ...pageFields }),
    output: pageOf(exportScheduleSchema),
  }),
  'org.export_schedule_set': operation({
    input: z
      .strictObject({
        /** The schedule to change or to end. Left out: a new one. */
        schedule_id: idSchema.optional(),
        /** True ends it. The exports it made stay for their 7 days. */
        end: z.boolean().default(false),
        name: exportNameSchema.optional(),
        records: recordsSchema.optional(),
        format: exportFormatSchema.optional(),
        every: exportEverySchema.optional(),
        /** The first day of what each run holds, in UTC. Null: everything that is kept. */
        from: dateSchema.nullable().optional(),
        /** Moving window in days ending today in the organization's time zone (filtered by UTC day boundaries). Null: no moving window. */
        window_days: exportWindowDaysSchema.nullable().optional(),
        /** Null: every product. */
        product_id: idSchema.nullable().optional(),
        /**
         * The next run. The later ones are at its time of day, in the time zone of the organization. Left out:
         * at 02:00 tomorrow, on Monday or on the first of the month.
         */
        next_run_at: timestampSchema.optional(),
      })
      .refine(
        ({ schedule_id, end, records, every }) =>
          schedule_id !== undefined || (!end && records !== undefined && every !== undefined),
        { path: ['records'], error: 'A new one needs its records and how often it runs' },
      ),
    output: z.strictObject({
      /** Null: it was ended. */
      schedule: exportScheduleSchema.nullable(),
      ended_schedule_id: idSchema.nullable(),
    }),
  }),
  'org.data_delete': operation({
    input: z.strictObject({
      data_class: dataClassSchema,
      /** Why, in the words of whoever asks. The owner reads it beside the counts. */
      note: z.string().trim().min(1).max(1000).optional(),
    }),
    output: z.strictObject({ state: z.literal('deleting'), ...dataDeletionSchema.shape }),
  }),
  'org.delete': operation({
    input: z.strictObject({ note: z.string().trim().min(1).max(1000).optional() }),
    output: z.strictObject({ state: z.literal('deleting'), ...organizationDeletionSchema.shape }),
  }),
});
