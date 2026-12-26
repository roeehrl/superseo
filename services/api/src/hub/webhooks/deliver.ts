/**
 * Sending an organization's events to its webhooks. Chapter 01 section 8, chapter 21 section 25.
 *
 * The dispatcher queues one job `webhook.deliver` for each event that a webhook wants. The job makes one try
 * and writes it down. A try that fails queues the next one, 12 in all over 24 hours. After the twelfth the
 * webhook pauses itself, and only a person resumes it.
 */
import { eventKeptDays, isEventName } from '@superseo/api-contract/manifest/events';
import type { JobPort, MachinePort, PortCall, SecretsPort } from '@superseo/api-contract/ports';
import type { Clock, IdSource } from '@superseo/api-contract/primitives';
import { isMainOperation } from '@superseo/api-contract/registry';
import type { Database, Trx, Webhooks } from '@superseo/db';
import type { Redis } from 'ioredis';
import type { Selectable } from 'kysely';
import type { EventConsumer } from '../dispatcher.ts';
import { type HubEvent, see, webhookReader } from '../visible.ts';
import { jobCall } from '../write.ts';
import { answersWithinMs, deliveryKey, nextTryAt, triesMost } from './schedule.ts';
import { openSigningSecret } from './secret.ts';
import { isSuccess, type WebhookAnswer, type WebhookSender } from './send.ts';
import { signedHeaders } from './sign.ts';

type Webhook = Selectable<Webhooks>;

/** Whether a name may be one of a webhook's events: an event, an operation that stands for its own, or `x.*`. */
export function isWebhookEvent(name: string): boolean {
  if (isEventName(name) || isMainOperation(name)) return true;
  return name.endsWith('.*') && /^[a-z][a-z_]*\.\*$/.test(name);
}

const wants = (webhook: Pick<Webhook, 'events'>, name: string): boolean =>
  webhook.events.includes(name) || webhook.events.includes(`${name.slice(0, name.indexOf('.'))}.*`);

/** The dispatcher's part: a job for each event and each webhook that wants it. */
export function webhookConsumer(jobs: JobPort<Trx>): EventConsumer {
  return {
    name: 'webhooks',
    async take(trx, orgId, events) {
      if (orgId === null) return;
      const webhooks = await trx
        .selectFrom('webhooks')
        .select(['id', 'events', 'sends_after_number'])
        .where('org_id', '=', orgId)
        .where('state', '<>', 'paused')
        .execute();
      for (const webhook of webhooks) {
        for (const { name, number } of events) {
          if (number <= webhook.sends_after_number || !wants(webhook, name)) continue;
          await jobs.add(trx, {
            kind: 'webhook.deliver',
            payload: { org_id: orgId, webhook_id: webhook.id, event_number: number },
            run_at: null,
            key: deliveryKey(webhook.id, number),
            queue: null,
          });
        }
      }
    },
  };
}

/** The payload of the job. With no `event_number` it is the test of `event.webhook_test`. */
export interface DeliveryJob {
  readonly org_id: string;
  readonly webhook_id: string;
  readonly event_number?: number | null;
}

export interface DeliveryDone {
  /** `skipped`: there was nothing to send, or no longer, and no row was written. */
  readonly state: 'delivered' | 'retrying' | 'failed' | 'skipped';
  readonly try: number | null;
  readonly response_code: number | null;
  readonly next_try_at: Date | null;
}

export interface DeliveryParts {
  /** As `superseo_api`. */
  readonly database: Database;
  /** Holds the word of the job that makes a try. */
  readonly redis: Redis;
  readonly clock: Clock;
  readonly ids: IdSource;
  readonly jobs: JobPort<Trx>;
  readonly machines: MachinePort<Trx>;
  readonly secrets: SecretsPort<Trx>;
  readonly sender: WebhookSender;
}

export interface Deliveries {
  /** The job `webhook.deliver`: one try. */
  deliver(job: DeliveryJob): Promise<DeliveryDone>;
}

interface Prepared {
  readonly webhook: Webhook;
  readonly number: number | null;
  readonly tried: number;
  readonly headers: Record<string, string>;
  readonly body: string;
}

const skipped: DeliveryDone = { state: 'skipped', try: null, response_code: null, next_try_at: null };

export function createDeliveries(parts: DeliveryParts): Deliveries {
  const { database, redis, clock, ids, jobs, machines, secrets, sender } = parts;

  const inJob = <Result>(orgId: string, work: (call: PortCall<Trx>) => Promise<Result>): Promise<Result> =>
    database.transaction({ kind: 'job', app: 'app', orgId }, (trx) =>
      work(jobCall({ trx, jobKind: 'webhook.deliver', orgId, clock, ids, jobs })),
    );

  const triesOf = (trx: Trx, orgId: string, webhookId: string, number: number) =>
    trx
      .selectFrom('webhook_deliveries')
      .select(['try', 'state', 'next_try_at'])
      .where('org_id', '=', orgId)
      .where('webhook_id', '=', webhookId)
      .where('event_number', '=', number)
      .orderBy('try', 'desc')
      .executeTakeFirst();

  /** Reads what has to go out, or null when nothing does. */
  async function prepare(call: PortCall<Trx>, job: DeliveryJob): Promise<Prepared | null> {
    const { trx } = call;
    const { org_id: orgId, webhook_id: webhookId } = job;
    const number = job.event_number ?? null;
    const now = clock.now();
    const webhook = await trx
      .selectFrom('webhooks')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', webhookId)
      .executeTakeFirst();
    if (webhook === undefined) return null;
    let event: HubEvent | null = null;
    let tried = 0;
    if (number !== null) {
      if (webhook.state === 'paused' || number <= webhook.sends_after_number) return null;
      const last = await triesOf(trx, orgId, webhookId, number);
      if (last !== undefined) {
        // It arrived, it was given up, or another job has its next try. A job can run twice, a try cannot.
        if (last.state !== 'retrying' || last.next_try_at === null || last.next_try_at > now) return null;
        tried = last.try;
      }
      const row = await trx
        .selectFrom('events')
        .selectAll()
        .where('org_id', '=', orgId)
        .where('number', '=', number)
        .where('at', '>', new Date(now.getTime() - (eventKeptDays + 1) * 86_400_000))
        .executeTakeFirst();
      if (row === undefined || !wants(webhook, row.name)) return null;
      [event = null] = await see(trx, webhookReader(orgId), [row]);
      if (event === null) return null;
    }
    const body = JSON.stringify({
      type: event?.name ?? 'webhook.test',
      timestamp: event?.at ?? now.toISOString(),
      organization_id: orgId,
      data: event,
    });
    const id = `msg_${webhookId}_${number ?? ids.next()}`;
    const secret = await openSigningSecret(call, secrets, webhook);
    return { webhook, number, tried, body, headers: signedHeaders(secret, id, now, body) };
  }

  /**
   * The word of the one job that delivers an event now: a try is one request, also where two jobs run at once.
   * Its row is written after the answer, so the word stands in Redis meanwhile. It is null where another job
   * has it. A job that died leaves it behind for a minute, and then the event is free again.
   */
  async function claim(webhookId: string, number: number): Promise<(() => Promise<void>) | null> {
    const key = `${deliveryKey(webhookId, number)}:trying`;
    const word = ids.next();
    if ((await redis.set(key, word, 'PX', 6 * answersWithinMs, 'NX')) !== 'OK') return null;
    return async () => {
      if ((await redis.get(key)) === word) await redis.del(key);
    };
  }

  async function oneTry(job: DeliveryJob): Promise<DeliveryDone> {
    const prepared = await inJob(job.org_id, (call) => prepare(call, job));
    if (prepared === null) return skipped;
    const { webhook, headers, body } = prepared;
    const started = clock.now().getTime();
    // No transaction is open while the address answers.
    const answer = await sender.post({ url: webhook.url, headers, body });
    const lasted = clock.now().getTime() - started;
    return inJob(job.org_id, (call) => record(call, prepared, answer, lasted));
  }

  /** Writes the try down, and what follows from it. */
  async function record(
    call: PortCall<Trx>,
    { webhook: { id, org_id: orgId }, number, tried }: Prepared,
    answer: WebhookAnswer,
    durationMs: number,
  ): Promise<DeliveryDone> {
    const { trx } = call;
    const now = clock.now();
    const webhook = await trx
      .selectFrom('webhooks')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', id)
      .forUpdate()
      .executeTakeFirst();
    if (webhook === undefined) return skipped;
    if (number !== null && ((await triesOf(trx, orgId, id, number))?.try ?? 0) !== tried) return skipped;
    const ok = isSuccess(answer);
    const nth = tried + 1;
    // Resumed or paused while the address was answering: what was missed is not sent again.
    const goesOn = number !== null && webhook.state !== 'paused' && number > webhook.sends_after_number;
    const next = ok || !goesOn ? null : nextTryAt(nth, now);
    const state = ok ? 'delivered' : next === null ? 'failed' : 'retrying';
    await trx
      .insertInto('webhook_deliveries')
      .values({
        at: now,
        org_id: orgId,
        webhook_id: id,
        event_number: number,
        try: nth,
        response_code: answer.code,
        duration_ms: Math.max(0, Math.round(durationMs)),
        state,
        next_try_at: next,
      })
      .execute();
    const done: DeliveryDone = { state, try: nth, response_code: answer.code, next_try_at: next };
    // A test says how the address answers. It is no delivery of an event, and moves nothing.
    if (number === null) return done;

    if (ok) {
      await trx
        .updateTable('webhooks')
        .set({ last_ok_at: now, last_event_number: Math.max(number, webhook.last_event_number ?? 0) })
        .where('org_id', '=', orgId)
        .where('id', '=', id)
        .execute();
      return done;
    }
    if (!goesOn) return done;
    // What the notice to the person who made it needs, with the last answer the address gave.
    const params = {
      event_number: number,
      response_code: answer.code,
      tries: nth,
      made_by: webhook.made_by,
      address: new URL(webhook.url).hostname,
    };
    if (webhook.state === 'active') {
      await machines.transition(call, {
        table: 'webhooks',
        id,
        from: ['active'],
        to: 'failing',
        set: { failing_since: now },
        event: 'webhook.failing',
        params,
      });
    } else if (webhook.last_ok_at !== null && webhook.failing_since !== null) {
      if (webhook.last_ok_at >= webhook.failing_since) {
        await trx
          .updateTable('webhooks')
          .set({ failing_since: now })
          .where('org_id', '=', orgId)
          .where('id', '=', id)
          .execute();
      }
    }
    if (nth >= triesMost) {
      await machines.transition(call, {
        table: 'webhooks',
        id,
        from: ['failing'],
        to: 'paused',
        set: { paused_at: now },
        event: 'webhook.paused_itself',
        params,
      });
    } else if (next !== null) {
      await queueTry(call, id, number, next);
    }
    return done;
  }

  const queueTry = (call: PortCall<Trx>, webhookId: string, number: number, at: Date): Promise<void> =>
    call.enqueue({
      kind: 'webhook.deliver',
      payload: { webhook_id: webhookId, event_number: number },
      key: deliveryKey(webhookId, number),
      run_at: at,
    });

  return {
    async deliver(job) {
      const number = job.event_number ?? null;
      // A test has no number: each is asked for by a person, and is sent.
      if (number === null) return oneTry(job);
      const giveBack = await claim(job.webhook_id, number);
      if (giveBack === null) return skipped;
      try {
        return await oneTry(job);
      } finally {
        await giveBack();
      }
    },
  };
}
