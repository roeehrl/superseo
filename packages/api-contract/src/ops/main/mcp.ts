/** `mcp` of the main registry: Agent logins, API tokens and the registry itself */
import { z } from 'zod';
import { loginLevelSchema, mainRoleSchema } from '../../manifest/access.ts';
import { agentTypeSchema } from '../../manifest/agents.ts';
import { agentLoginStateSchema } from '../../manifest/machines/agent_login.ts';
import { refusalReasonSchema } from '../../primitives/answer.ts';
import { idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { effects, neverReasons, releases } from '../../registry/types.ts';
import { mainContracts, operation } from '../contract.ts';
import { pageFields, pageOf } from '../fields.ts';
import { shownOnce } from '../tags.ts';
import { showingLevelSchema } from './gui.ts';

const byLogin = z.strictObject({ login_id: idSchema });

const effectSchema = z.enum(effects);
const releaseSchema = z.enum(releases);

/** Who a call is made as. The parts that both servers have. */
export const callerParts = {
  person: z.strictObject({ identity_id: idSchema, name: z.string(), email: z.string() }).nullable(),
  /** The level an agent acts at today: the lower of what was approved and what the person's role holds. */
  level: loginLevelSchema.nullable(),
  /** The coding agent or the script behind the call. Null for everyone else. */
  client: z
    .strictObject({
      name: z.string(),
      /** A script's token has no client to verify. */
      is_verified: z.boolean().nullable(),
      login_id: idSchema.nullable(),
      token_id: idSchema.nullable(),
      expires_at: timestampSchema,
      /** Whether using it moves `expires_at`. */
      renews: z.boolean(),
    })
    .nullable(),
  /** How much an agent shows in the person's own page, in this app. Null where there is no person. */
  showing_level: showingLevelSchema.nullable(),
  job_kind: z.string().nullable(),
} as const;

/** One line of a registry, with the names of its roles. Chapter 20 section 1. */
export const registryLineOf = <Role extends z.ZodType>(role: Role) =>
  z.strictObject({
    name: z.string(),
    group: z.string(),
    /** What an agent chooses by. */
    sentence: z.string(),
    effect: effectSchema,
    release: releaseSchema,
    /** Whether a `person` line can go out under a standing approval. */
    can_be_released: z.boolean(),
    agents: z.enum(['yes', 'never']),
    /** For a line that no agent may call: why, and where a person does it. */
    never: z.strictObject({ reason: z.enum(neverReasons), screen: z.string() }).nullable(),
    /** The lowest role, and whether the caller's role today reaches it. */
    role,
    in_role: z.boolean(),
    /** The level an agent login needs. Null for a line that no agent may call. */
    level: loginLevelSchema.nullable(),
    /** The call tool that carries the line. Null for a line that no agent may call. */
    tool: z.enum(['read', 'write', 'act']).nullable(),
    screen: z.string(),
  });

export const registryFilter = {
  ...pageFields,
  group: z.string().max(60).optional(),
  /** Every word has to be in the name, the sentence or the screen of the line. */
  words: z.string().max(200).optional(),
  effect: effectSchema.optional(),
  release: releaseSchema.optional(),
  agents: z.enum(['yes', 'never']).optional(),
} as const;

/** A page of lines in the order of the registry. */
export const registryPageOf = <Line extends z.ZodType>(line: Line) =>
  z.strictObject({
    ...pageOf(line).shape,
    /** The lines that match, on every page. */
    total: z.int(),
    /** With the first page: the groups that these lines are in. */
    groups: z.array(z.strictObject({ name: z.string(), covers: z.string(), count: z.int() })),
  });

/** What it takes to call a line: its address and its input. */
export const callShape = {
  method: z.enum(['GET', 'POST']),
  path: z.string(),
  /**
   * The workflow tools that wrap the line, with the prefix of their server and the closest first. Empty: only the
   * call tool of `tool` carries it. Chapter 20 section 7.
   */
  workflow_tools: z.array(z.string()),
  /** JSON Schema of the field `input`. A field with `writeOnly` is a secret: no page and no log shows its value. */
  input_schema: z.record(z.string(), z.unknown()),
} as const;

const mainLineSchema = registryLineOf(z.enum(['signed_in', ...mainRoleSchema.options]));

/**
 * With the first page: the build that was deployed last, and whether its parity test passed. That test fails the build
 * when a route has no line or a line has no route (chapter 26 section 3). Null: no release was recorded yet.
 */
const buildRecordSchema = z.strictObject({
  version: z.string(),
  commit_sha: z.string(),
  released_at: timestampSchema,
  /** Null: the release was recorded without it. */
  parity_passed_at: timestampSchema.nullable(),
});

/**
 * How often the operation was called in the last 28 days, refused calls among them. For whoever may read the whole log
 * (`org.audit_list`), and left out for everyone else.
 */
const operationUseSchema = z.strictObject({
  since: timestampSchema,
  total: z.int(),
  /** The kinds that called it, the most calls first. */
  by_caller: z.array(
    z.strictObject({
      kind: z.enum(['person', 'person_agent', 'platform_agent', 'job', 'support']),
      count: z.int(),
    }),
  ),
  /** False for a READ: that of a person in the page is not kept (24 section 13), so `total` is of agents alone. */
  counts_people: z.boolean(),
});

/** One registered client. Chapter 24 section 5. */
export const oauthClientSchema = z.strictObject({
  id: idSchema,
  /** Its id in the protocol: the address of its metadata document, or the one it was given. */
  client_id: z.string(),
  name: z.string(),
  /** False for a client that registered itself: nobody checked who it is. */
  is_verified: z.boolean(),
  registered_by: z.enum(['metadata_document', 'dynamic']),
  redirect_uris: z.array(z.string()),
  registered_at: timestampSchema,
  /** The logins that the caller may see. */
  active_logins: z.int(),
  last_used_at: timestampSchema.nullable(),
});

/** A login that was not answered, or was refused, is not listed (chapter 21 section 17). */
export const listedLoginStateSchema = agentLoginStateSchema.exclude(['pending', 'refused']);
export const loginEndSchema = z.enum([
  'by_person',
  'by_admin',
  'token_reuse',
  'code_reuse',
  'access_removed',
]);
export const callOutcomeSchema = z.enum([
  'ok',
  'released',
  'pending_approval',
  'needs_confirm',
  'refused',
  'failed',
]);

/** One agent login, as `mcp.login_list` and the list of the platform's own team show it. */
export const agentLoginSchema = z.strictObject({
  id: idSchema,
  client: z.strictObject({ id: idSchema, name: z.string(), is_verified: z.boolean() }),
  /** Who approved it, with their role today. A role of null: they are not in the team any more. */
  person: z.strictObject({ identity_id: idSchema, name: z.string(), role: z.string().nullable() }),
  level: loginLevelSchema,
  state: listedLoginStateSchema,
  approved_at: timestampSchema,
  renewed_at: timestampSchema.nullable(),
  /** When it ran out, or will. With `renews`, a use moves it. */
  expires_at: timestampSchema,
  renews: z.boolean(),
  ended: z
    .strictObject({
      at: timestampSchema,
      why: loginEndSchema,
      /** Null: the platform ended it. */
      by: z.string().nullable(),
    })
    .nullable(),
  calls: z.strictObject({ total: z.int(), refused: z.int() }),
  last_call: z
    .strictObject({
      at: timestampSchema,
      tool: z.string(),
      operation: z.string().nullable(),
      outcome: callOutcomeSchema,
    })
    .nullable(),
});

/** One call through a connector. It has no body: what was asked and answered is not kept. */
export const connectorCallSchema = z.strictObject({
  id: idSchema,
  at: timestampSchema,
  /** One of the two: a login, or the token of a script. */
  login_id: idSchema.nullable(),
  token_id: idSchema.nullable(),
  client: z.string(),
  /** Null: the token named nobody. */
  person: z.strictObject({ identity_id: idSchema, name: z.string() }).nullable(),
  level: loginLevelSchema.nullable(),
  tool: z.string(),
  /** Null for a tool that calls no operation, or that was refused before one was known. */
  operation: z.string().nullable(),
  effect: effectSchema.nullable(),
  outcome: callOutcomeSchema,
  refusal: z.strictObject({ reason: refusalReasonSchema, needs: z.string().nullable() }).nullable(),
  duration_ms: z.int(),
});

/** The token of a script. Its value was shown once, when it was made, and is in no list. */
export const apiTokenSchema = z.strictObject({
  id: idSchema,
  label: z.string(),
  level: loginLevelSchema,
  state: z.enum(['active', 'expired', 'revoked']),
  created_at: timestampSchema,
  /** When it ran out, or will. Using it does not move this. */
  expires_at: timestampSchema,
  last_used_at: timestampSchema.nullable(),
  revoked_at: timestampSchema.nullable(),
});

export default mainContracts('mcp', {
  'mcp.whoami': operation({
    input: z.strictObject({}),
    output: z.strictObject({
      kind: z.enum(['person', 'person_agent', 'platform_agent', 'job']),
      ...callerParts,
      organization: z.strictObject({ id: idSchema, name: z.string() }),
      /** The person's role today. */
      role: mainRoleSchema.nullable(),
      /** An agent of the platform, with its run and the one product it works for. */
      agent: z
        .strictObject({ type: agentTypeSchema, run_id: idSchema, product_id: idSchema.nullable() })
        .nullable(),
    }),
  }),
  'mcp.operation_list': operation({
    input: z.strictObject(registryFilter),
    output: registryPageOf(mainLineSchema).extend({ build: buildRecordSchema.nullable().optional() }),
    show: {
      result: {
        screen: 'Operations',
        params: {
          q: 'input.words',
          group: 'input.group',
          effect: 'input.effect',
          release: 'input.release',
          agents: 'input.agents',
        },
      },
    },
  }),
  'mcp.operation_get': operation({
    input: z.strictObject({
      name: z.string().max(100),
      /** For a `by_state` operation, the input it would be called with, to report `release_now`. */
      input: z.record(z.string(), z.unknown()).optional(),
    }),
    output: z.strictObject({
      ...mainLineSchema.shape,
      ...callShape,
      /** For a `by_state` operation called with a valid `input`: whether it needs `person` or `confirm` now. */
      release_now: z.enum(['confirm', 'person']).nullable().optional(),
      calls: operationUseSchema.optional(),
    }),
    show: { result: { screen: 'Operations', params: { operation: 'input.name' } } },
  }),
  'mcp.client_list': operation({
    input: z.strictObject({ ...pageFields, is_verified: z.boolean().optional() }),
    output: pageOf(oauthClientSchema),
  }),
  'mcp.login_list': operation({
    input: z.strictObject({
      ...pageFields,
      state: listedLoginStateSchema.optional(),
      /** One login, such as the one that the address of the screen names. */
      login_id: idSchema.optional(),
      /** One member's. For an admin: anyone else sees their own alone. */
      identity_id: idSchema.optional(),
    }),
    output: pageOf(agentLoginSchema),
    show: { result: { screen: 'AgentLogins', params: { login: 'input.login_id' } } },
  }),
  'mcp.login_approve': operation({
    input: z.strictObject({ login_id: idSchema, level: loginLevelSchema }),
    output: z.strictObject({ login_id: idSchema, level: loginLevelSchema, expires_at: timestampSchema }),
  }),
  'mcp.login_refuse': operation({ input: byLogin, output: byLogin }),
  'mcp.login_end': operation({
    input: byLogin,
    output: z.strictObject({ login_id: idSchema, ended_at: timestampSchema }),
  }),
  'mcp.call_list': operation({
    input: z.strictObject({
      ...pageFields,
      from: timestampSchema.optional(),
      to: timestampSchema.optional(),
      login_id: idSchema.optional(),
      token_id: idSchema.optional(),
      /** One member's. For an admin: anyone else sees their own alone. */
      identity_id: idSchema.optional(),
      operation: z.string().max(100).optional(),
      outcome: callOutcomeSchema.optional(),
    }),
    output: z.strictObject({
      ...pageOf(connectorCallSchema).shape,
      /** With the first page: every call that matches, on whatever page. */
      counts: z
        .strictObject({
          total: z.int(),
          refused: z.int(),
          /** Those that wait for a person. */
          waiting: z.int(),
          /** Those that were not refused. `none`: a tool that calls no operation. */
          by_effect: z.strictObject({
            READ: z.int(),
            WRITE: z.int(),
            DANGER: z.int(),
            none: z.int(),
          }),
        })
        .nullable(),
      /** With the first page: the last 24 hours of the range, each by its beginning in UTC, the oldest first. */
      hours: z.array(z.strictObject({ at: timestampSchema, ran: z.int(), refused: z.int() })),
    }),
    show: { result: { screen: 'AgentLogins', params: { login: 'input.login_id' } } },
  }),
  'mcp.token_list': operation({
    input: z.strictObject({ ...pageFields, state: apiTokenSchema.shape.state.optional() }),
    output: pageOf(apiTokenSchema),
  }),
  'mcp.token_create': operation({
    input: z.strictObject({
      label: z.string(),
      level: loginLevelSchema,
      /** 1 to 90. A script that lives longer gets a new one. */
      expires_in_days: z.int(),
    }),
    output: z.strictObject({
      id: idSchema,
      label: z.string(),
      level: loginLevelSchema,
      expires_at: timestampSchema,
      token: shownOnce(z.string()),
    }),
  }),
  'mcp.token_revoke': operation({
    input: z.strictObject({ token_id: idSchema }),
    output: z.strictObject({ id: idSchema, revoked_at: timestampSchema }),
  }),
});
