/**
 * The `ops` tool: an operation of the admin registry from the server's own command line, as the platform
 * owner, through the same pipeline as the admin app. Chapter 25 section 5.
 *
 *   ops first-owner owner@example.com                    add the first owner (once, while none exists)
 *   ops call provider.key_set --provider anthropic        a secret is read from standard input
 *   ops call model.route_set --task drafter.write --file route.json
 *   ops call kill.outbound --on --confirm
 *   ops read job.list --state failed
 *
 * `--file` is a JSON object with more fields of the input. `--confirm` confirms a DANGER operation, which
 * says what it would do without it. `--as` names an owner by email, where the platform has more than one.
 */
import { readFileSync } from 'node:fs';
import { text } from 'node:stream/consumers';
import { fieldTag, isBuiltContract, isTextField, unwrapped } from '@superseo/api-contract/ops';
import type { PersonCaller } from '@superseo/api-contract/ports';
import type { Answer } from '@superseo/api-contract/primitives';
import { sql } from 'kysely';
import { z } from 'zod';
import { compose } from './compose.ts';
import { ConfigError, readConfig } from './config.ts';
import type { Api } from './wiring/define.ts';

export class OpsError extends Error {}

export interface OpsIo {
  readFile(path: string): string;
  readStdin(): Promise<string>;
}

const usage =
  'ops <call|read> <operation> [--field value ...] [--file input.json] [--confirm] [--as email]\nops first-owner <email>';
const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());

export interface OpsCommand {
  readonly operation: string;
  readonly readOnly: boolean;
  readonly fields: ReadonlyMap<string, string | true>;
  readonly file: string | undefined;
  readonly confirm: boolean;
  readonly as: string | undefined;
}

export function parseCommand(argv: readonly string[]): OpsCommand {
  const [kind, operation, ...rest] = argv;
  if ((kind !== 'call' && kind !== 'read') || operation === undefined) throw new OpsError(usage);
  const fields = new Map<string, string | true>();
  for (let at = 0; at < rest.length; at += 1) {
    const flag = rest[at] ?? '';
    if (!flag.startsWith('--')) throw new OpsError(`Not a field: ${flag}\n${usage}`);
    const next = rest[at + 1];
    const alone = next === undefined || next.startsWith('--');
    fields.set(flag.slice(2).replaceAll('-', '_'), alone ? true : next);
    if (!alone) at += 1;
  }
  const own = (name: string) => {
    const value = fields.get(name);
    fields.delete(name);
    return value;
  };
  const confirm = own('confirm');
  if (typeof confirm === 'string') throw new OpsError('--confirm takes no value');
  const [file, as] = [own('file'), own('as')];
  if (file === true || as === true) throw new OpsError(`--file and --as take a value\n${usage}`);
  return { operation, readOnly: kind === 'read', fields, file, confirm: confirm === true, as };
}

/** The mark of a field may stand on the schema or inside its optional. */
function isSecret(field: z.core.$ZodType): boolean {
  return fieldTag(field)?.kind === 'secret' || fieldTag(unwrapped(field))?.kind === 'secret';
}

async function inputOf(
  schema: z.ZodObject,
  command: OpsCommand,
  io: OpsIo,
): Promise<Record<string, unknown>> {
  const input: Record<string, unknown> = {};
  if (command.file !== undefined) {
    const more: unknown = JSON.parse(io.readFile(command.file));
    if (typeof more !== 'object' || more === null || Array.isArray(more)) {
      throw new OpsError(`${command.file} holds no JSON object`);
    }
    for (const name of Object.keys(more)) {
      const field = schema.shape[name];
      if (field !== undefined && isSecret(field)) {
        throw new OpsError(`${name} is a secret: leave it out, and give it on standard input`);
      }
    }
    Object.assign(input, more);
  }
  for (const [name, value] of command.fields) {
    const field = schema.shape[name];
    if (field !== undefined && isSecret(field)) {
      throw new OpsError(`${name} is a secret: leave it out, and give it on standard input`);
    }
    input[name] = field === undefined || isTextField(field) || value === true ? value : json(name, value);
  }
  const secrets = Object.entries(schema.shape).filter(([, field]) => isSecret(field));
  const [first, second] = secrets;
  if (second !== undefined) throw new OpsError('An operation with two secrets cannot be run here');
  if (first !== undefined) {
    const value = (await io.readStdin()).replace(/\r?\n$/, '');
    if (value !== '') {
      let secretValue: unknown = value;
      if (!isTextField(first[1]) && value.trimStart().startsWith('{')) {
        try {
          const parsed: unknown = JSON.parse(value);
          if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
            secretValue = parsed;
          }
        } catch {
          // Keep plain string when stdin is not valid JSON.
        }
      }
      input[first[0]] = secretValue;
    }
  }
  // The owner is on the server already: the audit row says where it came from when no reason is typed.
  const { reason } = schema.shape;
  if (reason !== undefined && input.reason === undefined && !reason.safeParse(undefined).success) {
    input.reason = 'Run with the ops tool';
  }
  return input;
}

function json(name: string, value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    throw new OpsError(`--${name} takes JSON, such as 5, true or ["a"]`);
  }
}

/** The platform owner. It has no power of its own: the pipeline checks the role again. */
async function findOwner(api: Api, email: string | undefined): Promise<PersonCaller> {
  const owners = await api.database.transaction(
    { kind: 'job', app: 'admin' },
    (trx) =>
      trx
        .selectFrom('platform_staff')
        .select(['identity_id', 'email'])
        .where('role', '=', 'owner')
        .where('state', '=', 'active')
        .$if(email !== undefined, (query) => query.where('email', '=', email ?? ''))
        .orderBy('joined_at')
        .execute(),
    { readOnly: true },
  );
  const [owner, another] = owners;
  if (owner?.identity_id == null) throw new OpsError('The platform has no such owner');
  if (another !== undefined) {
    throw new OpsError(`Say which owner you are: --as ${owners.map((row) => row.email).join(' or --as ')}`);
  }
  return {
    kind: 'person',
    server: 'admin',
    channel: 'ops',
    identityId: owner.identity_id,
    name: owner.email,
    orgId: null,
    membershipId: null,
    role: 'owner',
    scopeOrgIds: null,
    sessionId: null,
    signedInAt: api.clock.now(),
  };
}

export function parseFirstOwner(argv: readonly string[]): string {
  const [kind, rawEmail, extra] = argv;
  if (kind !== 'first-owner' || rawEmail === undefined || extra !== undefined) {
    throw new OpsError(`ops first-owner <email>\n${usage}`);
  }
  const parsed = emailSchema.safeParse(rawEmail);
  if (!parsed.success) throw new OpsError(`Not a valid email address: ${rawEmail}`);
  return parsed.data;
}

/**
 * Adds the very first platform owner row (`invited`) so they can sign in to the admin app for the first time.
 * Refuses if any owner row already exists.
 */
export async function createFirstOwner(
  api: Api,
  rawEmail: string,
): Promise<{ id: string; email: string; role: string; state: string }> {
  const parsed = emailSchema.safeParse(rawEmail);
  if (!parsed.success) throw new OpsError(`Not a valid email address: ${rawEmail}`);
  const email = parsed.data;
  return api.database.transaction({ kind: 'job', app: 'admin' }, async (trx) => {
    await sql`select pg_advisory_xact_lock(hashtextextended('platform first-owner', 0))`.execute(trx);
    const existingOwner = await trx
      .selectFrom('platform_staff')
      .select(['email', 'state'])
      .where('role', '=', 'owner')
      .orderBy('created_at')
      .executeTakeFirst();
    if (existingOwner !== undefined) {
      throw new OpsError(
        `The platform already has an owner (${existingOwner.email}, ${existingOwner.state}). Use staff.invite instead.`,
      );
    }
    const existingEmail = await trx
      .selectFrom('platform_staff')
      .select(['role', 'state'])
      .where('email', '=', email)
      .where('state', '!=', 'removed')
      .executeTakeFirst();
    if (existingEmail !== undefined) {
      throw new OpsError(
        `${email} is already on the platform team (${existingEmail.role}, ${existingEmail.state}).`,
      );
    }
    return trx
      .insertInto('platform_staff')
      .values({
        id: api.ids.next(),
        email,
        role: 'owner',
        state: 'invited',
        invited_at: api.clock.now(),
      })
      .returning(['id', 'email', 'role', 'state'])
      .executeTakeFirstOrThrow();
  });
}

export async function runOps(api: Api, argv: readonly string[], io: OpsIo): Promise<Answer<unknown>> {
  if (api.server !== 'admin') throw new OpsError('ops runs with ROUTE_TABLE=admin');
  if (argv[0] === 'first-owner') {
    return { status: 'ok', data: await createFirstOwner(api, parseFirstOwner(argv)) };
  }
  const command = parseCommand(argv);
  const entry = api.routes.entry(command.operation);
  if (entry === undefined) throw new OpsError(`The admin registry has no ${command.operation}`);
  if (command.readOnly && entry.effect !== 'READ') {
    throw new OpsError(`${entry.name} changes something: use ops call`);
  }
  const { contract } = await api.routes.load(entry);
  if (!isBuiltContract(contract)) throw new OpsError(`${entry.name} is unbuilt`);
  return api.pipeline.call({
    operation: entry.name,
    input: await inputOf(contract.input, command, io),
    caller: await findOwner(api, command.as),
    confirm: command.confirm,
    idempotencyKey: api.ids.next(),
  });
}

/** 0: done, or waiting for a yes. 1: refused. 3: it needs --confirm. */
const exitCodes = { ok: 0, released: 0, pending_approval: 0, refused: 1, needs_confirm: 3 } as const;

if (import.meta.main) {
  try {
    const program = await compose(readConfig(process.env));
    try {
      const answer = await runOps(program.api, process.argv.slice(2), {
        readFile: (path) => readFileSync(path, 'utf8'),
        readStdin: () => text(process.stdin),
      });
      process.stdout.write(`${JSON.stringify(answer, null, 2)}\n`);
      process.exitCode = exitCodes[answer.status];
    } finally {
      await program.close();
    }
  } catch (error) {
    const known = error instanceof OpsError || error instanceof ConfigError;
    process.stderr.write(`${known ? error.message : String((error as Error).stack)}\n`);
    process.exitCode = 2;
  }
}
