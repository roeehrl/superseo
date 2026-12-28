/** `connection` of the main registry: Connections to providers. A credential goes in and is never returned. */
import { z } from 'zod';
import { agentTypeSchema } from '../../manifest/agents.ts';
import { connectionStateSchema } from '../../manifest/machines/connection.ts';
import { providerKeySchema } from '../../manifest/providers.ts';
import { dateSchema, idSchema, microsSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema, pageFields, pageOf } from '../fields.ts';
import { secret } from '../tags.ts';

/** The groups of the screen Connections: `connections.kind`. */
export const connectionKindSchema = z.enum(['source', 'numbers', 'network', 'mail']);

export const credentialKindSchema = z.enum([
  'oauth',
  'api_key',
  'service_account',
  'app_installation',
  'app_password',
  'none',
]);

const actSchema = z.strictObject({ by: actorSchema.nullable(), at: timestampSchema });

/** A change that a provider announced with a date (04 section 4). */
export const datedChangeSchema = z.strictObject({
  key: z.string(),
  /** Null where the provider gave no day: `when` says what it did give. */
  date: dateSchema.nullable(),
  when: z.string(),
  change: z.string(),
  platform_does: z.string(),
});

/** What a provider gives, and what it does not. */
const givesSchema = z.strictObject({
  reads: z.array(z.string()),
  writes: z.array(
    z.strictObject({
      what: z.string(),
      route: z.enum(['api', 'by_hand', 'browser_signed_in', 'browser_open_web', 'pull_request']),
      when: z.string().nullable(),
    }),
  ),
  gaps: z.string().nullable(),
});

export const providerCatalogEntrySchema = z.strictObject({
  provider: providerKeySchema,
  name: z.string(),
  kind: connectionKindSchema,
  gives: givesSchema,
  /** What a person has to do and to give. */
  asks: z.strictObject({
    credential: credentialKindSchema,
    steps: z.string(),
    /** The access that is asked for, in the provider's words. */
    scopes: z.array(z.string()),
    /**
     * `consent`: at the provider's own page. `app_install`: the person installs the platform's app there.
     * `values`: the person types `fields`. `nothing`: a public source. Null while it cannot be connected.
     */
    how: z.enum(['consent', 'app_install', 'values', 'nothing']).nullable(),
    /** What `connection.connect` takes in `values`. */
    fields: z.array(
      z.strictObject({ name: z.string(), label: z.string(), secret: z.boolean(), required: z.boolean() }),
    ),
    /** The provider has many servers, and the person names theirs in `host`. */
    needs_host: z.boolean(),
  }),
  limits: z.array(z.string()),
  /** What the organization has connected there already, as far as the caller may see it. */
  connections: z.array(z.strictObject({ id: idSchema, label: z.string(), state: connectionStateSchema })),
  /** Why it cannot be connected at the moment. Null: it can. */
  unavailable: z.string().nullable(),
  dated_changes: z.array(datedChangeSchema),
});

/** One thing that works through the connection. */
const connectionUseSchema = z.strictObject({
  what: z.enum(['source', 'numbers', 'account', 'mailbox']),
  id: idSchema,
  name: z.string(),
  /** Null: an account or a mailbox, which serves the whole organization. */
  product_id: idSchema.nullable(),
});

export const connectionSchema = z.strictObject({
  id: idSchema,
  provider: z.string(),
  provider_name: z.string(),
  /** The server, where the provider has many. */
  host: z.string().nullable(),
  kind: connectionKindSchema,
  label: z.string(),
  /** The member it belongs to, who is told first when it is lost. */
  owner: actorSchema.nullable(),
  state: connectionStateSchema,
  state_at: timestampSchema,
  /**
   * What is wrong, in our words. What the provider said itself is text from outside, and is in
   * `outside` of the answer, also while the connection still counts as healthy.
   */
  needs: z.enum(['reconnect', 'attention', 'finish_connecting', 'resume']).nullable(),
  /**
   * The provider refused its credential once, and is asked again at this time. A second refusal makes the
   * connection `lost` (21 section 16). Null: nothing is in doubt.
   */
  second_try_at: timestampSchema.nullable(),
  /** True: SuperSEO switched this provider off for everyone. Nothing is wrong with the connection. */
  switched_off: z.boolean(),
  /** What was connected: an account, a mailbox, an installation. */
  external_name: z.string().nullable(),
  /** The access that was granted. */
  access: z.strictObject({
    credential: credentialKindSchema,
    scopes: z.array(z.string()),
    can_write: z.boolean(),
    set_at: timestampSchema.nullable(),
  }),
  used_for: z.array(connectionUseSchema),
  /** The names of `used_for`, each once: one repository can be a source and give several numbers. */
  used_names: z.array(z.string()),
  /**
   * The products that it serves: those of its sources and numbers, and those that its accounts and mailboxes work for,
   * by their places, tasks, texts, posts, sequences and standing approvals.
   */
  product_ids: z.array(idSchema),
  last_checked_at: timestampSchema.nullable(),
  last_ok_at: timestampSchema.nullable(),
  last_used_at: timestampSchema.nullable(),
  /** The run that used it last. Null: a job of the platform did, or the caller may not see the run's product. */
  last_used_by: z.strictObject({ run_id: idSchema, agent_type: agentTypeSchema }).nullable(),
  /** When its access ends, where that is known. It counts in "Runs alone until" unless it renews itself. */
  lapse: z.strictObject({ at: timestampSchema, renews_itself: z.boolean() }).nullable(),
  /** Until when an unfinished consent can be finished. */
  consent_expires_at: timestampSchema.nullable(),
  /** The provider asked us to wait until then. */
  slowed_until: timestampSchema.nullable(),
  quota: z.strictObject({ used_percent: z.number(), read_at: timestampSchema.nullable() }).nullable(),
  /** For paid reads: this month's budget and what was spent. `is_default`: nobody set one. */
  read_budget: z
    .strictObject({
      month: z.string(),
      amount_micros: microsSchema,
      spent_micros: microsSchema,
      is_default: z.boolean(),
      is_spent: z.boolean(),
      starts_again_at: timestampSchema,
    })
    .nullable(),
  connected: actSchema.nullable(),
  reconnected: actSchema.nullable(),
  paused: actSchema.nullable(),
});

const waitingTaskSchema = z.strictObject({
  id: idSchema,
  title: z.string(),
  product_id: idSchema,
  due_date: dateSchema,
});

const streamSchema = z.strictObject({
  product_id: idSchema,
  key: z.string(),
  name: z.string(),
  until: timestampSchema.nullable(),
});

export const connectionDetailSchema = connectionSchema.extend({
  gives: givesSchema,
  /** What works and what the provider refuses. The provider's reason is in `outside`. */
  capabilities: z.array(z.strictObject({ key: z.string(), works: z.boolean() })),
  limits: z.array(z.string()),
  /** The properties, apps or repositories that were granted, and which of them are read. */
  granted: z.array(
    z.strictObject({ ref: z.string(), name: z.string(), kind: z.string().nullable(), is_read: z.boolean() }),
  ),
  /** Each credential it holds, by what can be known of it. Never the credential. */
  credentials: z.array(
    z.strictObject({
      slot: z.enum(['read', 'write', 'member']),
      label: z.string(),
      member: actorSchema.nullable(),
      set_by: actorSchema.nullable(),
      set_at: timestampSchema,
      expires_at: timestampSchema.nullable(),
      last_used_at: timestampSchema.nullable(),
    }),
  ),
  work: z.strictObject({
    /** The task by which a person connects it again, with the minutes that it takes. */
    repair: z.strictObject({ task_id: idSchema, minutes: z.int(), steps: z.string() }).nullable(),
    waiting_tasks: z.array(waitingTaskSchema),
    /** The streams of "Runs alone until" that stand still because of it, and those that go on. */
    waiting_streams: z.array(streamSchema),
    running_streams: z.array(streamSchema),
  }),
  dated_changes: z.array(datedChangeSchema),
});

/** What a person typed: each value by the name of its field in `connection.catalog`. */
const valuesSchema = secret(
  z
    .record(z.string().min(1).max(100), z.string().max(20_000))
    .refine((values) => Object.keys(values).length <= 20, 'At most 20 values'),
);

const connectAnswerSchema = z.strictObject({
  connection: connectionSchema,
  /**
   * Where the person goes to agree. Null: nothing is left to do, and the first check runs. The address is good
   * once, until `expires_at`, and for the member who asked alone.
   */
  consent: z.strictObject({ url: z.url(), expires_at: timestampSchema }).nullable(),
});

export default mainContracts('connection', {
  'connection.catalog': operation({
    input: z.strictObject({
      kind: connectionKindSchema.optional(),
      /** Only the providers that are not connected yet. */
      not_connected: z.boolean().default(false),
    }),
    output: z.strictObject({ providers: z.array(providerCatalogEntrySchema) }),
  }),

  'connection.list': operation({
    input: z.strictObject({
      ...pageFields,
      kind: connectionKindSchema.optional(),
      provider: providerKeySchema.optional(),
      /** Left out: every state but `removed`, which is never listed. */
      states: z
        .array(connectionStateSchema.exclude(['removed']))
        .min(1)
        .optional(),
      /** Only what this product uses: its sources and its numbers. An account or a mailbox serves every product. */
      product_id: idSchema.optional(),
    }),
    output: pageOf(connectionSchema),
  }),

  'connection.get': operation({
    input: z.strictObject({ connection_id: idSchema }),
    output: connectionDetailSchema,
    show: { result: { screen: 'Connections', params: { connection: 'input.connection_id' } } },
  }),

  'connection.connect': operation({
    input: z.strictObject({
      provider: providerKeySchema,
      label: z.string().trim().max(200).optional(),
      /** The member it belongs to. Left out: the one who connects. */
      owner_id: idSchema.optional(),
      /** The person's own server, for a provider with many. */
      host: z.string().trim().min(1).max(253).optional(),
      /** Left out: it may only read. */
      can_write: z.boolean().default(false),
      values: valuesSchema.optional(),
    }),
    output: connectAnswerSchema,
    show: { result: { screen: 'Connections', params: { connection: 'data.connection.id' } } },
  }),

  'connection.reconnect': operation({
    input: z.strictObject({
      connection_id: idSchema,
      /** Left out: what it may do stays as it is. */
      can_write: z.boolean().optional(),
      values: valuesSchema.optional(),
    }),
    output: connectAnswerSchema,
    show: { result: { screen: 'Connections', params: { connection: 'input.connection_id' } } },
  }),

  'connection.check': operation({
    /** Left out: every connection that is in use, as for "Check all now". */
    input: z.strictObject({ connection_id: idSchema.optional() }),
    output: z.strictObject({
      /** As they stood before the check. `asked_at` is older than `last_checked_at` once it ran. */
      connections: z.array(connectionSchema),
      asked_at: timestampSchema,
    }),
    show: { result: { screen: 'Connections', params: { connection: 'input.connection_id' } } },
  }),

  'connection.update': operation({
    input: z.strictObject({
      connection_id: idSchema,
      label: z.string().trim().min(1).max(200).optional(),
      /** What is read, each a `ref` of `granted` in `connection.get`. Empty: all that was granted. */
      read_refs: z.array(z.string().min(1).max(1000)).max(1000).optional(),
    }),
    output: connectionDetailSchema,
    show: { result: { screen: 'Connections', params: { connection: 'input.connection_id' } } },
  }),

  'connection.pause': operation({
    input: z.strictObject({ connection_id: idSchema }),
    output: connectionSchema,
    show: { result: { screen: 'Connections', params: { connection: 'input.connection_id' } } },
  }),

  'connection.resume': operation({
    input: z.strictObject({ connection_id: idSchema }),
    output: connectionSchema,
    show: { result: { screen: 'Connections', params: { connection: 'input.connection_id' } } },
  }),

  'connection.disconnect': operation({
    input: z.strictObject({ connection_id: idSchema }),
    output: z.strictObject({
      connection_id: idSchema,
      provider: z.string(),
      provider_name: z.string(),
      label: z.string(),
      removed_at: timestampSchema,
      /** How many stored credentials are deleted. The one that the provider is asked with goes last, by a job. */
      credentials_deleted: z.int(),
      /**
       * The access is ended there too, by a job. Where the provider does not confirm it, a task asks a person.
       * False: it offers no way to end it, or something else works through it. A person ends it there.
       */
      ended_at_provider: z.boolean(),
      /** What worked through it, and waits until something else is connected. */
      stopped: z.array(connectionUseSchema),
    }),
    show: { result: { screen: 'Connections', params: {} } },
  }),
});
