/**
 * What the mail service (Brevo) reports about a mail it took. Authenticated by a shared Bearer token set on the
 * transactional webhook: https://developers.brevo.com/docs/transactional-webhooks
 */
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { kindTagPrefix } from './brevo.ts';
import type { MailKind } from './mailer.ts';

/**
 * Checks `Authorization: Bearer <token>` in constant time. Supports one token, or two newline-separated tokens
 * while the webhook secret is being rotated.
 */
export function isSigned(authorization: string | undefined, secret: string): boolean {
  if (authorization === undefined) return false;
  const match = /^Bearer\s+(\S+)$/i.exec(authorization.trim());
  const given = match?.[1];
  if (given === undefined || given.length === 0) return false;
  const givenBuf = Buffer.from(given, 'utf8');
  return secret
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length >= 16)
    .some((expected) => {
      const wanted = Buffer.from(expected, 'utf8');
      return givenBuf.length === wanted.length && timingSafeEqual(givenBuf, wanted);
    });
}

/** `notification_deliveries.failed_reason` of a mail. After the first three the address gets no more mail. */
export const mailFailures = ['hard_bounce', 'complaint', 'suppressed', 'soft_bounce', 'not_sent'] as const;
export type MailFailure = (typeof mailFailures)[number];

/**
 * The reasons that hold for the address and not for the one mail: the notifier sends it nothing more, and
 * Notifications says so (chapter 25 section 4).
 */
export const endsMailTo = (reason: string | null): boolean =>
  reason === 'hard_bounce' || reason === 'complaint' || reason === 'suppressed';

export interface MailReport {
  readonly message_id: string;
  readonly at: Date;
  readonly kind: MailKind | null;
  /** Null: it was accepted, or it arrived. */
  readonly failure: MailFailure | null;
}

const reportSchema = z.object({
  event: z.string(),
  'message-id': z.string().min(1).optional(),
  ts_epoch: z.number().int().optional(),
  ts_event: z.number().int().optional(),
  ts: z.number().int().optional(),
  date: z.string().optional(),
  tags: z.array(z.string()).optional().catch(undefined),
  tag: z.string().optional(),
});
const kinds: readonly string[] = ['sign_in', 'invitation', 'notice'] satisfies MailKind[];

function parseTagFallback(tag: string | undefined): readonly string[] {
  if (tag === undefined || tag.length === 0) return [];
  if (tag.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(tag);
      if (Array.isArray(parsed)) return parsed.filter((item): item is string => typeof item === 'string');
    } catch {
      return [tag];
    }
  }
  return [tag];
}

/** Undefined for a report that says nothing we keep, such as a delay or a click. Throws for a wrong body. */
export function readReport(body: string): MailReport | undefined {
  const parsed = reportSchema.parse(JSON.parse(body));
  const messageId = parsed['message-id'];
  const failure = failureOf(parsed.event);
  if (failure === undefined || messageId === undefined) return undefined;
  const tagList = parsed.tags ?? parseTagFallback(parsed.tag);
  const kindTag = tagList.find((item) => item.startsWith(kindTagPrefix));
  const kind = kindTag?.slice(kindTagPrefix.length);
  const at =
    parsed.ts_epoch !== undefined
      ? new Date(parsed.ts_epoch)
      : parsed.ts_event !== undefined
        ? new Date(parsed.ts_event * 1000)
        : parsed.ts !== undefined
          ? new Date(parsed.ts * 1000)
          : parsed.date !== undefined
            ? new Date(parsed.date)
            : new Date('');
  if (Number.isNaN(at.getTime())) throw new Error('The report has no time');
  return {
    message_id: messageId,
    at,
    kind: kind !== undefined && kinds.includes(kind) ? (kind as MailKind) : null,
    failure,
  };
}

function failureOf(event: string): MailFailure | null | undefined {
  switch (event) {
    case 'request':
    case 'sent':
    case 'delivered':
      return null;
    case 'soft_bounce':
      return 'soft_bounce';
    case 'hard_bounce':
    case 'invalid_email':
      return 'hard_bounce';
    case 'spam':
    case 'complaint':
      return 'complaint';
    case 'blocked':
    case 'unsubscribed':
      return 'suppressed';
    case 'error':
      return 'not_sent';
    default:
      return undefined;
  }
}
