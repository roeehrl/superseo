/** A browser with its cookies, as the servers of a test meet it. */
import type { TestServer } from '@superseo/api/testing';

export interface Reply {
  readonly status: number;
  readonly headers: Readonly<Record<string, string | string[] | number | undefined>>;
  readonly setCookies: readonly string[];
  // biome-ignore lint/suspicious/noExplicitAny: a test looks into an answer of any form.
  readonly body: any;
  /** Where a redirect goes. */
  readonly location: string;
}

export interface Browser {
  readonly cookies: Map<string, string>;
  /** As the app's own page posts. */
  post(path: string, body?: unknown, headers?: Record<string, string>): Promise<Reply>;
  /** As the app's own page reads. */
  get(path: string, headers?: Record<string, string>): Promise<Reply>;
  /** Opens an address of the server, as following a link or a redirect does: there is no Origin. */
  open(url: string, headers?: Record<string, string>): Promise<Reply>;
}

const safari =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15';

export function createBrowser(server: TestServer, userAgent = safari): Browser {
  const cookies = new Map<string, string>();

  async function send(
    method: 'GET' | 'POST',
    url: string,
    headers: Record<string, string>,
    payload?: unknown,
  ): Promise<Reply> {
    const cookie = [...cookies].map(([name, value]) => `${name}=${value}`).join('; ');
    const response = await server.http.inject({
      method,
      url,
      headers: { 'user-agent': userAgent, ...(cookie === '' ? {} : { cookie }), ...headers },
      ...(payload === undefined ? {} : { payload: payload as object }),
    });
    const setCookies = [response.headers['set-cookie'] ?? []].flat();
    for (const line of setCookies) {
      const [pair = ''] = line.split(';');
      const at = pair.indexOf('=');
      if (/; Max-Age=0(?:;|$)/.test(line)) cookies.delete(pair.slice(0, at));
      else cookies.set(pair.slice(0, at), pair.slice(at + 1));
    }
    const isJson = String(response.headers['content-type'] ?? '').includes('json');
    return {
      status: response.statusCode,
      headers: response.headers,
      setCookies,
      body: isJson && response.payload !== '' ? response.json() : response.payload,
      location: String(response.headers.location ?? ''),
    };
  }

  const { appOrigin } = server.api.config;
  return {
    cookies,
    post: (path, body = {}, headers = {}) =>
      send('POST', path, { origin: appOrigin, 'x-superseo-app': '1', ...headers }, body),
    get: (path, headers = {}) => send('GET', path, { origin: appOrigin, ...headers }),
    open(url, headers = {}) {
      const { pathname, search } = new URL(url);
      return send('GET', `${pathname}${search}`, headers);
    },
  };
}
