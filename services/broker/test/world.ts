/** What the tests of the broker share: where the programs are, and one session with a platform that a test plays. */
import { existsSync, realpathSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { systemClock } from '@superseo/api-contract/primitives';
import {
  type AnswerOf,
  type ApiAskName,
  type ApiAsks,
  type ArgsTo,
  apiAsks,
  type BrokerAsks,
  brokerAsks,
  newIdentityKey,
  newSealingKey,
  type SessionToOpen,
  sealBox,
} from '@superseo/browser-protocol';
import { createTestClock } from '@superseo/testing';
import { createLog } from '../src/log.ts';
import { programsWith } from '../src/machine.ts';
import { createCloudPlace } from '../src/place/cloud.ts';
import type { Place } from '../src/place/place.ts';
import { createSession } from '../src/session/session.ts';
import type { Site } from './site.ts';

const pathOf = (...places: string[]) => places.find((path) => existsSync(path)) ?? (places[0] as string);
/** The wrapper of a machine for tests is no browser: the program itself stands beside it. */
const chromium = realpathSync(
  pathOf(
    process.env.TEST_CHROMIUM ?? '',
    '/usr/lib/chromium/chromium',
    '/opt/pw-browsers/chromium-1243/real/chrome-linux64/chrome',
    '/opt/pw-browsers/chromium',
  ),
);
export const programsOf = (site: Site) => ({
  ...programsWith(chromium),
  ffmpeg: pathOf('/usr/bin/ffmpeg', '/usr/local/bin/ffmpeg'),
  more_flags: site.flags,
});
/**
 * A session runs in a jail of namespaces with a display of its own (../src/chrome/launch.ts). Both are of Linux alone:
 * on macOS the tests that start a browser are left out, and `bash scripts/broker-tests.sh` runs them in a container.
 */
export const hasJail = process.platform === 'linux';
/** In memory, as `/work` is in production. macOS has no such folder, so there it is the one for temporary files. */
const memory = hasJail ? '/dev/shm' : tmpdir();
export const workDir = () => mkdtemp(join(memory, 'broker-test-'));
export const volumeDir = () => mkdtemp(join(tmpdir(), 'broker-volume-'));

type Told = {
  [Name in ApiAskName]: { readonly name: Name; readonly args: ArgsTo<ApiAsks, Name> };
}[ApiAskName];
type Answering = {
  [Name in ApiAskName]?: (
    args: ArgsTo<ApiAsks, Name>,
  ) => AnswerOf<ApiAsks, Name> | Promise<AnswerOf<ApiAsks, Name>>;
};

/** Waits for something that a real browser does. */
export async function until(what: () => unknown, says = String(what), most = 45_000): Promise<void> {
  const from = systemClock.now().getTime();
  while (!(await what())) {
    if (systemClock.now().getTime() - from > most) throw new Error(`It did not come: ${says}`);
    await systemClock.wait(25);
  }
}

/** The platform as one session sees it: it takes every report, and a test changes any answer. */
export function createPlatform(films: Map<string, Buffer>) {
  const told: Told[] = [];
  /** Another answer of the file store than a file of `films`, by its link. */
  const links = new Map<string, () => Response>();
  let handoffs = 0;
  const answers: Answering = {
    hand_off() {
      handoffs += 1;
      return { handoff_id: `00000000-0000-4000-8000-${String(handoffs).padStart(12, '0')}` };
    },
    secret_use: () => ({ may: true }),
    code_source: () => ({ from: 'nobody', reason: 'code_without_source' }),
    profile_save: () => ({ may: true, revision: 2 }),
    recording_upload: ({ recording_id }) => ({
      link: `https://files.example/${recording_id}`,
      expires_at: '2027-01-12T10:00:00.000Z',
    }),
    live_frame: () => ({ goes_on: true }),
  };
  async function ask<Name extends ApiAskName>(name: Name, args: ArgsTo<ApiAsks, Name>) {
    // As it would go over the line: what the protocol does not know does not pass.
    apiAsks[name].args.parse(args);
    told.push({ name, args } as unknown as Told);
    const answer = answers[name] as ((args: ArgsTo<ApiAsks, Name>) => unknown) | undefined;
    return apiAsks[name].answer.parse((await answer?.(args)) ?? {}) as AnswerOf<ApiAsks, Name>;
  }
  const of = <Name extends ApiAskName>(name: Name) =>
    told.filter((one) => one.name === name).map(({ args }) => args as ArgsTo<ApiAsks, Name>);
  return {
    told,
    links,
    of,
    answers,
    link: { ask, report: ask },
    /** The action log as the platform holds it: the last line of each number. */
    log() {
      const lines = new Map(of('step').map(({ line }) => [line.n, line]));
      return [...lines.values()].sort((a, b) => a.n - b.n);
    },
    fetch: (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === 'PUT') {
        films.set(url, Buffer.from(await new Response(init.body).arrayBuffer()));
        return new Response(null, { status: 200 });
      }
      const other = links.get(url);
      if (other !== undefined) return other();
      const body = films.get(url);
      return body === undefined ? new Response(null, { status: 404 }) : new Response(new Uint8Array(body));
    }) as typeof fetch,
  };
}

const uuid = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const ids = { org: uuid(1), session: uuid(2), profile: uuid(3), account: uuid(4), recording: uuid(5) };
export const profileKey = Buffer.alloc(32, 7);

/** One session over real pages. `open` changes what it is opened with. */
export async function createSessionWorld(
  site: Site,
  given: {
    readonly open?: Partial<SessionToOpen>;
    readonly volume?: string;
    readonly keys?: ReturnType<typeof newKeys>;
    readonly reads?: Map<string, Date[]>;
  } = {},
) {
  const clock = createTestClock();
  const keys = given.keys ?? newKeys();
  const volume = given.volume ?? (await volumeDir());
  const work = await workDir();
  const files = new Map<string, Buffer>();
  const platform = createPlatform(files);
  const logged: string[] = [];
  const log = createLog({ level: 'debug', clock, write: (line) => void logged.push(line) });
  const place: Place = createCloudPlace({ ...keys, pass_keys: [], profiles: volume, release: '1.2.3', log });
  const cookies: boolean[] = [];
  let isOver = false;
  /** What the platform had heard when the room was free again. */
  let toldBeforeRoom: string[] | null = null;
  const open = brokerAsks.session_open.args.parse({
    session_id: ids.session,
    org_id: ids.org,
    pass: 'checked by the broker',
    kind: 'open_web',
    allow_list: ['forum.example'],
    platform_hosts: ['superseo.example'],
    profile: null,
    start_at: 'https://forum.example/',
    sign_in: { by_platform: true, code_source: 'none', vault: [] },
    recording_id: ids.recording,
    limits: { actions_most: 60, working_ms: 900_000, no_progress_ms: 180_000 },
    ...given.open,
  });
  const session = createSession({
    open,
    place,
    link: platform.link as Parameters<typeof createSession>[0]['link'],
    programs: programsOf(site),
    reach: site.reach,
    fetch: platform.fetch,
    clock,
    pace: systemClock,
    log,
    dir: join(work, open.session_id),
    slot: 0,
    reads: given.reads ?? new Map(),
    onCookies: (changed) => void cookies.push(changed),
    onRoom: () => {
      toldBeforeRoom = platform.told.map(({ name }) => name);
    },
    onOver: () => {
      isOver = true;
    },
  });
  void session.start();
  const rules = {
    hosts: [...open.allow_list],
    platform_hosts: [...open.platform_hosts],
    search_fields: ['Search'],
    reads_per_hour_most: null as number | null,
  };
  // As a message brings them: what is left out has its default.
  type Read = ArgsTo<BrokerAsks, 'read'>;
  type Act = ArgsTo<BrokerAsks, 'act'>;
  return {
    session,
    clock,
    platform,
    files,
    keys,
    volume,
    work,
    logged,
    cookies,
    rules,
    get isOver() {
      return isOver;
    },
    get toldBeforeRoom() {
      return toldBeforeRoom;
    },
    isUp: (most?: number) => until(() => platform.of('session_running').length > 0, 'session_running', most),
    read: (step: Read['step'], more: Partial<Read['rules']> = {}) =>
      session.read(
        brokerAsks.read.args.parse({ session_id: open.session_id, step, rules: { ...rules, ...more } }),
      ),
    act: (act: Partial<Act> & Pick<Act, 'address'>) =>
      session.act(
        brokerAsks.act.args.parse({
          session_id: open.session_id,
          once: crypto.randomUUID(),
          fields: [],
          files: [],
          control: null,
          ...act,
          rules: { hosts: rules.hosts, platform_hosts: rules.platform_hosts, may_write: true, ...act.rules },
        }),
      ),
    async end(): Promise<void> {
      await session.close();
      await session.destroy();
      await rm(work, { recursive: true, force: true });
      if (given.volume === undefined) await rm(volume, { recursive: true, force: true });
    },
  };
}
export type SessionWorld = Awaited<ReturnType<typeof createSessionWorld>>;

export const newKeys = () => ({ identity: newIdentityKey(), sealing: newSealingKey() });
/** The profile as `session_open` names it. */
export const profileOf = (
  keys: ReturnType<typeof newKeys>,
  given: { revision?: number; exists?: boolean } = {},
) => ({
  id: ids.profile,
  account_id: ids.account,
  revision: given.revision ?? 1,
  exists: given.exists ?? true,
  signed_in_origins: ['https://forum.example'],
  file: {
    name: `${ids.org}/${ids.profile}`,
    sealed_key: sealBox(keys.sealing.public_key, profileKey, { purpose: 'profile_key', id: ids.profile }),
  },
});
