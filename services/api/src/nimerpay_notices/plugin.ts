/**
 * POST /hooks/nimerpay: signed events from NimerPay (D47, plan §3).
 *
 * The signature is checked over the raw bytes by the SDK's `verifyWebhook` (`notices.ts`). Each accepted event is
 * claimed inside `idempotency_keys` in the same transaction as its state change or queued job, so a rollback frees
 * the event id and a repeat does nothing. The handler never calls NimerPay back.
 *
 * Status codes:
 * - 503: no key/secret configured, connector disabled, or database failure (NimerPay retries).
 * - 400: bad signature, stale timestamp, malformed body, or wrong environment.
 * - 204: handled, duplicate, test event, unknown organization, test run customer, or ignored event type.
 */
import { createHash } from 'node:crypto';
import { refuse } from '@superseo/api-contract/ops';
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
import { billingChangeSchema } from '../domain/controls/billing-shapes.ts';
import { dropCustomer, keepCustomer } from '../domain/controls/billing-state.ts';
import { asJob } from '../domain/machines/call.ts';
import { refused, sendAnswer } from '../server/operations.ts';
import { definePlugin } from '../wiring/define.ts';

/** 1 MB cap on webhook payloads. */
const bodyMost = 1024 * 1024;
/** NimerPay's 10 retries span about 80 hours; keep event ids for 7 days. */
const seenEventMs = 7 * 86_400_000;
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
      typeof value === 'string' ? [[name, value]] : [],
    ),
  );

const uuidSchema = z.uuid();

const readOnlyEventTypes: ReadonlySet<string> = new Set([
  PaymentSucceeded.TYPE,
  RefundSucceeded.TYPE,
  RefundFailed.TYPE,
  PaymentMethodExpiring.TYPE,
  DisputeOpened.TYPE,
  DisputeWon.TYPE,
  DisputeLost.TYPE,
]);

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

    const enqueueRead = (call: Parameters<Parameters<typeof asJob>[2]>[0], orgId: string) =>
      call.enqueue({
        kind: 'billing.read',
        payload: { org_id: orgId },
        key: `billing.read:${orgId}`,
      });

    app.post('/hooks/nimerpay', { bodyLimit: bodyMost }, async (request, reply) => {
      try {
        const platformApp = await inOrg(null, (call) =>
          ports.secrets.openPlatformApp(call, { provider: 'nimerpay' }),
        );
        if (platformApp === null || !platformApp.is_enabled) {
          log.warn(
            { configured: platformApp !== null, enabled: platformApp?.is_enabled ?? false },
            'NimerPay is not configured or is switched off',
          );
          return reply.code(503).send();
        }
        const rawBody = Buffer.isBuffer(request.body) ? request.body : new Uint8Array();
        const read = readNotice({
          headers: headersOf(request.headers),
          body: rawBody,
          app: partsOf(platformApp.credential),
          previous: partsOf(platformApp.previous),
        });
        if (!read.ok) {
          log.warn({ reason: read.reason }, read.message);
          if (read.reason === 'not_configured') {
            return reply.code(503).send();
          }
          return sendAnswer(reply, refused(refuse.invalid('signature', read.message))).code(400);
        }

        const event: Event = read.event;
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
            log.warn({ event_id: event.id, event_type: event.type }, 'Malformed customer state in notice');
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
          const { rows: orgs } = await sql<{ id: string; billing_change: unknown }>`
            select id, billing_change from organizations where id = ${orgId} for update`.execute(call.trx);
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

          if (readOnlyEventTypes.has(event.type) || event.type.startsWith('subscription.')) {
            await enqueueRead(call, orgId);
            return 'handled' as const;
          }

          return 'ignored' as const;
        });

        log.info({ event_id: event.id, event_type: event.type, outcome }, 'A notice of NimerPay');
        return reply.code(204).send();
      } catch (error) {
        log.error({ err: error }, 'Could not handle a notice of NimerPay');
        return reply.code(503).send();
      }
    });
  },
});
