/** `connector` of the admin registry: The platform's own app credentials at each provider. Never a key. */
import { z } from 'zod';
import { idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { adminContracts, operation } from '../contract.ts';
import { pageFields, pageOf, typedReasonSchema } from '../fields.ts';
import { datedChangeSchema } from '../main/connection.ts';
import { secret } from '../tags.ts';

/**
 * One quota of the platform's app, as the worker writes it into `provider_apps.quota_use`: what is used of
 * it, and which organizations use most of it.
 */
export const quotaUseSchema = z.strictObject({
  /** Such as "YouTube". */
  name: z.string(),
  used: z.number().min(0),
  /** Null: the provider names none, and `used` is a count. */
  limit: z.number().positive().nullable(),
  /** Such as "units today". */
  unit: z.string(),
  resets_at: timestampSchema.nullable(),
  /** The most first. */
  top: z.array(z.strictObject({ org_id: idSchema, used: z.number().min(0) })),
});
export type QuotaUse = z.infer<typeof quotaUseSchema>;

/** The checks of one day, as the worker writes them into `provider_apps.recent_checks`. */
export const checkDaySchema = z.strictObject({
  day: z.iso.date(),
  checks: z.int().min(0),
  failures: z.array(z.strictObject({ at: timestampSchema, what: z.string() })),
});
export type CheckDay = z.infer<typeof checkDaySchema>;

const quotaSchema = quotaUseSchema.omit({ top: true }).extend({
  used_percent: z.number().nullable(),
  /** Over the level at which a connection is degraded (21 section 16). */
  is_near_end: z.boolean(),
  /** Those that use most of it, named while it is near its end. */
  most_used_by: z.array(z.strictObject({ org_id: idSchema, org_name: z.string(), used: z.number() })),
});

export const connectorSchema = z.strictObject({
  id: idSchema,
  provider: z.string(),
  name: z.string(),
  /** One server, where the platform has an app on each. */
  host: z.string().nullable(),
  /** The providers that customers reach through this app. */
  serves: z.array(z.strictObject({ provider: z.string(), name: z.string() })),
  state: z.enum(['answering', 'failing', 'off', 'unknown']),
  is_enabled: z.boolean(),
  /** Who switched it off or on last, and why. */
  switched: z
    .strictObject({ by: z.string().nullable(), at: timestampSchema, reason: z.string().nullable() })
    .nullable(),
  /** What can be known of the credential. */
  key: z.strictObject({
    is_set: z.boolean(),
    set_at: timestampSchema.nullable(),
    set_by: z.string().nullable(),
    age_days: z.int().nullable(),
    /** A year after it was set (24 section 8). */
    replace_by: timestampSchema.nullable(),
    is_due: z.boolean(),
    /** Until when the key before it still works. */
    previous_until: timestampSchema.nullable(),
    /**
     * What `connector.key_set` takes. `text`: what one plain text is, or null where only the named parts are
     * taken. `parts` is empty where the app is a plain key. Neither: the platform runs the service itself, and
     * there is nothing to set.
     */
    takes: z.strictObject({
      text: z.string().nullable(),
      parts: z.array(z.strictObject({ name: z.string(), required: z.boolean() })),
    }),
  }),
  last_checked_at: timestampSchema.nullable(),
  last_check_ms: z.int().nullable(),
  quotas: z.array(quotaSchema),
  quota_read_at: timestampSchema.nullable(),
});

const changeSchema = datedChangeSchema.extend({
  provider: z.string().nullable(),
  /** To its day, or to the first day of a month where no day is given. */
  days_left: z.int(),
  /** Inside the warning time. */
  is_near: z.boolean(),
});

export const connectorDetailSchema = connectorSchema.extend({
  used_for: z.strictObject({
    reads: z.array(z.string()),
    writes: z.array(z.string()),
    /** The access it asks for, in the provider's words. */
    scopes: z.array(z.string()),
  }),
  limits: z.array(z.string()),
  /** What customers have connected through it, in the organizations that the caller may see. */
  connected: z.strictObject({
    organizations: z.int(),
    connections: z.int(),
    mailboxes: z.int(),
    resources: z.int(),
  }),
  /** The last seven days, the newest first. What a provider said is in `outside`. */
  checks: z.array(
    z.strictObject({
      day: z.iso.date(),
      checks: z.int(),
      failed: z.int(),
      failed_at: z.array(timestampSchema),
    }),
  ),
  /** How the quota is shared. Empty: first come, first served. */
  quota_shares: z.array(z.strictObject({ org_id: idSchema, org_name: z.string(), percent: z.number() })),
  dated_changes: z.array(changeSchema),
});

/** The most connectors that one answer of `connector.check` holds. */
export const connectorsShown = 50;

const keyText = z.string().trim().min(1).max(20_000);

export default adminContracts('connector', {
  'connector.list': operation({
    input: z.strictObject({ ...pageFields }),
    /**
     * `items` is each app or key that the platform holds, also one that has no key yet, by its provider. Where
     * a provider has many servers there is one for each. Everything else is the same on every page.
     */
    output: pageOf(connectorSchema).extend({
      /** The providers where each customer brings their own access. */
      without_credential: z.array(
        z.strictObject({
          id: idSchema,
          provider: z.string(),
          name: z.string(),
          how: z.string(),
          limits: z.array(z.string()),
          is_enabled: z.boolean(),
        }),
      ),
      /** What is still ahead, in the order of the dates. */
      dated_changes: z.array(changeSchema),
    }),
  }),

  'connector.get': operation({
    input: z.strictObject({ connector_id: idSchema }),
    output: connectorDetailSchema,
    show: { result: { screen: 'AdminConnectors', params: { connector: 'input.connector_id' } } },
  }),

  'connector.key_set': operation({
    input: z.strictObject({
      connector_id: idSchema,
      /**
       * One key as text, or a credential of named parts. `key.takes` of the connector says which: `client_id`
       * and `client_secret` of an OAuth client, `slug` and `private_key` beside them for the GitHub App, and
       * for Google, where they are used, `api_key`, `push_topic`, `push_audience` and `push_account`.
       */
      credential: secret(
        z.union([
          keyText,
          z.record(z.string().regex(/^[a-z][a-z0-9_]{0,49}$/), keyText).refine((parts) => {
            const { length } = Object.keys(parts);
            return length > 0 && length <= 20;
          }, 'Between 1 and 20 parts'),
        ]),
      ),
    }),
    /** The check of the new key is queued. */
    output: connectorSchema,
    show: { result: { screen: 'AdminConnectors', params: { connector: 'input.connector_id' } } },
  }),

  'connector.check': operation({
    /** Without a connector: every one that is switched on, and holds a key or needs none. */
    input: z.strictObject({ connector_id: idSchema.optional() }),
    output: z.strictObject({
      /** How many are checked. */
      asked: z.int(),
      /**
       * As they stood before the check, at most 50 of them. `asked_at` is older than `last_checked_at` once it
       * ran.
       */
      connectors: z.array(connectorSchema).max(connectorsShown),
      asked_at: timestampSchema,
    }),
  }),

  'connector.quota_set': operation({
    input: z.strictObject({
      connector_id: idSchema,
      /**
       * All the shares: one that is left out is taken away. A share is the most that the organization takes of
       * the quota. Those with none use the rest, first come, first served.
       */
      shares: z
        .array(z.strictObject({ org_id: idSchema, percent: z.int().min(1).max(100) }))
        .max(100)
        .refine((shares) => new Set(shares.map(({ org_id }) => org_id)).size === shares.length, {
          error: 'An organization has one share',
        })
        .refine((shares) => shares.reduce((sum, { percent }) => sum + percent, 0) <= 100, {
          error: 'The shares are at most 100 percent together',
        }),
    }),
    output: connectorDetailSchema,
    show: { result: { screen: 'AdminConnectors', params: { connector: 'input.connector_id' } } },
  }),

  'connector.disable': operation({
    input: z.strictObject({ connector_id: idSchema, reason: typedReasonSchema }),
    output: connectorSchema,
    show: { result: { screen: 'AdminConnectors', params: { connector: 'input.connector_id' } } },
  }),

  'connector.enable': operation({
    input: z.strictObject({ connector_id: idSchema, reason: typedReasonSchema }),
    /** The check of one that holds a key is queued. */
    output: connectorSchema,
    show: { result: { screen: 'AdminConnectors', params: { connector: 'input.connector_id' } } },
  }),
});
