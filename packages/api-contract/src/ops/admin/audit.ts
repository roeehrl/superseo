/** `audit` of the admin registry: The platform's records */
import { z } from 'zod';
import { refusalReasonSchema } from '../../primitives/answer.ts';
import { dateSchema, idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { effects } from '../../registry/types.ts';
import { adminContracts, operation } from '../contract.ts';
import { pageFields, pageOf } from '../fields.ts';
import {
  agentLoginSchema,
  callOutcomeSchema,
  connectorCallSchema,
  listedLoginStateSchema,
} from '../main/mcp.ts';

const effectSchema = z.enum(effects);
const serverSchema = z.enum(['main', 'admin']);
const rangeFields = { from: timestampSchema.optional(), to: timestampSchema.optional() };
/** An organization of a record. The name is null when no organization has that id. */
const namedOrganizationSchema = z.strictObject({ id: idSchema, name: z.string().nullable() });

/** What one row of the platform's audit log is found by. */
export const platformAuditFilter = {
  ...rangeFields,
  /** In the name of the operation, the person, the client, the job or the reason. */
  words: z.string().max(200).optional(),
  /** Every operation of one group, such as "switch". */
  group: z.string().max(60).optional(),
  operation: z.string().max(100).optional(),
  effect: effectSchema.optional(),
  outcome: callOutcomeSchema.optional(),
  org_id: idSchema.optional(),
  /** What one person did, by hand and through their agents. */
  identity_id: idSchema.optional(),
  login_id: idSchema.optional(),
} as const;

/** One change of the platform, or one that was refused. Chapter 24 section 13. */
export const platformAuditSchema = z.strictObject({
  id: idSchema,
  at: timestampSchema,
  /** `sign_in` and `sign_out` are here too, with no effect. */
  operation: z.string(),
  effect: effectSchema.nullable(),
  outcome: callOutcomeSchema,
  /** Both identities where there are two: the person, and the agent that acted for them. */
  caller: z.strictObject({
    kind: z.enum(['person', 'person_agent', 'platform_agent', 'job', 'support']),
    /** The person, or "The platform" for a job. */
    name: z.string(),
    identity_id: idSchema.nullable(),
    client: z.string().nullable(),
    login_id: idSchema.nullable(),
    job_kind: z.string().nullable(),
    support_session_id: idSchema.nullable(),
  }),
  channel: z.enum(['app', 'phone', 'approval_page', 'connector', 'ops']).nullable(),
  /** Null: it is about the platform itself. One that is named has the row in its own access log. */
  organization: namedOrganizationSchema.nullable(),
  record: z.strictObject({ kind: z.string(), id: idSchema.nullable(), name: z.string() }).nullable(),
  refusal: z.strictObject({ reason: refusalReasonSchema, needs: z.string().nullable() }).nullable(),
  /** The reason a person typed. */
  reason: z.string().nullable(),
  /** Ids, names, dates and counts. */
  details: z.record(z.string(), z.unknown()),
});

/** A login of either server. A login of the admin server has no organization. */
export const platformLoginSchema = z.strictObject({
  ...agentLoginSchema.shape,
  server: serverSchema,
  organization: namedOrganizationSchema.nullable(),
});

/** `security_events.kind`. Chapter 27 section 17, chapter 24 section 13 and chapter 25 section 9. */
export const securityEventKindSchema = z.enum([
  'refresh_token_reuse',
  'approval_hash_mismatch',
  'policy_refusal',
  'runner_pass_refused',
  'possible_injection',
  'standing_release_invalid',
  'failed_sign_ins',
  'runner_new_address',
  'admin_name_public',
  'secret_in_log',
  'runner_two_connections',
  'runner_key_changed',
  'runner_release_refused',
]);

/** One security event. The row holds ids only, never content. */
export const securityEventSchema = z.strictObject({
  id: idSchema,
  at: timestampSchema,
  kind: securityEventKindSchema,
  /** Null: it concerns the platform itself. */
  organization: namedOrganizationSchema.nullable(),
  /** What it happened to, such as the agent login or the approval. */
  record: z.strictObject({ kind: z.string(), id: idSchema }).nullable(),
  person: z.strictObject({ identity_id: idSchema, name: z.string() }).nullable(),
  login_id: idSchema.nullable(),
  run_id: idSchema.nullable(),
});

/** The file of an export. A job makes it, and it is kept for 7 days from then. */
export const auditExportSchema = z.strictObject({
  file_id: idSchema,
  name: z.string(),
  format: z.enum(['csv', 'json']),
  state: z.literal('preparing'),
  from: dateSchema.nullable(),
  to: dateSchema.nullable(),
  /** The rows of the range at this moment. */
  row_count: z.int(),
  /** Where this server gives the bytes to whoever may export, once the file is ready. */
  path: z.string(),
});

export default adminContracts('audit', {
  'audit.list': operation({
    input: z.strictObject({ ...pageFields, ...platformAuditFilter }),
    output: z.strictObject({
      ...pageOf(platformAuditSchema).shape,
      /** With the first page: every row that matches, on whatever page. */
      counts: z
        .strictObject({
          total: z.int(),
          writes: z.int(),
          dangers: z.int(),
          /** Those that name an organization. */
          named: z.int(),
        })
        .nullable(),
    }),
    show: {
      result: {
        screen: 'AdminRecords',
        params: {
          part: 'audit',
          q: 'input.words',
          effect: 'input.effect',
          group: 'input.group',
          org: 'input.org_id',
          by: 'input.identity_id',
        },
      },
    },
  }),

  'audit.login_list': operation({
    input: z.strictObject({
      ...pageFields,
      server: serverSchema.optional(),
      state: listedLoginStateSchema.optional(),
      org_id: idSchema.optional(),
      identity_id: idSchema.optional(),
    }),
    output: pageOf(platformLoginSchema),
    show: {
      result: {
        screen: 'AdminRecords',
        params: { part: 'logins', server: 'input.server', org: 'input.org_id', by: 'input.identity_id' },
      },
    },
  }),

  'audit.call_list': operation({
    input: z.strictObject({
      ...pageFields,
      ...rangeFields,
      server: serverSchema.optional(),
      outcome: callOutcomeSchema.optional(),
      operation: z.string().max(100).optional(),
      org_id: idSchema.optional(),
      identity_id: idSchema.optional(),
      login_id: idSchema.optional(),
    }),
    output: z.strictObject({
      ...pageOf(
        z.strictObject({
          ...connectorCallSchema.shape,
          server: serverSchema,
          organization: namedOrganizationSchema.nullable(),
        }),
      ).shape,
      /** With the first page: every call that matches. */
      counts: z.strictObject({ total: z.int(), refused: z.int(), waiting: z.int() }).nullable(),
    }),
    show: {
      result: {
        screen: 'AdminRecords',
        params: { part: 'logins', server: 'input.server', org: 'input.org_id', by: 'input.identity_id' },
      },
    },
  }),

  'audit.security_list': operation({
    input: z.strictObject({
      ...pageFields,
      ...rangeFields,
      kind: securityEventKindSchema.optional(),
      org_id: idSchema.optional(),
      identity_id: idSchema.optional(),
    }),
    output: z.strictObject({
      ...pageOf(securityEventSchema).shape,
      /** With the first page: every event that matches, and how many of each kind there are. */
      counts: z
        .strictObject({
          total: z.int(),
          by_kind: z.array(z.strictObject({ kind: securityEventKindSchema, count: z.int() })),
        })
        .nullable(),
    }),
    show: {
      result: { screen: 'AdminRecords', params: { org: 'input.org_id', by: 'input.identity_id' } },
    },
  }),

  'audit.export': operation({
    input: z.strictObject({
      /** The first and the last day, in UTC. Left out: everything that is kept. */
      from: dateSchema.optional(),
      to: dateSchema.optional(),
      format: auditExportSchema.shape.format.default('csv'),
    }),
    output: auditExportSchema,
    show: { result: { screen: 'AdminRecords', params: { part: 'audit' } } },
  }),
});
