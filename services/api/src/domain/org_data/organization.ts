/** The organization as `org.get` shows it, with its two pauses and the stops of the platform over it. */
import { askSupport, type FeatureSwitch, featureSwitches, refuse } from '@superseo/api-contract/ops';
import type { platformStopSchema } from '@superseo/api-contract/ops/main/org';
import type { OrgSettings, Trx } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import type { z } from 'zod';
import { actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';

export type OwnPause = 'agents' | 'outbound';

type PauseRow = Pick<
  Selectable<OrgSettings>,
  | 'agents_paused'
  | 'agents_paused_at'
  | 'agents_paused_by'
  | 'agents_paused_via_login_id'
  | 'outbound_paused'
  | 'outbound_paused_at'
  | 'outbound_paused_by'
  | 'outbound_paused_via_login_id'
>;

/** `lock`: for a change, which has to see the pause as it is and keep it so until it is done. */
export async function readPauses(ctx: ReadContext, lock = false): Promise<PauseRow> {
  const query = ctx.trx
    .selectFrom('org_settings')
    .select([
      'agents_paused',
      'agents_paused_at',
      'agents_paused_by',
      'agents_paused_via_login_id',
      'outbound_paused',
      'outbound_paused_at',
      'outbound_paused_by',
      'outbound_paused_via_login_id',
    ])
    .where('org_id', '=', ctx.orgId);
  return (lock ? query.forUpdate() : query).executeTakeFirstOrThrow();
}

export async function showPauses(ctx: ReadContext, row: PauseRow) {
  const refs = {
    agents: { by: row.agents_paused_by, via: row.agents_paused_via_login_id },
    outbound: { by: row.outbound_paused_by, via: row.outbound_paused_via_login_id },
  };
  const named = await actorsOf(ctx, Object.values(refs));
  return {
    agents: { is_on: row.agents_paused, changed_by: named(refs.agents), changed_at: row.agents_paused_at },
    outbound: {
      is_on: row.outbound_paused,
      changed_by: named(refs.outbound),
      changed_at: row.outbound_paused_at,
    },
  };
}

type Stopped = z.infer<typeof platformStopSchema>['stops'];

/** In the words of the customer: the name of a switch is that of an operation of the platform's own team. */
const stopWords: Readonly<Record<Stopped, string>> = {
  outbound: 'Every email, post and browser write is stopped by the platform.',
  agents: 'The agents of this organization are stopped by the platform.',
  browser: 'New browser sessions are stopped by the platform.',
  changes: 'SuperSEO is read only for now.',
  connector_calls: 'Calls through a connector are stopped for now.',
  everything: 'This organization is suspended.',
};

/** What the platform stops for this organization now, by its switches and by its configuration. */
export async function platformStops(ctx: ReadContext) {
  const { hard } = ctx;
  const stopping = (featureSwitches as readonly FeatureSwitch[]).filter(
    ({ on_means, stops }) => on_means === 'stopped' && stops !== null,
  );
  const rows = await ctx.trx
    .selectFrom('feature_switches')
    .select(['key', 'mailbox_id', 'set_at'])
    .where('is_on', '=', true)
    .where(
      'key',
      'in',
      stopping.map(({ key }) => key),
    )
    .where((eb) => eb.or([eb('org_id', 'is', null), eb('org_id', '=', ctx.orgId)]))
    .orderBy('set_at')
    .orderBy('key')
    .execute();
  const stop = (stops: Stopped, mailbox_id: string | null, since: Date | null) => ({
    stops,
    what: `${mailbox_id === null ? stopWords[stops] : 'Sending from one mailbox is stopped by the platform.'} ${askSupport}`,
    mailbox_id,
    since,
  });
  const found = rows.flatMap(({ key, mailbox_id, set_at }) => {
    const stops = stopping.find((entry) => entry.key === key)?.stops ?? null;
    return stops === null ? [] : [stop(stops, mailbox_id, set_at)];
  });
  const fixed: [boolean, Stopped][] = [
    [hard.outbound, 'outbound'],
    [hard.agents, 'agents'],
    [hard.mcp, 'connector_calls'],
  ];
  for (const [isOpen, stops] of fixed) {
    if (!isOpen && !found.some((row) => row.stops === stops && row.mailbox_id === null)) {
      found.push(stop(stops, null, null));
    }
  }
  return found;
}

export async function showOrganization(ctx: ReadContext) {
  const { id, ...organization } = await ctx.trx
    .selectFrom('organizations')
    .select(['id', 'name', 'plan', 'time_zone', 'default_language', 'other_languages', 'created_at'])
    .where('id', '=', ctx.orgId)
    .executeTakeFirstOrThrow();
  return {
    org_id: id,
    ...organization,
    pauses: await showPauses(ctx, await readPauses(ctx)),
    platform_stops: await platformStops(ctx),
  };
}

/**
 * The time zone of this name as the database writes it, or null. The database and the program both reckon days
 * by it, so both have to know it. An offset such as "+05:00" is no name: the program takes it as it stands, and
 * the database reads it with the opposite sign or not at all.
 */
export async function knownTimeZone(trx: Trx, name: string): Promise<string | null> {
  if (!/^[a-z]/i.test(name)) return null;
  try {
    new Intl.DateTimeFormat('en', { timeZone: name });
  } catch {
    return null;
  }
  const { rows } = await sql<{ name: string }>`
    select name from pg_timezone_names where lower(name) = lower(${name}) limit 1`.execute(trx);
  return rows[0]?.name ?? null;
}

/** Answers the name to keep, and refuses what is no time zone. */
export async function checkTimeZone(trx: Trx, name: string): Promise<string> {
  const known = await knownTimeZone(trx, name);
  if (known === null) {
    throw refuse.invalid('time_zone', 'The name of a time zone, such as "Europe/Berlin".');
  }
  return known;
}
