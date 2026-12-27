/**
 * What NimerPay tells the platform of by itself, such as a plan that was paid for or a charge that failed. Chapter 20
 * section 5: signed by the provider, with no caller.
 *
 *   const read = readNotice({ headers, body, app, previous });
 *
 * NimerPay's own SDK checks it: the signature over the bytes as they came, the time, the id, the system, and the fields
 * that each kind of event has. This says which secrets count, and what kind of refusal it is.
 *
 * An event may come twice, late and out of its order. Its `id` is the same each time, and `version` of a customer's
 * state says which of two is the newer. A type that the SDK does not know comes as a plain event.
 *
 * The time of the signature is compared with that of the machine, because it is that of the world: no `Clock` of ours is
 * asked here, and nowhere else is that so.
 */
import { WebhookError, WrongEnvironment } from 'nimerpay-sdk/errors';
import type { Event } from 'nimerpay-sdk/events';
import { type Environment, environmentOf } from 'nimerpay-sdk/keys';
import { type HeadersLike, sign, verifyWebhook } from 'nimerpay-sdk/webhooks';
import type { Credential } from '../../core/adapter.ts';

export {
  CatalogueUpdated,
  CheckoutCompleted,
  CustomerDeleted,
  CustomerStateChanged,
  DisputeLost,
  DisputeOpened,
  DisputeWon,
  DocumentIssued,
  type Event,
  GrantExpiring,
  GrantIssued,
  GrantRevoked,
  PaymentFailed,
  PaymentMethodExpiring,
  PaymentSucceeded,
  RefundFailed,
  RefundSucceeded,
  WebhookTest,
} from 'nimerpay-sdk/events';
export { type CustomerState, customerStateSchema } from './state.ts';

export type ReadNotice =
  | { readonly ok: true; readonly event: Event }
  | {
      readonly ok: false;
      /**
       * `not_configured`: ours to mend, so NimerPay is to send it again. `refused`: it is not signed, or not now.
       * `other_system`: it is of the sandbox and the key is live, or the other way round.
       */
      readonly reason: 'not_configured' | 'refused' | 'other_system';
      /** In words for a log and for NimerPay. It holds nothing of the event. */
      readonly message: string;
    };

const systemOf = (credential: Credential | null): Environment | null => {
  try {
    const key = credential?.api_key;
    return typeof key === 'string' ? environmentOf(key.trim()) : null;
  } catch {
    return null;
  }
};

/** Null for what is no secret of an endpoint. One of those among good ones would have the SDK refuse them all. */
function secretOf(credential: Credential | null): string | null {
  const secret = credential?.webhook_secret;
  if (typeof secret !== 'string' || secret.trim() === '') return null;
  try {
    sign(secret, 'x', 0, '');
    return secret;
  } catch {
    return null;
  }
}

/** `app` and `previous` are what `provider_apps` holds: the credential, and for 24 hours after a change the one before. */
export function readNotice(given: {
  readonly headers: HeadersLike;
  /** As it came. A body that was parsed and written again has another signature. */
  readonly body: Uint8Array;
  readonly app: Credential | null;
  readonly previous: Credential | null;
}): ReadNotice {
  const { headers, body, app, previous } = given;
  const no = (reason: 'not_configured' | 'refused' | 'other_system', message: string) =>
    ({ ok: false, reason, message }) as const;
  const environment = systemOf(app);
  if (environment === null) return no('not_configured', 'The platform has no key for NimerPay');
  const secrets = [secretOf(app), systemOf(previous) === environment ? secretOf(previous) : null].filter(
    (secret) => secret !== null,
  );
  if (secrets.length === 0)
    return no('not_configured', 'The platform has no secret for the events of NimerPay');
  try {
    return { ok: true, event: verifyWebhook(body, headers, secrets, { environment }) };
  } catch (error) {
    if (error instanceof WrongEnvironment) return no('other_system', error.message);
    if (!(error instanceof WebhookError)) throw error;
    // The words of the parser quote what it could not read.
    const isQuoted = error.cause instanceof SyntaxError;
    return no('refused', isQuoted ? 'The message is signed, and is no JSON' : error.message);
  }
}
