/**
 * The notifier: it tells people what stopped, what asks for their yes and what went out by itself. Chapter
 * 28 section 8, chapter 05 section 6, chapter 21 section 27.
 *
 *   consumer.ts            events become notices, and the record's own event ends them
 *   ../jobs/notify.*.ts    what is due is sent, nudged, passed on and put into a digest
 */
import { busOf, channels } from '@superseo/api/hub';
import type { Clock } from '@superseo/api-contract/primitives';
import type { Redis } from 'ioredis';
import type { EventConsumer } from '../api.ts';
import type { Services } from '../context.ts';
import { type CommsTracker, type PushService, processCommsTracker } from '../health/comms.ts';
import { createResendMailer, type Mailer } from './api.ts';
import { digest } from './digest.ts';
import { createNoticeConsumer } from './notices.ts';
import { nudge } from './nudge.ts';
import type { NotifierParts, PlatformAlerts } from './parts.ts';
import { createExpoPush } from './push/expo.ts';
import { createPush, type PushOutcome, type PushPort } from './push/port.ts';
import { createWebPush } from './push/web.ts';
import { settle } from './reached.ts';
import { readReceipts, type SendAsked, send, sendTest } from './send.ts';

export type { NotifierParts, PlatformAlerts } from './parts.ts';
export { createExpoPush } from './push/expo.ts';
export type { PushDevice, PushMessage, PushOutcome, PushPort, PushReceipt } from './push/port.ts';
export { createPush } from './push/port.ts';
export { createWebPush, isPushService } from './push/web.ts';

/** Each answers when its job has to run again, or null when it is done. */
export interface Notifier {
  readonly consumer: EventConsumer;
  /** The platform's own mail service, which also carries the invitations. */
  readonly mailer: NotifierParts['mailer'];
  send(orgId: string, asked: SendAsked): Promise<Date | null>;
  /** What became of the pushes that Expo took. */
  readReceipts(orgId: string, asked: Omit<SendAsked, 'channel'>): Promise<Date | null>;
  sendTest(orgId: string, membershipId: string): Promise<void>;
  nudge(orgId: string, notificationId: string): Promise<void>;
  settle(orgId: string, notificationId: string): Promise<Date | null>;
  digest(orgId: string, membershipId: string): Promise<Date | null>;
}

export function createNotifier(parts: NotifierParts): Notifier {
  return {
    consumer: createNoticeConsumer(parts),
    mailer: parts.mailer,
    send: (orgId, asked) => send(parts, orgId, asked),
    readReceipts: (orgId, asked) => readReceipts(parts, orgId, asked),
    sendTest: (orgId, membershipId) => sendTest(parts, orgId, membershipId),
    nudge: (orgId, id) => nudge(parts, orgId, id),
    settle: (orgId, id) => settle(parts, orgId, id),
    digest: (orgId, membershipId) => digest(parts, orgId, membershipId),
  };
}

/** The log's own alarm: the field `alert` is what the rules of the monitoring page on (25 section 9). */
const alertsIn = (log: Services['log']): PlatformAlerts => ({
  async page({ kind, ...named }) {
    log.error({ alert: kind, level_of_alert: 'page', ...named }, 'A stop notice reached nobody');
  },
});

export type NotifierServices = Pick<
  Services,
  'app' | 'system' | 'clock' | 'ids' | 'log' | 'jobs' | 'ports' | 'config' | 'fetch'
>;

export function trackMailer(
  mailer: Mailer,
  clock: Pick<Clock, 'now'>,
  tracker: CommsTracker = processCommsTracker,
): Mailer {
  return {
    async send(mail) {
      try {
        const sent = await mailer.send(mail);
        tracker.recordMailSent(sent.message_id, clock.now());
        return sent;
      } catch (error) {
        tracker.recordMailAttempt(false, clock.now());
        throw error;
      }
    },
  };
}

const sendSucceeded = (outcomes: readonly PushOutcome[]) =>
  outcomes.some((outcome) => outcome.state === 'sent' || outcome.state === 'refused');

export function trackPushService(
  service: PushService,
  port: Pick<PushPort, 'send'>,
  clock: Pick<Clock, 'now'>,
  tracker: CommsTracker = processCommsTracker,
): Pick<PushPort, 'send'> {
  return {
    async send(devices, message) {
      try {
        const outcomes = await port.send(devices, message);
        if (devices.length > 0) tracker.recordPushAttempt(service, sendSucceeded(outcomes), clock.now());
        return outcomes;
      } catch (error) {
        tracker.recordPushAttempt(service, false, clock.now());
        throw error;
      }
    },
  };
}

export function trackExpoPush(
  port: PushPort,
  clock: Pick<Clock, 'now'>,
  tracker: CommsTracker = processCommsTracker,
): PushPort {
  const tracked = trackPushService('expo', port, clock, tracker);
  return {
    send: tracked.send,
    async receipts(tickets) {
      try {
        const found = await port.receipts(tickets);
        if (tickets.length > 0) tracker.recordPushAttempt('expo', true, clock.now());
        return found;
      } catch (error) {
        tracker.recordPushAttempt('expo', false, clock.now());
        throw error;
      }
    },
  };
}

/** Subscribes to Resend webhook delivery reports published by the API process. */
export function listenMailReports(
  redis: Redis,
  tracker: CommsTracker = processCommsTracker,
): Promise<() => void> {
  return busOf(redis).subscribe(channels.mailReported(), (messageId) => {
    if (messageId !== null && messageId !== '') tracker.recordMailReported(messageId);
  });
}

function build(services: NotifierServices): Notifier {
  const { app, system, clock, ids, log, jobs, ports, config, fetch } = services;
  const { values } = config.api;
  if (values.ROUTE_TABLE !== 'main')
    throw new Error('The notifier runs with the configuration of the main server');
  return createNotifier({
    app,
    system,
    clock,
    ids,
    log,
    jobs,
    machines: ports.machines,
    mailer: trackMailer(
      createResendMailer({ key: config.api.secret('MAIL_KEY_FILE'), from: values.MAIL_FROM, fetch }),
      clock,
    ),
    push: createPush({
      expo: trackExpoPush(createExpoPush({ token: config.secret('PUSH_TOKEN_FILE'), fetch }), clock),
      web: trackPushService(
        'web',
        createWebPush({
          publicKey: values.WEBPUSH_PUBLIC_KEY,
          privateKey: config.secret('WEBPUSH_PRIVATE_KEY_FILE'),
          subject: config.api.appOrigin,
          fetch,
          clock,
        }),
        clock,
      ),
    }),
    alerts: alertsIn(log),
    appOrigin: config.api.appOrigin,
  });
}

const made = new WeakMap<object, Notifier>();
/** The notifier of a running worker. One for each worker, made with its first use. */
export function notifierOf(services: NotifierServices): Notifier {
  const known = made.get(services.app);
  if (known !== undefined) return known;
  const notifier = build(services);
  made.set(services.app, notifier);
  return notifier;
}

/** For a test of the worker: the notifier that its jobs and its consumer use from now on. */
export function useNotifier(services: Pick<Services, 'app'>, notifier: Notifier): void {
  made.set(services.app, notifier);
}
