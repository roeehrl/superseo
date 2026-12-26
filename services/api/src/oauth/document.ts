/**
 * Reads the metadata document of a client, whose address anyone may name. So the address is checked before
 * the connection: HTTPS on its own port, a name and not a number, and every address behind the name on the
 * open internet. The connection goes to the address that was checked, whatever the name answers next.
 */
import { lookup as lookupAddress } from 'node:dns/promises';
import { request as httpsRequest, type RequestOptions } from 'node:https';
import { isIP } from 'node:net';
import { isPublicIp } from '@superseo/connectors';

export interface ReadText {
  readonly status: number;
  readonly cacheControl: string;
  readonly body: string;
}

/** Throws for every address that it does not read, and for every reading that fails. */
export type ReadDocument = (address: string) => Promise<ReadText>;

const longestBody = 64 * 1024;
const longestWait = 5_000;

/** An address that names a client: HTTPS with a path, and nothing that hides where it leads. */
export function isDocumentAddress(value: string): boolean {
  if (value.length > 1000 || !value.startsWith('https://') || !/^[\x21-\x7e]+$/.test(value)) return false;
  const url = URL.parse(value);
  if (url === null || url.href !== value || url.pathname === '/' || value.includes('#')) return false;
  const host = url.hostname;
  return (
    url.username === '' &&
    url.password === '' &&
    url.port === '' &&
    host.includes('.') &&
    isIP(host.replace(/^\[|\]$/g, '')) === 0 &&
    !/\.(?:local|localhost|internal|home\.arpa)$/.test(host)
  );
}

interface Address {
  readonly address: string;
  readonly family: number;
}

export interface DocumentReaderOptions {
  readonly resolve?: (host: string) => Promise<readonly Address[]>;
  readonly request?: typeof httpsRequest;
}

export function createDocumentReader(options: DocumentReaderOptions = {}): ReadDocument {
  const { resolve = (host) => lookupAddress(host, { all: true }), request = httpsRequest } = options;

  const lookup: NonNullable<RequestOptions['lookup']> = (host, { all }, done) => {
    resolve(host).then(
      (found) => {
        const first = found[0];
        if (first === undefined || !found.every(({ address }) => isPublicIp(address))) {
          done(new Error(`${host} is not on the open internet`), '');
        } else if (all === true) done(null, [...found]);
        else done(null, first.address, first.family);
      },
      (error: Error) => done(error, ''),
    );
  };

  return async (address) => {
    if (!isDocumentAddress(address)) throw new Error('Not the address of a metadata document');
    return new Promise((answer, reject) => {
      const call = request(
        address,
        {
          lookup,
          agent: false,
          signal: AbortSignal.timeout(longestWait),
          headers: { accept: 'application/json', 'user-agent': 'SuperSEO' },
        },
        (response) => {
          const parts: Buffer[] = [];
          let size = 0;
          response.on('data', (part: Buffer) => {
            size += part.length;
            if (size > longestBody) call.destroy(new Error('The document is longer than 64 KB'));
            else parts.push(part);
          });
          response.on('error', reject);
          response.on('end', () =>
            answer({
              // A redirect is no answer: node does not follow one, and the caller takes a 200 alone.
              status: response.statusCode ?? 0,
              cacheControl: response.headers['cache-control'] ?? '',
              body: Buffer.concat(parts).toString('utf8'),
            }),
          );
        },
      );
      call.on('error', reject);
      call.end();
    });
  };
}
