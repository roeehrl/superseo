/**
 * Which events a reader sees, and what of each. Every way out of the hub goes through `see`: the page's
 * stream, `event.list`, superseo_watch, superseo_wait and the webhooks. So they cannot differ.
 *
 *   role       an event is seen by whoever may read the record it is about
 *   person     a notice, an agent login and a private chat belong to one person
 *   product    a platform agent of one product sees no event of another
 *   level      a subject above the observability level is a labelled placeholder (05 section 4)
 *   server     the main server names nothing of the admin server (01 section 5)
 */
import {
  type AdminRole,
  adminRoleReaches,
  type MainRole,
  mainRoleReaches,
} from '@superseo/api-contract/manifest/access';
import { event as eventEntry, isEventName } from '@superseo/api-contract/manifest/events';
import {
  type ObservabilityLevel,
  type ObservabilitySubject,
  observabilityLevel,
} from '@superseo/api-contract/manifest/guardrails';
import { type LevelSettings, levelOf, type Placeholder, type Server } from '@superseo/api-contract/ops';
import type { ApiCaller } from '@superseo/api-contract/ports';
import {
  adminOperations,
  isMainOperation,
  mainOperations,
  type OperationEntry,
} from '@superseo/api-contract/registry';
import type { Events, Trx } from '@superseo/db';
import type { Selectable } from 'kysely';

export type EventRow = Selectable<Events>;

/** Who caused an event, by ids. `platform` is the platform's own team, which the main server does not name. */
export interface CausedBy {
  readonly kind: 'person' | 'person_agent' | 'platform_agent' | 'job' | 'platform';
  readonly membership_id: string | null;
  /** On the admin server alone. */
  readonly identity_id: string | null;
  readonly login_id: string | null;
  readonly agent_type: string | null;
  readonly run_id: string | null;
  readonly job_kind: string | null;
}

/** One event as a reader gets it. Ids, names, dates and counts, never content. */
export interface HubEvent {
  /** The cursor: `after` of the next read. */
  readonly number: number;
  readonly at: string;
  /** `record.what_happened`. */
  readonly name: string;
  /** Null under a placeholder, as is everything below it. */
  readonly record: { readonly kind: string; readonly id: string } | null;
  readonly product_id: string | null;
  readonly state_before: string | null;
  readonly state_after: string | null;
  readonly by: CausedBy | null;
  readonly operation: string | null;
  readonly params: Readonly<Record<string, unknown>>;
  readonly placeholder: Placeholder | null;
}

export interface Reader {
  readonly server: Server;
  /** Null: the platform's own events, on the admin server. */
  readonly orgId: string | null;
  /** Null sees everything of the organization that belongs to no person: a job of the platform. */
  readonly role: MainRole | AdminRole | null;
  readonly identityId: string | null;
  readonly membershipId: string | null;
  /** A platform agent that works for one product. */
  readonly productId: string | null;
  /** The organizations of a scoped platform admin. Null: all. */
  readonly scopeOrgIds: readonly string[] | null;
  /** The level of the organization holds for its people and for what it sends out (05 section 4). */
  readonly levelled: boolean;
  /** Reads the organization's own rows on the admin server: a "View as" session. */
  readonly support: boolean;
}

export function readerOf(caller: ApiCaller): Reader {
  const nobody = { role: null, identityId: null, membershipId: null, productId: null, scopeOrgIds: null };
  const base = { server: caller.server, orgId: caller.orgId, levelled: false, support: false };
  switch (caller.kind) {
    case 'job':
      return { ...base, ...nobody };
    case 'platform_agent':
      // Its own list of operations is its limit. Here it is held as a member, with no person's rows.
      return { ...base, ...nobody, role: 'member', productId: caller.productId };
    default:
      return {
        ...base,
        role: caller.role,
        identityId: caller.identityId,
        membershipId: caller.membershipId,
        productId: null,
        scopeOrgIds: caller.scopeOrgIds,
        levelled: caller.server === 'main',
        support: caller.kind === 'support',
      };
  }
}

/** What leaves the organization by a webhook: what its admins see, and nothing of one person. */
export const webhookReader = (orgId: string): Reader => ({
  server: 'main',
  orgId,
  role: 'admin',
  identityId: null,
  membershipId: null,
  productId: null,
  scopeOrgIds: null,
  levelled: true,
  support: false,
});

/** The lowest level at which an event of the subject is shown. Chapter 16 section 13.2. */
const shownFrom: Partial<Record<ObservabilitySubject, ObservabilityLevel>> = {
  shared_knowledge: 'summaries',
  platform_learning: 'full',
};

/** The groups whose records are the caller's own settings. Their events are for whoever caused them. */
const ownGroups = new Set(['gui', 'notification']);
const groupOf = (name: string): string => name.slice(0, name.indexOf('.'));

/** The kinds of record that belong to one person. */
const personal = {
  notification: 'notice',
  mcp_login: 'login',
  api_token: 'token',
  chat_thread: 'thread',
  chat_message: 'message',
} as const;
type PersonalKind = keyof typeof personal;
const isPersonal = (kind: string): kind is PersonalKind => Object.hasOwn(personal, kind);
/** An admin lists everyone's notices and logins. Nobody but its owner reads a private chat (D48). */
const adminsSee: ReadonlySet<string> = new Set(['notification', 'mcp_login']);

/**
 * The lowest role that may read what an event tells of: that of the READ lines about the same thing, and
 * else of its group. An event of the manifest is about a record that every role reads, except a webhook.
 */
function rolesOf(operations: readonly OperationEntry[], reaches: (a: string, b: string) => boolean) {
  const lowest = (entries: readonly OperationEntry[]): string | null =>
    entries
      .map((entry) => entry.role as string)
      .reduce<string | null>(
        (low, role) => (low === null || !reaches(role, low) || role === 'signed_in' ? role : low),
        null,
      );
  const byName = new Map(operations.map((entry) => [entry.name, entry]));
  return (name: string): string | null => {
    const entry = byName.get(name);
    if (entry === undefined) return null;
    const reads = operations.filter((line) => line.group === entry.group && line.effect === 'READ');
    const thing = entry.verb.includes('_') ? entry.verb.slice(0, entry.verb.lastIndexOf('_') + 1) : null;
    const same = thing === null ? [] : reads.filter((line) => line.verb.startsWith(thing));
    return lowest(same.length > 0 ? same : reads);
  };
}
const rankIn =
  (order: readonly string[]) =>
  (role: string, low: string): boolean =>
    order.indexOf(role) >= order.indexOf(low);
const mainRoleOf = rolesOf(mainOperations, rankIn(['signed_in', 'viewer', 'member', 'admin', 'owner']));
const adminRoleOf = rolesOf(adminOperations, rankIn(['support', 'scoped', 'admin', 'owner']));

export function roleNeeded(server: Server, name: string): MainRole | AdminRole {
  if (server === 'admin') return (adminRoleOf(name) ?? 'support') as AdminRole;
  if (name.startsWith('webhook.')) return 'admin';
  const role = mainRoleOf(name);
  return role === null || role === 'signed_in' ? 'viewer' : (role as MainRole);
}

/** The events of `rows` that the reader sees, in their order. `trx` has the reader's own settings. */
export async function see(trx: Trx, reader: Reader, rows: readonly EventRow[]): Promise<HubEvent[]> {
  const near = rows.filter((row) => mayRead(reader, row));
  const own = await ownRecords(trx, reader, near);
  const settings =
    reader.levelled && near.some((row) => subjectOf(row.name) !== null) ? await levels(trx, reader) : null;
  return near
    .filter((row) => own(row))
    .map((row) => {
      const hidden = settings === null ? null : hiddenBy(settings, row.name);
      return hidden === null ? shown(reader, row) : placeholderOf(row, hidden);
    });
}

const subjectOf = (name: string) => (isEventName(name) ? eventEntry(name).subject : null);

function mayRead(reader: Reader, row: EventRow): boolean {
  if (reader.productId !== null && row.product_id !== null && row.product_id !== reader.productId)
    return false;
  if (reader.server === 'main') {
    // An operation of the admin server that touched this organization. Its own record says so in its place.
    if (!isEventName(row.name) && !isMainOperation(row.name)) return false;
    return (
      reader.role === null ||
      mainRoleReaches(reader.role as MainRole, roleNeeded('main', row.name) as MainRole)
    );
  }
  if (reader.support) return true;
  if (reader.scopeOrgIds !== null && !inScope(reader.scopeOrgIds, row)) return false;
  return (
    reader.role === null ||
    adminRoleReaches(reader.role as AdminRole, roleNeeded('admin', row.name) as AdminRole)
  );
}

/** A scoped admin sees what concerns no customer, or one of theirs. */
function inScope(scope: readonly string[], row: EventRow): boolean {
  const { org_id: one, org_ids: many } = row.params as { org_id?: unknown; org_ids?: unknown };
  const named = [
    ...(row.record_kind === 'organization' ? [row.record_id] : []),
    ...(typeof one === 'string' ? [one] : []),
    ...(Array.isArray(many) ? many : []),
  ];
  return named.every((id) => scope.includes(id as string));
}

/** Answers whether an event is the reader's to see, where its record is one person's. */
async function ownRecords(trx: Trx, reader: Reader, rows: readonly EventRow[]) {
  const { orgId, identityId, membershipId } = reader;
  const seesAll = reader.role === 'admin' || reader.role === 'owner' || reader.role === null;
  const seen = new Set<string>();
  const wanted = (kind: PersonalKind): string[] => [
    ...new Set(rows.filter((row) => row.record_kind === kind).map((row) => row.record_id)),
  ];
  const add = (found: readonly { id: string }[]) => {
    for (const { id } of found) seen.add(id);
  };
  if (reader.server === 'main' && orgId !== null) {
    const notices = seesAll ? [] : wanted('notification');
    if (notices.length > 0 && membershipId !== null) {
      add(
        await trx
          .selectFrom('notifications as n')
          .select('n.id')
          .where('n.org_id', '=', orgId)
          .where('n.id', 'in', notices)
          .where((eb) =>
            eb.or([
              eb('n.belongs_to', '=', membershipId),
              eb.exists(
                eb
                  .selectFrom('notification_deliveries as d')
                  .select('d.id')
                  .where('d.org_id', '=', orgId)
                  .whereRef('d.notification_id', '=', 'n.id')
                  .where('d.membership_id', '=', membershipId),
              ),
            ]),
          )
          .execute(),
      );
    }
    const logins = seesAll ? [] : wanted('mcp_login');
    if (logins.length > 0 && identityId !== null) {
      add(
        await trx
          .selectFrom('mcp_logins')
          .select('id')
          .where('org_id', '=', orgId)
          .where('identity_id', '=', identityId)
          .where('id', 'in', logins)
          .execute(),
      );
    }
    const tokens = wanted('api_token');
    if (tokens.length > 0 && identityId !== null) {
      add(
        await trx
          .selectFrom('api_tokens')
          .select('id')
          .where('org_id', '=', orgId)
          .where('identity_id', '=', identityId)
          .where('id', 'in', tokens)
          .execute(),
      );
    }
    for (const [kind, table] of [
      ['chat_thread', 'chat_threads'],
      ['chat_message', 'chat_messages'],
    ] as const) {
      const chats = wanted(kind);
      if (chats.length === 0) continue;
      add(
        await trx
          .selectFrom(table)
          .select('id')
          .where('org_id', '=', orgId)
          .where('id', 'in', chats)
          .where((eb) =>
            eb.or([
              eb('is_shared', '=', true),
              ...(identityId === null ? [] : [eb('owner_identity_id', '=', identityId)]),
            ]),
          )
          .execute(),
      );
    }
  }
  return (row: EventRow): boolean => {
    const mine = identityId !== null && row.identity_id === identityId;
    if (isPersonal(row.record_kind)) {
      if (mine || seen.has(row.record_id)) return true;
      if (reader.server === 'admin' && !reader.support) return true;
      return adminsSee.has(row.record_kind) && seesAll;
    }
    return !ownGroups.has(groupOf(row.name)) || mine;
  };
}

async function levels(trx: Trx, { orgId }: Reader): Promise<LevelSettings> {
  return (await trx
    .selectFrom('org_settings')
    .select(['level_ceiling', 'level_ceiling_overrides', 'level_own', 'level_own_overrides'])
    .where('org_id', '=', orgId)
    .executeTakeFirstOrThrow()) as LevelSettings;
}

function hiddenBy(settings: LevelSettings, name: string): Placeholder | null {
  const subject = subjectOf(name);
  const needed = subject === null ? undefined : shownFrom[subject];
  if (subject === null || needed === undefined) return null;
  const rank = (level: ObservabilityLevel) => observabilityLevel(level).rank;
  return rank(levelOf(settings, subject)) >= rank(needed) ? null : { subject, level_needed: needed };
}

const placeholderOf = (row: EventRow, placeholder: Placeholder): HubEvent => ({
  number: row.number,
  at: row.at.toISOString(),
  name: row.name,
  record: null,
  product_id: null,
  state_before: null,
  state_after: null,
  by: null,
  operation: null,
  params: {},
  placeholder,
});

function shown(reader: Reader, row: EventRow): HubEvent {
  const outward = reader.server === 'main';
  const isPerson = row.caller_kind === 'person' || row.caller_kind === 'person_agent';
  // The platform's own people have no membership: a customer reads that the platform did it, and not who.
  const platform =
    row.caller_kind === 'support' ||
    (outward &&
      isPerson &&
      row.membership_id === null &&
      row.operation !== null &&
      !isMainOperation(row.operation));
  const unnamed = outward && platform;
  return {
    number: row.number,
    at: row.at.toISOString(),
    name: row.name,
    record: { kind: row.record_kind, id: row.record_id },
    product_id: row.product_id,
    state_before: row.state_before,
    state_after: row.state_after,
    by: {
      kind: platform ? 'platform' : (row.caller_kind as CausedBy['kind']),
      membership_id: row.membership_id,
      identity_id: outward ? null : row.identity_id,
      login_id: unnamed ? null : row.login_id,
      agent_type: row.agent_type,
      run_id: row.run_id,
      job_kind: row.job_kind,
    },
    operation: row.operation === null || (outward && !isMainOperation(row.operation)) ? null : row.operation,
    params: row.params as Record<string, unknown>,
    placeholder: null,
  };
}
