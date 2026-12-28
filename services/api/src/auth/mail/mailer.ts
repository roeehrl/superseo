/**
 * The platform's own mail: sign-in links, invitations and notices. Chapter 25 section 4. The customer's
 * mailbox is never used for these, and this never carries anything in a customer's name.
 */

/** What the mail is for. The delivery report brings it back. */
export type MailKind = 'sign_in' | 'invitation' | 'notice';

export interface Mail {
  readonly kind: MailKind;
  readonly to: string;
  readonly subject: string;
  /** Both forms say the same. */
  readonly text: string;
  readonly html: string;
  /**
   * The same key within a day is the same mail: it is sent once, however often the job is tried. 1 to 200
   * characters.
   */
  readonly key: string;
  /** More headers, such as `List-Unsubscribe` on a notice. */
  readonly headers?: Readonly<Record<string, string>>;
}

export interface MailSent {
  /** The service's own id of the message: `notification_deliveries.provider_message_id`. */
  readonly message_id: string;
}

export interface Mailer {
  /** The service took the mail. Whether it arrived comes later, by a signed report. */
  send(mail: Mail): Promise<MailSent>;
}

/** The service did not take the mail. */
export class MailFailed extends Error {
  /** False: the same mail would be refused again, so nobody should try it again as it is. */
  readonly retry: boolean;

  constructor(message: string, retry: boolean) {
    super(message);
    this.name = 'MailFailed';
    this.retry = retry;
  }
}

/** For a mailer that throws an error of its own class, as a fake does. */
export const isWorthRetry = (error: unknown): boolean =>
  !(typeof error === 'object' && error !== null && (error as { retry?: unknown }).retry === false);
