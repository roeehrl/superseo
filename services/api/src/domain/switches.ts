/**
 * The rows of `feature_switches`: chapter 25 section 12 and chapter 27 section 18. The groups `switch`,
 * `kill` and `abuse` of the admin registry all set them here, so that each change is an audit row that
 * `switch.history` can read, and an event.
 */
import {
  type FeatureSwitch,
  type FeatureSwitchKey,
  featureSwitch,
  featureSwitches,
  refuse,
} from '@superseo/api-contract/ops';
import type { ReadContext, WriteContext } from '../context.ts';

export interface SwitchState {
  key: FeatureSwitchKey;
  name: string;
  does: string;
  on_means: 'stopped' | 'allowed';
  org_id: string | null;
  org_name: string | null;
  mailbox_id: string | null;
  is_on: boolean;
  hard_off: boolean;
  reason: string;
  set_by: string | null;
  set_at: Date | null;
}

/** `hard_off`: the configuration stops the same thing, whatever the row says. */
function hardOff(ctx: ReadContext, entry: FeatureSwitch): boolean {
  if (entry.hard_form === undefined) return false;
  return !{ MCP: ctx.hard.mcp, OUTBOUND: ctx.hard.outbound, AGENTS: ctx.hard.agents }[entry.hard_form];
}

interface Place {
  readonly orgId?: string | null | undefined;
  readonly mailboxId?: string | null | undefined;
}

/**
 * The switches as they stand. For one organization: the switches for everyone, and its own, set or not.
 * Without one: the switches for everyone, and each that was set for an organization.
 */
export async function readSwitchStates(
  ctx: ReadContext,
  keys: readonly FeatureSwitchKey[],
  orgId?: string,
): Promise<SwitchState[]> {
  const { scopeOrgIds } = ctx;
  const rows = await ctx.trx
    .selectFrom('feature_switches as own')
    .leftJoin('organizations', 'organizations.id', 'own.org_id')
    .leftJoin('platform_staff', 'platform_staff.identity_id', 'own.set_by')
    .select([
      'own.key',
      'own.org_id',
      'own.mailbox_id',
      'own.is_on',
      'own.reason',
      'own.set_at',
      'organizations.name as org_name',
      'platform_staff.email as set_by',
    ])
    .where('own.key', 'in', [...keys])
    .$if(orgId !== undefined, (query) =>
      query.where((eb) => eb.or([eb('own.org_id', 'is', null), eb('own.org_id', '=', orgId ?? null)])),
    )
    .$if(scopeOrgIds !== null, (query) =>
      query.where((eb) =>
        eb.or([eb('own.org_id', 'is', null), eb('own.org_id', 'in', [...(scopeOrgIds ?? [])])]),
      ),
    )
    .orderBy('organizations.name')
    .orderBy('own.org_id')
    .execute();
  const named =
    orgId === undefined
      ? undefined
      : await ctx.trx.selectFrom('organizations').select('name').where('id', '=', orgId).executeTakeFirst();

  return keys.flatMap((key) => {
    const entry = featureSwitch(key);
    const fixed = {
      key,
      name: entry.name,
      does: entry.does,
      on_means: entry.on_means,
      hard_off: hardOff(ctx, entry),
    };
    const set = rows.filter((row) => row.key === key);
    const never = (org: { org_id: string | null; org_name: string | null }): SwitchState => ({
      ...fixed,
      ...org,
      mailbox_id: null,
      is_on: false,
      reason: '',
      set_by: null,
      set_at: null,
    });
    const states: SwitchState[] = set.map((row) => ({
      ...fixed,
      org_id: row.org_id,
      org_name: row.org_name,
      mailbox_id: row.mailbox_id,
      is_on: row.is_on,
      reason: row.reason,
      set_by: row.set_by,
      set_at: row.set_at,
    }));
    const forEveryone = entry.for === 'everyone' || entry.for === 'either';
    if (forEveryone && !set.some((row) => row.org_id === null)) {
      states.unshift(never({ org_id: null, org_name: null }));
    }
    const forOne = entry.for === 'organization' || entry.for === 'either';
    if (orgId !== undefined && forOne && !set.some((row) => row.org_id === orgId)) {
      states.push(never({ org_id: orgId, org_name: named?.name ?? null }));
    }
    return states;
  });
}

/** Refuses a switch with the wrong kind of place: one for everyone takes no organization. */
export function checkPlace(key: FeatureSwitchKey, place: Place): void {
  const entry = featureSwitch(key);
  const named = typeof place.orgId === 'string';
  if (entry.for === 'everyone' && named) throw refuse.invalid('org_id', `${key} holds for everyone.`);
  if ((entry.for === 'organization' || entry.for === 'mailbox') && !named) {
    throw refuse.invalid('org_id', `${key} is for one organization. Name it.`);
  }
  if ((entry.for === 'mailbox') !== (typeof place.mailboxId === 'string')) {
    throw refuse.invalid(
      'mailbox_id',
      entry.for === 'mailbox' ? 'Name the mailbox.' : `${key} takes no mailbox.`,
    );
  }
}

/** One sentence for `needs_confirm`. */
export async function sayChange(ctx: ReadContext, key: FeatureSwitchKey, place: Place, isOn: boolean) {
  checkPlace(key, place);
  const entry = featureSwitch(key);
  const [state] = (await readSwitchStates(ctx, [key], place.orgId ?? undefined)).filter(
    (row) => row.org_id === (place.orgId ?? null) && row.mailbox_id === (place.mailboxId ?? null),
  );
  const whom =
    typeof place.orgId === 'string' ? (state?.org_name ?? 'one organization') : 'every organization';
  const already = (state?.is_on ?? false) === isOn ? ' It is so already.' : '';
  const what = isOn ? `${entry.does}.` : `${entry.name} would be off again.`;
  return { what: `For ${whom}: ${what}${already}` };
}

/**
 * Turns one switch, with its audit row, and the event `pause.started` or `pause.ended` where the switch
 * stops work. A switch for one organization writes the event in that organization. One for everyone writes
 * it as an event of the platform, which the worker passes on to every organization.
 */
export async function setSwitch(
  ctx: WriteContext,
  change: { key: FeatureSwitchKey; isOn: boolean; reason: string } & Place,
): Promise<SwitchState> {
  const { key, isOn, reason } = change;
  const orgId = change.orgId ?? null;
  const mailboxId = change.mailboxId ?? null;
  checkPlace(key, { orgId, mailboxId });
  const entry = featureSwitch(key);
  const before = await ctx.trx
    .selectFrom('feature_switches')
    .select(['id', 'is_on'])
    .where('key', '=', key)
    .where('org_id', orgId === null ? 'is' : '=', orgId)
    .where('mailbox_id', mailboxId === null ? 'is' : '=', mailboxId)
    .forUpdate()
    .executeTakeFirst();
  const values = { is_on: isOn, reason, set_by: ctx.who.identity_id, set_at: ctx.now };
  // Who set it, when and why stays with the call that changed it.
  const { id } =
    before?.is_on === isOn
      ? before
      : await ctx.trx
          .insertInto('feature_switches')
          .values({ key, org_id: orgId, mailbox_id: mailboxId, ...values })
          .onConflict((conflict) => conflict.columns(['key', 'org_id', 'mailbox_id']).doUpdateSet(values))
          .returning('id')
          .executeTakeFirstOrThrow();
  const was = before?.is_on ?? false;

  ctx.record({ kind: 'feature_switch', id, name: entry.name });
  ctx.audit({ reason, details: { key, before: was, after: isOn, mailbox_id: mailboxId } });
  if (was === isOn) ctx.unchanged();
  else if (entry.stops !== null) {
    await ctx.emit({
      name: isOn ? 'pause.started' : 'pause.ended',
      record: { kind: 'feature_switch', id },
      params: { paused: 'platform', kind_of_work: entry.stops },
    });
  }
  const states = await readSwitchStates(ctx, [key], orgId ?? undefined);
  const now = states.find((row) => row.org_id === orgId && row.mailbox_id === mailboxId);
  if (now === undefined) throw new Error('The switch was not kept');
  return now;
}

export const switchKeys = featureSwitches.map((entry) => entry.key);
