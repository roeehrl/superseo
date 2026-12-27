/**
 * Serves an exported web build as production does: the same headers, the page for every address of the app,
 * and /config.json, which tells the build where its API is and the key of web push. `scripts/dev-web.sh <app> --serve` starts it, and a
 * test of the built app imports createWebServer.
 */
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface WebBuild {
  /** The folder of the build, with index.html. */
  readonly folder: string;
  /** The origin of the API that the app calls. */
  readonly api: string;
  /** The public half of the key of web push. Without it no browser can turn its notices on. */
  readonly webPushKey?: string | undefined;
  /** The payment provider's public page to cancel a purchase. Empty when nothing is sold yet. */
  readonly cancelUrl?: string | undefined;
  /** Where files are shown from. Chapter 24 section 3: images come from the app and from this host only. */
  readonly files?: string | undefined;
  /** Where a page puts a file that a person uploads. */
  readonly uploads?: string | undefined;
}

function apiSocket(api: string): string {
  const url = new URL(api);
  return `${url.protocol === 'https:' ? 'wss:' : 'ws:'}//${url.host}`;
}

/** Everything the page may load. No script that is written inline runs. */
export function contentSecurityPolicy({
  api,
  files,
  uploads,
}: Omit<WebBuild, 'folder' | 'webPushKey' | 'cancelUrl'>): string {
  const list = (...sources: (string | undefined)[]) => sources.filter((one) => one !== undefined).join(' ');
  return [
    "default-src 'none'",
    "script-src 'self'",
    // react-native-web writes its styles into an element while the page runs.
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    `img-src ${list("'self'", files, 'data:')}`,
    `connect-src ${list("'self'", api, apiSocket(api), uploads)}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
}

export const webHeaders = (build: Omit<WebBuild, 'folder'>): Readonly<Record<string, string>> => ({
  'content-security-policy': contentSecurityPolicy(build),
  'strict-transport-security': 'max-age=63072000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'cross-origin-opener-policy': 'same-origin',
  'permissions-policy': 'camera=(), geolocation=(), microphone=(), payment=()',
});

const types: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
};

export function createWebServer(build: WebBuild): Server {
  const headers = webHeaders(build);
  const config = {
    api_origin: build.api,
    web_push_key: build.webPushKey ?? '',
    cancel_url: build.cancelUrl ?? '',
  };
  const page = join(build.folder, 'index.html');
  if (!existsSync(page)) throw new Error(`There is no build in ${build.folder}`);

  return createServer((request, response) => {
    for (const [name, value] of Object.entries(headers)) response.setHeader(name, value);
    const answer = (status: number, type: string, text: string) =>
      response.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' }).end(text);
    if (request.method !== 'GET' && request.method !== 'HEAD') return answer(405, 'text/plain', 'GET only');

    const url = new URL(request.url ?? '/', 'http://localhost');
    if (url.pathname === '/config.json') {
      return answer(200, 'application/json; charset=utf-8', JSON.stringify(config));
    }
    let path: string;
    try {
      path = normalize(join(build.folder, decodeURIComponent(url.pathname)));
    } catch {
      return answer(400, 'text/plain', 'Not an address');
    }
    const inside = path.startsWith(build.folder + sep);
    const found = inside && statSync(path, { throwIfNoEntry: false })?.isFile() === true;
    // A file that is missing is missing: with the page in its place, a script would fail in a way nobody reads.
    if (!found && /^\/(?:(?:_expo|assets|fonts)\/|sw\.js$)/.test(url.pathname))
      return answer(404, 'text/plain', 'No such file');
    const file = found ? path : page;
    response.writeHead(200, {
      'content-type': types[extname(file)] ?? 'application/octet-stream',
      // The name of a built file has a hash of what is in it.
      'cache-control': url.pathname.startsWith('/_expo/static/')
        ? 'public, max-age=31536000, immutable'
        : 'no-cache',
    });
    if (request.method === 'HEAD') return response.end();
    createReadStream(file).pipe(response);
    return undefined;
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [which = 'app', port = '8081', api = 'http://localhost:8080'] = process.argv.slice(2);
  const folder = fileURLToPath(new URL(`../apps/${which}/dist/web`, import.meta.url));
  createWebServer({
    folder,
    api,
    webPushKey: process.env.WEBPUSH_PUBLIC_KEY,
    cancelUrl: process.env.CANCEL_URL,
  }).listen(Number(port), '127.0.0.1', () => {
    process.stdout.write(`${folder}\nat http://localhost:${port}, calling ${api}\n`);
  });
}
