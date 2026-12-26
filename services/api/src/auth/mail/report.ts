/**
 * What the mail service reports about a mail it took. Signed by the scheme of Standard Webhooks, as Svix
 * makes it: https://docs.svix.com/receiving/verifying-payloads/how-manual
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { MailKind } from './mailer.ts';
import { kindTag } from './resend.ts';

/** A report that is older or newer than this is refused: a caught one cannot be played again later. */
const toleranceMs = 5 * 60_000;

export interface SignedReport {
  readonly id: string | undefined;
  readonly timestamp: string | undefined;
  readonly signature: string | undefined;
  /** The body byte for byte: the signature is over that. */
  readonly body: string;
}

export function isSigned(report: SignedReport, secret: string, now: Date): boolean {
  const { id, timestamp, signature, body } = report;
  if (id === undefined || timestamp === undefined || signature === undefined) return false;
  if (!/^\d{1,12}$/.test(timestamp)) return false;
  if (Math.abs(now.getTime() - Number(timestamp) * 1000) > toleranceMs) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const wanted = createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest();
  // More than one while the secret is being changed.
  return signature.split(' ').some((part) => {
    const [version, value = ''] = part.split(',');
    const given = Buffer.from(value, 'base64');
    return version === 'v1' && given.length === wanted.length && timingSafeEqual(given, wanted);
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
  type: z.string(),
  created_at: z.string(),
  data: z.object({
    email_id: z.string().min(1).optional(),
    tags: z.record(z.string(), z.string()).optional().catch(undefined),
    bounce: z.object({ type: z.string().optional() }).optional(),
  }),
});
const kinds: readonly string[] = ['sign_in', 'invitation', 'notice'] satisfies MailKind[];

/** Undefined for a report that says nothing we keep, such as a delay or a click. Throws for a wrong body. */
export function readReport(body: string): MailReport | undefined {
  const { type, created_at, data } = reportSchema.parse(JSON.parse(body));
  const failure = failureOf(type, data.bounce?.type);
  if (failure === undefined || data.email_id === undefined) return undefined;
  const kind = data.tags?.[kindTag];
  const at = new Date(created_at);
  if (Number.isNaN(at.getTime())) throw new Error('The report has no time');
  return {
    message_id: data.email_id,
    at,
    kind: kind !== undefined && kinds.includes(kind) ? (kind as MailKind) : null,
    failure,
  };
}

function failureOf(type: string, bounce: string | undefined): MailFailure | null | undefined {
  switch (type) {
    case 'email.sent':
    case 'email.delivered':
      return null;
    case 'email.bounced':
      return bounce === 'Permanent' ? 'hard_bounce' : 'soft_bounce';
    case 'email.complained':
      return 'complaint';
    case 'email.suppressed':
      return 'suppressed';
    case 'email.failed':
      return 'not_sent';
    default:
      return undefined;
  }
}
