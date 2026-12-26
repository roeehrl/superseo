/**
 * The codes and tokens of a login: made, exchanged and, when one comes back a second time, the end of the
 * login. Chapter 24 section 5.
 */
import { type LoginLevel, loginLevel } from '@superseo/api-contract/manifest/access';
import type { JobCaller, PersonCaller, PortCall } from '@superseo/api-contract/ports';
import { type JsonObject, json, type Trx } from '@superseo/db';
import { sql } from 'kysely';
import { hashToken } from '../pipeline/identify.ts';
import { writeAudit } from '../pipeline/logs.ts';
import { causedBy, databaseCaller } from '../pipeline/who.ts';
import type { Api } from '../wiring/define.ts';
import { isThisServer } from './addresses.ts';
import type { Client } from './clients.ts';
import { OauthError } from './error.ts';
import { accessTokenLasts, codeLasts, lasts, levelAsked, requestLasts, scopeOf } from './levels.ts';
import { revokeTokensOf } from './logins.ts';
import { newValue, provesChallenge } from './values.ts';

export interface AskedFor {
  readonly client: Client;
  readonly requestedLevel: LoginLevel | null;
  readonly redirectUri: string;
  readonly resource: string;
  readonly state: string | null;
  readonly codeChallenge: string;
}

/** A request that waits for a person, as the approval page reads it. */
export interface LoginRequest {
  readonly id: string;
  readonly client_id: string;
  readonly requested_level: LoginLevel | null;
  readonly redirect_uri: string;
  readonly client_state: string | null;
  readonly asked_at: Date;
  readonly expires_at: Date;
}

export interface Tokens {
  readonly access_token: string;
  readonly token_type: 'Bearer';
  readonly expires_in: number;
  readonly refresh_token: string;
  readonly scope: string;
}

/** Where a client returns to, with the code it exchanges. */
export interface Return {
  readonly redirectUri: string;
  readonly state: string | null;
  readonly code: string;
}

export interface Grants {
  /** Keeps what a client asked for. Nobody has signed in yet, so it names no person and no organization. */
  ask(asked: AskedFor): Promise<string>;
  /** The request while it waits, for the person who looks at it. */
  waiting(id: string, person: PersonCaller): Promise<LoginRequest | undefined>;
  /** Refuses a request for a person who has no organization to refuse it from. */
  refuseWithoutOrganization(id: string, person: PersonCaller): Promise<void>;
  /**
   * The code of a login that this session approved a moment ago. A second press of the button gets a new one
   * in place of the first, for as long as none was exchanged.
   */
  codeFor(id: string, person: PersonCaller, organizationId: string | null): Promise<Return | undefined>;
  exchangeCode(asked: {
    code: string;
    clientId: string;
    redirectUri: string;
    verifier: string;
    resource?: string | undefined;
  }): Promise<Tokens>;
  refresh(asked: {
    refreshToken: string;
    clientId: string;
    scope?: string | undefined;
    resource?: string | undefined;
  }): Promise<Tokens>;
}

interface CodeRow {
  id: string;
  org_id: string | null;
  identity_id: string;
}

interface RefreshRow extends CodeRow {
  kind: string;
  login_id: string | null;
}

type EndedBy = 'code_reuse' | 'token_reuse';
/** What a transaction came to. A refusal is a value, so that the end of a login is not undone with it. */
type Outcome = { readonly tokens: Tokens } | { readonly refused: string };

const jobKind = 'oauth.token';

export function createGrants(api: Api): Grants {
  const { server, database, clock, ids } = api;
  const app = server === 'main' ? 'app' : 'admin';
  const nobody = { kind: 'person_agent', app } as const;

  async function open(outcome: Promise<Outcome>): Promise<Tokens> {
    const result = await outcome;
    if ('refused' in result) throw new OauthError('invalid_grant', result.refused);
    return result.tokens;
  }

  /** A transaction that works for the holder of a login. */
  const forHolder = <Result>(row: CodeRow, work: (trx: Trx) => Promise<Result>): Promise<Result> =>
    database.transaction({ ...nobody, identityId: row.identity_id, orgId: row.org_id ?? undefined }, work);

  const lockedLogin = (trx: Trx, id: string) =>
    trx
      .selectFrom('mcp_logins')
      .innerJoin('mcp_clients', 'mcp_clients.id', 'mcp_logins.client_id')
      .selectAll('mcp_logins')
      .select('mcp_clients.client_id as client')
      .where('mcp_logins.id', '=', id)
      .forUpdate('mcp_logins')
      .executeTakeFirstOrThrow();

  /** Whether the person still has a place here. Each call checks it again, and lowers the level to the role. */
  async function stillHere(trx: Trx, row: CodeRow): Promise<boolean> {
    const identity = await trx
      .selectFrom('identities')
      .select('state')
      .where('id', '=', row.identity_id)
      .executeTakeFirst();
    if (identity?.state !== 'active') return false;
    const found =
      server === 'main'
        ? await trx
            .selectFrom('memberships')
            .select('id')
            .where('org_id', '=', row.org_id)
            .where('identity_id', '=', row.identity_id)
            .where('state', '=', 'active')
            .executeTakeFirst()
        : await trx
            .selectFrom('platform_staff')
            .select('id')
            .where('identity_id', '=', row.identity_id)
            .where('state', '=', 'active')
            .executeTakeFirst();
    return found !== undefined;
  }

  /** The platform ends a login whose code or refresh token came back: it means that it was copied. */
  async function endAtOnce(trx: Trx, row: CodeRow, loginId: string, reason: EndedBy): Promise<void> {
    const now = clock.now();
    const caller: JobCaller = { kind: 'job', server, channel: null, orgId: row.org_id, jobKind };
    const port: PortCall<Trx> = {
      trx,
      caller,
      operation: 'mcp.login_end',
      orgId: row.org_id,
      clock,
      ids,
      async emit(event) {
        const written = await trx
          .insertInto('events')
          .values({
            org_id: row.org_id,
            name: event.name,
            record_kind: event.record.kind,
            record_id: event.record.id,
            state_before: event.state_before ?? null,
            state_after: event.state_after ?? null,
            operation: 'mcp.login_end',
            params: json((event.params ?? {}) as JsonObject),
            ...causedBy(caller),
          })
          .returning('number')
          .executeTakeFirstOrThrow();
        return written.number;
      },
      enqueue: (job) =>
        api.ports.jobs.add(trx, {
          kind: job.kind,
          payload: { ...job.payload, ...(row.org_id === null ? {} : { org_id: row.org_id }) },
          run_at: job.run_at ?? null,
          key: job.key ?? null,
          queue: job.queue ?? null,
        }),
    };
    await api.ports.machines.transition(port, {
      table: 'mcp_logins',
      id: loginId,
      from: ['active'],
      to: 'ended',
      set: { ended_at: now, ended_reason: reason },
    });
    await revokeTokensOf(trx, [loginId], now, null);
    const entry = api.routes.entry('mcp.login_end');
    if (entry === undefined) throw new Error('The registry has no mcp.login_end');
    await writeAudit(trx, {
      entry,
      caller,
      orgId: row.org_id,
      outcome: 'ok',
      record: { kind: 'mcp_login', id: loginId },
      details: { ended_reason: reason },
    });
    if (reason === 'token_reuse') {
      await trx
        .insertInto('security_events')
        .values({
          org_id: row.org_id,
          kind: 'refresh_token_reuse',
          record_kind: 'mcp_login',
          record_id: loginId,
          identity_id: row.identity_id,
          login_id: loginId,
        })
        .execute();
    }
    api.log.warn({ login_id: loginId, reason }, 'An agent login was ended');
  }

  async function makeTokens(
    trx: Trx,
    row: CodeRow,
    login: { id: string; level: LoginLevel; expires_at: Date },
  ): Promise<Tokens> {
    const now = clock.now();
    const access = newValue(server, 'at');
    const refresh = newValue(server, 'rt');
    const until = new Date(Math.min(now.getTime() + accessTokenLasts, login.expires_at.getTime()));
    const common = {
      org_id: row.org_id,
      identity_id: row.identity_id,
      login_id: login.id,
      server,
      level: login.level,
    };
    await trx
      .insertInto('api_tokens')
      .values([
        { ...common, id: ids.next(), kind: 'access', token_hash: hashToken(access), expires_at: until },
        // No refresh token outlives its login, so an Administer login cannot be carried past its 8 hours.
        {
          ...common,
          id: ids.next(),
          kind: 'refresh',
          token_hash: hashToken(refresh),
          expires_at: login.expires_at,
        },
      ])
      .execute();
    return {
      access_token: access,
      token_type: 'Bearer',
      expires_in: Math.floor((until.getTime() - now.getTime()) / 1000),
      refresh_token: refresh,
      scope: scopeOf(server, login.level),
    };
  }

  function checkResource(asked: string | undefined): void {
    if (asked !== undefined && !isThisServer(api.config.apiOrigin, asked)) {
      throw new OauthError('invalid_target', 'A token of this server is good at this server alone.');
    }
  }

  return {
    async ask(asked) {
      const id = ids.next();
      const now = clock.now();
      await database.transaction(nobody, (trx) =>
        trx
          .insertInto('mcp_logins')
          .values({
            id,
            server,
            client_id: asked.client.id,
            requested_level: asked.requestedLevel,
            asked_at: now,
            expires_at: new Date(now.getTime() + requestLasts),
            redirect_uri: asked.redirectUri,
            resource: asked.resource,
            client_state: asked.state,
            code_challenge: asked.codeChallenge,
          })
          .execute(),
      );
      return id;
    },

    async waiting(id, person) {
      const found = await database.transaction(
        databaseCaller(person, null),
        (trx) => sql<LoginRequest>`select * from app.login_request(${id})`.execute(trx),
        { readOnly: true },
      );
      const request = found.rows[0];
      return request !== undefined && request.expires_at > clock.now() ? request : undefined;
    },

    async refuseWithoutOrganization(id, person) {
      await database.transaction(databaseCaller(person, null), (trx) =>
        sql`select app.refuse_login_request(${id})`.execute(trx),
      );
    },

    codeFor(id, person, organizationId) {
      const now = clock.now();
      const code = newValue(server, 'code');
      return database.transaction(databaseCaller(person, organizationId), async (trx) => {
        const row = await trx
          .updateTable('mcp_logins')
          .set({ code_hash: hashToken(code), code_expires_at: new Date(now.getTime() + codeLasts) })
          .where('id', '=', id)
          .where('server', '=', server)
          .where('state', '=', 'active')
          .where('identity_id', '=', person.identityId)
          .where('approved_session_id', '=', person.sessionId)
          .where('approved_at', '>', new Date(now.getTime() - codeLasts))
          .where('code_used_at', 'is', null)
          .returning(['redirect_uri', 'client_state'])
          .executeTakeFirst();
        return row === undefined
          ? undefined
          : { redirectUri: row.redirect_uri, state: row.client_state, code };
      });
    },

    async exchangeCode({ code, clientId, redirectUri, verifier, resource }) {
      checkResource(resource);
      const found = await database.transaction(
        nobody,
        (trx) => sql<CodeRow>`select * from app.login_by_code(${hashToken(code)})`.execute(trx),
        { readOnly: true },
      );
      const row = found.rows[0];
      if (row === undefined) throw new OauthError('invalid_grant', 'This code is not one of this server.');
      return open(
        forHolder(row, async (trx): Promise<Outcome> => {
          const now = clock.now();
          const login = await lockedLogin(trx, row.id);
          if (login.code_used_at !== null) {
            if (login.state === 'active') await endAtOnce(trx, row, login.id, 'code_reuse');
            return { refused: 'This code was used before. The login has ended.' };
          }
          // The hash is read again under the lock: a second press of the button replaces the code.
          if (login.code_hash === null || !login.code_hash.equals(hashToken(code))) {
            return { refused: 'This code was replaced by a newer one.' };
          }
          if (login.client !== clientId) return { refused: 'This code was given to another client.' };
          if (login.redirect_uri !== redirectUri) {
            return { refused: 'redirect_uri is not the one that the sign-in started with.' };
          }
          if (login.code_expires_at === null || login.code_expires_at <= now) {
            return { refused: 'This code is past its 60 seconds.' };
          }
          if (!provesChallenge(verifier, login.code_challenge)) {
            return { refused: 'code_verifier does not fit the challenge.' };
          }
          if (login.state !== 'active' || login.level === null || !(await stillHere(trx, row))) {
            return { refused: 'This login has ended.' };
          }
          await trx.updateTable('mcp_logins').set({ code_used_at: now }).where('id', '=', login.id).execute();
          return { tokens: await makeTokens(trx, row, { ...login, level: login.level as LoginLevel }) };
        }),
      );
    },

    async refresh({ refreshToken, clientId, scope, resource }) {
      checkResource(resource);
      const found = await database.transaction(
        nobody,
        (trx) => sql<RefreshRow>`select * from app.token_by_hash(${hashToken(refreshToken)})`.execute(trx),
        { readOnly: true },
      );
      const row = found.rows[0];
      const loginId = row?.login_id ?? null;
      if (row === undefined || row.kind !== 'refresh' || loginId === null) {
        throw new OauthError('invalid_grant', 'This refresh token is not one of this server.');
      }
      return open(
        forHolder(row, async (trx): Promise<Outcome> => {
          const now = clock.now();
          // The lock on the login puts two refreshes at once in a row: the second one finds the token used.
          const login = await lockedLogin(trx, loginId);
          const token = await trx
            .selectFrom('api_tokens')
            .select(['id', 'state', 'expires_at', 'exchanged_at'])
            .where('id', '=', row.id)
            .executeTakeFirstOrThrow();
          if (token.exchanged_at !== null) {
            if (login.state === 'active') await endAtOnce(trx, row, login.id, 'token_reuse');
            return { refused: 'This refresh token was used before. The login has ended.' };
          }
          if (login.client !== clientId) return { refused: 'This token was given to another client.' };
          if (
            token.state !== 'active' ||
            token.expires_at <= now ||
            login.state !== 'active' ||
            login.expires_at <= now ||
            login.level === null ||
            !(await stillHere(trx, row))
          ) {
            return { refused: 'This login has ended or is past its time. The person approves a new one.' };
          }
          const level = login.level as LoginLevel;
          const asked = levelAsked(scope);
          if (asked !== null && loginLevel(asked).rank > loginLevel(level).rank) {
            throw new OauthError('invalid_scope', 'This login was approved at a lower level.');
          }
          const { ms, renews } = lasts(server, level);
          const expires_at = renews ? new Date(now.getTime() + ms) : login.expires_at;
          await trx
            .updateTable('mcp_logins')
            .set({ last_used_at: now, ...(renews ? { expires_at, renewed_at: now } : {}) })
            .where('id', '=', login.id)
            .execute();
          await trx
            .updateTable('api_tokens')
            .set({ state: 'revoked', exchanged_at: now, revoked_at: now, last_used_at: now })
            .where('id', '=', token.id)
            .execute();
          return { tokens: await makeTokens(trx, row, { id: login.id, level, expires_at }) };
        }),
      );
    },
  };
}
