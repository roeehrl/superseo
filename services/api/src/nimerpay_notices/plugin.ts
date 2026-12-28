/**
 * POST /hooks/nimerpay: signed events from NimerPay (D47, plan §3).
 *
 * Signature headers (`webhook-id`, numeric `webhook-timestamp` within 300s, `webhook-signature`) are checked before
 * hitting the database or decrypting credentials. Opened platform credentials and the held catalogue product slug are
 * cached briefly in memory and invalidated on verification failures, disabled/missing config, or DB errors.
 *
 * Status codes:
 * - 503: no key/secret configured, connector disabled, or database failure (NimerPay retries).
 * - 400: missing/stale headers, bad signature, malformed body, wrong environment, or wrong product.
 * - 204: handled, duplicate, test event, unknown organization, test run customer, or ignored event type.
 */
import { createHash } from 'node:crypto';
import { refuse } from '@superseo/api-contract/ops';
import { systemClock } from '@superseo/api-contract/primitives';
import type { Credential } from '@superseo/connectors';
import { type JsonObject, json } from '@superseo/db';
import { sql } from 'kysely';
import { z } from 'zod';
import {
  CatalogueUpdated,
  CheckoutCompleted,
  CustomerDeleted,
  CustomerStateChanged,
  customerStateSchema,
  DisputeLost,
  DisputeOpened,
  DisputeWon,
  DocumentIssued,
  type Event,
  GrantExpiring,
  GrantIssued,
  GrantRevoked,
  PaymentFailed,
  PaymentMethodExpiring,
  PaymentSucceeded,
  RefundFailed,
  RefundSucceeded,
  readNotice,
  WebhookTest,
} from '../../../../packages/connectors/src/providers/nimerpay/notices.ts';
import {
  billingCatalogueKey,
  billingChangeSchema,
  billingStateSchema,
} from '../domain/controls/billing-shapes.ts';
import { dropCustomer, keepCustomer } from '../domain/controls/billing-state.ts';
import { asJob } from '../domain/machines/call.ts';
import { refused, sendAnswer } from '../server/operations.ts';
import { definePlugin } from '../wiring/define.ts';

/** 1 MB cap on webhook payloads. */
const bodyMost = 1024 * 1024;
/** NimerPay's 10 retries span about 80 hours; keep event ids for 7 days. */
const seenEventMs = 7 * 86_400_000;
/** Standard Webhooks timestamp tolerance (seconds), matching `verifyWebhook`. */
const timestampToleranceSec = 300;
/** Brief in-memory TTL for opened platform app credentials and catalogue product slug. */
const platformCacheTtlMs = 30_000;
/** Minimum window between repeated warn logs for rejected unauthenticated deliveries. */
const rejectWarnWindowMs = 60_000;
const failedPaymentNote =
  'The payment did not go through. Nothing was charged. Open the payment page and try again.';

const credentialShape = z.record(z.string(), z.unknown());
function partsOf(credential: string | null): Credential | null {
  if (credential === null) return null;
  try {
    const parts = credentialShape.parse(JSON.parse(credential));
    return Object.fromEntries(
      Object.entries(parts).flatMap(([key, value]) => (typeof value === 'string' ? [[key, value]] : [])),
    );
  } catch {
    return null;
  }
}

const headersOf = (given: Readonly<Record<string, string | string[] | undefined>>): Headers =>
  new Headers(
    Object.entries(given).flatMap(([name, value]): [string, string][] =>
      Array.isArray(value) ? [[name, value.join(', ')]] : typeof value === 'string' ? [[name, value]] : [],
    ),
  );

function preflightHeaders(headers: Headers, nowMs: number): string | null {
  const id = headers.get('webhook-id');
  if (id === null || id.trim() === '') return 'Missing webhook-id header';
  const rawTimestamp = headers.get('webhook-timestamp');
  if (rawTimestamp === null || !/^\d+$/.test(rawTimestamp.trim())) {
    return 'Missing or invalid webhook-timestamp header';
  }
  const timestamp = Number(rawTimestamp.trim());
  const nowSec = Math.floor(nowMs / 1000);
  if (!Number.isSafeInteger(timestamp) || Math.abs(nowSec - timestamp) > timestampToleranceSec) {
    return 'webhook-timestamp is outside the allowed tolerance';
  }
  const signature = headers.get('webhook-signature');
  if (signature === null || signature.trim() === '') return 'Missing webhook-signature header';
  return null;
}

const uuidSchema = z.uuid();

const runningStates: ReadonlySet<string> = new Set(['trialing', 'active', 'past_due', 'paused']);

const readOnlyEventTypes: ReadonlySet<string> = new Set([
  PaymentSucceeded.TYPE,
  RefundSucceeded.TYPE,
  RefundFailed.TYPE,
  PaymentMethodExpiring.TYPE,
  DisputeOpened.TYPE,
  DisputeWon.TYPE,
  DisputeLost.TYPE,
]);

const orphanBillableTypes: ReadonlySet<string> = new Set([
  CustomerStateChanged.TYPE,
  CheckoutCompleted.TYPE,
  PaymentSucceeded.TYPE,
]);

interface CachedPlatform {
  readonly app: Credential | null;
  readonly previous: Credential | null;
  readonly is_enabled: boolean;
  readonly product: string | null;
  readonly expiresAt: number;
}

let cachedPlatform: CachedPlatform | null = null;
let rejectWarnAt = 0;
let rejectWarnSuppressed = 0;

/** Clears the cached NimerPay credentials and product slug (used by tests after direct DB updates). */
export function clearPlatformAppCache(): void {
  cachedPlatform = null;
  rejectWarnAt = 0;
  rejectWarnSuppressed = 0;
}

function logRejectedWarn(
  log: { warn: (fields: Record<string, unknown>, msg: string) => void },
  nowMs: number,
  fields: Record<string, unknown>,
  message: string,
): void {
  if (rejectWarnAt !== 0 && nowMs - rejectWarnAt < rejectWarnWindowMs) {
    rejectWarnSuppressed += 1;
    return;
  }
  const suppressed = rejectWarnSuppressed;
  rejectWarnAt = nowMs;
  rejectWarnSuppressed = 0;
  log.warn(suppressed > 0 ? { ...fields, suppressed } : fields, message);
}

function approvalIdOf(data: Record<string, unknown>): string | null {
  const metadata = data.metadata;
  if (typeof metadata !== 'object' || metadata === null || Array.isArray(metadata)) return null;
  const approvalId = (metadata as Record<string, unknown>).approval_id;
  return typeof approvalId === 'string' ? approvalId : null;
}

export default definePlugin({
  routes: ['provider_notice'],
  servers: ['main'],
  async register(app, api) {
    if (api.server !== 'main') return;
    const { database, clock, ids, log, ports } = api;
    app.removeAllContentTypeParsers();
    // Keep the exact raw bytes for Standard Webhooks signature verification.
    app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (_request, body, done) =>
      done(null, body),
    );

    const inOrg = <Result>(orgId: string | null, work: Parameters<typeof asJob<Result>>[2]) =>
      asJob(
        { database, clock, ids, jobs: ports.jobs },
        { server: 'main', orgId, jobKind: 'billing.read' },
        work,
      );

    const loadPlatform = async (bypassCache = false): Promise<CachedPlatform | null> => {
      const nowMs = clock.now().getTime();
      if (!bypassCache && cachedPlatform !== null && cachedPlatform.expiresAt > nowMs) {
        return cachedPlatform;
      }
      const loaded = await inOrg(null, async (call) => {
        const platformApp = await ports.secrets.openPlatformApp(call, { provider: 'nimerpay' });
        if (platformApp === null) return null;
        const setting = await call.trx
          .selectFrom('platform_settings')
          .select('value')
          .where('key', '=', billingCatalogueKey)
          .executeTakeFirst();
        const product =
          typeof setting?.value === 'object' &&
          setting.value !== null &&
          typeof (setting.value as Record<string, unknown>).product === 'string'
            ? ((setting.value as Record<string, unknown>).product as string)
            : null;
        return {
          app: partsOf(platformApp.credential),
          previous: partsOf(platformApp.previous),
          is_enabled: platformApp.is_enabled,
          product,
          expiresAt: clock.now().getTime() + platformCacheTtlMs,
        } satisfies CachedPlatform;
      });
      if (loaded?.is_enabled && loaded.app !== null) {
        cachedPlatform = loaded;
      } else {
        cachedPlatform = null;
      }
      return loaded;
    };

    const enqueueRead = (call: Parameters<Parameters<typeof asJob>[2]>[0], orgId: string) =>
      call.enqueue({
        kind: 'billing.read',
        payload: { org_id: orgId },
        key: `billing.read:${orgId}`,
      });

    app.post('/hooks/nimerpay', { bodyLimit: bodyMost }, async (request, reply) => {
      try {
        const nowMs = clock.now().getTime();
        const headers = headersOf(request.headers);
        // Match verifyWebhook's world-time check (plan §2.7), never the test Clock.
        const headerProblem = preflightHeaders(headers, systemClock.now().getTime());
        if (headerProblem !== null) {
          logRejectedWarn(log, nowMs, { reason: 'refused' }, headerProblem);
          return sendAnswer(reply, refused(refuse.invalid('signature', headerProblem))).code(400);
        }

        const rawBody = Buffer.isBuffer(request.body) ? request.body : new Uint8Array();
        const usedCache = cachedPlatform !== null && cachedPlatform.expiresAt > nowMs;
        let platform = await loadPlatform(false);
        if (platform === null || !platform.is_enabled) {
          cachedPlatform = null;
          log.warn(
            { configured: platform !== null, enabled: platform?.is_enabled ?? false },
            'NimerPay is not configured or is switched off',
          );
          return reply.code(503).send();
        }

        let read = readNotice({
          headers,
          body: rawBody,
          app: platform.app,
          previous: platform.previous,
        });
        if (!read.ok && usedCache) {
          // A secret rotation may have just completed: bypass cache once before refusing.
          cachedPlatform = null;
          platform = await loadPlatform(true);
          if (platform === null || !platform.is_enabled) {
            cachedPlatform = null;
            return reply.code(503).send();
          }
          read = readNotice({
            headers,
            body: rawBody,
            app: platform.app,
            previous: platform.previous,
          });
        }
        if (!read.ok) {
          cachedPlatform = null;
          logRejectedWarn(log, nowMs, { reason: read.reason }, read.message);
          if (read.reason === 'not_configured') {
            return reply.code(503).send();
          }
          return sendAnswer(reply, refused(refuse.invalid('signature', read.message))).code(400);
        }

        const event: Event = read.event;
        if (
          platform.product !== null &&
          typeof event.product === 'string' &&
          event.product !== platform.product
        ) {
          logRejectedWarn(
            log,
            nowMs,
            { event_id: event.id, expected_product: platform.product, received_product: event.product },
            'NimerPay webhook product does not match the configured catalogue product',
          );
          return sendAnswer(
            reply,
            refused(refuse.invalid('product', 'The event product does not match this platform.')),
          ).code(400);
        }

        const data = (event.data ?? {}) as Record<string, unknown>;

        if (event.type === CatalogueUpdated.TYPE) {
          await inOrg(null, (call) =>
            call.enqueue({ kind: 'billing.catalogue', payload: {}, key: 'billing.catalogue' }),
          );
          log.info({ event_id: event.id, event_type: event.type }, 'A notice of NimerPay');
          return reply.code(204).send();
        }

        if (event.type === WebhookTest.TYPE) {
          log.info({ event_id: event.id, environment: event.environment }, 'A test notice of NimerPay');
          return reply.code(204).send();
        }

        if (event.type === DocumentIssued.TYPE) {
          return reply.code(204).send();
        }

        const externalId = typeof data.external_id === 'string' ? data.external_id : null;
        if (externalId === null) {
          return reply.code(204).send();
        }
        // Test runs send non-UUID external ids such as "<run id>.<seller>.<scenario>".
        if (!uuidSchema.safeParse(externalId).success) {
          log.info(
            { event_id: event.id, event_type: event.type },
            'A notice of NimerPay for no organization',
          );
          return reply.code(204).send();
        }

        // Validate customer.state_changed before claiming the event id in the database.
        let parsedState: ReturnType<typeof customerStateSchema.parse> | null = null;
        if (event.type === CustomerStateChanged.TYPE) {
          const check = customerStateSchema.safeParse(event.data);
          if (!check.success) {
            logRejectedWarn(
              log,
              nowMs,
              { event_id: event.id, event_type: event.type },
              'Malformed customer state in notice',
            );
            return sendAnswer(
              reply,
              refused(refuse.invalid('body', 'The customer state in the event is malformed.')),
            ).code(400);
          }
          parsedState = check.data;
        }

        const bodyHash = createHash('sha256').update(rawBody).digest();
        const orgId = externalId;

        const outcome = await inOrg(orgId, async (call) => {
          const { rows: orgs } = await sql<{
            id: string;
            billing_change: unknown;
            billing_state: unknown;
          }>`
            select id, billing_change, billing_state from organizations where id = ${orgId} for update`.execute(
            call.trx,
          );
          const org = orgs[0];
          if (org === undefined) return 'unknown_org' as const;

          const expiresAt = new Date(call.clock.now().getTime() + seenEventMs);
          const { rows: claimed } = await sql<{ id: string }>`
            insert into idempotency_keys (org_id, app, caller, key, operation, body_hash, answer, expires_at)
            values (${orgId}, 'app', 'provider:nimerpay', ${event.id}, ${event.type}, ${bodyHash},
              ${JSON.stringify({ state: 'done' })}::jsonb, ${expiresAt})
            on conflict on constraint idempotency_keys_key_key do nothing
            returning id`.execute(call.trx);
          if (claimed.length === 0) return 'duplicate' as const;

          if (event.type === CustomerStateChanged.TYPE && parsedState !== null) {
            await keepCustomer(call, { ...parsedState, environment: event.environment }, 'event');
            return 'handled' as const;
          }

          if (event.type === CustomerDeleted.TYPE) {
            const customerId = typeof data.customer_id === 'string' ? data.customer_id : '';
            await dropCustomer(call, {
              from: 'event',
              environment: event.environment,
              customer_id: customerId,
            });
            return 'handled' as const;
          }

          if (event.type === GrantIssued.TYPE || event.type === GrantRevoked.TYPE) {
            if (data.kind === 'plan') {
              await enqueueRead(call, orgId);
            }
            return 'handled' as const;
          }

          if (event.type === CheckoutCompleted.TYPE) {
            const approvalId = approvalIdOf(data);
            const change = billingChangeSchema.nullable().parse(org.billing_change);
            if (approvalId !== null && change?.approval_id === approvalId) {
              await call.trx
                .updateTable('organizations')
                .set({ billing_change: null })
                .where('id', '=', orgId)
                .execute();
            }
            await enqueueRead(call, orgId);
            return 'handled' as const;
          }

          if (event.type === PaymentFailed.TYPE) {
            const approvalId = approvalIdOf(data);
            const change = billingChangeSchema.nullable().parse(org.billing_change);
            if (
              approvalId !== null &&
              change?.approval_id === approvalId &&
              change.does === 'pay' &&
              change.state === 'to_pay'
            ) {
              await call.trx
                .updateTable('organizations')
                .set({
                  billing_change: json({ ...change, note: failedPaymentNote } as unknown as JsonObject),
                })
                .where('id', '=', orgId)
                .execute();
            }
            await enqueueRead(call, orgId);
            return 'handled' as const;
          }

          if (event.type === GrantExpiring.TYPE) {
            return 'ignored' as const;
          }

          if (event.type === RefundSucceeded.TYPE) {
            const held = billingStateSchema.nullable().parse(org.billing_state);
            const sub = held?.subscription ?? null;
            if (sub !== null && runningStates.has(sub.state) && !sub.cancel_at_period_end) {
              log.error(
                {
                  alert: 'refund_on_active_subscription',
                  org_id: orgId,
                  event_id: event.id,
                  payment_id: typeof data.payment_id === 'string' ? data.payment_id : null,
                  refund_amount_minor:
                    typeof data.refund_amount_minor === 'number' ? data.refund_amount_minor : null,
                  subscription_id: sub.id,
                  subscription_state: sub.state,
                },
                'A refund succeeded on an active non-cancelling subscription; standing plan grant stays active until cancelled with when: now or withdrawn',
              );
            }
            await enqueueRead(call, orgId);
            return 'handled' as const;
          }

          if (readOnlyEventTypes.has(event.type) || event.type.startsWith('subscription.')) {
            await enqueueRead(call, orgId);
            return 'handled' as const;
          }

          return 'ignored' as const;
        });

        if (
          outcome === 'unknown_org' &&
          (orphanBillableTypes.has(event.type) || event.type.startsWith('subscription.'))
        ) {
          log.error(
            {
              alert: 'orphan_customer_billing',
              event_id: event.id,
              event_type: event.type,
              organization_id: orgId,
              customer_id: typeof data.customer_id === 'string' ? data.customer_id : null,
            },
            'NimerPay sent a billing event for a deleted or unknown organization; enqueueing billing.forget',
          );
          await inOrg(null, (call) =>
            call.enqueue({
              kind: 'billing.forget',
              payload: { organization_id: orgId },
              key: `billing.forget:${orgId}`,
            }),
          );
        } else {
          log.info({ event_id: event.id, event_type: event.type, outcome }, 'A notice of NimerPay');
        }
        return reply.code(204).send();
      } catch (error) {
        cachedPlatform = null;
        log.error({ err: error }, 'Could not handle a notice of NimerPay');
        return reply.code(503).send();
      }
    });
  },
});
