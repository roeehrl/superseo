/**
 * One socket of a runner or of the cloud broker, from its challenge to its end. Chapter 24 section 11, chapter 04
 * section 7.1. The machine dials in and proves its key, and from then on both sides ask over the one connection.
 */
import { randomBytes } from 'node:crypto';
import type { WebSocket } from '@fastify/websocket';
import { RefusedError } from '@superseo/api-contract/ops';
import type { PortCall, RateLimit } from '@superseo/api-contract/ports';
import {
  apiAsks,
  type BrokerAskName,
  brokerAsks,
  closeCodes,
  createPeer,
  type DialBody,
  type Dialer,
  type DialRefused,
  FaultError,
  type HeldSession,
  LinkLostError,
  type OfferedPassKey,
  protocolVersion,
  type ReleaseOffer,
  readDialIn,
  timing,
  type Welcome,
} from '@superseo/browser-protocol';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { networkOf } from '../auth/network.ts';
import {
  type BrokerEntry,
  type BrokerPlace,
  browserChannels,
  type LinkMessage,
  placeOf,
} from '../domain/browser/brokers.ts';
import { keepingOf } from '../domain/browser/keeping.ts';
import { profilesToForget } from '../domain/browser/profiles.ts';
import { aboutColumns, comeOnline, gaveSign } from '../domain/browser/runner-rows.ts';
import { failSession } from '../domain/browser/session-ends.ts';
import { checkRoom } from '../domain/controls/limits.ts';
import { enrollCodeHash } from '../domain/fleet/enroll.ts';
import { compareVersions, newestFor, readRunnerReleases } from '../domain/fleet/versions.ts';
import type { Keeper } from './keeper.ts';
import { type BrowserParts, inOrg } from './parts.ts';
import { createReports } from './reports.ts';
import { noteMachine } from './security.ts';

/** The dial-in said no. The machine is told why, for the person who stands before it. */
class NotTakenError extends Error {
  readonly reason: DialRefused['reason'];
  constructor(reason: DialRefused['reason'], detail: string) {
    super(detail);
    this.name = 'NotTakenError';
    this.reason = reason;
  }
}

interface Known {
  readonly runner: { readonly id: string; readonly org_id: string; readonly label: string } | null;
  readonly forget: Welcome['forget'];
  readonly close_sessions: string[];
  readonly update: ReleaseOffer | null;
}

export interface Socket {
  readonly dialer: Dialer;
  readonly socket: WebSocket;
  /** Where it comes from, as the server sees it. */
  readonly address: string;
}

const unknownKey = () =>
  new NotTakenError('unknown_key', 'The platform does not know this key. Enrol the machine with a new code.');
const sameKey = (a: Uint8Array, b: Uint8Array) => Buffer.from(a).equals(Buffer.from(b));
/** Pieces of a film, pictures and what a person types are not kept: they are asked for again instead. */
const neverKept: readonly string[] = ['frame', 'recording_read', 'live_input'];
const answersKept = 50;
/** A release that came out while a machine is connected is offered to it as soon as this. */
const looksForReleaseMs = 60_000;
/** So long a machine that was replaced has to say that it is still there. */
const replacedAnswersMs = 3_000;
type PassKey = Pick<OfferedPassKey, 'id' | 'public_key'> & Partial<Pick<OfferedPassKey, 'vouched_by'>>;
/** With the signature of the key before it, a new one is believed by a machine that knows only that one. */
const passKeysOf = (keys: readonly PassKey[]): OfferedPassKey[] =>
  keys.map(({ id, public_key, vouched_by = [] }) => ({ id, public_key, vouched_by: [...vouched_by] }));
/** A code of 58 bits is not guessed in any case. This keeps one address from filling the server. */
const dialling: RateLimit = { name: 'dial-ins from one network', amount: 60, per_ms: 60_000 };

export function createLinks(parts: BrowserParts, keeper: Keeper) {
  const { api, brokers, brokerKeys } = parts;
  const { clock, database, ids, log, ports } = api;
  const open = new Set<{ close(code: number, reason: string): void; done: Promise<void> }>();

  /** What only a function of the database finds: whose a code or a key is. */
  const find = <Row>(query: (trx: Trx) => Promise<{ rows: Row[] }>): Promise<Row | undefined> =>
    database.transaction({ kind: 'job', app: 'app' }, async (trx) => {
      const { rows } = await query(trx);
      return rows[0];
    });

  async function enroll(body: Extract<DialBody, { kind: 'enroll' }>, address: string): Promise<Known> {
    const now = clock.now();
    const key = Buffer.from(body.public_key, 'base64');
    const hash = enrollCodeHash(body.code);
    const found = await find((trx) =>
      sql<{ org_id: string; runner_id: string }>`
        select * from app.runner_by_enroll_code(${hash}::bytea)`.execute(trx),
    );
    const unknown = new NotTakenError('code_unknown', 'This code is wrong, or it was used already.');
    if (found === undefined) throw unknown;
    const holder = await find((trx) =>
      sql<{ runner_id: string }>`select * from app.runner_by_key(${key}::bytea)`.execute(trx),
    );
    if (holder !== undefined) {
      throw new NotTakenError(
        'key_taken',
        'This machine has a key that was enrolled before. Make a new one.',
      );
    }
    const orgId = found.org_id;
    const label = await inOrg(parts, orgId, async ({ trx }) => {
      const row = await trx
        .selectFrom('runners')
        .select(['label', 'enroll_expires_at'])
        .where('org_id', '=', orgId)
        .where('id', '=', found.runner_id)
        .where('state', '=', 'enrolling')
        .where('enroll_code_hash', '=', hash)
        .forUpdate()
        .executeTakeFirst();
      if (row === undefined) throw unknown;
      if (row.enroll_expires_at === null || row.enroll_expires_at <= now) {
        throw new NotTakenError('code_expired', 'This code has run out. Make a new one in the app.');
      }
      // The plan may have changed since the code was made. The code stays good for as long as it lasts.
      await checkRoom({ trx, orgId, now }, 'runners').catch((error: unknown) => {
        if (!(error instanceof RefusedError)) throw error;
        throw new NotTakenError('no_room', 'The plan of the organization has no room for one more runner.');
      });
      await trx
        .updateTable('runners')
        .set({
          state: 'enrolled',
          public_key: key,
          sealing_key: Buffer.from(body.sealing_key, 'base64'),
          enroll_code_hash: null,
          enroll_expires_at: null,
          enrolled_at: now,
          last_seen_at: now,
          last_address: address,
          online_since: now,
          offline_since: null,
          ...aboutColumns(body.about),
        })
        .where('org_id', '=', orgId)
        .where('id', '=', found.runner_id)
        .execute();
      return row.label;
    });
    return {
      runner: { id: found.runner_id, org_id: orgId, label },
      forget: { profile_ids: [], vault_entry_ids: [], recording_ids: [] },
      close_sessions: [],
      update: await offerFor(orgId, found.runner_id, body.about.version),
    };
  }

  /** The newest release of its channel, when it has another one. It checks the signature itself. */
  async function offerFor(orgId: string, runnerId: string, has: string): Promise<ReleaseOffer | null> {
    return inOrg(parts, orgId, async ({ trx }) => {
      const runner = await trx
        .selectFrom('runners')
        .select('update_channel')
        .where('org_id', '=', orgId)
        .where('id', '=', runnerId)
        .executeTakeFirst();
      if (runner === undefined || runner.update_channel === 'pinned') return null;
      const newest = newestFor(runner.update_channel, await readRunnerReleases(trx));
      if (newest === undefined || compareVersions(newest.version, has) <= 0) return null;
      const row = await trx
        .selectFrom('releases')
        .select(['version', 'images', 'signature', 'signing_key_id'])
        .where('kind', '=', 'runner')
        .where('version', '=', newest.version)
        .where('channel', '=', newest.channel)
        .where('state', '=', 'offered')
        .executeTakeFirst();
      if (row === undefined || row.signature === null || row.signing_key_id === null) return null;
      return {
        version: row.version,
        images: row.images as Record<string, string>,
        signature: row.signature,
        signing_key_id: row.signing_key_id,
      };
    });
  }

  type Hello = Extract<DialBody, { kind: 'hello' }>;

  /** What lies on the machine and is no longer the organization's, or was reset while it was off. */
  async function toForget(orgId: string, runnerId: string, { holds }: Hello): Promise<Welcome['forget']> {
    return inOrg(parts, orgId, async ({ trx }) => {
      const kept = async (held: readonly string[], read: (ids: string[]) => Promise<{ id: string }[]>) => {
        if (held.length === 0) return [];
        const known = new Set((await read([...held])).map(({ id }) => id));
        return held.filter((id) => !known.has(id));
      };
      return {
        profile_ids: await profilesToForget(trx, { orgId, runnerId }, holds.profile_ids),
        vault_entry_ids: await kept(holds.vault_entry_ids, (held) =>
          trx
            .selectFrom('vault_entries')
            .select('id')
            .where('org_id', '=', orgId)
            .where('runner_id', '=', runnerId)
            .where('id', 'in', held)
            .execute(),
        ),
        recording_ids: await kept(holds.recording_ids, async (held) => {
          const now = clock.now();
          const { keptUntil } = await keepingOf({ trx, orgId, now });
          const rows = await trx
            .selectFrom('recordings')
            .select(['id', 'state', 'ended_at', 'kept_until'])
            .where('org_id', '=', orgId)
            .where('runner_id', '=', runnerId)
            .where('state', '<>', 'deleted')
            .where('id', 'in', held)
            .execute();
          return rows.filter((row) => (keptUntil(row) ?? now) >= now);
        }),
      };
    });
  }

  /** The session, when the platform has it in this place. */
  async function rowHere(call: PortCall<Trx>, place: BrokerPlace, sessionId: string) {
    const session = await call.trx
      .selectFrom('browser_sessions')
      .select(['state', 'runner_id', 'place'])
      .where('org_id', '=', call.orgId ?? '')
      .where('id', '=', sessionId)
      .executeTakeFirst();
    const isHere = session !== undefined && session.place !== null && placeOf(session.runner_id) === place;
    return isHere ? session : null;
  }

  /**
   * The sessions that a machine still has, though the platform has their end: an order to close that was lost, or
   * one that the platform gave up on its own. Each beat is compared, so that no browser outlives its row for longer.
   */
  async function givenUp(
    place: BrokerPlace,
    runner: Known['runner'],
    sessions: readonly HeldSession[],
  ): Promise<string[]> {
    const over: string[] = [];
    for (const { session_id, org_id, state } of sessions) {
      if (state !== 'live') continue;
      const row =
        runner !== null && org_id !== runner.org_id
          ? null
          : await inOrg(parts, org_id, (call) => rowHere(call, place, session_id));
      // One that is closing is asked for by the keeper, which also knows when it waited long enough.
      if (row === null || !['starting', 'running', 'handoff', 'closing'].includes(row.state)) {
        over.push(session_id);
      }
    }
    return over;
  }

  /**
   * What the machine has of its sessions against what the platform has. One that crashed while nobody listened
   * is failed now. One that the platform gave up is closed there, with its profile written back.
   */
  async function compare(place: BrokerPlace, runner: Known['runner'], body: Hello): Promise<string[]> {
    const toClose: string[] = [];
    for (const { session_id, org_id, state, cookies_changed } of body.sessions) {
      if (runner !== null && org_id !== runner.org_id) {
        // It names another organization. Nothing of that one is looked at.
        toClose.push(session_id);
        continue;
      }
      const row = await inOrg(parts, org_id, async (call) => {
        const session = await rowHere(call, place, session_id);
        if (session !== null && state === 'crashed') {
          await failSession({ call, machines: ports.machines }, session_id, {
            reason: 'crashed',
            detail: 'The browser crashed while the machine was not connected',
            cookies_changed,
          });
        }
        return session;
      });
      if (row === null) {
        toClose.push(session_id);
        continue;
      }
      await brokers.noteOrg(session_id, org_id);
      await brokers.markBusy(org_id);
      keeper.forget(session_id);
      if (state === 'live' && !['starting', 'running', 'handoff'].includes(row.state)) {
        toClose.push(session_id);
      }
    }
    const held = new Set(body.sessions.map(({ session_id }) => session_id));
    const orgs = runner === null ? await brokers.busy() : [runner.org_id];
    for (const orgId of orgs) await failWhatIsGone(orgId, runner?.id ?? null, held);
    return toClose;
  }

  /**
   * A machine names a session until the platform has its end. So one that it does not name was lost with it. One
   * that is starting is still on its way there, and one that is closing is asked for by the keeper.
   */
  async function failWhatIsGone(orgId: string, runnerId: string | null, held: ReadonlySet<string>) {
    const gone = await inOrg(parts, orgId, ({ trx }) =>
      trx
        .selectFrom('browser_sessions')
        .select('id')
        .where('org_id', '=', orgId)
        .where('state', 'in', ['running', 'handoff'])
        .where((eb) => (runnerId === null ? eb('place', '=', 'cloud') : eb('runner_id', '=', runnerId)))
        .execute(),
    );
    for (const { id } of gone.filter((session) => !held.has(session.id))) {
      await inOrg(parts, orgId, (call) =>
        failSession({ call, machines: ports.machines }, id, {
          reason: 'crashed',
          detail: 'The machine started again without it',
          cookies_changed: false,
        }),
      );
    }
  }

  async function hello(dialer: Dialer, body: Hello, address: string): Promise<Known> {
    const key = Buffer.from(body.public_key, 'base64');
    if (dialer === 'broker') {
      if (brokerKeys.length === 0) {
        throw new NotTakenError('not_configured', 'The platform has no key of a cloud broker yet.');
      }
      const pair = brokerKeys.find(({ identity }) => sameKey(identity, key));
      if (pair === undefined || !sameKey(pair.sealing, Buffer.from(body.sealing_key, 'base64'))) {
        throw unknownKey();
      }
      const close_sessions = await compare('cloud', null, body);
      // It serves every organization, so a function of the database says which of its files have to go.
      const profile_ids = await database.transaction({ kind: 'job', app: 'app' }, (trx) =>
        profilesToForget(trx, null, body.holds.profile_ids),
      );
      const forget = { profile_ids, vault_entry_ids: [], recording_ids: [] };
      return { runner: null, forget, close_sessions, update: null };
    }
    const found = await find((trx) =>
      sql<{ org_id: string; runner_id: string; state: string }>`
        select * from app.runner_by_key(${key}::bytea)`.execute(trx),
    );
    if (found === undefined) throw unknownKey();
    const revoked = new NotTakenError('revoked', 'This machine was revoked. Enrol it again to use it.');
    if (found.state !== 'enrolled') throw revoked;
    const { org_id: orgId, runner_id: runnerId } = found;
    const row = await inOrg(parts, orgId, ({ trx }) =>
      comeOnline(trx, {
        orgId,
        runnerId,
        about: body.about,
        sealingKey: Buffer.from(body.sealing_key, 'base64'),
        address,
        now: clock.now(),
      }),
    );
    if (row === null) throw revoked;
    if (row === 'other_sealing_key') {
      await noteMachine(parts, { id: runnerId, org_id: orgId }, 'runner_key_changed');
      throw new NotTakenError(
        'sealing_key_changed',
        'The key that opens the secrets of this machine is not the one that was enrolled. Revoke it and enrol it again.',
      );
    }
    const runner = { id: runnerId, org_id: orgId, label: row.label };
    if (row.refused_a_release) await noteMachine(parts, runner, 'runner_release_refused');
    return {
      runner,
      close_sessions: await compare(placeOf(runnerId), runner, body),
      forget: await toForget(orgId, runnerId, body),
      update: await offerFor(orgId, runnerId, body.about.version),
    };
  }

  /** From the welcome to the end of the socket. */
  async function serve(
    { socket }: Socket,
    given: {
      known: Known;
      sealingKey: Uint8Array;
      /** The release that it runs. A new one is installed only by a start, which dials in again. */
      version: string;
      over: AbortController;
      close: (code: number, why: string) => void;
      room: Pick<BrokerEntry, 'sessions_most' | 'is_draining'>;
    },
    onText: (listener: (text: string) => void) => void,
  ): Promise<void> {
    const { known, sealingKey, version, over, close } = given;
    const { runner } = known;
    const place = placeOf(runner?.id ?? null);
    const link_id = ids.next();
    let entry: Omit<BrokerEntry, 'seen_at' | 'dropped_at'> = {
      link_id,
      org_id: runner?.org_id ?? null,
      sealing_key: Buffer.from(sealingKey).toString('base64'),
      ...given.room,
    };
    const reports = createReports(parts, keeper, {
      place,
      runnerId: runner?.id ?? null,
      runnerOrgId: runner?.org_id ?? null,
      sealingKey,
      orgOf: async (sessionId) => runner?.org_id ?? brokers.orgOfSession(sessionId),
      closeThere: (sessionId) => closeThere(sessionId),
    });
    const peer = createPeer({
      asks: brokerAsks,
      answers: apiAsks,
      handlers: reports.handlers,
      clock,
      newId: () => ids.next(),
      onError: (error, name) => log.error({ error, name, place }, 'A report of a broker failed'),
    });
    onText((text) => peer.receive(text));
    // Whoever waits for an answer over this socket is told at once that it is gone.
    over.signal.addEventListener('abort', () => peer.close(), { once: true });

    /** By the id of a question: null while it is asked, and afterwards what came back. */
    const asked = new Map<string, Parameters<typeof brokers.answer>[1] | null>();
    async function pass({ id, name, args, waits_ms }: Extract<LinkMessage, { is: 'ask' }>): Promise<void> {
      const before = asked.get(id);
      if (before === null) return;
      if (before !== undefined) return brokers.answer(id, before);
      asked.set(id, null);
      let reply: Parameters<typeof brokers.answer>[1];
      try {
        const data = await peer.ask(name as BrokerAskName, args as never, { id, waits_ms });
        reply = { is: 'answer', data };
      } catch (error) {
        if (error instanceof LinkLostError) reply = { is: 'lost' };
        else if (error instanceof FaultError) reply = { is: 'fault', fault: error.fault };
        else {
          asked.delete(id);
          // Whoever asked has stopped waiting at the same moment.
          return log.warn({ error, name, place }, 'A broker did not answer');
        }
      }
      if (reply.is === 'lost' || neverKept.includes(name)) asked.delete(id);
      else asked.set(id, reply);
      for (const [old, kept] of asked) {
        if (asked.size <= answersKept) break;
        if (kept !== null) asked.delete(old);
      }
      await brokers.answer(id, reply);
    }

    /** The platform has the end of this session already, or knows none such. Its browser may not stay. */
    const closeThere = (session_id: string): void => {
      peer.ask('session_close', { session_id, why: 'over' }).catch((error: unknown) => {
        // The next beat names it again.
        const isGone = error instanceof FaultError && error.fault.code === 'no_session';
        if (!isGone && !over.signal.aborted) log.warn({ error, place }, 'A broker did not close a session');
      });
    };

    let offered = known.update?.version ?? null;
    let lookedForRelease = clock.now().getTime();
    /** Each release once: the machine says by `updated` what came of it, and is asked again at its next dial-in. */
    async function offerRelease({ org_id, id }: NonNullable<Known['runner']>): Promise<void> {
      const now = clock.now().getTime();
      if (now - lookedForRelease < looksForReleaseMs) return;
      lookedForRelease = now;
      const offer = await offerFor(org_id, id, version);
      if (offer === null || offer.version === offered) return;
      offered = offer.version;
      peer.ask('update', offer).catch((error: unknown) => {
        if (error instanceof LinkLostError || over.signal.aborted) return;
        log.warn({ error, place, version: offer.version }, 'A runner did not take the offer of a release');
      });
    }

    let leaving: Promise<void> | null = null;
    /**
     * Another socket has the place. A machine that dialled again has let go of this one, and nobody answers on it.
     * Whoever still does is a second machine with the same key.
     */
    const replaced = (): Promise<void> => {
      leaving ??= peer
        .ask('beat', { at: clock.now().toISOString() }, { waits_ms: replacedAnswersMs })
        .then(
          () => noteMachine(parts, runner, 'runner_two_connections'),
          () => {},
        )
        .finally(() => close(closeCodes.replaced, 'replaced'));
      return leaving;
    };
    const revoked = (): Promise<void> => {
      leaving ??= peer
        .ask('revoked', {})
        .then(
          () => {},
          () => {},
        )
        .finally(() => close(closeCodes.revoked, 'revoked'));
      return leaving;
    };

    const leave = await brokers.bus.subscribe(browserChannels.link(link_id), (text) => {
      // What was lost is asked again by whoever waits for it.
      if (text === null) return;
      const message = JSON.parse(text) as LinkMessage;
      if (message.is === 'ask') {
        pass(message).catch((error: unknown) =>
          log.error({ error }, 'An answer of a broker was not passed on'),
        );
      } else if (message.why === 'replaced') void replaced();
      else void revoked();
    });
    try {
      if (over.signal.aborted) return;
      await brokers.up(place, entry);
      const welcome: Welcome = {
        t: 'welcome',
        v: protocolVersion,
        runner,
        pass_keys: passKeysOf(ports.secrets.passPublicKeys()),
        forget: known.forget,
        close_sessions: known.close_sessions,
        update: known.update,
        now: clock.now().toISOString(),
      };
      socket.send(JSON.stringify(welcome));
      peer.attach((text) => socket.send(text));
      if (runner !== null) await brokers.markBusy(runner.org_id);
      // What waited for this machine starts now, and what it no longer has is found.
      await brokers.wake(runner?.org_id ?? '*');

      while (!over.signal.aborted) {
        const sent = clock.now();
        try {
          const { health, sessions, sessions_most, is_draining } = await peer.ask('beat', {
            at: sent.toISOString(),
          });
          entry = { ...entry, sessions_most, is_draining };
          if (!(await brokers.seen(place, entry))) return await replaced();
          // Redis may have lost whose sessions run: a switch has to find each of them.
          const busy = new Set(runner === null ? sessions.map(({ org_id }) => org_id) : [runner.org_id]);
          for (const orgId of busy) await brokers.markBusy(orgId);
          if (runner === null) {
            for (const { session_id, org_id } of sessions) await brokers.noteOrg(session_id, org_id);
          }
          for (const session_id of await givenUp(place, runner, sessions)) closeThere(session_id);
          if (runner !== null) {
            const now = clock.now();
            const round_trip_ms = now.getTime() - sent.getTime();
            const about = { orgId: runner.org_id, runnerId: runner.id, now, health, round_trip_ms };
            const isEnrolled = await inOrg(parts, runner.org_id, ({ trx }) => gaveSign(trx, about));
            if (!isEnrolled) {
              await brokers.forget(place);
              return await revoked();
            }
            await offerRelease(runner);
          }
        } catch (error) {
          if (over.signal.aborted) return;
          log.warn({ error, place }, 'A broker gave no sign of life');
          return close(closeCodes.too_slow, 'no beat');
        }
        await clock.wait(timing.beat_ms, over.signal).catch(() => {});
      }
    } finally {
      peer.close();
      leave();
      await brokers.dropped(place, link_id);
      await reports.settled();
    }
  }

  return {
    /** Takes a new socket. It resolves when the socket is over and its work is done. */
    take(given: Socket): Promise<void> {
      const { socket, dialer, address } = given;
      const over = new AbortController();
      let hears: ((text: string) => void) | null = null;
      const early: string[] = [];
      const close = (code: number, reason: string) => {
        if (over.signal.aborted) return;
        socket.close(code, reason);
        over.abort();
        // A dead network never answers the closing, and then the socket would stay.
        clock.wait(timing.dial_in_ms).then(
          () => socket.terminate(),
          () => {},
        );
      };
      socket.on('close', () => over.abort());
      socket.on('error', () => over.abort());
      socket.on('message', (data: Buffer, isBinary: boolean) => {
        if (over.signal.aborted) return;
        if (isBinary) return close(closeCodes.bad_message, 'text only');
        const text = data.toString('utf8');
        if (hears === null) {
          // One message is the dial-in. Whatever else comes before the welcome breaks the order.
          if (early.length > 0) return close(closeCodes.bad_message, 'too early');
          early.push(text);
          answered(text);
          return;
        }
        try {
          hears(text);
        } catch {
          close(closeCodes.bad_message, 'bad message');
        }
      });

      let answered: (text: string) => void = () => {};
      const dialled = new Promise<string>((resolve) => {
        answered = resolve;
      });
      const nonce = randomBytes(24).toString('base64url');

      const done = (async () => {
        const taken = await api.ports.rates.take(dialling, networkOf(address));
        if (!taken.ok) return close(closeCodes.not_now, 'too many');
        socket.send(
          JSON.stringify({ t: 'challenge', v: protocolVersion, nonce, at: clock.now().toISOString() }),
        );
        const slow = new AbortController();
        const text = await Promise.race([
          dialled,
          clock.wait(timing.dial_in_ms, AbortSignal.any([slow.signal, over.signal])).then(
            () => null,
            () => null,
          ),
        ]);
        slow.abort();
        if (over.signal.aborted) return;
        if (text === null) return close(closeCodes.too_slow, 'no dial-in');
        const said = readDialIn(dialer, nonce, text);
        try {
          if (!said.ok) throw new NotTakenError(said.reason, said.detail);
          const { body } = said;
          if (body.kind === 'enroll' && dialer === 'broker') {
            throw new NotTakenError('malformed', 'The cloud broker is not enrolled. Its key is configured.');
          }
          const known =
            body.kind === 'enroll' ? await enroll(body, address) : await hello(dialer, body, address);
          const sealingKey = Buffer.from(body.sealing_key, 'base64');
          const { sessions_most, is_draining, version } = body.about;
          const room = { sessions_most, is_draining };
          await serve(given, { known, sealingKey, version, over, close, room }, (listener) => {
            hears = listener;
          });
        } catch (error) {
          if (!(error instanceof NotTakenError)) throw error;
          const refusal: DialRefused = { t: 'refused', reason: error.reason, detail: error.message };
          socket.send(JSON.stringify(refusal));
          close(closeCodes.refused, error.reason);
        }
      })().catch((error: unknown) => {
        if (over.signal.aborted) return;
        log.error({ error }, 'The connection of a broker failed');
        close(closeCodes.not_now, 'try again');
      });
      const held = { close, done };
      open.add(held);
      return done.finally(() => {
        over.abort();
        open.delete(held);
      });
    },

    /** The program stops: every machine dials the next one. */
    async stop(): Promise<void> {
      const all = [...open];
      for (const { close } of all) close(closeCodes.going_away, 'restarting');
      await Promise.allSettled(all.map(({ done }) => done));
    },
  };
}
