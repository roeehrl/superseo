/**
 * Who calls, read from the database on every request: a session ended, a login ended, a role changed or a
 * member removed holds for the next call. Chapter 24 sections 3 to 5.
 */
import { createHash } from 'node:crypto';
import {
  type AdminRole,
  type LoginLevel,
  loginLevel,
  type MainRole,
} from '@superseo/api-contract/manifest/access';
import { refuse, type Server } from '@superseo/api-contract/ops';
import type { ApiCaller, PersonAgentCaller, PersonCaller, SupportCaller } from '@superseo/api-contract/ports';
import type { Clock } from '@superseo/api-contract/primitives';
import type { Database, Trx } from '@superseo/db';
import { sql } from 'kysely';

/** How the database holds a session id and a token. */
export const hashToken = (value: string): Buffer => createHash('sha256').update(value).digest();

export type Credential =
  /** The value of the cookie, or of the phone's secure store. */
  | { readonly kind: 'session'; readonly value: string }
  /** A connector's access token or a script's token. */
  | { readonly kind: 'token'; readonly value: string };

export interface IdentifyOptions {
  /** The page where a person approves something is a channel of its own. */
  readonly channel?: 'approval_page';
  /** The admin app's "View as" session, by its id. */
  readonly supportSessionId?: string | undefined;
  /**
   * False for what the person did not do: a page that answers an agent, or that only stands open. It never
   * keeps the session alive. Chapter 24 section 4.
   */
  readonly counts?: boolean;
}

/** Throws a refusal with the reason `expired` for a credential that is unknown, ended or past its time. */
export type Identify = (credential: Credential, options?: IdentifyOptions) => Promise<ApiCaller>;

const days = 86_400_000;
/** How long a session may stand unused. */
const idle: Readonly<Record<Server, number>> = { main: 14 * days, admin: 3_600_000 };
/** A session's `last_used_at` is written when it is older than this. */
const touchAfter = 60_000;

const signIn = () => refuse.expired('Sign in first.', { screen: 'SignIn' });
const loginEnded = () =>
  refuse.expired('This login has ended or is past its time. The person approves a new one.', {
    screen: 'OAuthApprove',
  });

interface SessionRow {
  id: string;
  identity_id: string;
  identity_state: string;
  kind: string;
  current_org_id: string | null;
  signed_in_at: Date;
  last_used_at: Date;
  expires_at: Date;
}

interface TokenRow {
  id: string;
  org_id: string | null;
  identity_id: string;
  identity_state: string;
  kind: string;
  level: LoginLevel;
  state: string;
  expires_at: Date;
  login_id: string | null;
  login_state: string | null;
  login_expires_at: Date | null;
  client_id: string | null;
  client_name: string | null;
}

/** The highest level that a role can hold: what it may not do in the page, its agent may not do either. */
const roleLevel: Readonly<Record<MainRole | AdminRole, LoginLevel>> = {
  viewer: 'read_only',
  member: 'operate',
  admin: 'administer',
  owner: 'administer',
  support: 'read_only',
  scoped: 'administer',
};

const lowerLevel = (a: LoginLevel, b: LoginLevel): LoginLevel =>
  loginLevel(a).rank <= loginLevel(b).rank ? a : b;

export function createIdentify(options: { server: Server; database: Database; clock: Clock }): Identify {
  const { server, database, clock } = options;
  const app = server === 'main' ? 'app' : 'admin';

  /** What the person is here today: read as that person, so the policies hold. */
  function personIn(identityId: string, orgId: string | null) {
    return database.transaction(
      { kind: 'person', app, identityId, orgId: server === 'main' ? (orgId ?? undefined) : undefined },
      async (trx) => {
        const identity = await trx
          .selectFrom('identities')
          .select(['name', 'email'])
          .where('id', '=', identityId)
          .executeTakeFirstOrThrow();
        const name = identity.name === '' ? identity.email : identity.name;
        return {
          name,
          ...(server === 'main' ? await member(trx, identityId, orgId) : await staff(trx, identityId)),
        };
      },
      { readOnly: true },
    );
  }

  async function member(trx: Trx, identityId: string, orgId: string | null) {
    const none = { orgId: null, membershipId: null, role: null, scopeOrgIds: null };
    if (orgId === null) return none;
    const found = await trx
      .selectFrom('memberships')
      .select(['id', 'role'])
      .where('org_id', '=', orgId)
      .where('identity_id', '=', identityId)
      .where('state', '=', 'active')
      .executeTakeFirst();
    if (found === undefined) return none;
    return { orgId, membershipId: found.id, role: found.role as MainRole, scopeOrgIds: null };
  }

  async function staff(trx: Trx, identityId: string) {
    const found = await trx
      .selectFrom('platform_staff')
      .select(['role', 'scope_org_ids'])
      .where('identity_id', '=', identityId)
      .where('state', '=', 'active')
      .executeTakeFirst();
    const role = (found?.role ?? null) as AdminRole | null;
    return {
      orgId: null,
      membershipId: null,
      role,
      scopeOrgIds: role === 'scoped' ? (found?.scope_org_ids ?? []) : null,
    };
  }

  async function bySession(value: string, more: IdentifyOptions): Promise<PersonCaller | SupportCaller> {
    const now = clock.now();
    const session = await database.transaction(
      { kind: 'person', app },
      async (trx) =>
        (await sql<SessionRow>`select * from app.session_by_hash(${hashToken(value)})`.execute(trx)).rows[0],
      { readOnly: true },
    );
    if (
      session === undefined ||
      session.identity_state !== 'active' ||
      session.expires_at <= now ||
      now.getTime() - session.last_used_at.getTime() > idle[server]
    ) {
      throw signIn();
    }
    const found = await personIn(session.identity_id, session.current_org_id);
    // The admin app is for the platform's own team alone.
    if (server === 'admin' && found.role === null) throw signIn();
    if (more.counts !== false && now.getTime() - session.last_used_at.getTime() > touchAfter) {
      await database.transaction({ kind: 'person', app, identityId: session.identity_id }, (trx) =>
        trx.updateTable('sessions').set({ last_used_at: now }).where('id', '=', session.id).execute(),
      );
    }
    const person = {
      server,
      identityId: session.identity_id,
      sessionId: session.id,
      signedInAt: session.signed_in_at,
      ...found,
    };
    if (more.supportSessionId !== undefined && server === 'admin') {
      return viewAs(person, more.supportSessionId, now);
    }
    return {
      kind: 'person',
      channel: more.channel ?? (session.kind === 'phone' ? 'phone' : 'app'),
      ...person,
    };
  }

  async function viewAs(
    person: Omit<PersonCaller, 'kind' | 'channel' | 'sessionId'> & { sessionId: string },
    supportSessionId: string,
    now: Date,
  ): Promise<SupportCaller> {
    const row = await database.transaction(
      { kind: 'person', app, identityId: person.identityId, role: person.role ?? undefined },
      (trx) =>
        trx
          .selectFrom('support_sessions')
          .select(['id', 'org_id', 'write_enabled_at'])
          .where('id', '=', supportSessionId)
          .where('identity_id', '=', person.identityId)
          .where('ended_at', 'is', null)
          .where('ends_at', '>', now)
          .executeTakeFirst(),
      { readOnly: true },
    );
    if (row === undefined || row.org_id === null || person.role !== 'owner') {
      throw refuse.expired('This "View as" session is over. Start a new one.', { screen: 'AdminSupport' });
    }
    return {
      ...person,
      kind: 'support',
      server: 'admin',
      channel: 'app',
      orgId: row.org_id,
      // The owner sees every organization, and this session one: its lists and its records by an id are cut to it.
      scopeOrgIds: [row.org_id],
      supportSessionId: row.id,
      mayWrite: row.write_enabled_at !== null,
    };
  }

  async function byToken(value: string): Promise<PersonAgentCaller> {
    const now = clock.now();
    const token = await database.transaction(
      { kind: 'person_agent', app },
      async (trx) =>
        (await sql<TokenRow>`select * from app.token_by_hash(${hashToken(value)})`.execute(trx)).rows[0],
      { readOnly: true },
    );
    if (
      token === undefined ||
      token.kind === 'refresh' ||
      token.state !== 'active' ||
      token.identity_state !== 'active' ||
      token.expires_at <= now ||
      (token.kind === 'access' &&
        (token.login_state !== 'active' || token.login_expires_at === null || token.login_expires_at <= now))
    ) {
      throw loginEnded();
    }
    const found = await personIn(token.identity_id, token.org_id);
    if (found.role === null) throw loginEnded();
    return {
      kind: 'person_agent',
      server,
      channel: 'connector',
      identityId: token.identity_id,
      ...found,
      level: lowerLevel(token.level, roleLevel[found.role]),
      loginId: token.login_id,
      tokenId: token.id,
      clientId: token.client_id,
      clientName: token.client_name ?? 'a script',
    };
  }

  return (credential, more = {}) =>
    credential.kind === 'session' ? bySession(credential.value, more) : byToken(credential.value);
}
