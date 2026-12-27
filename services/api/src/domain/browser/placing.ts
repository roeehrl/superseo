/**
 * Where a queued session runs, and starting it there. Chapter 04 section 7.1 and chapter 21 section 14.1: the
 * runner first and the cloud profile as the second place, by the account's `runs_on`. The account's lock holds
 * across both, and the cloud broker has two slots for everybody.
 */
import { randomBytes } from 'node:crypto';
import { sessionPlace } from '@superseo/api-contract/manifest/machines/browser_session';
import type { MachinePort, PortCall } from '@superseo/api-contract/ports';
import { type SessionToOpen, sealBox, sessionLimits } from '@superseo/browser-protocol';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import type { Switches } from '../../pipeline/switches.ts';
import { type RunnerPolicyRow, readRunnerPolicy } from '../fleet/policy.ts';
import { noWork, type RunnerRelease, readRunnerReleases } from '../fleet/versions.ts';
import type { Secrets } from '../secrets/secrets.ts';
import { sealedEntriesForSession } from '../secrets/vault.ts';
import type { BrokerEntry, BrokerPlace } from './brokers.ts';
import { placeOf } from './brokers.ts';
import { effectiveRunsOn, type WaitsFor } from './places.ts';
import type { SessionRow } from './records.ts';

export interface Placing {
  readonly call: PortCall<Trx>;
  readonly machines: MachinePort<Trx>;
  readonly secrets: Secrets;
  readonly switches: Switches;
  readonly platform_hosts: readonly string[];
  /** The brokers that are connected now, for this organization. */
  readonly connected: ReadonlyMap<BrokerPlace, BrokerEntry>;
}

type Chosen =
  | {
      readonly place: 'cloud' | 'runner';
      readonly runner_id: string | null;
      readonly profile: ProfileOf | null;
      readonly runner_offline_since: Date | null;
    }
  | { readonly waits_for: WaitsFor | null; readonly runner_offline_since: Date | null };

const cloudSlots = 2;
const minute = 60_000;

async function profilesOf(call: PortCall<Trx>, accountId: string) {
  return call.trx
    .selectFrom('browser_profiles as profile')
    .leftJoin('runners as runner', (join) =>
      join.onRef('runner.id', '=', 'profile.runner_id').onRef('runner.org_id', '=', 'profile.org_id'),
    )
    .select([
      'profile.id',
      'profile.place',
      'profile.runner_id',
      'profile.state as profile_state',
      'profile.revision',
      'profile.reset_revision',
      'profile.signed_in_at',
      'profile.signed_in_origins',
      'profile.file_key',
      'profile.wrapped_key',
      'runner.state',
      'runner.refused_at',
      'runner.refused_reason',
      'runner.version',
      'runner.update_channel',
      'runner.online_since',
      'runner.offline_since',
    ])
    .where('profile.org_id', '=', call.orgId ?? '')
    .where('profile.account_id', '=', accountId)
    .orderBy('profile.last_used_at', (order) => order.desc().nullsLast())
    .orderBy('profile.id')
    .execute();
}
type ProfileOf = Awaited<ReturnType<typeof profilesOf>>[number];

interface Fleet {
  readonly policy: RunnerPolicyRow['policy'];
  readonly releases: readonly RunnerRelease[];
}

const waits = (waits_for: WaitsFor | null, since: Date | null = null): Chosen => ({
  waits_for,
  runner_offline_since: since,
});

/** Whether the runner of a profile is connected and gets work. */
function canRun(placing: Placing, profile: ProfileOf, { policy, releases }: Fleet): boolean {
  const { state, runner_id, refused_at, refused_reason, version, update_channel, online_since } = profile;
  if (runner_id === null || state === null || online_since === null) return false;
  const standing = { state, refused_at, refused_reason, version, update_channel: update_channel ?? 'stable' };
  return (
    placing.connected.has(placeOf(runner_id)) &&
    noWork(standing, policy, releases, placing.call.clock.now()) === null
  );
}

async function takeCloudSlot({ call, connected }: Placing): Promise<boolean> {
  if (!connected.has('cloud')) return false;
  const { rows } = await sql<{ used: number }>`select app.lock_cloud_slots() as used`.execute(call.trx);
  return (rows[0]?.used ?? cloudSlots) < cloudSlots;
}

async function choose(placing: Placing, session: SessionRow): Promise<Chosen> {
  const { call, switches } = placing;
  const now = call.clock.now();
  if (switches.on.has('kill.browser')) return waits('switch');
  if (session.start_after !== null && session.start_after > now) return waits('start_after');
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
  const profiles = await profilesOf(call, session.account_id);
  const fleet = {
    policy: (await readRunnerPolicy(call.trx)).policy,
    releases: await readRunnerReleases(call.trx),
  };
  const onRunner = (profile: ProfileOf): Chosen => ({
    place: 'runner',
    runner_id: profile.runner_id,
    profile,
    runner_offline_since: null,
  });

  if (session.kind === 'sign_in') {
    // The person named the place, and the profile is made there and in no other.
    const profile = profiles.find(({ id }) => id === session.profile_id);
    if (profile === undefined) return waits(null);
    if (profile.place === 'cloud') return inCloud(profile);
    return canRun(placing, profile, fleet) ? onRunner(profile) : waits('runner', profile.offline_since);
  }

  const account = await call.trx
    .selectFrom('accounts')
    .select('runs_on')
    .where('org_id', '=', call.orgId ?? '')
    .where('id', '=', session.account_id)
    .executeTakeFirstOrThrow();
  const ready = profiles.filter(({ profile_state }) => profile_state === 'ready');
  const cloud = ready.find(({ place }) => place === 'cloud') ?? null;
  const runners = ready.filter(({ place, state }) => place === 'runner' && state === 'enrolled');
  const cloudIsOn = switches.on.has('cloud_signed_in');
  const rule = sessionPlace(effectiveRunsOn(account.runs_on, cloudIsOn));
  const usesRunners = rule.runner_online.order[0] === 'runner';
  const online = usesRunners ? runners.find((profile) => canRun(placing, profile, fleet)) : undefined;
  if (online !== undefined) return onRunner(online);

  const mayUseCloud = [...rule.runner_online.order, ...rule.runner_offline.order].includes('cloud');
  if (!usesRunners || runners.length === 0) {
    // It was opened while the switch was on, and is signed in nowhere else.
    if (cloud !== null && !cloudIsOn && account.runs_on !== 'runner_only') return waits('switch');
    // With no sign-in in any place that it may use, a person signs in first: the task for that is there.
    return cloud !== null && mayUseCloud ? inCloud(cloud) : waits(null);
  }
  // One that was never heard of has been away for longer than any wait.
  const last = Math.max(
    ...runners.map(({ offline_since, online_since }) =>
      online_since !== null ? now.getTime() : (offline_since?.getTime() ?? 0),
    ),
  );
  const since = last === 0 ? null : new Date(last);
  const isAway = now.getTime() - last >= fleet.policy.cloud_after_minutes * minute;
  if (isAway && cloud !== null && mayUseCloud && rule.runner_offline.order[0] === 'cloud') {
    return inCloud(cloud, since);
  }
  return waits('runner', since);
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

/**
 * Starts one queued session, or notes what it waits for. The row says `starting`, with its pass, when this is
 * committed, and only then is the broker asked. Null: it still waits, or somebody else has it.
 */
export async function tryStart(placing: Placing, sessionId: string): Promise<ToOpen | null> {
  const { call, machines, secrets, connected } = placing;
  const org_id = call.orgId ?? '';
  const session = await call.trx
    .selectFrom('browser_sessions')
    .selectAll()
    .where('org_id', '=', org_id)
    .where('id', '=', sessionId)
    .where('state', '=', 'queued')
    .forUpdate()
    .skipLocked()
    .executeTakeFirst();
  if (session === undefined) return null;
  const chosen = await choose(placing, session);
  if (!('place' in chosen)) {
    const { waits_for, runner_offline_since } = chosen;
    const isSame =
      session.waits_for === waits_for &&
      session.runner_offline_since?.getTime() === runner_offline_since?.getTime();
    if (!isSame) {
      await call.trx
        .updateTable('browser_sessions')
        .set({ waits_for, runner_offline_since })
        .where('org_id', '=', org_id)
        .where('id', '=', session.id)
        .execute();
    }
    return null;
  }
  const { profile, runner_id } = chosen;
  const place = placeOf(runner_id);
  const broker = connected.get(place);
  if (broker === undefined) throw new Error(`${place} was chosen and is not connected`);
  const { policy } = await readRunnerPolicy(call.trx);
  const pass = await secrets.signPass(
    {
      aud: place,
      org_id,
      session_id: session.id,
      allow_list: session.allow_list,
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
      allow_list: session.allow_list,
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
      start_at: await startsAt(call, session),
      sign_in: {
        by_platform,
        code_source,
        vault: boxes.map(({ sealed, ...box }) => ({ ...box, sealed: sealed.toString('base64') })),
      },
      recording_id,
      limits: {
        actions_most: sessionLimits.actions_most,
        working_ms: sessionLimits.working_ms,
        no_progress_ms: sessionLimits.no_progress_ms,
      },
    },
  };
}
