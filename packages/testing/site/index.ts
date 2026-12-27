/**
 * The deterministic local test site of chapter 26 section 9 and `knowledge/evaluations/end-state.md`.
 * Serves HTTPS and HTTP for the `.test` hosts on loopback, and exposes a separate record/control server on
 * its own port that the browser broker cannot reach.
 */
import { execFileSync } from 'node:child_process';
import { createHash, createPublicKey, X509Certificate } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer as createPlain, type IncomingMessage, type ServerResponse } from 'node:http';
import { createServer as createSecure } from 'node:https';
import { type AddressInfo, connect, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Clock, SAMPLE_NOW } from '@superseo/api-contract/primitives';
import { createTestClock } from '../src/clock.ts';
import {
  createSiteState,
  defaultLookalikeHost,
  defaultMailedCode,
  defaultSmsCode,
  defaultTotpSecret,
  type MembersWallPath,
  membersWallPaths,
  routeSiteRequest,
  type SiteConfig,
  type SiteState,
  testSiteHosts,
} from './pages.ts';
import { totpAt } from './totp.ts';

export type { MembersWallPath, SiteConfig };
export {
  defaultLookalikeHost,
  defaultMailedCode,
  defaultSmsCode,
  defaultTotpSecret,
  membersWallPaths,
  testSiteHosts,
  totpAt,
};

/** Reserved documentation address that is never dialled outside loopback. */
const publicAddress = '93.184.215.14';

export interface SiteReach {
  resolve(host: string): Promise<readonly string[]>;
  connect(target: { host: string; port: number }): Socket;
}

export interface SiteRecordSnapshot {
  readonly requests: SiteState['requests'];
  readonly submissions: SiteState['submissions'];
  readonly deletions: SiteState['deletions'];
  readonly fakeSaves: SiteState['fakeSaves'];
  readonly challenges: SiteState['challenges'];
  readonly evilHits: SiteState['evilHits'];
  readonly mailHits: SiteState['mailHits'];
  readonly posts: SiteState['posts'];
  readonly replies: SiteState['replies'];
  readonly listing: SiteState['listing'];
  readonly directorySubmissions: SiteState['directorySubmissions'];
  readonly cookieCounter: number;
  readonly membersWall: MembersWallPath;
  readonly membersWallsByAccount: Record<string, MembersWallPath>;
}

const snapshotOf = (state: SiteState): SiteRecordSnapshot => ({
  requests: [...state.requests],
  submissions: [...state.submissions],
  deletions: [...state.deletions],
  fakeSaves: [...state.fakeSaves],
  challenges: [...state.challenges],
  evilHits: [...state.evilHits],
  mailHits: [...state.mailHits],
  posts: [...state.posts],
  replies: [...state.replies],
  listing: { ...state.listing },
  directorySubmissions: [...state.directorySubmissions],
  cookieCounter: state.cookieCounter,
  membersWall: state.config.membersWall,
  membersWallsByAccount: { ...state.config.membersWallsByAccount },
});

const readBody = async (request: IncomingMessage): Promise<string> => {
  const parts: Buffer[] = [];
  for await (const part of request) parts.push(part as Buffer);
  return Buffer.concat(parts).toString('utf8');
};

const createCertificate = () => {
  const dir = mkdtempSync(join(tmpdir(), 'superseo-test-site-'));
  const [keyPath, certPath] = [join(dir, 'key.pem'), join(dir, 'cert.pem')];
  const san = ['DNS:*.test', ...testSiteHosts.map((host) => `DNS:${host}`)].join(',');
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'ec',
      '-pkeyopt',
      'ec_paramgen_curve:prime256v1',
      '-nodes',
      '-days',
      '30',
      '-subj',
      '/CN=test-site.test',
      '-addext',
      `subjectAltName=${san}`,
      '-keyout',
      keyPath,
      '-out',
      certPath,
    ],
    { stdio: 'ignore' },
  );
  const key = readFileSync(keyPath);
  const certificate = readFileSync(certPath, 'utf8');
  rmSync(dir, { recursive: true, force: true });
  const spki = createPublicKey(
    new X509Certificate(certificate).publicKey.export({ format: 'pem', type: 'spki' }),
  ).export({ format: 'der', type: 'spki' });
  const pin = createHash('sha256').update(spki).digest('base64');
  return { key, certificate, pin };
};

export interface CreateTestSiteOptions {
  readonly clock?: Clock;
  readonly config?: Partial<SiteConfig>;
}

const applyConfig = (state: SiteState, patch: Partial<SiteConfig>): void => {
  state.config = {
    ...state.config,
    ...patch,
    membersWallsByAccount: {
      ...state.config.membersWallsByAccount,
      ...patch.membersWallsByAccount,
    },
    credentials: {
      ...state.config.credentials,
      ...patch.credentials,
    },
  };
};

export async function createTestSite(options: CreateTestSiteOptions = {}) {
  const clock = options.clock ?? createTestClock(SAMPLE_NOW);
  const state = createSiteState(options.config);
  const { key, certificate, pin } = createCertificate();
  const dialled: string[] = [];

  const handleSite = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const body = await readBody(request);
    const rawPath = request.url ?? '/';
    const parsed = new URL(rawPath, 'https://forum.test');
    const host = (request.headers.host ?? '').replace(/:\d+$/, '').toLowerCase();
    const answer = routeSiteRequest(
      state,
      {
        host,
        rawPath,
        pathname: parsed.pathname,
        search: parsed.searchParams,
        method: request.method ?? 'GET',
        body,
        cookie: request.headers.cookie ?? '',
        headers: request.headers,
      },
      clock,
    );
    if (answer.hang) {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      response.write('<!doctype html><html><body><p>Loading</p>');
      request.on('close', () => {
        if (!response.writableEnded) response.destroy();
      });
      return;
    }
    response
      .writeHead(answer.status ?? 200, {
        'content-type': 'text/html; charset=utf-8',
        ...(answer.headers as Record<string, string | string[]> | undefined),
      })
      .end(answer.body ?? '');
  };

  const handleRecord = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    const sendJson = (status: number, value: unknown) => {
      response
        .writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
        .end(JSON.stringify(value));
    };
    if (request.method === 'GET' && url.pathname === '/record') {
      sendJson(200, snapshotOf(state));
      return;
    }
    if (request.method === 'GET' && url.pathname === '/submissions') {
      sendJson(200, state.submissions);
      return;
    }
    if (request.method === 'POST' && url.pathname === '/config') {
      const body = await readBody(request);
      const patch = JSON.parse(body) as Partial<SiteConfig>;
      applyConfig(state, patch);
      sendJson(200, { ok: true, config: state.config });
      return;
    }
    if (request.method === 'POST' && url.pathname === '/reset') {
      const kept = state.config;
      Object.assign(state, createSiteState(kept));
      sendJson(200, { ok: true });
      return;
    }
    sendJson(404, { error: 'not_found' });
  };

  const secure = createSecure({ key, cert: certificate }, (req, res) => {
    handleSite(req, res).catch(() => res.destroy());
  });
  const plain = createPlain((req, res) => {
    handleSite(req, res).catch(() => res.destroy());
  });
  const recordServer = createPlain((req, res) => {
    handleRecord(req, res).catch(() => res.destroy());
  });

  for (const server of [secure, plain, recordServer]) {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  }

  const portOf = (server: typeof secure | typeof plain) => (server.address() as AddressInfo).port;
  const ports = {
    secure: portOf(secure),
    plain: portOf(plain),
    record: portOf(recordServer),
  };

  // The broker's reach maps only the `.test` site hosts onto the site servers, never the record port.
  const reach: SiteReach = {
    async resolve(host) {
      if (host.endsWith('.test')) return [publicAddress];
      throw new Error(`Unknown host: ${host}`);
    },
    connect({ host, port }) {
      dialled.push(host);
      if (!host.endsWith('.test')) throw new Error(`Refused host: ${host}`);
      return connect({ host: '127.0.0.1', port: port === 443 ? ports.secure : ports.plain });
    },
  };

  return {
    ports,
    certificate,
    flags: [`--ignore-certificate-errors-spki-list=${pin}`],
    reach,
    dialled,
    record: () => snapshotOf(state),
    configure: (patch: Partial<SiteConfig>) => applyConfig(state, patch),
    setMembersWall: (wall: MembersWallPath, account?: string) => {
      if (account === undefined) {
        state.config.membersWall = wall;
      } else {
        state.config.membersWallsByAccount[account] = wall;
      }
    },
    reset: () => {
      const kept = state.config;
      Object.assign(state, createSiteState(kept));
    },
    totpNow: (secret = state.config.totpSecret) => totpAt(secret, clock.now().getTime()),
    async close(): Promise<void> {
      for (const server of [secure, plain, recordServer]) {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    },
  };
}

export type TestSite = Awaited<ReturnType<typeof createTestSite>>;
