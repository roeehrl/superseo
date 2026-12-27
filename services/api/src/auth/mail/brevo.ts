/** The mail-sending service: Brevo. https://developers.brevo.com/reference/sendtransacemail */
import { z } from 'zod';
import { type Mailer, MailFailed } from './mailer.ts';

export const brevoAddress = 'https://api.brevo.com/v3/smtp/email';
/** Prefix of the tag that says what a mail was for, on the mail and on each report about it. */
export const kindTagPrefix = 'kind:';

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
            headers: { ...mail.headers, 'Idempotency-Key': mail.key },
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
      const retry = response.status === 429 || response.status >= 500;
      throw new MailFailed(`The mail service answered ${response.status} ${code}`.trimEnd(), retry);
    },
  };
}

const nameOf = (error: unknown): string => (error instanceof Error ? error.name : 'unknown');
