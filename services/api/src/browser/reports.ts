/**
 * What a broker asks and reports over its socket. Chapter 21 section 14, chapter 24 sections 10 and 10.1. Each one
 * may come twice, and each is checked against the place that says it: a runner speaks of its own sessions alone.
 */

import { RefusedError } from '@superseo/api-contract/ops';
import { orgFileKey, type PortCall } from '@superseo/api-contract/ports';
import {
  type ApiAsks,
  FaultError,
  type Handlers,
  type SentActionLine,
  sealBox,
  sessionLimits,
} from '@superseo/browser-protocol';
import { type JsonObject, json, type Trx } from '@superseo/db';
import { type Challenge, mayFillFromVault, stepForChallenge } from '@superseo/guardrails/browser';
import { readLog, readWholeLog, wholeLineSchema } from '../domain/browser/action-log.ts';
import { type BrokerPlace, browserChannels } from '../domain/browser/brokers.ts';
import { keepCapture, waitingCapture } from '../domain/browser/captures.ts';
import { visitsApartMs } from '../domain/browser/keep-alive.ts';
import type { SessionRow } from '../domain/browser/records.ts';
import { keepUpdate } from '../domain/browser/runner-rows.ts';
import { noteCosts } from '../domain/browser/runs.ts';
import {
  beginClosing,
  endChallenged,
  endSession,
  failSession,
  lockSession,
  loseSignIn,
  storeRecording,
} from '../domain/browser/session-ends.ts';
import { codeMailboxesForOwner, codeSenderForVenue } from '../domain/placements/code-source.ts';
import { markVaultEntryUsed } from '../domain/secrets/vault.ts';
import { channelOn } from '../hub/bus.ts';
import { namedBy } from '../pipeline/who.ts';
import type { Keeper } from './keeper.ts';
import { type BrowserParts, inOrg } from './parts.ts';
import { noteMachine } from './security.ts';

const minute = 60_000;
const day = 24 * 60 * minute;
/** 21 section 14, `code_message`: a mail that came later than this is not read. */
const mailComesWithinMs = 10 * minute;
const lookForMailEveryMs = 10_000;
/** The clock of a machine may be ahead by so much, as with a pass. */
const clocksDifferMs = 5_000;
const uploadLastsSeconds = 15 * 60;
const live = ['starting', 'running', 'handoff', 'closing'];
/** What was reported while no socket was there comes after the platform has given the session up. */
const everStarted = [...live, 'failed', 'finished', 'stopped'];

export interface LinkOf {
  readonly place: BrokerPlace;
  readonly runnerId: string | null;
  /** The organization of the runner. Null: the cloud broker, which serves all of them. */
  readonly runnerOrgId: string | null;
  /** Its public X25519 key. A code that came by mail is sealed to it. */
  readonly sealingKey: Uint8Array;
  /** The organization of a session. Null: nobody ever opened it here. */
  orgOf(sessionId: string): Promise<string | null>;
  /** Asks this very broker to close the browser of a session that is over. It is waited for by nobody. */
  closeThere(sessionId: string): void;
}

export interface Reports {
  readonly handlers: Handlers<ApiAsks>;
  /** When everything that was put aside is done, for the end of the program and for a test. */
  settled(): Promise<void>;
}

export function createReports(parts: BrowserParts, keeper: Keeper, link: LinkOf): Reports {
  const { api, brokers } = parts;
  const { clock, log, ports } = api;
  const { machines } = ports;
  /** What is said of one session is done in the order it was said. */
  const chains = new Map<string, Promise<unknown>>();
  const counting = new Map<string, Promise<void>>();
  /** Sessions whose pictures this machine may send: it was looked up once. */
  const shown = new Set<string>();

  function inTurn<Result>(sessionId: string, work: () => Promise<Result>): Promise<Result> {
    const before = chains.get(sessionId) ?? Promise.resolve();
    const next = before.catch(() => {}).then(work);
    chains.set(sessionId, next);
    const done = () => {
      if (chains.get(sessionId) === next) chains.delete(sessionId);
    };
    next.then(done, done);
    return next;
  }

  const orgOf = async (sessionId: string): Promise<string> => {
    const orgId = await link.orgOf(sessionId);
    if (orgId === null) throw new FaultError('no_session', 'The platform has no such session here');
    return orgId;
  };

  const within = async <Result>(sessionId: string, work: (call: PortCall<Trx>) => Promise<Result>) =>
    inOrg(parts, await orgOf(sessionId), work);

  /** The session, when it is this broker's and in one of the states. */
  function mine(session: SessionRow | undefined, states: readonly string[]): SessionRow {
    const isHere =
      session !== undefined &&
      session.runner_id === link.runnerId &&
      session.place === (link.runnerId === null ? 'cloud' : 'runner');
    if (!isHere || !states.includes(session.state)) {
      throw new FaultError('no_session', 'The platform has no such session here, or it is over');
    }
    return session;
  }
  const readSession = (call: PortCall<Trx>, id: string) =>
    call.trx
      .selectFrom('browser_sessions')
      .selectAll()
      .where('org_id', '=', call.orgId ?? '')
      .where('id', '=', id)
      .executeTakeFirst();

  /** Its row is locked by the operation that waits for this very step, so the counts follow after it. */
  function count(orgId: string, sessionId: string, step: number, isProgress: boolean): void {
    const before = counting.get(sessionId) ?? Promise.resolve();
    const now = clock.now();
    const next = before
      .then(() =>
        inOrg(parts, orgId, async (call) => {
          const { trx } = call;
          const recording = await trx
            .selectFrom('recordings')
            .select(['action_log', 'gaps'])
            .where('org_id', '=', orgId)
            .where('session_id', '=', sessionId)
            .executeTakeFirst();
          const { actions } = readLog(recording);
          await trx
            .updateTable('browser_sessions')
            .set({
              step_count: Math.max(0, ...actions.map(({ n }) => n)),
              blocked_count: actions.filter(({ outcome }) => outcome === 'blocked').length,
              ...(isProgress ? { last_progress_at: now } : {}),
            })
            .where('org_id', '=', orgId)
            .where('id', '=', sessionId)
            .where('state', 'in', live)
            .execute();
          await noteCosts(call, sessionId, step);
        }),
      )
      .catch((error: unknown) => log.error({ error }, 'The steps of a browser session were not counted'));
    counting.set(sessionId, next);
    void next.then(() => {
      if (counting.get(sessionId) === next) counting.delete(sessionId);
    });
  }

  async function writeLog(
    call: PortCall<Trx>,
    sessionId: string,
    change: (log: ReturnType<typeof readWholeLog>) => ReturnType<typeof readWholeLog>,
  ): Promise<void> {
    const row = await call.trx
      .selectFrom('recordings')
      .select(['id', 'action_log', 'gaps', 'state'])
      .where('org_id', '=', call.orgId ?? '')
      .where('session_id', '=', sessionId)
      .forUpdate()
      .executeTakeFirst();
    // A recording that was deleted keeps nothing, also not what comes late.
    if (row === undefined || row.state === 'deleted') return;
    const { actions, gaps } = change(readWholeLog(row));
    await call.trx
      .updateTable('recordings')
      .set({
        action_log: json(actions as unknown as JsonObject[]),
        gaps: json(gaps as unknown as JsonObject[]),
      })
      .where('org_id', '=', call.orgId ?? '')
      .where('id', '=', row.id)
      .execute();
  }

  const withLine = (line: SentActionLine) => (held: ReturnType<typeof readWholeLog>) => {
    const before = held.actions.find(({ n }) => n === line.n);
    // What a person said of a write stands, also when its line comes once more or comes late.
    const isSettled = before !== undefined && before.settled !== null;
    // A step that says more of itself keeps what it cost, which its broker does not know (runs.ts).
    const { write = null, settled = null, cost_micros = 0 } = before ?? {};
    const next = wholeLineSchema.parse({ ...line, cost_micros, write, settled });
    return {
      ...held,
      actions: [...held.actions.filter(({ n }) => n !== line.n), isSettled ? before : next].sort(
        (a, b) => a.n - b.n,
      ),
    };
  };

  /** The one fixed rule that reads a code from the account's connected mailbox. No model is near (D62). */
  async function mailedCode(
    orgId: string,
    session: SessionRow,
    origin: string,
    askedAt: string,
  ): Promise<string | null | undefined> {
    const found = await inOrg(parts, orgId, async ({ trx }) => {
      const account = await trx
        .selectFrom('accounts')
        .select(['owner_id', 'venue_id'])
        .where('org_id', '=', orgId)
        .where('id', '=', session.account_id)
        .executeTakeFirst();
      if (account === undefined) return { sender: null, mailboxes: [] };
      const { sender } = await codeSenderForVenue(trx, account.venue_id);
      const mailboxes = await codeMailboxesForOwner(trx, orgId, account.owner_id);
      return { sender, mailboxes };
    });
    const { sender, mailboxes } = found;
    if (sender === null) return null;
    let sawUnparseable = false;
    for (const { id } of mailboxes) {
      let code: unknown;
      let matched = false;
      try {
        const { answer } = await ports.connectors.host.read(orgId, {
          provider: 'gmail',
          connection_id: id,
          method: 'sign_in_code',
          args: { sender, asked_at: askedAt },
        });
        matched = Reflect.get(answer as object, 'found') === true;
        code = Reflect.get(answer as object, 'code');
      } catch (error) {
        if (!(error instanceof RefusedError))
          log.warn({ error }, 'A mailbox was not read for a sign-in code');
        continue;
      }
      const codeText = typeof code === 'string' && code !== '' ? code : null;
      if (matched || codeText !== null) {
        await inOrg(parts, orgId, (call) =>
          call.trx
            .insertInto('access_log')
            .values({
              org_id: orgId,
              kind: 'sign_in_code',
              subject: sender,
              account_id: session.account_id,
              site: origin,
              reason:
                codeText !== null
                  ? `A sign-in code was read by rule from ${sender}`
                  : `A matching sign-in email from ${sender} was read by rule, without a usable code`,
              record_kind: 'browser_session',
              record_id: session.id,
              ...namedBy(call.caller),
            })
            .execute(),
        );
      }
      if (codeText === null) {
        if (matched) sawUnparseable = true;
        continue;
      }
      return codeText;
    }
    return sawUnparseable ? null : undefined;
  }

  /**
   * A session that waits for its mail gets on as well as it can: the 3 minutes in which a browser has to come up
   * do not run out over the 10 in which a mail may come (21 section 14).
   */
  const noteWaiting = (orgId: string, sessionId: string) =>
    inOrg(parts, orgId, ({ trx }) =>
      trx
        .updateTable('browser_sessions')
        .set({ last_progress_at: clock.now() })
        .where('org_id', '=', orgId)
        .where('id', '=', sessionId)
        .where('state', 'in', ['starting', 'running'])
        .execute(),
    );

  /** The codes that were read for the session at the step it is on: since the page last took one. */
  async function handedOut(call: PortCall<Trx>, sessionId: string) {
    const taken = await call.trx
      .selectFrom('events')
      .select((eb) => eb.fn.max('at').as('at'))
      .where('org_id', '=', call.orgId)
      .where('name', '=', 'browser.code_entered')
      .where('record_id', '=', sessionId)
      .executeTakeFirst();
    let query = call.trx
      .selectFrom('access_log')
      .select((eb) => [eb.fn.countAll().as('count'), eb.fn.max('at').as('last')])
      .where('org_id', '=', call.orgId ?? '')
      .where('kind', '=', 'sign_in_code')
      .where('record_id', '=', sessionId);
    if (taken?.at != null) query = query.where('at', '>', taken.at);
    const read = await query.executeTakeFirst();
    return { count: Number(read?.count ?? 0), last: read?.last ?? null };
  }

  /** The switch and the state, at the moment before a secret is typed. */
  async function mayType(call: PortCall<Trx>, sessionId: string) {
    const session = mine(await readSession(call, sessionId), live);
    const settings = await call.trx
      .selectFrom('org_settings')
      .select('signin_from_vault')
      .where('org_id', '=', call.orgId ?? '')
      .executeTakeFirst();
    return {
      session,
      person_attached: session.state === 'handoff',
      platform_sign_in: settings?.signin_from_vault ?? true,
    };
  }

  const handlers: Handlers<ApiAsks> = {
    session_running: ({ session_id }) =>
      inTurn(session_id, () =>
        within(session_id, async (call) => {
          const row = await lockSession(call, session_id);
          // It failed or was stopped while its browser came up, and nobody told this broker so.
          if (row !== undefined && !live.includes(row.state) && row.runner_id === link.runnerId) {
            link.closeThere(session_id);
          }
          const session = mine(row, live);
          if (session.state === 'starting') {
            await machines.transition(call, {
              table: 'browser_sessions',
              id: session_id,
              from: ['starting'],
              to: 'running',
              event: 'session.running',
            });
          }
          return {};
        }),
      ),

    session_failed: ({ session_id, reason, detail, cookies_changed }) =>
      inTurn(session_id, async () => {
        const orgId = await orgOf(session_id);
        await inOrg(parts, orgId, async (call) => {
          const session = mine(await lockSession(call, session_id), [...live, 'failed']);
          await failSession({ call, machines }, session_id, { reason, detail, cookies_changed });
          if (reason === 'pass_refused' && session.state === 'starting' && link.runnerId !== null) {
            await call.trx
              .insertInto('security_events')
              .values({
                org_id: orgId,
                at: clock.now(),
                kind: 'runner_pass_refused',
                record_kind: 'runner',
                record_id: link.runnerId,
              })
              .execute();
          }
        });
        keeper.forget(session_id);
        await keeper.wakeFreed(orgId, link.place);
        return {};
      }),

    step: ({ session_id, line, is_progress }) =>
      inTurn(session_id, async () => {
        const orgId = await orgOf(session_id);
        await inOrg(parts, orgId, async (call) => {
          mine(await readSession(call, session_id), everStarted);
          await writeLog(call, session_id, withLine(line));
        });
        count(orgId, session_id, line.n, is_progress);
        return {};
      }),

    gap: ({ session_id, from, until, why }) =>
      inTurn(session_id, async () => {
        await within(session_id, async (call) => {
          mine(await readSession(call, session_id), everStarted);
          await writeLog(call, session_id, (held) => ({
            ...held,
            gaps: [...held.gaps.filter((gap) => gap.from !== from || gap.why !== why), { from, until, why }],
          }));
        });
        return {};
      }),

    hand_off: ({ session_id, reason, detail, origin }, id) =>
      inTurn(session_id, async () => {
        const orgId = await orgOf(session_id);
        await inOrg(parts, orgId, async (call) =>
          mine(await readSession(call, session_id), ['starting', 'running', 'handoff']),
        );
        const address = URL.parse(origin ?? '')?.origin;
        const answer = await api.pipeline.call({
          operation: 'browser.handoff_open',
          input: { session_id, reason, detail, ...(address === undefined ? {} : { address }) },
          caller: { kind: 'job', server: 'main', channel: null, orgId, jobKind: 'browser.broker' },
          idempotencyKey: `handoff:${id}`,
        });
        if (answer.status !== 'ok') {
          log.error({ session_id, status: answer.status }, 'A broker could not open a hand-off');
          throw new FaultError('state', 'The platform did not open a hand-off for this session');
        }
        await brokers.wake(orgId);
        return { handoff_id: String(Reflect.get(answer.data as object, 'id')) };
      }),

    secret_use: ({ session_id, vault_entry_id, origin }) =>
      within(session_id, async (call) => {
        const { session, ...now } = await mayType(call, session_id);
        const entry = await call.trx
          .selectFrom('vault_entries')
          .select(['origin', 'runner_id'])
          .where('org_id', '=', call.orgId ?? '')
          .where('id', '=', vault_entry_id)
          .where('account_id', '=', session.account_id)
          .where('place', '=', session.place)
          .executeTakeFirst();
        if (entry === undefined || entry.runner_id !== link.runnerId) {
          return { may: false, why: 'The entry was removed' };
        }
        const may = mayFillFromVault({ page: origin, entry_origin: entry.origin, ...now });
        if (!may.ok) return { may: false, why: may.reason };
        await markVaultEntryUsed(call, vault_entry_id);
        return { may: true };
      }),

    // One after the other, so that the codes of a step are counted before the next one is read.
    code_source: ({ session_id, origin, asks_for, asked_at, tries: said }) =>
      inTurn(`code:${session_id}`, async () => {
        const orgId = await orgOf(session_id);
        const read = await inOrg(parts, orgId, async (call) => {
          const { session, person_attached, platform_sign_in } = await mayType(call, session_id);
          const account = await call.trx
            .selectFrom('accounts')
            .select('code_source')
            .where('org_id', '=', orgId)
            .where('id', '=', session.account_id)
            .executeTakeFirst();
          // A page of another site on the list may ask for a code in the same words (24 section 10.1).
          const entries = await call.trx
            .selectFrom('vault_entries')
            .select(['id', 'kind'])
            .where('org_id', '=', orgId)
            .where('account_id', '=', session.account_id)
            .where('origin', '=', origin)
            .where((eb) =>
              link.runnerId === null ? eb('place', '=', 'cloud') : eb('runner_id', '=', link.runnerId),
            )
            .execute();
          const source = account?.code_source ?? 'none';
          const handed = await handedOut(call, session_id);
          return { session, person_attached, platform_sign_in, source, entries, handed };
        });
        const { session, entries, handed } = read;
        const seed = entries.find(({ kind }) => kind === 'totp_seed');
        if (read.person_attached) throw new FaultError('state', 'No code is typed while a person is asked');
        if (asks_for === 'sms_code') return { from: 'nobody', reason: 'sms_code' };
        // What a machine says of its tries counts only upwards: the codes that it was given are counted here.
        const tries = Math.max(said, handed.count);
        const nobody = {
          from: 'nobody',
          reason: tries >= sessionLimits.code_tries_most ? 'code_refused' : 'code_without_source',
        } as const;
        const codeSource = read.source as Parameters<typeof stepForChallenge>[1]['code_source'];
        let step = stepForChallenge(asks_for satisfies Challenge, {
          code_source: codeSource,
          tries,
          platform_sign_in: read.platform_sign_in,
        });
        // Ruling #2: for `both`, allow falling back once to the untried second source (never retry same source).
        if (
          step === 'hand_off' &&
          read.platform_sign_in &&
          codeSource === 'both' &&
          tries === 1 &&
          tries < sessionLimits.code_tries_most
        ) {
          if (asks_for === 'mail_code' && handed.count >= 1 && seed !== undefined) {
            step = 'authenticator';
          } else if (asks_for === 'authenticator_code' && handed.count === 0 && entries.length > 0) {
            step = 'mailbox_rule';
          }
        }
        if (step === 'authenticator') {
          return seed === undefined ? nobody : { from: 'authenticator', vault_entry_id: seed.id };
        }
        if (step !== 'mailbox_rule' || entries.length === 0) return nobody;
        // The page asked in this session and a moment ago. Any other time would open an older mail.
        const now = clock.now().getTime();
        const asked = Date.parse(asked_at);
        const began = session.starting_at?.getTime() ?? Number.POSITIVE_INFINITY;
        if (
          asked < began - clocksDifferMs ||
          asked > now + clocksDifferMs ||
          now - asked >= mailComesWithinMs
        )
          return nobody;
        // The mail that was read before is no answer to a page that did not take its code.
        const since = new Date(Math.max(Math.min(asked, now), began, handed.last?.getTime() ?? 0));
        const code = await mailedCode(orgId, session, origin, since.toISOString());
        if (code === null) return nobody;
        if (code === undefined) {
          const again = clock.now().getTime() + lookForMailEveryMs;
          if (again > asked + mailComesWithinMs) return nobody;
          await noteWaiting(orgId, session_id);
          return { from: 'wait', again_at: new Date(again).toISOString() };
        }
        const what = { purpose: 'mailed_code', id: session_id } as const;
        return { from: 'mailbox', origin, sealed_code: sealBox(link.sealingKey, Buffer.from(code), what) };
      }),

    code_entered: ({ session_id, origin, source, at }) =>
      inTurn(session_id, () =>
        within(session_id, async (call) => {
          const session = mine(await lockSession(call, session_id), live);
          if (session.state !== 'starting' && session.state !== 'running') return {};
          const told = await call.trx
            .selectFrom('events')
            .select('params')
            .where('org_id', '=', call.orgId)
            .where('name', '=', 'browser.code_entered')
            .where('record_id', '=', session_id)
            .execute();
          if (told.some(({ params }) => Reflect.get(params as object, 'at') === at)) return {};
          const column = source === 'authenticator' ? 'codes_from_authenticator' : 'codes_from_mailbox';
          await machines.transition(call, {
            table: 'browser_sessions',
            id: session_id,
            to: session.state,
            event: 'browser.code_entered',
            set: { [column]: session[column] + 1, last_progress_at: clock.now() },
            params: { account_id: session.account_id, site: origin, source, at },
          });
          return {};
        }),
      ),

    signed_in: ({ session_id, origins, sign_in_ends_at }) =>
      inTurn(session_id, () =>
        within(session_id, async (call) => {
          const session = mine(await readSession(call, session_id), live);
          if (session.profile_id === null) return {};
          const profile = await call.trx
            .selectFrom('browser_profiles')
            .select('signed_in_origins')
            .where('org_id', '=', call.orgId ?? '')
            .where('id', '=', session.profile_id)
            .forUpdate()
            .executeTakeFirst();
          if (profile === undefined) return {};
          const now = clock.now().getTime();
          const ends = sign_in_ends_at === null ? null : new Date(sign_in_ends_at);
          // The visit that keeps it alive comes a day before the end, or half way through a shorter one, and
          // never sooner than a day after this one: a site may give out a cookie for minutes again and again.
          const due =
            ends === null
              ? null
              : Math.max(ends.getTime() - day, (now + ends.getTime()) / 2, now + visitsApartMs);
          await call.trx
            .updateTable('browser_profiles')
            .set({
              signed_in_origins: [...new Set([...profile.signed_in_origins, ...origins])],
              sign_in_ends_at: ends,
              keep_alive_due_at: due === null ? null : new Date(due),
            })
            .where('org_id', '=', call.orgId ?? '')
            .where('id', '=', session.profile_id)
            .execute();
          return {};
        }),
      ),

    ending: ({ session_id, why, detail }) =>
      inTurn(session_id, async () => {
        const orgId = await orgOf(session_id);
        await inOrg(parts, orgId, async (call) => {
          const session = mine(await lockSession(call, session_id), live);
          const words = detail === '' ? null : detail;
          if (why === 'challenge') await endChallenged({ call, machines }, session, words);
          else await beginClosing({ call, machines }, session_id, why, words);
        });
        await brokers.wake(orgId);
        return {};
      }),

    profile_save: ({ session_id, profile_id, signed_in_here }) =>
      inTurn(session_id, () =>
        within(session_id, async (call) => {
          const session = mine(await lockSession(call, session_id), [...live, 'failed']);
          const profile = await call.trx
            .selectFrom('browser_profiles')
            .select(['state', 'revision'])
            .where('org_id', '=', call.orgId ?? '')
            .where('id', '=', profile_id)
            .forUpdate()
            .executeTakeFirst();
          if (session.profile_id !== profile_id || profile === undefined) {
            return { may: false, why: 'The profile was removed' };
          }
          if (profile.state !== 'ready')
            return { may: false, why: 'The sign-in was not finished, or was reset' };
          const isSame = String(profile.revision) === String(session.profile_revision);
          if (!isSame && !(signed_in_here && session.state !== 'failed')) {
            return { may: false, why: 'Another session has written the profile since' };
          }
          const revision = Number(profile.revision) + 1;
          await call.trx
            .updateTable('browser_profiles')
            .set({ revision })
            .where('org_id', '=', call.orgId ?? '')
            .where('id', '=', profile_id)
            .execute();
          // Asked again after a drop, it is over its own revision and still a yes.
          await call.trx
            .updateTable('browser_sessions')
            .set({ profile_revision: revision })
            .where('org_id', '=', call.orgId ?? '')
            .where('id', '=', session_id)
            .execute();
          return { may: true, revision };
        }),
      ),

    async recording_upload({ session_id, recording_id, content_type, size_bytes }) {
      const orgId = await orgOf(session_id);
      if (link.runnerId !== null) throw new FaultError('state', 'A recording of a runner stays there');
      await inOrg(parts, orgId, async (call) => {
        mine(await readSession(call, session_id), [...live, 'failed']);
        const recording = await call.trx
          .selectFrom('recordings')
          .select('state')
          .where('org_id', '=', orgId)
          .where('id', '=', recording_id)
          .where('session_id', '=', session_id)
          .executeTakeFirst();
        if (recording === undefined || recording.state === 'deleted') {
          throw new FaultError('no_session', 'There is no such recording');
        }
      });
      const expires_at = new Date(clock.now().getTime() + uploadLastsSeconds * 1000).toISOString();
      const link_ = await ports.files.uploadLink(orgFileKey(orgId, 'recordings', recording_id), {
        content_type,
        size_bytes,
        lasts_seconds: uploadLastsSeconds,
      });
      return { link: link_, expires_at };
    },

    async capture_upload({ session_id, file_id, content_type, size_bytes, was_open }) {
      const orgId = await orgOf(session_id);
      const waiting = await inOrg(parts, orgId, async (call) => {
        const session = mine(await readSession(call, session_id), everStarted);
        // Any other end came in the middle of the scene: somebody stopped it, or the Operator gave it up.
        if (was_open && session.end_reason !== 'goal_met') return null;
        return (await waitingCapture(call, session_id, file_id)) ?? null;
      });
      if (waiting === null || waiting.content_type !== content_type) {
        return { may: false, why: 'Nobody waits for this file any more' };
      }
      const expires_at = new Date(clock.now().getTime() + uploadLastsSeconds * 1000).toISOString();
      const to = { content_type, size_bytes, lasts_seconds: uploadLastsSeconds };
      return { may: true, link: await ports.files.uploadLink(waiting.r2_key, to), expires_at };
    },

    async capture_stored({ session_id, file_id, size_bytes }) {
      await within(session_id, async (call) => mine(await readSession(call, session_id), everStarted));
      const said = { session_id, file_id, size_bytes };
      const isKept = await keepCapture((work) => within(session_id, work), machines, ports.files, said);
      if (!isKept) throw new FaultError('failed', 'The file is not in the store as it was announced');
      return {};
    },

    closed: ({ session_id, profile_lost, recording }) =>
      inTurn(session_id, async () => {
        const orgId = await orgOf(session_id);
        await inOrg(parts, orgId, async (call) => {
          const session = mine(await lockSession(call, session_id), everStarted);
          if (recording !== null) {
            const { recording_id, size_bytes, duration_ms, ended_at } = recording;
            const file_key =
              link.runnerId === null
                ? orgFileKey(orgId, 'recordings', recording_id)
                : `runner/${link.runnerId}/${recording_id}`;
            const film = { recording_id, file_key, size_bytes, duration_ms, ended_at: new Date(ended_at) };
            await storeRecording(call, session_id, film);
          }
          if (session.state === 'closing') await endSession({ call, machines }, session_id);
          else if (live.includes(session.state)) {
            // Nobody asked it to end, so it did not end as it should.
            await failSession({ call, machines }, session_id, {
              reason: 'crashed',
              detail: 'The browser ended by itself',
              cookies_changed: profile_lost,
            });
          }
          if (profile_lost) await loseSignIn(call, session.profile_id, 'The sign-in could not be kept');
        });
        keeper.forget(session_id);
        await keeper.wakeFreed(orgId, link.place);
        return {};
      }),

    async live_frame(frame) {
      const { live_id: _, session_id, ...picture } = frame;
      if (!shown.has(session_id)) {
        await within(session_id, async (call) => mine(await readSession(call, session_id), live));
        shown.add(session_id);
      }
      // Straight to the channel: the number of those who look is the answer.
      const channel = channelOn(api.redis, browserChannels.live(session_id));
      const looking = await api.redis.publish(channel, JSON.stringify({ is: 'frame', ...picture }));
      return { goes_on: looking > 0 };
    },

    async updated(result) {
      const { runnerId, runnerOrgId: orgId } = link;
      if (runnerId === null || orgId === null) return {};
      const isFalse = await inOrg(parts, orgId, ({ trx }) => keepUpdate(trx, { orgId, runnerId, result }));
      if (isFalse) await noteMachine(parts, { id: runnerId, org_id: orgId }, 'runner_release_refused');
      return {};
    },
  };

  return {
    handlers,
    async settled() {
      await Promise.allSettled([...chains.values()]);
      await Promise.allSettled([...counting.values()]);
    },
  };
}
