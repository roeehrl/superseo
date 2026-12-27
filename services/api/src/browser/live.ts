/**
 * The live view of one session for one person, `GET /v1/browser-sessions/:id/live`. Chapter 24 sections 10 and
 * 11. A plain GET gives a pass that is good for half a minute, for this person, this session and one use, and
 * the socket takes it. So the socket's address is worthless to whoever finds it in a log.
 *
 * Nothing of a picture and nothing that a person types is stored or logged here.
 */
import { randomBytes } from 'node:crypto';
import type { WebSocket } from '@fastify/websocket';
import { type MainRole, mainRoleReaches } from '@superseo/api-contract/manifest/access';
import { askSupport, refuse } from '@superseo/api-contract/ops';
import type { PersonCaller } from '@superseo/api-contract/ports';
import {
  closeCodes,
  FaultError,
  fromViewerSchema,
  type Hands,
  type LiveInput,
  type LiveMode,
  liveLimits,
  subprotocol,
  type ToViewer,
} from '@superseo/browser-protocol';
import { sql } from 'kysely';
import { type BrokerPlace, browserChannels, NoBrokerError, placeOf } from '../domain/browser/brokers.ts';
import { keepingOf } from '../domain/browser/keeping.ts';
import { isStopped, readSwitches } from '../pipeline/switches.ts';
import { databaseCaller, namedBy } from '../pipeline/who.ts';
import { type BrowserParts, inOrg } from './parts.ts';

const passLastsSeconds = 30;
/** A view that is left open ends, and the page asks for a new pass: the person's session is looked at again. */
const viewLastsMs = 10 * 60_000;
const lookEveryMs = 5_000;
/** The broker sends pictures as long as somebody asks. */
const keepLiveEveryMs = 10_000;
/** `last_input_at` keeps a hand-off from ending by itself. It is no log of what the person does. */
const noteInputEveryMs = 30_000;
const unsentMost = 2 * 1024 * 1024;
const live = ['starting', 'running', 'handoff', 'closing'];

interface PassFor {
  readonly org_id: string;
  readonly session_id: string;
  readonly membership_id: string;
  readonly identity_id: string;
  /** The person's own session: signing out ends the view. */
  readonly person_session_id: string | null;
  readonly name: string;
  readonly role: MainRole;
  readonly mode: LiveMode;
}

interface Seen {
  readonly state: string;
  readonly place: BrokerPlace;
  readonly hands: Hands;
  readonly takenBy: string | null;
  readonly handoffId: string | null;
}

const passKey = (pass: string) => `browser:live_pass:${pass}`;
const ends = (why: Extract<ToViewer, { t: 'ended' }>['why']): ToViewer => ({ t: 'ended', why });

export function createLiveViews(parts: BrowserParts) {
  const { api, brokers } = parts;
  const { clock, database, log, redis } = api;
  const open = new Set<{ end(why: Extract<ToViewer, { t: 'ended' }>['why']): void; done: Promise<void> }>();

  /** The person as they are now, and the session as they may see it. A string: why they see nothing. */
  async function look(whose: PassFor): Promise<Seen | 'not_allowed' | 'suspended' | 'session_over'> {
    const caller = databaseCaller(callerFrom(whose), whose.org_id);
    return database.transaction(
      caller,
      async (trx) => {
        const { rows } = await sql<{ role: string; is_signed_in: boolean }>`
          select m.role, (${whose.person_session_id}::uuid is null or exists (
            select 1 from sessions s where s.id = ${whose.person_session_id}::uuid
              and s.expires_at > ${clock.now()})) as is_signed_in
          from memberships m
          where m.org_id = ${whose.org_id} and m.id = ${whose.membership_id} and m.state = 'active'`.execute(
          trx,
        );
        const member = rows[0];
        const needs = whose.mode === 'replay' ? 'member' : 'viewer';
        if (member === undefined || !member.is_signed_in) return 'not_allowed';
        if (!mainRoleReaches(member.role as MainRole, needs)) return 'not_allowed';
        // No operation of a suspended organization answers, and neither does its live view (25 section 12).
        if (isStopped(await readSwitches(trx, whose.org_id), 'everything')) return 'suspended';
        const session = await trx
          .selectFrom('browser_sessions')
          .select(['state', 'runner_id'])
          .where('org_id', '=', whose.org_id)
          .where('id', '=', whose.session_id)
          .executeTakeFirst();
        if (session === undefined) return 'not_allowed';
        const handoff = await trx
          .selectFrom('handoffs')
          .select(['id', 'state', 'taken_by'])
          .where('org_id', '=', whose.org_id)
          .where('session_id', '=', whose.session_id)
          .where('state', 'in', ['open', 'taken'])
          .executeTakeFirst();
        if (whose.mode === 'watch' && session.state !== 'queued' && !live.includes(session.state)) {
          return 'session_over';
        }
        return {
          state: session.state,
          place: placeOf(session.runner_id),
          hands: handoff?.state === 'taken' ? 'person' : session.state === 'running' ? 'agent' : 'nobody',
          takenBy: handoff?.taken_by ?? null,
          handoffId: handoff?.id ?? null,
        };
      },
      { readOnly: true },
    );
  }

  /** One row for each view, before the first picture: whoever looks in on an account leaves a trace. */
  async function noteWatching(whose: PassFor): Promise<void> {
    const caller = callerFrom(whose);
    await database.transaction(databaseCaller(caller, whose.org_id), async (trx) => {
      const session = await trx
        .selectFrom('browser_sessions')
        .select('account_id')
        .where('org_id', '=', whose.org_id)
        .where('id', '=', whose.session_id)
        .executeTakeFirst();
      await trx
        .insertInto('access_log')
        .values({
          org_id: whose.org_id,
          operation: 'browser.session_get',
          kind: 'recording',
          record_kind: 'browser_session',
          record_id: whose.session_id,
          subject: 'live view',
          account_id: session?.account_id ?? null,
          ...namedBy(caller),
        })
        .execute();
    });
  }

  const callerFrom = (whose: PassFor): PersonCaller => ({
    kind: 'person',
    server: 'main',
    channel: 'app',
    identityId: whose.identity_id,
    name: whose.name,
    orgId: whose.org_id,
    membershipId: whose.membership_id,
    role: whose.role,
    scopeOrgIds: null,
    sessionId: whose.person_session_id,
    signedInAt: clock.now(),
  });

  /** One person at one session. It resolves when the socket is over. */
  async function watch(whose: PassFor, socket: ViewSocket): Promise<void> {
    const { over, send, onMessage, end } = socket;
    const mine = whose.membership_id;
    /** Null while it has to be read again: until then no picture goes out. */
    let seen: Seen | null = null;
    let told = '';
    /** The number of the picture that is on its way to the page. */
    let sentFrame: number | null = null;
    let next: ToViewer | null = null;
    let notedAt = 0;
    let askedAt = 0;
    let looking: Promise<void> | null = null;
    let lookAgain = false;
    let isNoted = false;

    const maySee = (now: Seen) => now.hands !== 'person' || now.takenBy === mine;
    const isMine = (now: Seen) => now.state === 'handoff' && now.hands === 'person' && now.takenBy === mine;

    const goOn = () => {
      if (sentFrame !== null || next === null || next.t !== 'frame') return;
      sentFrame = next.n;
      send(next);
      next = null;
    };

    const askForPictures = async (now: Seen) => {
      const at = clock.now().getTime();
      if (now.state === 'queued' || at - askedAt < keepLiveEveryMs) return;
      askedAt = at;
      try {
        await brokers.ask(
          now.place,
          'live_start',
          { live_id: whose.session_id, session_id: whose.session_id, ...liveLimits },
          { waits_ms: 10_000, grace_ms: 0, signal: over },
        );
      } catch (error) {
        askedAt = 0;
        // It is starting, or away for the moment. The next look asks again.
        if (error instanceof NoBrokerError) send({ t: 'blank', why: 'away' });
      }
    };

    async function lookOnce(): Promise<void> {
      const now = await look(whose);
      if (over.aborted) return;
      if (typeof now === 'string') return end(now === 'suspended' ? 'not_allowed' : now);
      if (!isNoted) {
        await noteWatching(whose);
        isNoted = true;
        if (over.aborted) return;
      }
      const state: ToViewer = {
        t: 'state',
        session_state: now.state,
        hands: now.hands,
        may_type: isMine(now),
        handoff_id: now.handoffId,
      };
      const text = JSON.stringify([state, maySee(now)]);
      if (text !== told) {
        told = text;
        send(state);
        // The page as it is now, for whoever sees it from here on.
        askedAt = 0;
        if (!maySee(now)) {
          next = null;
          send({ t: 'blank', why: 'person_types' });
        }
      }
      seen = now;
      if (maySee(now)) void askForPictures(now);
    }
    function lookNow(): Promise<void> {
      lookAgain = true;
      looking ??= (async () => {
        while (lookAgain && !over.aborted) {
          lookAgain = false;
          await lookOnce();
        }
      })()
        .catch((error: unknown) => {
          log.error({ error }, 'A live view could not look at its session');
          end('away');
        })
        .finally(() => {
          looking = null;
        });
      return looking;
    }

    async function type(events: LiveInput[]): Promise<void> {
      // A key that comes while the state is read again waits for it, and is not lost.
      if (seen === null) await lookNow();
      const now = seen as Seen | null;
      if (now === null || !isMine(now)) {
        return send({ t: 'not_taken', why: 'Take the hand-off over first. Then the keys are yours.' });
      }
      try {
        // The broker's own gate has the last word.
        await brokers.ask(
          now.place,
          'live_input',
          { session_id: whose.session_id, events },
          { grace_ms: 0, signal: over },
        );
      } catch (error) {
        const why = error instanceof FaultError ? error.message : 'The browser cannot be reached now.';
        return send({ t: 'not_taken', why });
      }
      const at = clock.now();
      if (at.getTime() - notedAt < noteInputEveryMs) return;
      notedAt = at.getTime();
      await inOrg(parts, whose.org_id, ({ trx }) =>
        trx
          .updateTable('handoffs')
          .set({ last_input_at: at })
          .where('org_id', '=', whose.org_id)
          .where('session_id', '=', whose.session_id)
          .where('state', '=', 'taken')
          .where('taken_by', '=', mine)
          .execute(),
      );
    }

    /** What the hands do has an order. */
    let typing: Promise<void> = Promise.resolve();
    onMessage((message) => {
      if (message.t === 'shown') {
        if (message.n === sentFrame) sentFrame = null;
        goOn();
      } else if (message.t === 'input') {
        typing = typing
          .then(() => type(message.events))
          .catch((error: unknown) => log.error({ error }, 'A live view could not pass the input on'));
      } else send({ t: 'not_taken', why: 'This view shows the session as it runs, and no recording.' });
    });
    const leave = await brokers.bus.subscribe(browserChannels.live(whose.session_id), (text) => {
      const message = text === null ? { is: 'look' } : (JSON.parse(text) as { is: string });
      if (message.is === 'look') {
        seen = null;
        void lookNow();
        return;
      }
      if (seen === null || !maySee(seen)) return;
      const { is: _, ...frame } = message as { is: 'frame' } & Omit<Extract<ToViewer, { t: 'frame' }>, 't'>;
      next = { t: 'frame', ...frame };
      goOn();
    });
    try {
      while (!over.aborted) {
        await lookNow();
        await clock.wait(lookEveryMs, over).catch(() => {});
      }
    } finally {
      leave();
      await typing;
    }
  }

  /** The film of a session that ran on a runner, piece by piece. It stays there. */
  async function replay(whose: PassFor, socket: ViewSocket): Promise<void> {
    const { over, send, onMessage, end } = socket;
    const caller = callerFrom(whose);
    const film = await database.transaction(databaseCaller(caller, whose.org_id), async (trx) => {
      const recording = await trx
        .selectFrom('recordings as recording')
        .innerJoin('browser_sessions as session', 'session.id', 'recording.session_id')
        .select([
          'recording.id',
          'recording.state',
          'recording.runner_id',
          'recording.ended_at',
          'recording.kept_until',
          'session.account_id',
        ])
        .where('recording.org_id', '=', whose.org_id)
        .where('recording.session_id', '=', whose.session_id)
        .executeTakeFirst();
      if (recording?.state !== 'stored' || recording.runner_id === null) return null;
      const keeping = await keepingOf({ trx, orgId: whose.org_id, now: clock.now() });
      if (!keeping.isKept(recording)) return null;
      await trx
        .insertInto('access_log')
        .values({
          org_id: whose.org_id,
          operation: 'browser.recording_get',
          kind: 'recording',
          record_kind: 'recording',
          record_id: recording.id,
          subject: `recording-${recording.id}`,
          account_id: recording.account_id,
          ...namedBy(caller),
        })
        .execute();
      return recording;
    });
    if (film === null) return end('not_kept');
    let isFirst = true;
    let reading: Promise<void> = Promise.resolve();
    const read = async (offset: number, bytes_most: number) => {
      if (over.aborted) return;
      if (typeof (await look(whose)) === 'string') return end('not_allowed');
      try {
        const asked = { recording_id: film.id, offset, bytes_most };
        const piece = await brokers.ask(placeOf(film.runner_id), 'recording_read', asked, { signal: over });
        const { content_type, size_bytes, base64, is_last } = piece;
        if (isFirst) send({ t: 'film', content_type, size_bytes });
        isFirst = false;
        send({ t: 'piece', offset, base64, is_last });
      } catch (error) {
        end(error instanceof FaultError ? 'not_kept' : 'away');
      }
    };
    onMessage((message) => {
      if (message.t === 'more') {
        reading = reading.then(() => read(message.offset, message.bytes_most));
      } else if (message.t === 'input') send({ t: 'not_taken', why: 'This is a recording.' });
    });
    await new Promise<void>((resolve) => {
      if (over.aborted) resolve();
      over.addEventListener('abort', () => resolve(), { once: true });
    });
    await reading;
  }

  interface ViewSocket {
    readonly over: AbortSignal;
    send(message: ToViewer): void;
    end(why: Extract<ToViewer, { t: 'ended' }>['why']): void;
    onMessage(listener: (message: ReturnType<typeof fromViewerSchema.parse>) => void): void;
  }

  return {
    /** Throws a refusal. The caller is a person in the app, under their own session. */
    async givePass(caller: PersonCaller, sessionId: string, mode: LiveMode) {
      const { orgId, membershipId, role } = caller;
      if (orgId === null || membershipId === null || role === null) throw refuse.notFound('browser session');
      const whose: PassFor = {
        org_id: orgId,
        session_id: sessionId,
        membership_id: membershipId,
        identity_id: caller.identityId,
        person_session_id: caller.sessionId,
        name: caller.name,
        role: role as MainRole,
        mode,
      };
      if (mode === 'replay' && !mainRoleReaches(whose.role, 'member')) {
        throw refuse.role('member', 'A recording is seen by members.');
      }
      const seen = await look(whose);
      if (seen === 'session_over') {
        throw refuse.state(
          'over',
          'The session is over. What it did is in its recording.',
          'browser.recording_list',
        );
      }
      if (seen === 'suspended') throw refuse.paused(`This organization is suspended. ${askSupport}`);
      if (seen === 'not_allowed') throw refuse.notFound('browser session');
      if (mode === 'replay' && seen.place === 'cloud') {
        throw refuse.state(
          'stored',
          'This recording is a file. Ask for its address.',
          'browser.recording_get',
        );
      }
      const pass = randomBytes(32).toString('base64url');
      await redis.set(passKey(pass), JSON.stringify(whose), 'EX', passLastsSeconds);
      return {
        pass,
        expires_at: new Date(clock.now().getTime() + passLastsSeconds * 1000).toISOString(),
        mode,
        subprotocol,
      };
    },

    /** Uses the pass up. Null: it is unknown, was used, ran out, or is for another session. */
    async usePass(pass: unknown, sessionId: string): Promise<PassFor | null> {
      if (typeof pass !== 'string' || pass.length > 100) return null;
      const held = await redis.getdel(passKey(pass));
      if (held === null) return null;
      const whose = JSON.parse(held) as PassFor;
      return whose.session_id === sessionId ? whose : null;
    },

    async take(whose: PassFor, socket: WebSocket): Promise<void> {
      const over = new AbortController();
      let hears: (message: ReturnType<typeof fromViewerSchema.parse>) => void = () => {};
      const send = (message: ToViewer) => {
        if (over.signal.aborted) return;
        // A page on a slow line gets fewer pictures and not later ones.
        if (message.t === 'frame' && socket.bufferedAmount > unsentMost) return;
        socket.send(JSON.stringify(message));
      };
      const end = (why: Extract<ToViewer, { t: 'ended' }>['why']) => {
        if (over.signal.aborted) return;
        send(ends(why));
        socket.close(why === 'server_restarts' ? closeCodes.going_away : 1000, why);
        over.abort();
      };
      socket.on('close', () => over.abort());
      socket.on('error', () => over.abort());
      socket.on('message', (data: Buffer, isBinary: boolean) => {
        if (over.signal.aborted) return;
        let read: ReturnType<typeof fromViewerSchema.safeParse> | null = null;
        try {
          read = isBinary ? null : fromViewerSchema.safeParse(JSON.parse(data.toString('utf8')));
        } catch {
          // No JSON: closed like any other message that is none.
        }
        if (read?.success !== true) {
          socket.close(closeCodes.bad_message, 'bad message');
          over.abort();
          return;
        }
        hears(read.data);
      });
      clock.wait(viewLastsMs, over.signal).then(
        () => end('time_over'),
        () => {},
      );
      const view: ViewSocket = {
        over: over.signal,
        send,
        end,
        onMessage: (listener) => {
          hears = listener;
        },
      };
      const done = (whose.mode === 'watch' ? watch(whose, view) : replay(whose, view)).catch(
        (error: unknown) => {
          log.error({ error }, 'A live view failed');
          end('away');
        },
      );
      const held = { end, done };
      open.add(held);
      await done.finally(() => open.delete(held));
    },

    async stop(): Promise<void> {
      const all = [...open];
      for (const { end } of all) end('server_restarts');
      await Promise.allSettled(all.map(({ done }) => done));
    },
  };
}
