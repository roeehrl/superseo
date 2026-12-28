/**
 * Health metrics for the platform's own email sending and push delivery (25 sections 9 and 9.1).
 *
 * Counts for `platform_mail_day` come from `notification_deliveries` and `provider_notices` (deduplicated by
 * provider message id so sign-in and invitation bounces are counted without double-counting notices).
 * Streak timers and refused-token counters are kept in-process via `CommsTracker` so notifier hooks can update
 * them cleanly without creating false-positive alerts on rows that lack a separate delivery-report timestamp.
 */
import type { Database } from '@superseo/db';
import { sql } from 'kysely';
import { formatLabels, type Gauge, toSeconds } from './format.ts';

export type PushService = 'expo' | 'web';

const dayMs = 24 * 3_600_000;
const pushServices: readonly PushService[] = ['expo', 'web'];

export interface CommsNumbers {
  readonly mail_sent_day: number;
  readonly mail_bounced_day: number;
  readonly mail_complained_day: number;
  readonly mail_unreported_ms: number;
  readonly mail_failing_ms: number;
  readonly push_tokens_refused_day: number;
  readonly push_failing_ms: Readonly<Record<PushService, number>>;
}

export interface CommsTracker {
  recordMailSent(messageId: string, at: Date): void;
  recordMailReported(messageId: string): void;
  recordMailAttempt(ok: boolean, at: Date): void;
  recordPushAttempt(service: PushService, ok: boolean, at: Date): void;
  recordPushTokenRefused(count: number, at: Date): void;
  snapshot(now: Date): Omit<CommsNumbers, 'mail_sent_day' | 'mail_bounced_day' | 'mail_complained_day'>;
}

export function createCommsTracker(): CommsTracker {
  const unreported = new Map<string, number>();
  let mailFailingSince: number | null = null;
  const pushFailingSince: Record<PushService, number | null> = { expo: null, web: null };
  let refusedTimes: number[] = [];

  const prune = (nowMs: number) => {
    const cutoff = nowMs - dayMs;
    for (const [id, sentAt] of unreported) {
      if (sentAt <= cutoff) unreported.delete(id);
    }
    refusedTimes = refusedTimes.filter((at) => at > cutoff);
  };

  return {
    recordMailSent(messageId, at) {
      unreported.set(messageId, at.getTime());
      mailFailingSince = null;
    },
    recordMailReported(messageId) {
      unreported.delete(messageId);
    },
    recordMailAttempt(ok, at) {
      if (ok) mailFailingSince = null;
      else mailFailingSince ??= at.getTime();
    },
    recordPushAttempt(service, ok, at) {
      if (ok) pushFailingSince[service] = null;
      else pushFailingSince[service] ??= at.getTime();
    },
    recordPushTokenRefused(count, at) {
      if (count <= 0) return;
      const ms = at.getTime();
      for (let i = 0; i < count; i += 1) refusedTimes.push(ms);
    },
    snapshot(now) {
      const nowMs = now.getTime();
      prune(nowMs);
      let oldestUnreported: number | null = null;
      for (const sentAt of unreported.values()) {
        if (oldestUnreported === null || sentAt < oldestUnreported) oldestUnreported = sentAt;
      }
      const since = (start: number | null) => (start === null ? 0 : Math.max(0, nowMs - start));
      return {
        mail_unreported_ms: since(oldestUnreported),
        mail_failing_ms: since(mailFailingSince),
        push_tokens_refused_day: refusedTimes.length,
        push_failing_ms: {
          expo: since(pushFailingSince.expo),
          web: since(pushFailingSince.web),
        },
      };
    },
  };
}

/** Shared process-level tracker so notifier hooks can report mail and push outcomes directly. */
export const processCommsTracker = createCommsTracker();

interface MailRow {
  sent: number;
  bounced: number;
  complained: number;
}

export async function readCommsNumbers(
  admin: Database,
  now: Date,
  tracker: CommsTracker = processCommsTracker,
): Promise<CommsNumbers> {
  const dayAgo = new Date(now.getTime() - dayMs);
  const sinceDate = dayAgo.toISOString().slice(0, 10);
  const [deliveryResult, noticeResult] = await Promise.all([
    admin.transaction(
      { kind: 'job', app: 'admin' },
      (trx) =>
        sql<MailRow>`
        select
          count(*) filter (where sent_at is not null)::integer as sent,
          count(*) filter (where failed_reason in ('hard_bounce', 'soft_bounce'))::integer as bounced,
          count(*) filter (where failed_reason = 'complaint')::integer as complained
        from notification_deliveries
        where channel = 'email'
          and sent_at > ${dayAgo}
          and sent_at <= ${now}`.execute(trx),
      { readOnly: true },
    ),
    admin.transaction(
      { kind: 'job', app: 'admin' },
      (trx) =>
        sql<{ bounced: number; complained: number }>`
        select
          count(*) filter (where p.kind in ('hard_bounce', 'soft_bounce'))::integer as bounced,
          count(*) filter (where p.kind = 'complaint')::integer as complained
        from provider_notices p
        where p.provider = 'brevo'
          and p.noticed_on >= ${sinceDate}::date
          and not exists (
            select 1 from notification_deliveries d
            where d.channel = 'email'
              and d.provider_message_id = split_part(p.provider_ref, ':', 1)
          )`.execute(trx),
      { readOnly: true },
    ),
  ]);
  const delivery = deliveryResult.rows[0] ?? { sent: 0, bounced: 0, complained: 0 };
  const notice = noticeResult.rows[0] ?? { bounced: 0, complained: 0 };
  const live = tracker.snapshot(now);
  // Keep bounce numerator and denominator on the same population (`notification_deliveries`) so an unmatched
  // sign-in/invitation bounce cannot produce `1 / 0 = +Inf` or distort the notice bounce ratio. Complaints remain
  // combined because `PlatformMailMarkedAsSpam` checks an absolute count (`> 0`), not a ratio.
  return {
    mail_sent_day: delivery.sent,
    mail_bounced_day: delivery.bounced,
    mail_complained_day: delivery.complained + notice.complained,
    ...live,
  };
}

export function renderComms(gauge: Gauge, comms: CommsNumbers): void {
  gauge('platform_mail_day', "The platform's own messages of the last 24 hours by outcome.", [
    [formatLabels({ outcome: 'sent' }), comms.mail_sent_day],
    [formatLabels({ outcome: 'bounced' }), comms.mail_bounced_day],
    [formatLabels({ outcome: 'complained' }), comms.mail_complained_day],
  ]);
  gauge(
    'platform_mail_unreported_seconds',
    'How long the oldest message of the last 24 hours has waited for a delivery report.',
    [['', toSeconds(comms.mail_unreported_ms)]],
  );
  gauge(
    'platform_mail_failing_seconds',
    'Seconds since the first mail failure with no message taken since.',
    [['', toSeconds(comms.mail_failing_ms)]],
  );
  gauge('push_tokens_refused_day', 'Device tokens that a push service refused in the last 24 hours.', [
    ['', comms.push_tokens_refused_day],
  ]);
  gauge(
    'push_failing_seconds',
    'Seconds since the first push failure with none taken since, by service.',
    pushServices.map((service) => [formatLabels({ service }), toSeconds(comms.push_failing_ms[service])]),
  );
}
