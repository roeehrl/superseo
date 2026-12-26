/**
 * The platform's own mail service. `mailer` has the form of the Mailer of the API server and of the worker.
 *
 *   const mail = createFakePlatformMail({ clock });
 *   mail.sent.at(-1)?.text
 *   mail.fail('retry')                              the next one is not taken
 *   mail.report('email.bounced', sent, { ... })     what the service posts to /hooks/resend, signed
 */
import { createHmac } from 'node:crypto';

export interface FakeMail {
  readonly kind: 'sign_in' | 'invitation' | 'notice';
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly html: string;
  readonly key: string;
  readonly headers?: Readonly<Record<string, string>>;
}
export interface FakeSentMail extends FakeMail {
  readonly message_id: string;
}

export interface FakeMailReport {
  readonly headers: Readonly<Record<string, string>>;
  readonly payload: string;
}

/** The secret of the reports, as the service shows it. */
export const fakeMailReportSecret = `whsec_${Buffer.from('a secret of the reports of a test').toString('base64')}`;

export class FakeMailFailed extends Error {
  readonly retry: boolean;

  constructor(retry: boolean) {
    super('The mail service did not take the mail');
    this.name = 'FakeMailFailed';
    this.retry = retry;
  }
}

export function createFakePlatformMail(options: { clock: { now(): Date }; secret?: string }) {
  const { clock, secret = fakeMailReportSecret } = options;
  const sent: FakeSentMail[] = [];
  let failing: { retry: boolean; times: number } | undefined;
  let reports = 0;

  return {
    mailer: {
      async send(mail: FakeMail): Promise<{ message_id: string }> {
        if (failing !== undefined && failing.times > 0) {
          failing.times -= 1;
          throw new FakeMailFailed(failing.retry);
        }
        const before = sent.find(({ key }) => key === mail.key);
        if (before !== undefined) return { message_id: before.message_id };
        const message_id = `mail-${sent.length + 1}`;
        sent.push({ ...mail, message_id });
        return { message_id };
      },
    },

    /** Every mail that was taken, first to last. The same key twice is one. */
    sent: sent as readonly FakeSentMail[],
    to: (address: string): readonly FakeSentMail[] =>
      sent.filter((mail) => mail.to.toLowerCase() === address.toLowerCase()),
    /** The first address in the text of a mail. */
    linkIn(mail: Pick<FakeMail, 'text'> | undefined): string {
      const link = /https?:\/\/\S+/.exec(mail?.text ?? '')?.[0];
      if (link === undefined) throw new Error('The mail has no link');
      return link;
    },

    /** The next mails are not taken: `retry` for a service that is down, `for good` for a refused mail. */
    fail(how: 'retry' | 'for good', times = 1): void {
      failing = { retry: how === 'retry', times };
    },

    /** A report as the service posts it. `more` goes into its `data`, `at` is when it happened. */
    report(
      type: string,
      mail: Pick<FakeSentMail, 'message_id' | 'kind'>,
      more: Readonly<Record<string, unknown>> = {},
      at: Date = clock.now(),
    ): FakeMailReport {
      reports += 1;
      const now = clock.now();
      const id = `msg_${reports}`;
      const timestamp = String(Math.floor(now.getTime() / 1000));
      const payload = JSON.stringify({
        type,
        created_at: at.toISOString(),
        data: { email_id: mail.message_id, tags: { kind: mail.kind }, ...more },
      });
      const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
      const signature = createHmac('sha256', key).update(`${id}.${timestamp}.${payload}`).digest('base64');
      return {
        payload,
        headers: {
          'content-type': 'application/json',
          'svix-id': id,
          'svix-timestamp': timestamp,
          'svix-signature': `v1,${signature}`,
        },
      };
    },
  };
}
export type FakePlatformMail = ReturnType<typeof createFakePlatformMail>;
