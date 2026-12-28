/**
 * Where a queued session runs, and starting it there. Chapter 04 section 7.1 and chapter 21 section 14.1: the
 * runner first and the cloud profile as the second place, by the account's `runs_on`. The account's lock holds
 * across both, and each broker says how many sessions it takes: the cloud's are everybody's.
 */
import { randomBytes } from 'node:crypto';
import type { MachinePort, PortCall } from '@superseo/api-contract/ports';
import { type SessionToOpen, sealBox, sessionLimits } from '@superseo/browser-protocol';
import { planLimit, type Trx } from '@superseo/db';
import { hostsForTask } from '@superseo/guardrails/browser';
import { sql } from 'kysely';
import { isStopped, type Switches } from '../../pipeline/switches.ts';
import { readRunnerPolicy } from '../fleet/policy.ts';
import type { Secrets } from '../secrets/secrets.ts';
import { sealedEntriesForSession } from '../secrets/vault.ts';
import type { BrokerEntry, BrokerPlace } from './brokers.ts';
import { placeOf } from './brokers.ts';
import { captureFor } from './captures.ts';
import { cloudSlots, type WaitsFor } from './places.ts';
import type { SessionRow } from './records.ts';
import { awaySince, type ProfileOf, profilesOf, readFleet, whereSignedIn } from './where.ts';

export interface Placing {
  readonly call: PortCall<Trx>;
  readonly machines: MachinePort<Trx>;
  readonly secrets: Secrets;
  readonly switches: Switches;
  readonly platform_hosts: readonly string[];
  /** The brokers that are connected now, for this organization. */
  readonly connected: ReadonlyMap<BrokerPlace, BrokerEntry>;
}

interface Waiting {
  readonly waits_for: WaitsFor | null;
  readonly runner_offline_since: Date | null;
}
type Chosen =
  | {
      readonly place: 'cloud' | 'runner';
      readonly runner_id: string | null;
      readonly profile: ProfileOf | null;
      readonly runner_offline_since: Date | null;
    }
  | Waiting;

const waits = (waits_for: WaitsFor | null, since: Date | null = null): Chosen => ({
  waits_for,
  runner_offline_since: since,
});

/** The sessions that hold a place on this runner. */
async function liveOn(call: PortCall<Trx>, runnerId: string): Promise<number> {
  const { count } = await call.trx
    .selectFrom('browser_sessions')
    .select((eb) => eb.fn.countAll().as('count'))
    .where('org_id', '=', call.orgId ?? '')
    .where('runner_id', '=', runnerId)
    .where('state', 'in', ['starting', 'running', 'handoff', 'closing'])
    .executeTakeFirstOrThrow();
  return Number(count);
}

/** The runners among these that are connected and have room for one more. */
async function withRoom({ call, connected }: Placing, profiles: readonly ProfileOf[]): Promise<Set<string>> {
  const ids = [...new Set(profiles.flatMap(({ runner_id }) => (runner_id === null ? [] : [runner_id])))];
  const free = new Set<string>();
  for (const id of ids) {
    const broker = connected.get(placeOf(id));
    if (broker === undefined || broker.is_draining) continue;
    if (broker.sessions_most === null || (await liveOn(call, id)) < broker.sessions_most) free.add(id);
  }
  return free;
}

async function takeCloudSlot({ call, connected }: Placing): Promise<boolean> {
  const broker = connected.get('cloud');
  if (broker === undefined || broker.is_draining) return false;
  const most = broker.sessions_most ?? cloudSlots;
  const { rows } = await sql<{ used: number }>`select app.lock_cloud_slots() as used`.execute(call.trx);
  return (rows[0]?.used ?? most) < most;
}

/**
 * Whether the plan lets one more session of the organization run (chapter 25 section 14). It waits, and is not refused:
 * the next place is free as soon as one of them has ended. Two that start at once wait for each other here, as they do
 * for `checkRoom`, whose lock it is.
 */
async function hasRoomOnPlan({ call }: Placing): Promise<boolean> {
  const orgId = call.orgId ?? '';
  const key = 'browser_sessions_at_once';
  const most = await planLimit(call.trx, orgId, key);
  if (most === null) return true;
  await sql`select pg_advisory_xact_lock(hashtextextended(${`limit ${orgId} ${key}`}, 0))`.execute(call.trx);
  const { count } = await call.trx
    .selectFrom('browser_sessions')
    .select((eb) => eb.fn.countAll().as('count'))
    .where('org_id', '=', orgId)
    .where('state', 'in', ['starting', 'running', 'handoff', 'closing'])
    .executeTakeFirstOrThrow();
  return Number(count) < most;
}

async function choose(placing: Placing, session: SessionRow): Promise<Chosen> {
  const { call, switches } = placing;
  const now = call.clock.now();
  if (isStopped(switches, 'browser')) return waits('switch');
  if (session.start_after !== null && session.start_after > now) return waits('start_after');
  // None of the words that a session waits for is that of the plan, so it says none.
  if (!(await hasRoomOnPlan(placing))) return waits(null);
  const inCloud = async (profile: ProfileOf | null, since: Date | null = null): Promise<Chosen> => {
    if (profile !== null && !switches.on.has('cloud_signed_in')) return waits('switch', since);
    if (!(await takeCloudSlot(placing))) return waits('cloud_slot', since);
    return { place: 'cloud', runner_id: null, profile, runner_offline_since: since };
  };
  if (session.account_id === null) return inCloud(null);

  const locked = await call.trx
    .selectFrom('browser_sessions')
    .select('id')
    .where('org_id', '=', call.orgId ?? '')
    .where('account_id', '=', session.account_id)
    .where('state', 'in', ['starting', 'running', 'handoff', 'closing'])
    .executeTakeFirst();
  if (locked !== undefined) return waits('account');
  const profiles = await profilesOf(call.trx, call.orgId ?? '', session.account_id);
  const fleet = await readFleet(call.trx);
  const free = await withRoom(placing, profiles);
  const takes = ({ runner_id }: ProfileOf) => runner_id !== null && free.has(runner_id);
  const onRunner = (profile: ProfileOf): Chosen => ({
    place: 'runner',
    runner_id: profile.runner_id,
    profile,
    runner_offline_since: null,
  });

  if (session.kind === 'sign_in' || session.kind === 'keep_alive') {
    // The person named the place, and the profile is made there and in no other. A visit that keeps a sign-in
    // alive is to the one sign-in that is about to end.
    const profile = profiles.find(({ id }) => id === session.profile_id);
    if (profile === undefined || (session.kind === 'keep_alive' && profile.profile_state !== 'ready')) {
      return waits(null);
    }
    if (profile.place === 'cloud') return inCloud(profile);
    const away = awaySince(profile, fleet, now);
    return away === null && takes(profile) ? onRunner(profile) : waits('runner', away);
  }

  const { runs_on } = await call.trx
    .selectFrom('accounts')
    .select('runs_on')
    .where('org_id', '=', call.orgId ?? '')
    .where('id', '=', session.account_id)
    .executeTakeFirstOrThrow();
  const cloudIsOn = switches.on.has('cloud_signed_in');
  const where = whereSignedIn({ runs_on, cloudIsOn, profiles, fleet, now, takes });
  switch (where.is) {
    case 'runner':
      return onRunner(where.profile);
    case 'cloud':
      return inCloud(where.profile, where.since);
    case 'waits':
      return waits('runner', where.since);
    case 'switched_off':
      return waits('switch');
    // A person signs in first: the task for that is there.
    case 'nowhere':
      return waits(null);
  }
}

/** The key of the profile's file, for this one session. It is made with the first sign-in there. */
async function fileOf(placing: Placing, profile: ProfileOf, broker: BrokerEntry) {
  const { call, secrets } = placing;
  const at = { table: 'browser_profiles', id: profile.id } as const;
  let { file_key, wrapped_key } = profile;
  if (file_key === null || wrapped_key === null) {
    file_key = `${call.orgId}/${profile.id}`;
    wrapped_key = await secrets.seal(call, at, randomBytes(32));
    await call.trx
      .updateTable('browser_profiles')
      .set({ file_key, wrapped_key })
      .where('org_id', '=', call.orgId ?? '')
      .where('id', '=', profile.id)
      .execute();
  }
  const key = await secrets.open(call, at, wrapped_key);
  const what = { purpose: 'profile_key', id: profile.id } as const;
  return { name: file_key, sealed_key: sealBox(Buffer.from(broker.sealing_key, 'base64'), key, what) };
}

/** The first page: that of the task's place, or of the account's. */
async function startsAt(call: PortCall<Trx>, session: SessionRow): Promise<string | null> {
  const { rows } = await sql<{ url: string | null }>`
    select v.url from venues v where v.url is not null and v.id in (
      (select venue_id from tasks where org_id = ${call.orgId} and id = ${session.task_id}),
      (select venue_id from accounts where org_id = ${call.orgId} and id = ${session.account_id}))
    order by v.id = (select venue_id from accounts where id = ${session.account_id}) limit 1`.execute(
    call.trx,
  );
  const host = session.allow_list[0]?.replace(/^\*\./, '');
  return rows[0]?.url ?? (host === undefined ? null : `https://${host}/`);
}

const claimsOf = (pass: string) => {
  const [head = '', body = ''] = pass.split('.');
  const read = (part: string) =>
    JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Record<string, unknown>;
  return { key_id: String(read(head).kid), id: String(read(body).jti), exp: Number(read(body).exp) };
};

export interface ToOpen {
  readonly place: BrokerPlace;
  readonly open: SessionToOpen;
}

const findQueued = ({ call }: Placing, sessionId: string): Promise<SessionRow | undefined> =>
  call.trx
    .selectFrom('browser_sessions')
    .selectAll()
    .where('org_id', '=', call.orgId ?? '')
    .where('id', '=', sessionId)
    .where('state', '=', 'queued')
    .forUpdate()
    .skipLocked()
    .executeTakeFirst();

/** The row says what it waits for. */
async function noteWait({ call }: Placing, session: SessionRow, waiting: Waiting): Promise<void> {
  const { waits_for, runner_offline_since } = waiting;
  const isSame =
    session.waits_for === waits_for &&
    session.runner_offline_since?.getTime() === runner_offline_since?.getTime();
  if (isSame) return;
  await call.trx
    .updateTable('browser_sessions')
    .set({ waits_for, runner_offline_since })
    .where('org_id', '=', call.orgId ?? '')
    .where('id', '=', session.id)
    .execute();
}

/**
 * Where one queued session would start now, or null, with what it waits for in its row. The broker of that place is
 * asked for room before anything is started there (`session_room`): only it knows what it still clears away.
 */
export async function placeFor(placing: Placing, sessionId: string): Promise<BrokerPlace | null> {
  const session = await findQueued(placing, sessionId);
  if (session === undefined) return null;
  const chosen = await choose(placing, session);
  if ('place' in chosen) return placeOf(chosen.runner_id);
  await noteWait(placing, session, chosen);
  return null;
}

/** The broker of the place has no room, or is about to stop. The session stays in its queue. */
export async function waitForRoom(placing: Placing, sessionId: string, place: BrokerPlace): Promise<void> {
  const session = await findQueued(placing, sessionId);
  if (session === undefined) return;
  const { runner_offline_since } = session;
  await noteWait(placing, session, {
    waits_for: place === 'cloud' ? 'cloud_slot' : 'runner',
    runner_offline_since,
  });
}

/**
 * Starts one queued session at the place that has room for it. The row says `starting`, with its pass, when this is
 * committed, and only then is the broker asked. Null: it waits after all, or somebody else has it.
 */
export async function tryStart(
  placing: Placing,
  sessionId: string,
  roomAt: BrokerPlace,
): Promise<ToOpen | null> {
  const { call, machines, secrets, connected } = placing;
  const org_id = call.orgId ?? '';
  const session = await findQueued(placing, sessionId);
  if (session === undefined) return null;
  const chosen = await choose(placing, session);
  if (!('place' in chosen)) {
    await noteWait(placing, session, chosen);
    return null;
  }
  // Another place is right by now. It is asked for room with the next look.
  if (placeOf(chosen.runner_id) !== roomAt) return null;
  const { profile, runner_id } = chosen;
  const place = placeOf(runner_id);
  const broker = connected.get(place);
  if (broker === undefined) throw new Error(`${place} was chosen and is not connected`);
  const { policy } = await readRunnerPolicy(call.trx);
  const capture = chosen.place === 'cloud' ? await captureFor(call, session) : undefined;
  // A scene is recorded where its demo data is, and nowhere else of the product.
  const allow_list =
    capture === undefined
      ? session.allow_list
      : hostsForTask({ venue_hosts: [], rule: { hosts: [] }, addresses: [capture.address] });
  const pass = await secrets.signPass(
    {
      aud: place,
      org_id,
      session_id: session.id,
      allow_list,
      profile_id: profile?.id ?? null,
    },
    policy.pass_seconds,
  );
  const claims = claimsOf(pass);
  await machines.transition(call, {
    table: 'browser_sessions',
    id: session.id,
    from: ['queued'],
    to: 'starting',
    set: {
      allow_list,
      place: chosen.place,
      runner_id,
      runner_offline_since: chosen.runner_offline_since,
      profile_id: profile?.id ?? null,
      profile_revision: profile?.revision ?? null,
      pass_id: claims.id,
      pass_key_id: claims.key_id,
      pass_expires_at: new Date(claims.exp * 1000),
    },
  });
  // Made here and not at the first step: its key to the session cannot be checked while an operation holds the
  // session's row, and the first step of a write comes just then.
  const recording_id = call.ids.next();
  await call.trx
    .insertInto('recordings')
    .values({
      id: recording_id,
      org_id,
      session_id: session.id,
      place: chosen.place,
      runner_id,
      started_at: call.clock.now(),
    })
    .execute();

  const account =
    session.account_id === null
      ? undefined
      : await call.trx
          .selectFrom('accounts')
          .select(['id', 'code_source'])
          .where('org_id', '=', org_id)
          .where('id', '=', session.account_id)
          .executeTakeFirst();
  const settings = await call.trx
    .selectFrom('org_settings')
    .select('signin_from_vault')
    .where('org_id', '=', org_id)
    .executeTakeFirst();
  const by_platform = settings?.signin_from_vault ?? true;
  const code_source = (account?.code_source ?? 'none') as SessionToOpen['sign_in']['code_source'];
  // A secret that no rule may use for this account stays where nobody can open it (24 section 10.1).
  const usesSeed = code_source === 'authenticator' || code_source === 'both';
  const boxes =
    account !== undefined && by_platform && chosen.place === 'cloud'
      ? (await sealedEntriesForSession(call, account.id)).filter(
          ({ kind }) => kind !== 'totp_seed' || usesSeed,
        )
      : [];
  return {
    place,
    open: {
      session_id: session.id,
      org_id,
      pass,
      kind: session.kind as SessionToOpen['kind'],
      allow_list,
      platform_hosts: [...placing.platform_hosts],
      profile:
        profile === null || account === undefined
          ? null
          : {
              id: profile.id,
              account_id: account.id,
              revision: Number(profile.revision),
              // One that was reset holds nothing until the next write-back, and that is one revision higher.
              exists: Number(profile.revision) > Number(profile.reset_revision),
              signed_in_origins: profile.signed_in_origins,
              file: chosen.place === 'cloud' ? await fileOf(placing, profile, broker) : null,
            },
      start_at: capture?.address ?? (await startsAt(call, session)),
      sign_in: {
        by_platform,
        code_source,
        vault: boxes.map(({ sealed, ...box }) => ({ ...box, sealed: sealed.toString('base64') })),
      },
      recording_id,
      ...(capture === undefined ? {} : { capture }),
      limits: {
        actions_most: sessionLimits.actions_most,
        working_ms: sessionLimits.working_ms,
        no_progress_ms: sessionLimits.no_progress_ms,
      },
    },
  };
}
