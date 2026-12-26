/** The mail-sending service: Resend. https://resend.com/docs/api-reference/emails/send-email */
import { z } from 'zod';
import { type Mailer, MailFailed } from './mailer.ts';

export const resendAddress = 'https://api.resend.com/emails';
/** The tag that says what a mail was for, on the mail and on each report about it. */
export const kindTag = 'kind';

const sentSchema = z.object({ id: z.string().min(1) });
const errorSchema = z.object({ name: z.string().default('') });

export interface ResendOptions {
  readonly key: string;
  /** `SuperSEO <notices@…>`: an address of the domain that has the three records. */
  readonly from: string;
  readonly fetch: typeof fetch;
}

export function createResendMailer(options: ResendOptions): Mailer {
  return {
    async send(mail) {
      let response: Response;
      try {
        response = await options.fetch(resendAddress, {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(15_000),
          headers: {
            authorization: `Bearer ${options.key}`,
            'content-type': 'application/json',
            'idempotency-key': mail.key,
          },
          body: JSON.stringify({
            from: options.from,
            to: [mail.to],
            subject: mail.subject,
            text: mail.text,
            html: mail.html,
            tags: [{ name: kindTag, value: mail.kind }],
            ...(mail.headers === undefined ? {} : { headers: mail.headers }),
          }),
        });
      } catch (error) {
        throw new MailFailed(`The mail service was not reached: ${nameOf(error)}`, true);
      }
      const body: unknown = await response.json().catch(() => null);
      if (response.ok) {
        const sent = sentSchema.safeParse(body);
        if (sent.success) return { message_id: sent.data.id };
        throw new MailFailed('The mail service answered with no id', true);
      }
      // The name of the error alone: its text can hold the address.
      const name = errorSchema.safeParse(body).data?.name ?? '';
      const retry =
        response.status === 429 ||
        response.status >= 500 ||
        (response.status === 409 && name === 'concurrent_idempotent_requests');
      throw new MailFailed(`The mail service answered ${response.status} ${name}`.trimEnd(), retry);
    },
  };
}

const nameOf = (error: unknown): string => (error instanceof Error ? error.name : 'unknown');
