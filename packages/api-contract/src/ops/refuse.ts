/**
 * A refusal. Chapter 20 section 2 has the closed list of reasons, and what `next` says for each.
 *
 *   throw refuse.notFound('fact');
 *
 * A throw undoes the whole transaction of the call. The pipeline makes the answer from it and logs it.
 */
import type { LoginLevel } from '../manifest/access.ts';
import type { Refusal } from '../primitives/answer.ts';

type Next = NonNullable<Refusal['next']>;

export class RefusedError extends Error {
  readonly refusal: Refusal;

  constructor(refusal: Refusal) {
    super(refusal.next?.text ?? refusal.reason);
    this.name = 'RefusedError';
    this.refusal = refusal;
  }
}

const refused = (refusal: Refusal): RefusedError => new RefusedError(refusal);

export const refuse = {
  /** `record` in words: "fact". A record of another organization answers the same. */
  notFound: (record: string): RefusedError =>
    refused({ reason: 'not_found', next: { text: `There is no such ${record} in this organization.` } }),

  /** An input is wrong. `text` says what is allowed. */
  invalid: (field: string, text: string): RefusedError =>
    refused({ reason: 'invalid', field, next: { text } }),

  /** The record's state does not allow it. `operation` is the one that fits, where there is one. */
  state: (current: string, text: string, operation?: string): RefusedError =>
    refused({
      reason: 'state',
      next: { text: `It is ${current}. ${text}`, ...(operation === undefined ? {} : { operation }) },
    }),

  role: (needs: string, text = `This needs the role ${needs}.`): RefusedError =>
    refused({ reason: 'role', needs, next: { text } }),

  level: (needs: LoginLevel): RefusedError =>
    refused({
      reason: 'level',
      needs,
      next: {
        text: `This login needs the level ${needs}. The person approves a new login at that level.`,
        screen: 'OAuthApprove',
      },
    }),

  /** A check that cannot be overridden failed: the check, and the words it flagged. */
  guardrail: (check: string, text: string, next: Omit<Next, 'text'> = {}): RefusedError =>
    refused({ reason: 'guardrail', field: check, next: { text, ...next } }),

  limit: (text: string, retryAt?: Date): RefusedError =>
    refused({
      reason: 'limit',
      next: { text, ...(retryAt === undefined ? {} : { retry_at: retryAt.toISOString() }) },
    }),

  /** `text` names the budget and who may raise it. */
  budget: (text: string, next: Omit<Next, 'text'> = {}): RefusedError =>
    refused({ reason: 'budget', next: { text, ...next } }),

  /** A pause or a kill switch is on. On the main server the text never names an admin operation. */
  paused: (text: string, next: Omit<Next, 'text'> = {}): RefusedError =>
    refused({ reason: 'switch', next: { text, ...next } }),

  scope: (text = 'This agent works for another product.'): RefusedError =>
    refused({ reason: 'scope', next: { text } }),

  /** An approval, a pass, a login or a sign-in is past its time. `text` says what to ask for again. */
  expired: (text: string, next: Omit<Next, 'text'> = {}): RefusedError =>
    refused({ reason: 'expired', next: { text, ...next } }),

  never: (next: Next): RefusedError => refused({ reason: 'never', next }),
} as const;

/** What the main server says where the platform's own team decides. Chapter 01 section 5. */
export const askSupport = 'Ask SuperSEO support.';
