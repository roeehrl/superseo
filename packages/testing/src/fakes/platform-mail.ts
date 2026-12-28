/**
 * The platform's own mail service. `mailer` has the form of the Mailer of the API server and of the worker.
 *
 *   const mail = createFakePlatformMail({ clock });
 *   mail.sent.at(-1)?.text
 *   mail.fail('retry')                               the next one is not taken
 *   mail.report('hard_bounce', sent, { ... })        what Brevo posts to /hooks/brevo, with Bearer auth
 */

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

/** The Bearer token of the reports, as configured on the Brevo transactional webhook. */
export const fakeMailReportSecret = 'brevo_report_secret_for_tests_32chars';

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

    /** A report as Brevo posts it. `more` goes into its body, `at` is when it happened. */
    report(
      event: string,
      mail: Pick<FakeSentMail, 'message_id' | 'kind'>,
      more: Readonly<Record<string, unknown>> = {},
      at: Date = clock.now(),
    ): FakeMailReport {
      const payload = JSON.stringify({
        event,
        'message-id': mail.message_id,
        ts_epoch: at.getTime(),
        tags: [`kind:${mail.kind}`],
        ...more,
      });
      return {
        payload,
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${secret}`,
        },
      };
    },
  };
}
export type FakePlatformMail = ReturnType<typeof createFakePlatformMail>;
