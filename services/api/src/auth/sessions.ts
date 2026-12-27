/** Sign-in sessions: chapter 24 section 4. A row is one sign-in, and it is deleted when it ends. */
import { randomBytes } from 'node:crypto';
import { RefusedError, refuse, type Server } from '@superseo/api-contract/ops';
import type { Clock, IdSource } from '@superseo/api-contract/primitives';
import { type Database, type JsonObject, json, type Trx } from '@superseo/db';
import { sql } from 'kysely';
import { moveRow } from '../domain/machines/move.ts';
import { hashToken } from '../pipeline/identify.ts';
import type { Proof } from './prover.ts';

const hour = 3_600_000;
const day = 24 * hour;

/** How long a session lasts however much it is used, and how long unused. */
export const sessionLasts: Readonly<Record<Server, { wholeMs: number; unusedMs: number }>> = {
  main: { wholeMs: 30 * day, unusedMs: 14 * day },
  admin: { wholeMs: 12 * hour, unusedMs: hour },
};

/** A refusal of the sign-in itself, with a key that the page has words for. */
export type SignInRefusal =
  'account_disabled' | 'not_staff' | 'google_email_unproven' | 'google_account_changed';

const refusalTexts: Readonly<Record<SignInRefusal, string>> = {
  account_disabled: 'This account is disabled. Ask the owner of your organization.',
  not_staff: 'This address has no place in the admin app.',
  google_email_unproven:
    'Google does not run the mailbox of this address, so it cannot show that it is yours today. Use the emailed link.',
  google_account_changed: 'Another Google account signs in with this address here. Use the emailed link.',
};

export class SignInRefused extends RefusedError {
  readonly key: SignInRefusal;

  constructor(key: SignInRefusal) {
    super(refuse.never({ text: refusalTexts[key], screen: 'SignIn' }).refusal);
    this.name = 'SignInRefused';
    this.key = key;
  }
}

export interface OpenedSession {
  readonly id: string;
  /** What the cookie or the phone's secure store holds. It is said once: the database has its hash. */
  readonly value: string;
  readonly identityId: string;
  readonly currentOrgId: string | null;
  readonly expiresAt: Date;
}

export interface OpenSession {
  readonly proof: Proof;
  readonly kind: 'browser' | 'phone';
  readonly deviceName: string;
  /** The session that this browser or phone holds already. It ends: every sign-in gets a new id. */
  readonly before?: string | undefined;
}

export interface Organization {
  readonly org_id: string;
  readonly org_name: string;
  readonly membership_id: string;
  readonly role: string;
}

export interface Sessions {
  /** Whether a sign-in link may go to the address. The main app is open to everyone, the admin app to its team. */
  isWelcome(email: string): Promise<boolean>;
  open(asked: OpenSession): Promise<OpenedSession>;
  /** Signs out: the session of this browser or phone, or every one of the person in this app. */
  end(caller: SessionOwner, everywhere: boolean): Promise<number>;
  /** The switcher: moves this session to another organization of the person. */
  switchTo(caller: SessionOwner, orgId: string): Promise<Organization>;
  organizations(identityId: string): Promise<readonly Organization[]>;
}

export interface SessionOwner {
  readonly identityId: string;
  readonly sessionId: string;
  readonly name: string;
  readonly channel: 'app' | 'phone';
  readonly orgId: string | null;
  readonly membershipId: string | null;
}

interface FoundSession {
  id: string;
  identity_id: string;
  current_org_id: string | null;
}

/** Where the caller of the transaction is a member. */
export async function organizationsOf(trx: Trx): Promise<readonly Organization[]> {
  const found = await sql<Organization>`select * from app.organizations_of_caller()`.execute(trx);
  return found.rows;
}

export function createSessions(options: {
  server: Server;
  database: Database;
  clock: Pick<Clock, 'now'>;
  ids: IdSource;
}): Sessions {
  const { server, database, clock, ids } = options;
  const app = server === 'main' ? 'app' : 'admin';
  const person = (identityId: string, more: { orgId?: string | undefined; role?: string } = {}) =>
    ({ kind: 'person', app, identityId, ...more }) as const;

  async function find(proof: Proof, before: string | undefined) {
    return database.transaction(
      { kind: 'person', app },
      async (trx) => {
        const known = await sql<{ id: string | null }>`
          select app.find_identity(${proof.google?.sub ?? null}, ${proof.email}) as id`.execute(trx);
        const held =
          before === undefined
            ? undefined
            : (await sql<FoundSession>`select * from app.session_by_hash(${hashToken(before)})`.execute(trx))
                .rows[0];
        return { identityId: known.rows[0]?.id ?? null, held };
      },
      { readOnly: true },
    );
  }

  /** Finds or makes the account that the proof is about, and refuses what the proof cannot carry. */
  async function account(trx: Trx, identityId: string, isNew: boolean, proof: Proof) {
    const now = clock.now();
    if (isNew) {
      if (proof.google !== null && !proof.google.runs_mailbox)
        throw new SignInRefused('google_email_unproven');
      return trx
        .insertInto('identities')
        .values({
          id: identityId,
          email: proof.email,
          email_verified_at: now,
          google_sub: proof.google?.sub ?? null,
          name: proof.name,
          last_sign_in_at: now,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
    }
    const row = await trx
      .selectFrom('identities')
      .selectAll()
      .where('id', '=', identityId)
      .forUpdate()
      .executeTakeFirstOrThrow();
    if (row.state !== 'active') throw new SignInRefused('account_disabled');
    // Found by the address alone: the Google account is new here.
    if (proof.google !== null && row.google_sub !== proof.google.sub) {
      if (!proof.google.runs_mailbox) throw new SignInRefused('google_email_unproven');
      if (row.google_sub !== null) throw new SignInRefused('google_account_changed');
    }
    const provesAddress = row.email.toLowerCase() === proof.email;
    return trx
      .updateTable('identities')
      .set({
        last_sign_in_at: now,
        google_sub: proof.google?.sub ?? row.google_sub,
        ...(provesAddress ? { email_verified_at: row.email_verified_at ?? now } : {}),
        ...(row.name === '' ? { name: proof.name } : {}),
      })
      .where('id', '=', identityId)
      .returningAll()
      .executeTakeFirstOrThrow();
  }

  /** The person's place on the platform's team. An invitation is taken up by the first sign-in. */
  async function staffOf(identityId: string | null, proof: Proof) {
    const rows = await database.transaction(
      { kind: 'person', app },
      (trx) =>
        trx
          .selectFrom('platform_staff')
          .select(['id', 'role', 'state', 'identity_id'])
          .where('state', '!=', 'removed')
          .where((where) =>
            where.or([
              ...(identityId === null ? [] : [where('identity_id', '=', identityId)]),
              where.and([where('identity_id', 'is', null), where('email', '=', proof.email)]),
            ]),
          )
          .execute(),
      { readOnly: true },
    );
    const own = rows.find((row) => row.identity_id !== null);
    if (own !== undefined) return own;
    const [invited] = rows;
    if (invited === undefined) throw new SignInRefused('not_staff');
    // An invitation belongs to its address. A Google account that is known here by its own id is still no
    // proof of the address it carries.
    if (proof.google !== null && !proof.google.runs_mailbox) throw new SignInRefused('google_email_unproven');
    return invited;
  }

  async function opened(asked: OpenSession): Promise<OpenedSession> {
    const { proof, before } = asked;
    const now = clock.now();
    const { identityId: known, held } = await find(proof, before);
    const identityId = known ?? ids.next();
    const staff = server === 'admin' ? await staffOf(known, proof) : undefined;
    const same = held?.identity_id === identityId ? held : undefined;
    const places =
      server === 'main'
        ? await database.transaction(person(identityId), organizationsOf, { readOnly: true })
        : [];
    const last =
      same ??
      (server === 'main'
        ? await database.transaction(
            person(identityId),
            (trx) =>
              trx
                .selectFrom('sessions')
                .select('current_org_id')
                .where('identity_id', '=', identityId)
                .where('app', '=', app)
                .where('current_org_id', 'is not', null)
                .orderBy('last_used_at', 'desc')
                .executeTakeFirst(),
            { readOnly: true },
          )
        : undefined);
    const place = places.find(({ org_id }) => org_id === last?.current_org_id) ?? places[0];
    const value = randomBytes(32).toString('base64url');
    const expiresAt = new Date(now.getTime() + sessionLasts[server].wholeMs);

    const id = await database.transaction(
      person(identityId, { orgId: place?.org_id, ...(staff === undefined ? {} : { role: staff.role }) }),
      async (trx) => {
        const identity = await account(trx, identityId, known === null, proof);
        const device = same === undefined ? null : await closeRow(trx, same.id);
        const session = await trx
          .insertInto('sessions')
          .values({
            id: ids.next(),
            identity_id: identityId,
            app,
            id_hash: hashToken(value),
            kind: asked.kind,
            signed_in_with: proof.method,
            device_name: asked.deviceName,
            device_id: device,
            current_org_id: place?.org_id ?? null,
            signed_in_at: now,
            last_used_at: now,
            expires_at: expiresAt,
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        if (staff !== undefined) await arrive(trx, staff, identityId, now);
        await note(
          trx,
          'sign_in',
          {
            identityId,
            sessionId: session.id,
            name: identity.name === '' ? identity.email : identity.name,
            channel: asked.kind === 'phone' ? 'phone' : 'app',
            orgId: place?.org_id ?? null,
            membershipId: place?.membership_id ?? null,
          },
          { signed_in_with: proof.method, device: asked.deviceName, new_account: known === null },
        );
        return session.id;
      },
    );
    // Someone else's session was in this browser. It is theirs, so it ends as theirs.
    if (held !== undefined && same === undefined) {
      await database.transaction(person(held.identity_id), (trx) => closeRow(trx, held.id));
    }
    return { id, value, identityId, currentOrgId: place?.org_id ?? null, expiresAt };
  }

  async function arrive(
    trx: Trx,
    staff: { id: string; state: string },
    identityId: string,
    now: Date,
  ): Promise<void> {
    if (staff.state === 'invited') {
      const joined = await moveRow(trx, {
        table: 'platform_staff',
        id: staff.id,
        from: ['invited'],
        to: 'active',
        set: { last_sign_in_at: now, identity_id: identityId, joined_at: now },
        now,
        operation: 'sign_in',
      });
      if (joined === null) throw new SignInRefused('not_staff');
      return;
    }
    const written = await trx
      .updateTable('platform_staff')
      .set({ last_sign_in_at: now })
      .where('id', '=', staff.id)
      .where('state', '=', staff.state)
      .executeTakeFirst();
    if (written.numUpdatedRows !== 1n) throw new SignInRefused('not_staff');
  }

  /** Every sign-in and its end is in the audit log, which AccessLog and AdminRecords show. */
  async function note(
    trx: Trx,
    operation: 'sign_in' | 'sign_out' | 'organization_switch',
    who: SessionOwner,
    details: JsonObject,
  ): Promise<void> {
    await trx
      .insertInto('audit_log')
      .values({
        org_id: who.orgId,
        operation,
        record_kind: 'session',
        record_id: who.sessionId,
        caller_kind: 'person',
        channel: who.channel,
        identity_id: who.identityId,
        membership_id: who.membershipId,
        person_name: who.name,
        outcome: 'ok',
        details: json(details),
      })
      .execute();
  }

  return {
    async isWelcome(email) {
      if (server === 'main') return true;
      const proof: Proof = { method: 'email_link', email, name: '', google: null };
      const known = await find(proof, undefined);
      return staffOf(known.identityId, proof).then(
        () => true,
        (error: unknown) => {
          if (error instanceof SignInRefused) return false;
          throw error;
        },
      );
    },

    async open(asked) {
      if (asked.kind === 'phone' && server === 'admin') throw new Error('The admin app has no phone app');
      try {
        return await opened(asked);
      } catch (error) {
        // Two first sign-ins of one person at once: the second finds the account that the first made.
        if ((error as { code?: unknown }).code !== '23505') throw error;
        return opened(asked);
      }
    },

    end: (caller, everywhere) =>
      database.transaction(person(caller.identityId, { orgId: caller.orgId ?? undefined }), async (trx) => {
        const rows = await trx
          .selectFrom('sessions')
          .select('id')
          .where('identity_id', '=', caller.identityId)
          .where('app', '=', app)
          .$if(!everywhere, (query) => query.where('id', '=', caller.sessionId))
          .execute();
        for (const { id } of rows) await endSession(trx, id);
        await note(trx, 'sign_out', caller, { sessions: rows.length });
        return rows.length;
      }),

    switchTo: (caller, orgId) =>
      database.transaction(person(caller.identityId, { orgId }), async (trx) => {
        const place = (await organizationsOf(trx)).find(({ org_id }) => org_id === orgId);
        // The same answer for one that is not there and one that is someone else's.
        if (server === 'admin' || place === undefined) throw refuse.notFound('organization');
        if (caller.orgId === orgId) return place;
        await trx
          .updateTable('sessions')
          .set({ current_org_id: orgId })
          .where('id', '=', caller.sessionId)
          .execute();
        const who = { ...caller, orgId, membershipId: place.membership_id };
        await note(trx, 'organization_switch', who, {});
        return place;
      }),

    organizations: (identityId) =>
      server === 'admin'
        ? Promise.resolve([])
        : database.transaction(person(identityId), organizationsOf, { readOnly: true }),
  };
}

/** Deletes the row, and answers the device it stood on. */
async function closeRow(trx: Trx, sessionId: string): Promise<string | null> {
  const row = await trx
    .deleteFrom('sessions')
    .where('id', '=', sessionId)
    .returning('device_id')
    .executeTakeFirst();
  return row?.device_id ?? null;
}

/**
 * Ends one session of the person who calls. Its device gets no more push: a phone that was left or lost must
 * not go on showing notices. For member.session_end too. False: the person has no such session.
 */
export async function endSession(trx: Trx, sessionId: string): Promise<boolean> {
  const row = await trx
    .deleteFrom('sessions')
    .where('id', '=', sessionId)
    .returning('device_id')
    .executeTakeFirst();
  if (row === undefined) return false;
  if (row.device_id !== null) {
    await trx
      .deleteFrom('devices')
      .where('id', '=', row.device_id)
      .where(({ not, exists, selectFrom }) =>
        not(exists(selectFrom('sessions').select('id').whereRef('device_id', '=', 'devices.id'))),
      )
      .execute();
  }
  return true;
}

export interface ListedSession {
  readonly id: string;
  readonly kind: 'browser' | 'phone';
  readonly device_name: string;
  readonly signed_in_with: 'google' | 'email_link';
  readonly signed_in_at: Date;
  readonly last_used_at: Date;
  /** The end that it reaches when nobody uses it again. */
  readonly expires_at: Date;
}

/** The person's own live sessions in one app, the last used first. For member.session_list. */
export async function listSessions(
  trx: Trx,
  options: { server: Server; identityId: string; now: Date },
): Promise<readonly ListedSession[]> {
  const { server, identityId, now } = options;
  const { unusedMs } = sessionLasts[server];
  const rows = await trx
    .selectFrom('sessions')
    .select(['id', 'kind', 'device_name', 'signed_in_with', 'signed_in_at', 'last_used_at', 'expires_at'])
    .where('identity_id', '=', identityId)
    .where('app', '=', server === 'main' ? 'app' : 'admin')
    .where('expires_at', '>', now)
    .where('last_used_at', '>=', new Date(now.getTime() - unusedMs))
    .orderBy('last_used_at', 'desc')
    .orderBy('id')
    .execute();
  return rows.map((row) => ({
    ...row,
    kind: row.kind as ListedSession['kind'],
    signed_in_with: row.signed_in_with as ListedSession['signed_in_with'],
    expires_at: new Date(Math.min(row.expires_at.getTime(), row.last_used_at.getTime() + unusedMs)),
  }));
}
