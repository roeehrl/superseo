/**
 * How a film goes to the platform's file store and a released file comes from it (23 section 14). The link is the
 * platform's word alone, so the machine looks at it itself: only the file store, only encrypted, only an address
 * of the public internet, and to nowhere that an answer names. A link is good for whoever reads it, so no error
 * says one.
 */
import { createOutsideFetch } from '@superseo/connectors';

/** Where the file store of the platform is, when the configuration says nothing else. */
export const filesHost = '*.r2.cloudflarestorage.com';
export const filesHostPattern = /^(?:\*\.)?(?:[a-z0-9-]+\.)+[a-z0-9-]+$/;

const isAt = (host: string, pattern: string) =>
  pattern.startsWith('*.') ? host.endsWith(pattern.slice(1)) : host === pattern;

export function createFilesFetch(options: {
  /** The one host, or everything below one: `*.files.example`. */
  readonly host: string;
  /** Checks the address that the name leads to, and follows no redirect. */
  readonly outside?: typeof fetch;
}): typeof fetch {
  const { host, outside = createOutsideFetch() } = options;
  return async (input, init) => {
    const url = URL.parse(input instanceof Request ? input.url : String(input));
    if (url === null || url.protocol !== 'https:' || url.port !== '' || !isAt(url.hostname, host)) {
      throw new Error('A link of the platform does not lead to its file store');
    }
    const answer = await outside(url, init);
    if (answer.status >= 300 && answer.status < 400) {
      await answer.body?.cancel().catch(() => {});
      throw new Error('The file store sends its reader on, which nobody follows');
    }
    return answer;
  };
}
