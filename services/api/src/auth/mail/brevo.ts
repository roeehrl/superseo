/** The mail-sending service: Brevo. https://developers.brevo.com/reference/sendtransacemail */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { type Mailer, MailFailed } from './mailer.ts';

export const brevoAddress = 'https://api.brevo.com/v3/smtp/email';
/** Prefix of the tag that says what a mail was for, on the mail and on each report about it. */
export const kindTagPrefix = 'kind:';

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Brevo requires `Idempotency-Key` to be a valid UUID. Non-UUID keys map deterministically to UUIDv5. */
export function idempotencyKeyOf(key: string): string {
  if (uuidPattern.test(key)) return key.toLowerCase();
  const bytes = Buffer.from(createHash('sha256').update(`brevo:idempotency:${key}`).digest().subarray(0, 16));
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x50;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

const sentSchema = z.object({ messageId: z.string().min(1) });
const errorSchema = z.object({ code: z.string().default('') });

export interface BrevoOptions {
  readonly key: string;
  /** `SuperSEO <notices@…>` or a bare address of the authenticated sending domain. */
  readonly from: string;
  readonly fetch: typeof fetch;
}

export function parseSender(from: string): { readonly name?: string; readonly email: string } {
  const matched = /^(.*?)\s*<([^<>]+)>\s*$/.exec(from.trim());
  if (matched === null) return { email: from.trim() };
  const rawName = (matched[1] ?? '').trim().replace(/^"(.*)"$/, '$1');
  const email = (matched[2] ?? '').trim();
  return rawName.length > 0 ? { name: rawName, email } : { email };
}

export function createBrevoMailer(options: BrevoOptions): Mailer {
  const sender = parseSender(options.from);
  return {
    async send(mail) {
      const idempotencyKey = idempotencyKeyOf(mail.key);
      let response: Response;
      try {
        response = await options.fetch(brevoAddress, {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(15_000),
          headers: {
            accept: 'application/json',
            'api-key': options.key,
            'content-type': 'application/json',
          },
          body: JSON.stringify({
            sender,
            to: [{ email: mail.to }],
            subject: mail.subject,
            textContent: mail.text,
            htmlContent: mail.html,
            tags: [`${kindTagPrefix}${mail.kind}`],
            headers: { ...mail.headers, 'Idempotency-Key': idempotencyKey },
          }),
        });
      } catch (error) {
        throw new MailFailed(`The mail service was not reached: ${nameOf(error)}`, true);
      }
      const body: unknown = await response.json().catch(() => null);
      if (response.ok) {
        const sent = sentSchema.safeParse(body);
        if (sent.success) return { message_id: sent.data.messageId };
        throw new MailFailed('The mail service answered with no id', true);
      }
      // The error code alone: its message can hold the recipient address.
      const code = errorSchema.safeParse(body).data?.code ?? '';
      if (response.status === 400 && code === 'duplicate_parameter') {
        return { message_id: `duplicate:${idempotencyKey}` };
      }
      const retry = response.status === 429 || response.status >= 500;
      throw new MailFailed(`The mail service answered ${response.status} ${code}`.trimEnd(), retry);
    },
  };
}

const nameOf = (error: unknown): string => (error instanceof Error ? error.name : 'unknown');
