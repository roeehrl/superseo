/** The one request of a delivery. Chapter 01 section 8. */
import { type LookupAddress, lookup as resolve } from 'node:dns';
import { request } from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import { isPublicIp as isPublicAddress } from '@superseo/connectors';
import { answersWithinMs } from './schedule.ts';

export interface WebhookPost {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

/** The code of the answer, or null when the address gave none in time. Nothing of its body is read. */
export interface WebhookAnswer {
  readonly code: number | null;
}

/** The edge. A test gives the fake of @superseo/testing/fakes/webhook-address. */
export interface WebhookSender {
  post(post: WebhookPost): Promise<WebhookAnswer>;
}

export interface WebhookSenderOptions {
  /** Which IP addresses may be called. Only a test, whose server is on its own machine, changes it. */
  readonly mayCall?: (address: string) => boolean;
  readonly answersWithinMs?: number;
  /** A certificate authority besides those of the system. */
  readonly ca?: string;
}

/**
 * Calls the address over HTTPS. The connection goes to the very IP address that was checked, so a name that
 * answers differently the second time gains nothing. A redirect is not followed: it is no success.
 */
export function createWebhookSender(options: WebhookSenderOptions = {}): WebhookSender {
  const { mayCall = isPublicAddress, ca } = options;
  const within = options.answersWithinMs ?? answersWithinMs;

  const lookup: LookupFunction = (hostname, given, callback) => {
    resolve(hostname, { ...given, all: true }, (error, found) => {
      if (error) return callback(error, '', 0);
      const allowed = (found as LookupAddress[]).filter(({ address }) => mayCall(address));
      const first = allowed[0];
      if (first === undefined) {
        return callback(new Error(`${hostname} is not on the public internet`), '', 0);
      }
      if (given.all === true) return callback(null, allowed);
      return callback(null, first.address, first.family);
    });
  };

  return {
    post: ({ url, headers, body }) =>
      new Promise((done) => {
        const target = new URL(url);
        const host = target.hostname.replace(/^\[|\]$/g, '');
        // A bare IP address is never looked up, so it is checked here.
        if (target.protocol !== 'https:' || (isIP(host) !== 0 && !mayCall(host))) {
          done({ code: null });
          return;
        }
        const sent = request(
          target,
          {
            method: 'POST',
            headers: { ...headers, 'content-length': Buffer.byteLength(body) },
            lookup,
            agent: false,
            signal: AbortSignal.timeout(within),
            ...(ca === undefined ? {} : { ca }),
          },
          (response) => {
            done({ code: response.statusCode ?? null });
            response.destroy();
          },
        );
        sent.on('error', () => done({ code: null }));
        sent.end(body);
      }),
  };
}

export const isSuccess = ({ code }: WebhookAnswer): boolean => code !== null && code >= 200 && code < 300;
