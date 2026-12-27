/** The webhooks of an organization as the screen `Data` shows them. Chapter 01 section 8, chapter 18b section 3.5. */
import { eventKeptDays } from '@superseo/api-contract/manifest/events';
import type { WebhookState } from '@superseo/api-contract/manifest/machines/webhook';
import type { WebhookDeliveryState } from '@superseo/api-contract/manifest/machines/webhook_delivery';
import { refuse } from '@superseo/api-contract/ops';
import type { WebhookDeliveries, Webhooks } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import { actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { leftUntilOf } from './left.ts';

export type Webhook = Selectable<Webhooks>;
export type WebhookDelivery = Selectable<WebhookDeliveries>;

const day = 86_400_000;

export async function findWebhook(ctx: ReadContext, id: string, lock = false): Promise<Webhook> {
  let query = ctx.trx.selectFrom('webhooks').selectAll().where('org_id', '=', ctx.orgId).where('id', '=', id);
  if (lock) query = query.forUpdate();
  const webhook = await query.executeTakeFirst();
  if (webhook === undefined) throw refuse.notFound('webhook');
  return webhook;
}

/** The name of an address in a sentence and in the log: its host, without what a path or a query may hold. */
export const hostOf = (url: string): string => new URL(url).hostname;

/** Deliveries with the names of their events, which are gone with the events after 14 days. */
export async function showDeliveries(ctx: ReadContext, rows: readonly WebhookDelivery[]) {
  const numbers = [...new Set(rows.map((row) => row.event_number).filter((number) => number !== null))];
  const names = new Map(
    numbers.length === 0
      ? []
      : (
          await ctx.trx
            .selectFrom('events')
            .select(['number', 'name'])
            .where('org_id', '=', ctx.orgId)
            .where('number', 'in', numbers)
            .where('at', '>', new Date(ctx.now.getTime() - eventKeptDays * day))
            .execute()
        ).map((row) => [row.number, row.name] as const),
  );
  return rows.map((row) => ({
    id: row.id,
    webhook_id: row.webhook_id,
    event_number: row.event_number,
    event_name: row.event_number === null ? null : (names.get(row.event_number) ?? null),
    is_test: row.event_number === null,
    state: row.state as WebhookDeliveryState,
    try: row.try,
    response_code: row.response_code,
    duration_ms: row.duration_ms,
    at: row.at,
    next_try_at: row.next_try_at,
  }));
}

/**
 * The number after which an address missed events, to read them with `event.list`. An event that never arrived
 * comes before the newest that did, because the others go on while it is tried again. What was missed before the
 * last resume counts until its events are gone.
 */
export async function missedAfterOf(
  ctx: ReadContext,
  rows: readonly Webhook[],
): Promise<(webhook: Webhook) => number> {
  const { rows: found } = await sql<{ webhook_id: string; first: number }>`
    select t.webhook_id, min(t.event_number) as first
    from (
      select distinct on (webhook_id, event_number) webhook_id, event_number, state
      from webhook_deliveries
      where org_id = ${ctx.orgId}::uuid and webhook_id = any(${rows.map(({ id }) => id)}::uuid[])
        and event_number is not null
      order by webhook_id, event_number, try desc
    ) t join webhooks w on w.org_id = ${ctx.orgId}::uuid and w.id = t.webhook_id
    where t.state <> 'delivered' and t.event_number > w.sends_after_number
    group by t.webhook_id`.execute(ctx.trx);
  const firstMissed = new Map(found.map((row) => [row.webhook_id, Number(row.first)] as const));
  const kept = new Date(ctx.now.getTime() - eventKeptDays * day);
  return ({ id, last_event_number, sends_after_number, missed_after_number, resumed_at }) =>
    Math.min(
      last_event_number ?? sends_after_number,
      (firstMissed.get(id) ?? Number.POSITIVE_INFINITY) - 1,
      resumed_at !== null && resumed_at > kept
        ? (missed_after_number ?? Number.POSITIVE_INFINITY)
        : Number.POSITIVE_INFINITY,
    );
}

export async function showWebhooks(ctx: ReadContext, rows: readonly Webhook[]) {
  const { trx, orgId } = ctx;
  if (rows.length === 0) return [];
  const ids = rows.map(({ id }) => id);
  const secretIds = rows.map((row) => row.secret_id).filter((id) => id !== null);
  const secretSetAt = new Map(
    secretIds.length === 0
      ? []
      : (
          await trx
            .selectFrom('connection_secrets')
            .select(['id', 'set_at'])
            .where('org_id', '=', orgId)
            .where('id', 'in', secretIds)
            .execute()
        ).map((row) => [row.id, row.set_at] as const),
  );
  const last = await showDeliveries(
    ctx,
    await trx
      .selectFrom('webhook_deliveries')
      .distinctOn('webhook_id')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('webhook_id', 'in', ids)
      .orderBy('webhook_id')
      .orderBy('at', 'desc')
      .orderBy('try', 'desc')
      .execute(),
  );
  const tries = await trx
    .selectFrom('webhook_deliveries')
    .select('webhook_id')
    .select(sql<number>`count(*)::integer`.as('tries'))
    .select(sql<number>`(count(*) filter (where state = 'delivered'))::integer`.as('arrived'))
    .where('org_id', '=', orgId)
    .where('webhook_id', 'in', ids)
    .where('event_number', 'is not', null)
    .where('at', '>', new Date(ctx.now.getTime() - 7 * day))
    .groupBy('webhook_id')
    .execute();
  const missedAfter = await missedAfterOf(ctx, rows);
  // What was left is the pause. The notice of one that was resumed is closed a moment later.
  const left = await leftUntilOf(
    ctx,
    'webhook',
    rows.filter(({ state }) => state === 'paused').map(({ id }) => id),
  );
  const made = (row: Webhook) => ({ by: row.made_by, via: row.made_via_login_id });
  const resumed = (row: Webhook) => ({ by: row.resumed_by, via: row.resumed_via_login_id });
  const named = await actorsOf(
    ctx,
    rows.flatMap((row) => [made(row), resumed(row)]),
  );
  return rows.map((row) => {
    const leaving = left.get(row.id);
    const week = tries.find(({ webhook_id }) => webhook_id === row.id);
    return {
      id: row.id,
      url: row.url,
      events: row.events,
      state: row.state as WebhookState,
      signing_secret_set_at: secretSetAt.get(row.secret_id ?? '') ?? null,
      failing_since: row.failing_since,
      paused_at: row.paused_at,
      left: leaving === undefined ? null : { by: leaving.by, until: leaving.until },
      last_ok_at: row.last_ok_at,
      last_event_number: row.last_event_number,
      read_missed_after: missedAfter(row),
      last_delivery: last.find(({ webhook_id }) => webhook_id === row.id) ?? null,
      last_7_days: { tries: week?.tries ?? 0, arrived: week?.arrived ?? 0 },
      made: { by: named(made(row)), at: row.created_at },
      resumed: row.resumed_at === null ? null : { by: named(resumed(row)), at: row.resumed_at },
    };
  });
}

export async function showWebhook(ctx: ReadContext, id: string) {
  const [shown] = await showWebhooks(ctx, [await findWebhook(ctx, id)]);
  if (shown === undefined) throw new Error(`Webhook ${id} was found and is not shown`);
  return shown;
}
