/**
 * Keeping the organization's copy of its NimerPay customer state (`organizations.billing_state`) in sync with
 * signed events and readings (D47, plan §3.2–3.3).
 *
 * Every plan assignment by the main role follows from this copy alone (`app.assign_plan`). `keepCustomer` and
 * `dropCustomer` are idempotent: each step compares with what is held, an equal `version` still re-evaluates
 * `heldPlan` against the clock and saved plans, and a hub event is emitted only when meaningful state changed.
 */
import { planKeySchema } from '@superseo/api-contract/ops/main/billing';
import type { PortCall } from '@superseo/api-contract/ports';
import { type JsonObject, json, type Trx } from '@superseo/db';
import { sql } from 'kysely';
import { writeEvent } from '../../hub/write.ts';
import { canonicalJson } from '../../pipeline/canonical.ts';
import { namedBy } from '../../pipeline/who.ts';
import {
  type BillingChange,
  type BillingState,
  type BillingSystem,
  billingChangeSchema,
  billingStateSchema,
  heldPlan,
  planGrantsOf,
} from './billing-shapes.ts';
import { dayInZone, sellerZone } from './payments.ts';
import { assignPlan } from './plans.ts';

const runningStates: ReadonlySet<string> = new Set(['trialing', 'active', 'past_due', 'paused']);
const isRunning = (state: string): boolean => runningStates.has(state);

/** What a job or the webhook plugin passes into `keepCustomer` / `dropCustomer`. */
export type BillingStateCall = Pick<PortCall<Trx>, 'trx' | 'orgId' | 'clock' | 'caller' | 'enqueue'>;

/** The customer state as produced by both `customer.state_changed` and the `customer` read. */
export interface CustomerStateInput {
  readonly environment: BillingSystem;
  readonly customer_id: string;
  readonly version: number;
  readonly access_until: string | null;
  readonly subscription: {
    readonly id: string;
    readonly item_key: string;
    readonly interval: 'month' | 'year' | null;
    readonly state: 'trialing' | 'active' | 'past_due' | 'paused' | 'canceled' | 'ended';
    readonly period_start: string;
    readonly period_end: string;
    readonly renews_at: string | null;
    readonly access_until: string | null;
    readonly cancel_at_period_end: boolean;
    readonly resumes_at: string | null;
    readonly ended_at: string | null;
    readonly ended_reason: string | null;
  } | null;
  readonly grants: readonly {
    readonly id: string;
    readonly kind: string;
    readonly details: Readonly<Record<string, unknown>>;
    readonly expires_at: string | null;
    readonly issued_at: string;
    readonly source: Readonly<Record<string, unknown>>;
    readonly trial?: boolean | undefined;
  }[];
}

export type UnsavedPlanReason = 'missing' | 'invalid_key';

export interface KeepCustomerResult {
  readonly taken: boolean;
  readonly unsaved: string | null;
  readonly unsaved_reason: UnsavedPlanReason | null;
}

export type DropCustomerInput =
  | {
      readonly from: 'event';
      readonly environment: BillingSystem;
      readonly customer_id: string;
    }
  | {
      readonly from: 'read';
      readonly environment: BillingSystem;
      /** What was held before the read call, so a late 404 does not drop a customer kept meanwhile. */
      readonly expected: {
        readonly customer_id: string | null;
        readonly version: number | null;
      };
    };

/** Human-readable failure text for `billing.read` when a paid plan is not usable in SuperSEO. */
export function unsavedPlanMessage(key: string, reason: UnsavedPlanReason = 'missing'): string {
  if (reason === 'invalid_key') {
    return `NimerPay sells the plan "${key}", and its key cannot be saved in the admin app (plan keys use lowercase letters, digits, and underscores, starting with a letter, at most 40 characters). Change the key at NimerPay.`;
  }
  return `NimerPay sells the plan "${key}", and it is not saved in the admin app.`;
}

function orgOf({ orgId }: BillingStateCall): string {
  if (orgId === null) throw new Error('The paid plan is that of an organization');
  return orgId;
}

async function lockOrg(call: BillingStateCall) {
  const orgId = orgOf(call);
  const { rows } = await sql<{
    id: string;
    name: string;
    plan: string;
    time_zone: string;
    billing_ref: string | null;
    billing_state: unknown;
    billing_change: unknown;
    ends_on: string | null;
  }>`
    select id, name, plan, time_zone, billing_ref, billing_state, billing_change, plan_ends_on::text as ends_on
    from organizations where id = ${orgId} for update`.execute(call.trx);
  const [row] = rows;
  if (row === undefined) throw new Error('The organization of the job is not there');
  return {
    ...row,
    billing_state: billingStateSchema.nullable().parse(row.billing_state),
    billing_change: billingChangeSchema.nullable().parse(row.billing_change),
  };
}

/** Strips volatility (`version`, `kept_at`, `more.read_at`, `more.of_version`) before comparing two copies. */
function comparableState(state: BillingState | null): unknown {
  if (state === null) return null;
  const { version: _v, kept_at: _k, more, ...rest } = state;
  if (more === null) return { ...rest, more: null };
  const { read_at: _r, of_version: _ov, ...moreRest } = more;
  return { ...rest, more: moreRest };
}

function enqueueRead(call: BillingStateCall, orgId: string) {
  return call.enqueue({
    kind: 'billing.read',
    payload: { org_id: orgId },
    key: `billing.read:${orgId}`,
  });
}

function emitBillingEvent(call: BillingStateCall, orgId: string, name: string) {
  return writeEvent(
    {
      trx: call.trx,
      caller: call.caller,
      operation: null,
      orgId,
      jobs: {
        add: (_trx, { kind, payload, run_at, key, queue }) =>
          call.enqueue({
            kind,
            payload,
            ...(run_at == null ? {} : { run_at }),
            ...(key == null ? {} : { key }),
            ...(queue == null ? {} : { queue }),
          }),
      },
    },
    { name, record: { kind: 'organization', id: orgId } },
  );
}

async function auditPlan(
  call: BillingStateCall,
  org: { readonly id: string; readonly name: string },
  operation: 'billing.plan_change' | 'billing.cancel',
  details: Readonly<Record<string, unknown>>,
): Promise<void> {
  await call.trx
    .insertInto('audit_log')
    .values({
      org_id: org.id,
      operation,
      effect: 'WRITE',
      record_kind: 'organization',
      record_id: org.id,
      record_name: org.name,
      product_id: null,
      channel: null,
      ...namedBy(call.caller),
      outcome: 'ok',
      details: json(details as JsonObject),
    })
    .execute();
}

function isChangeSettled(change: BillingChange, sub: BillingState['subscription']): boolean {
  if (change.does === 'pay') {
    return (
      change.to !== null &&
      sub !== null &&
      isRunning(sub.state) &&
      sub.item_key === change.to.key &&
      sub.per === change.to.per
    );
  }
  if (change.does === 'end') {
    return sub === null || sub.cancel_at_period_end || !isRunning(sub.state);
  }
  return sub !== null && isRunning(sub.state) && !sub.cancel_at_period_end;
}

/**
 * Keeps a customer state from either `customer.state_changed` (`from: 'event'`) or a `customer` read (`from: 'read'`).
 * Runs inside the caller's transaction and locks the organization row.
 */
export async function keepCustomer(
  call: BillingStateCall,
  state: CustomerStateInput,
  from: 'event' | 'read',
  more?: BillingState['more'],
): Promise<KeepCustomerResult> {
  const row = await lockOrg(call);
  const orgId = row.id;
  const held = row.billing_state;
  const change = row.billing_change;
  const now = call.clock.now();
  let applied = held?.applied ?? null;

  // Step 3: same system and same customer id. `deleted` stops events only so a reading can lift it.
  if (held !== null && state.environment === held.environment && state.customer_id === held.customer_id) {
    if (from === 'event' && held.deleted) {
      return { taken: false, unsaved: null, unsaved_reason: null };
    }
    if (state.version < held.version) {
      return { taken: false, unsaved: null, unsaved_reason: null };
    }
  }

  // Step 4: same system and another customer id.
  if (held !== null && state.environment === held.environment && state.customer_id !== held.customer_id) {
    if (from === 'event') {
      await enqueueRead(call, orgId);
      return { taken: false, unsaved: null, unsaved_reason: null };
    }
  }

  // Step 5: compute heldPlan by the clock and persist billing_state first (for app.assign_plan).
  const grants = planGrantsOf(state.grants);
  const sub: BillingState['subscription'] =
    state.subscription === null
      ? null
      : {
          id: state.subscription.id,
          item_key: state.subscription.item_key,
          per: state.subscription.interval,
          state: state.subscription.state,
          period_start: state.subscription.period_start,
          period_end: state.subscription.period_end,
          renews_at: state.subscription.renews_at,
          access_until: state.subscription.access_until,
          cancel_at_period_end: state.subscription.cancel_at_period_end,
          resumes_at: state.subscription.resumes_at,
          ended_at: state.subscription.ended_at,
          ended_reason: state.subscription.ended_reason,
        };
  const gives = heldPlan({ subscription: sub, grants }, now);
  const keptMore =
    from === 'read'
      ? (more ?? null)
      : held !== null && held.environment === state.environment && held.customer_id === state.customer_id
        ? held.more
        : null;

  let next = billingStateSchema.parse({
    environment: state.environment,
    customer_id: state.customer_id,
    version: state.version,
    deleted: false,
    gives,
    applied,
    access_until: state.access_until,
    subscription: sub,
    grants,
    kept_at: now.toISOString(),
    more: keptMore,
  });

  const zone = sellerZone(keptMore?.seller ?? null, row.time_zone);
  const endsOn = sub?.cancel_at_period_end && isRunning(sub.state) ? dayInZone(sub.period_end, zone) : null;

  // Step 8: clear billing_change once the provider's state matches what was approved, or when a `to_pay` came from the other environment.
  const staleEnvChange =
    change !== null &&
    change.does === 'pay' &&
    change.environment !== undefined &&
    change.environment !== state.environment;
  const nextChange = change !== null && (isChangeSettled(change, sub) || staleEnvChange) ? null : change;

  await call.trx
    .updateTable('organizations')
    .set({
      billing_ref: state.customer_id,
      billing_state: json(next as unknown as JsonObject),
      billing_change: nextChange === null ? null : json(nextChange as unknown as JsonObject),
      plan_ends_on: endsOn,
    })
    .where('id', '=', orgId)
    .execute();

  // Step 6: verify that `gives` is a valid, saved plan before assigning.
  let unsaved: string | null = null;
  let unsavedReason: UnsavedPlanReason | null = null;
  if (gives !== null) {
    if (!planKeySchema.safeParse(gives).success) {
      unsaved = gives;
      unsavedReason = 'invalid_key';
    } else {
      const saved = await call.trx
        .selectFrom('platform_settings')
        .select('key')
        .where('key', '=', `plan.${gives}`)
        .executeTakeFirst();
      if (saved === undefined) {
        unsaved = gives;
        unsavedReason = 'missing';
      }
    }
  }

  // Step 7: apply plan assignment when `gives` differs from `applied` and the plan is saved.
  let hubKind: 'none' | 'plan_change' | 'cancel' = 'none';
  if (unsaved === null && gives !== applied) {
    if (gives !== null) {
      await assignPlan(call, gives);
      await auditPlan(call, row, 'billing.plan_change', { before: row.plan, after: gives });
      applied = gives;
      hubKind = 'plan_change';
    } else {
      if (row.plan === applied) {
        await assignPlan(call, 'internal');
        const endedOn = row.ends_on ?? (sub?.ended_at != null ? dayInZone(sub.ended_at, zone) : null);
        await auditPlan(call, row, 'billing.cancel', {
          before: row.plan,
          after: 'internal',
          ended_on: endedOn,
          why: sub?.ended_reason ?? null,
        });
        hubKind = 'cancel';
      }
      applied = null;
    }
    next = { ...next, applied };
    await call.trx
      .updateTable('organizations')
      .set({ billing_state: json(next as unknown as JsonObject) })
      .where('id', '=', orgId)
      .execute();
  }

  // Step 9: schedule billing.period_end at access_until (falling back to subscription.access_until) whenever access ends in the future.
  const accessUntil = next.access_until ?? next.subscription?.access_until ?? null;
  if (gives !== null && accessUntil !== null && Date.parse(accessUntil) > now.getTime()) {
    await call.enqueue({
      kind: 'billing.period_end',
      payload: { org_id: orgId },
      key: `billing.period_end:${orgId}`,
      run_at: new Date(accessUntil),
    });
  }

  // Step 10: an event carries no `more`; read it once.
  if (from === 'event') {
    await enqueueRead(call, orgId);
  }

  // Step 11: notify open pages only when meaningful state or billing_change actually changed.
  const stateChanged = canonicalJson(comparableState(held)) !== canonicalJson(comparableState(next));
  const changeChanged = canonicalJson(change) !== canonicalJson(nextChange);
  if (stateChanged || changeChanged) {
    const wasEnding = held?.subscription?.cancel_at_period_end ?? false;
    const isEndingNow = next.subscription?.cancel_at_period_end ?? false;
    const hubName =
      hubKind === 'plan_change'
        ? 'billing.plan_change'
        : hubKind === 'cancel' || (!wasEnding && isEndingNow)
          ? 'billing.cancel'
          : 'billing.portal_open';
    await emitBillingEvent(call, orgId, hubName);
  }

  return { taken: true, unsaved, unsaved_reason: unsavedReason };
}

/**
 * Marks a customer as deleted (`customer.deleted` event or a 404 from `billing.read`).
 *
 * - From an event: acts only when `environment` and `customer_id` match the held copy; otherwise leaves the state
 *   untouched and queues `billing.read`.
 * - From a read (404): never drops a live copy on a sandbox answer, and drops only when the held `customer_id` and
 *   `version` still match what was seen before the call.
 */
export async function dropCustomer(
  call: BillingStateCall,
  input: DropCustomerInput,
): Promise<{ readonly dropped: boolean }> {
  const row = await lockOrg(call);
  const orgId = row.id;
  const held = row.billing_state;

  if (input.from === 'event') {
    if (held === null || held.environment !== input.environment || held.customer_id !== input.customer_id) {
      await enqueueRead(call, orgId);
      return { dropped: false };
    }
    if (held.deleted) {
      return { dropped: false };
    }
  } else {
    if (held === null) {
      if (row.billing_ref !== null && input.expected.customer_id === null) {
        await call.trx
          .updateTable('organizations')
          .set({ billing_ref: null })
          .where('id', '=', orgId)
          .execute();
      }
      return { dropped: false };
    }
    // Never let a sandbox 404 drop a live customer copy.
    if (held.environment === 'live' && input.environment === 'sandbox') {
      return { dropped: false };
    }
    // A late 404 must not drop a customer state that was updated while the call was in flight.
    if (held.customer_id !== input.expected.customer_id || held.version !== input.expected.version) {
      return { dropped: false };
    }
    if (held.deleted && row.billing_ref !== held.customer_id && row.billing_change === null) {
      return { dropped: false };
    }
  }

  const now = call.clock.now();
  let next: BillingState = billingStateSchema.parse({
    ...held,
    deleted: true,
    gives: null,
    kept_at: now.toISOString(),
  });
  const clearsRef = row.billing_ref === held.customer_id;

  await call.trx
    .updateTable('organizations')
    .set({
      billing_state: json(next as unknown as JsonObject),
      billing_change: null,
      plan_ends_on: null,
      ...(clearsRef ? { billing_ref: null, billing_contact: null } : {}),
    })
    .where('id', '=', orgId)
    .execute();

  let endedPlan = false;
  if (held.applied !== null) {
    if (row.plan === held.applied) {
      await assignPlan(call, 'internal');
      await auditPlan(call, row, 'billing.cancel', {
        before: row.plan,
        after: 'internal',
        ended_on: row.ends_on,
        why: 'customer_deleted',
      });
      endedPlan = true;
    }
    next = { ...next, applied: null };
    await call.trx
      .updateTable('organizations')
      .set({ billing_state: json(next as unknown as JsonObject) })
      .where('id', '=', orgId)
      .execute();
  }

  const stateChanged = canonicalJson(comparableState(held)) !== canonicalJson(comparableState(next));
  const changeChanged = row.billing_change !== null;
  if (stateChanged || changeChanged || clearsRef) {
    await emitBillingEvent(call, orgId, endedPlan ? 'billing.cancel' : 'billing.portal_open');
  }

  return { dropped: true };
}
