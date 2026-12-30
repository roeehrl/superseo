/**
 * One session, from its pass to its end (21 section 14): the copy of the profile, the browser, the steps, the hands
 * on the keyboard, the recording, the live view, the limits, and the write-back.
 */
import { createHash } from 'node:crypto';
import { openAsBlob } from 'node:fs';
import { mkdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { Clock } from '@superseo/api-contract/primitives';
import {
  type AnswerOf,
  type ApiAsks,
  type ArgsOf,
  type BrokerAsks,
  FaultError,
  type Hands,
  type MachineLink,
  type SessionToOpen,
  sessionLimits,
} from '@superseo/browser-protocol';
import { nextRead } from '@superseo/guardrails/browser';
import { type Browser, type BrowserPrograms, launchBrowser } from '../chrome/launch.ts';
import { createProxy, type Reach, type SessionProxy } from '../chrome/proxy.ts';
import type { Log } from '../log.ts';
import { createHands } from '../page/hands.ts';
import { createPage, type Page } from '../page/page.ts';
import { createTabs, type Tabs } from '../page/tabs.ts';
import type { Wall } from '../page/wall.ts';
import type { Place } from '../place/place.ts';
import { ProfileDoesNotOpenError, packProfile, unpackProfile } from '../profile/archive.ts';
import { type Cookies, createCookies } from '../profile/cookies.ts';
import { createVeil } from '../veil.ts';
import { type Act, type Acted, carryOut } from './act.ts';
import { type Capture, type Captured, createCapture } from './capture.ts';
import { type Desk, gateOf, type HandOff } from './desk.ts';
import { createEyes, type Eyes } from './eyes.ts';
import { createFilm, type FilmReel } from './film.ts';
import { createLiveViews, type LiveViews } from './live.ts';
import { faultOf, lineOfStep, passConsent, takeStep } from './read.ts';
import { goToSignIn, handOffOfWall, passWalls, signInControlOn } from './sign-in.ts';

type Args<Name extends keyof BrokerAsks> = ArgsOf<BrokerAsks, Name>;
type Answer<Name extends keyof BrokerAsks> = AnswerOf<BrokerAsks, Name>;
type Ending = ArgsOf<ApiAsks, 'ending'>['why'];

export interface SessionParts {
  readonly open: SessionToOpen;
  readonly place: Place;
  readonly link: Pick<MachineLink, 'ask' | 'report'>;
  readonly programs: BrowserPrograms & { readonly ffmpeg: string };
  readonly reach: Reach;
  /** For the links of the file store: a film out, a file in. */
  readonly fetch: typeof fetch;
  readonly clock: Clock;
  readonly pace: Clock;
  readonly log: Log;
  /** Its own directory, in memory. It is made here, and gone when the session is over. */
  readonly dir: string;
  readonly slot: number;
  /** The reads of each place in the last hour, over all the sessions of this program. */
  readonly reads: Map<string, Date[]>;
  readonly onCookies: (changed: boolean) => void;
  /** Its browser and its files are gone, so another session may come. Called before the platform is told. */
  readonly onRoom: () => void;
  /** The platform knows that it is over, or it never will. */
  readonly onOver: () => void;
}

/** What it has while its browser is up. */
interface Up {
  readonly browser: Browser;
  readonly proxy: SessionProxy;
  readonly tabs: Tabs;
  readonly page: Page;
  readonly eyes: Eyes;
  readonly film: FilmReel;
  readonly live: LiveViews;
  /** Null: this session records no scene. */
  readonly capture: Capture | null;
  readonly cookies: Cookies;
  readonly desk: Desk;
  readonly personHands: ReturnType<typeof createHands>;
}

const watchEveryMs = 5_000;
const uploadTries = 3;
/**
 * It asked the platform to end it and nothing came back. Then it closes by itself, so that no browser stays signed in
 * to a site with nobody at it. The platform learns of it from `closed`.
 */
const endingWaitsMs = 2 * 60_000;

export function createSession(parts: SessionParts) {
  const { open, place, link, clock, pace, log, dir } = parts;
  const { session_id, limits } = open;
  const home = join(dir, 'home');
  const veil = createVeil();
  const now = () => clock.now().getTime();

  let up: Up | null = null;
  let state: 'starting' | 'live' | 'closing' | 'over' = 'starting';
  let hands: Hands = 'agent';
  let isSecret = false;
  let isRunningTold = false;
  let signedInHere = false;
  let askedToSignIn = false;
  let cookiesChanged = false;
  let lines = 0;
  let actions = 0;
  let personFrom: string | null = null;
  let endingSince: number | null = null;
  /** It waits for something from outside, such as the mail with a code. */
  let isWaiting = false;
  /** The last page that was looked at while the person was signing in. */
  let lookedAt: string | null = null;
  /** The check that a person was asked for stood before a sign-in that the broker does by itself. */
  let isCheckBeforeSignIn = false;
  const written = new Map<string, { pressed: boolean; isOver: boolean; outcome: Promise<Acted> }>();
  const marks = new Set<string>();

  /** The time that counts: it stands still while a person is asked or has the keyboard. */
  let workedMs = 0;
  let countedAt = now();
  let progressAt = 0;
  let deadSince: number | null = null;
  const work = () => {
    if (hands === 'agent' && !isWaiting) workedMs += now() - countedAt;
    countedAt = now();
    return workedMs;
  };
  const progress = () => {
    progressAt = work();
  };

  const over = new AbortController();
  let interrupted = new AbortController();
  const stopSteps = (why: string) => {
    interrupted.abort(new DOMException(why, 'AbortError'));
  };
  const gate = gateOf(
    () => hands,
    () => state === 'closing' || state === 'over',
  );

  /** What it says of itself goes out in the background, in its order, and again after a drop. */
  const aside = (told: Promise<unknown>, what: string) => {
    told.catch((error: unknown) => {
      if (state !== 'over') log.warn({ error, session_id }, `The platform did not take "${what}"`);
    });
  };

  /** One thing at a time: a step, a sign-in, the end. */
  let turn: Promise<unknown> = Promise.resolve();
  function inTurn<Result>(next: () => Promise<Result>): Promise<Result> {
    const result = turn.catch(() => {}).then(next);
    turn = result.catch(() => {});
    return result;
  }

  const line: Desk['line'] = (given, { n, is_progress = false } = {}) => {
    if (n === undefined) lines += 1;
    const { address = null, element = null, reason = null, text = null } = given;
    const frame = up?.film.frame ?? null;
    const sent = link.report('step', {
      session_id,
      is_progress,
      line: {
        n: n ?? lines,
        at: clock.now().toISOString(),
        by: 'agent',
        outcome: 'done',
        once: null,
        frame,
        ...given,
        address: address === null ? null : veil.hide(address).slice(0, 2_000),
        element: element === null ? null : veil.hide(element).slice(0, 500),
        reason: reason === null ? null : veil.hide(reason).slice(0, 1_000),
        text: text === null ? null : veil.hide(text).slice(0, 100_000),
      },
    });
    aside(sent, 'step');
    return { n: n ?? lines, sent };
  };

  /** The gap that is open: nothing is filmed or shown, and no picture is given. */
  let covered: { readonly from: string; readonly why: 'vault_fill' | 'code' | 'person' } | null = null;
  async function cover(why: 'vault_fill' | 'code' | 'person', since?: string): Promise<void> {
    isSecret = true;
    if (covered === null) {
      const from = since ?? clock.now().toISOString();
      covered = { from, why };
      if (since === undefined) aside(link.report('gap', { session_id, from, until: null, why }), 'gap');
    }
    await up?.eyes.shut();
    await up?.film.pause();
  }
  /**
   * The page may be shown again, when no code stands in it any more: one that the site refused is still in its
   * field, and one that a person typed may be. While it cannot be taken out, the page stays covered, and it is
   * tried again. The one who has the keyboard sees the page as it is.
   */
  async function uncover(): Promise<void> {
    if (covered === null || up === null) return;
    const { eyes, film, page } = up;
    const isClean = hands === 'person' || (await page.takeCodesOut().catch(() => false));
    if (!isClean || covered === null) return;
    const { from, why } = covered;
    covered = null;
    isSecret = false;
    aside(link.report('gap', { session_id, from, until: clock.now().toISOString(), why }), 'gap');
    if (hands !== 'person') film.resume();
    eyes.open();
  }
  async function waiting<Result>(work_: () => Promise<Result>): Promise<Result> {
    work();
    isWaiting = true;
    try {
      return await work_();
    } finally {
      work();
      isWaiting = false;
      progress();
    }
  }
  async function gap<Result>(why: 'vault_fill' | 'code', secret: () => Promise<Result>): Promise<Result> {
    if (up === null) throw new Error('There is no browser');
    await cover(why);
    try {
      return await secret();
    } finally {
      await uncover();
    }
  }

  /* ------------------------------------------------------------------------------------ a person */

  async function askPerson({ reason, detail, origin }: HandOff): Promise<void> {
    work();
    hands = 'nobody';
    if (reason !== 'outside_payload' && reason !== 'captcha') {
      askedToSignIn = true;
      lookedAt = null;
      await up?.cookies.beforeSignIn().catch(() => {});
    }
    isCheckBeforeSignIn = reason === 'captcha' && !isRunningTold && open.profile !== null;
    line({ what: 'handoff', by: 'broker', address: origin, reason });
    const told = link.report('hand_off', {
      session_id,
      reason,
      detail: veil.hide(detail).slice(0, 500),
      origin,
    });
    aside(told, 'hand_off');
  }

  async function changeHands(next: Hands): Promise<void> {
    if (state === 'closing' || state === 'over') throw new FaultError('no_session', 'The session is over');
    const before = hands;
    work();
    hands = next;
    if (next !== 'agent') {
      stopSteps('The hands on the keyboard changed');
      // It holds when it is answered: whatever was under way has ended.
      await turn.catch(() => {});
    }
    const at = clock.now().toISOString();
    if (next === 'person' && before !== 'person') {
      // What was typed before is behind a cover that opens now, for the person alone.
      await uncover();
      personFrom = at;
      aside(link.report('gap', { session_id, from: at, until: null, why: 'person' }), 'gap');
      await up?.film.pause();
    }
    if (before === 'person' && next !== 'person') {
      // The person may have left a code in its field. The page is looked at before anyone sees it.
      await cover('person', personFrom ?? at);
      line({ what: 'person_worked', by: 'person', address: up?.page.url ?? null });
      line({ what: 'handed_back', by: 'person' });
      if (next === 'nobody') void inTurn(uncover).catch(() => {});
    }
    if (next === 'agent' && before !== 'agent') {
      interrupted = new AbortController();
      progress();
      void inTurn(afterPerson).catch((error: unknown) => {
        if (state !== 'over') log.warn({ error: faultOf(error), session_id }, 'After a hand-back');
      });
    }
  }

  /** The person handed it back. What the page shows now says whether the sign-in is done. */
  async function afterPerson(): Promise<void> {
    if (up === null || state !== 'live') return;
    const { page, tabs } = up;
    // What the person sent last goes out before a field is touched.
    await tabs.settle(5_000, interrupted.signal);
    await uncover();
    const wall = await page.wall().catch(() => null);
    if (isCheckBeforeSignIn) {
      // The person did the check in the form of the sign-in. The rest of it is the broker's again.
      isCheckBeforeSignIn = false;
      const stop = await passWalls(up.desk);
      if (stop !== null) return askPerson(stop);
      await tellSignedIn([page.origin]);
      return tellRunning();
    }
    if (wall !== null && wall !== 'consent') {
      // It is asked for again, and says why. A step of the agent would only find the same page.
      if (askedToSignIn) await askPerson(notFinished(up.desk, wall));
      return;
    }
    if (askedToSignIn) {
      signedInHere = true;
      await tellSignedIn([page.origin]);
    }
    askedToSignIn = false;
    tellRunning();
  }
  const notFinished = (desk: Desk, wall: Exclude<Wall, 'consent'>): HandOff => {
    const { reason, detail, origin } = handOffOfWall(desk, wall);
    return { reason, detail: `The sign-in is not finished. ${detail}`, origin };
  };

  /**
   * What the page shows of the sign-in, before the platform takes a hand-back for one that is done. The person still
   * has the keyboard, so it only looks.
   */
  async function lookAtSignIn(): Promise<Answer<'sign_in_look'>> {
    if (up === null || state !== 'live') throw new FaultError('no_session', 'The session has no page');
    if (hands === 'agent') throw new FaultError('state', 'Nobody has the keyboard of this session');
    const { page, tabs, desk } = up;
    try {
      await tabs.settle(5_000, over.signal);
      const seen = await page.wall();
      const wall = seen === 'consent' ? null : seen;
      // By its address and its headline: a page that counts something would never be the same twice.
      const at = `${page.url}\n${await page.title()}`;
      const is_same_page = lookedAt === at;
      lookedAt = at;
      if (wall !== null) return { shows: 'asks', wall, is_same_page };
      // Many a page keeps its "Log in" for a second account, or draws it before it knows its reader.
      const isOffered = /^https?:/.test(page.url) && (await signInControlOn(desk)) !== null;
      if (!isOffered || is_same_page) signedInHere = true;
      return { shows: isOffered ? 'unsure' : 'signed_in', wall, is_same_page };
    } catch (error) {
      throw faultOf(error);
    }
  }

  function tellRunning(): void {
    if (isRunningTold) return;
    isRunningTold = true;
    aside(link.report('session_running', { session_id }), 'session_running');
  }

  async function tellSignedIn(origins: readonly string[]): Promise<void> {
    if (up === null || open.profile === null) return;
    const all = [...new Set(origins)].filter((origin) => origin.startsWith('http'));
    if (all.length === 0) return;
    const ends = await up.cookies.signInEndsAt(all, clock.now());
    const told = { session_id, origins: all, sign_in_ends_at: ends?.toISOString() ?? null };
    aside(link.report('signed_in', told), 'signed_in');
  }

  /* ------------------------------------------------------------------------------------ the start */

  async function bringUp(): Promise<void> {
    await mkdir(home, { recursive: true, mode: 0o700 });
    const { profile } = open;
    if (profile?.exists) {
      const file = place.profile(open);
      if (file === null) throw new ProfileDoesNotOpenError('it has no file here');
      let key: Uint8Array;
      try {
        key = await file.key();
      } catch {
        throw new ProfileDoesNotOpenError('its key does not open');
      }
      try {
        await unpackProfile({ file: file.path, into: home, key, revision: profile.revision });
      } finally {
        key.fill(0);
      }
    }
    const rules = { hosts: open.allow_list, platform_hosts: open.platform_hosts };
    const proxy = await createProxy({
      reach: parts.reach,
      platform_hosts: open.platform_hosts,
      pace,
      path: join(dir, 'proxy.sock'),
    });
    let browser: Browser;
    try {
      const launch = { dir, allow_list: open.allow_list, proxy: proxy.path, slot: parts.slot };
      browser = await launchBrowser(parts.programs, launch, pace);
    } catch (error) {
      await proxy.close();
      throw error;
    }
    const { cdp } = browser;
    const film = createFilm({
      dir: join(dir, 'film'),
      ffmpeg: parts.programs.ffmpeg,
      clock,
      onError: (error) => log.error({ error, session_id }, 'The film of a session broke off'),
    });
    const hide = (text: string) => veil.hide(text);
    const eyes = createEyes({
      cdp,
      clock,
      hide,
      onLook(look) {
        film.look(Buffer.from(look.base64, 'base64'));
        up?.live.look(look);
      },
    });
    const tabs = createTabs({
      cdp,
      rules,
      pace,
      onFront(tab) {
        eyes.turnTo(tab);
        up?.capture?.turnTo(tab);
      },
      onEvent: (event, tab) => eyes.seen(event, tab),
      onError: (error) => log.debug({ error, session_id }, 'An answer of the browser'),
      onBlocked(address, reason, kind) {
        if (kind === 'frame') return;
        const by = hands === 'person' ? 'person' : 'agent';
        line({ what: 'open', by, address, outcome: 'blocked', reason });
      },
    });
    cdp.on((event) => {
      if (event.method !== 'Target.targetCrashed' || state !== 'live') return;
      log.warn({ session_id }, 'A page of a session crashed');
      end('no_progress', 'The page crashed');
    });
    const page = createPage({ cdp, tabs, rules, clock, pace });
    const cookies = createCookies(cdp, home);
    const front = () => tabs.front;
    const desk: Desk = {
      open,
      page,
      tabs,
      hands: createHands({ cdp, front, gate }),
      link,
      vault: place.vault(open),
      mailedCode: (sealed) => place.mailedCode(sealed, session_id),
      veil,
      clock,
      pace,
      signal: () => interrupted.signal,
      gate,
      line,
      signingIn: () => cookies.beforeSignIn(),
      waiting,
      unseen: gap,
    };
    const capture =
      open.capture === undefined
        ? null
        : createCapture({
            capture: open.capture,
            cdp,
            tabs,
            ffmpeg: parts.programs.ffmpeg,
            dir,
            pace,
            log,
            maySee: () => hands === 'agent' && !isSecret,
            bring: bringCapture,
          });
    const live = createLiveViews({ session_id, link, eyes, page, pace });
    const personHands = createHands({ cdp, front, gate: () => {} });
    up = { browser, proxy, tabs, page, eyes, film, live, capture, cookies, desk, personHands };
    void browser.exited.then(browserIsGone);
    await tabs.start();
    await cookies.begin();
    await capture?.begin();
  }

  /** Whether the site takes this browser for its user, and what has to happen where it does not. */
  async function signedInOrHandOff({ desk, page, capture }: Up): Promise<HandOff | 'signed_in' | 'not_open'> {
    const { start_at, kind, profile } = open;
    if (start_at !== null) {
      try {
        await page.open(start_at);
        capture?.arrived();
        line({ what: 'open', by: 'broker', address: page.url });
      } catch (error) {
        const fault = faultOf(error);
        line({ what: 'open', by: 'broker', address: start_at, outcome: 'failed', reason: fault.message });
        if (fault.fault.code !== 'failed' && fault.fault.code !== 'blocked') throw error;
        return 'not_open';
      }
    }
    if (kind === 'open_web') return 'signed_in';
    if (kind === 'sign_in') {
      return {
        reason: 'sign_in',
        detail: `Sign in to ${page.host || 'the site'}, then hand it back.`,
        origin: page.origin === 'null' ? null : page.origin,
      };
    }
    let stop = await passWalls(desk);
    if (stop === null) {
      const control = await signInControlOn(desk);
      if (control === null) return 'signed_in';
      if (!(await goToSignIn(desk, control))) return handOffOfWall(desk, 'sign_in');
      stop = await passWalls(desk);
      if (stop === null && (await signInControlOn(desk)) !== null) return handOffOfWall(desk, 'sign_in');
    }
    if (stop === null) await tellSignedIn([page.origin, ...(profile?.signed_in_origins ?? [])]);
    return stop ?? 'signed_in';
  }

  /** Resolves when the browser is up, or did not come up. */
  let coming: Promise<void> = Promise.resolve();
  async function start(): Promise<void> {
    const work_ = bringUp();
    coming = work_.catch(() => {});
    try {
      await work_;
    } catch (error) {
      if (state !== 'starting') return;
      const isProfile = error instanceof ProfileDoesNotOpenError;
      log.warn({ error, session_id }, 'A session did not start');
      await fail(
        isProfile ? 'profile_not_opened' : 'browser_not_started',
        isProfile ? error.message : 'The browser did not start',
      );
      return;
    }
    const mine = up;
    if (mine === null || state !== 'starting') return;
    state = 'live';
    progress();
    void watch().catch(() => {});
    await inTurn(async () => {
      try {
        const how = await signedInOrHandOff(mine);
        if (open.kind === 'keep_alive') {
          // The visit is over as soon as the site has seen its user (21 section 14).
          if (how === 'signed_in') {
            tellRunning();
            await tellSignedIn([mine.page.origin, ...(open.profile?.signed_in_origins ?? [])]);
            end('goal_met', 'The site still knows the sign-in');
          } else if (how === 'not_open') {
            tellRunning();
            end('no_progress', 'The site did not open');
          } else if (how.reason === 'captcha' && (await mine.page.wall()) === 'captcha') {
            // The site asks whether a person is there, and says nothing of the sign-in. Nobody is called for a visit
            // that nobody waits for: it is over, it counts as a challenge, and another day will do (24 section 10).
            tellRunning();
            line({
              what: 'look',
              by: 'broker',
              address: mine.page.url,
              outcome: 'blocked',
              reason: 'captcha',
            });
            end('challenge', how.detail);
          } else await fail('signed_out', how.detail);
          return;
        }
        if (open.kind === 'sign_in' || typeof how === 'string') tellRunning();
        if (how === 'signed_in' && open.kind === 'signed_in') {
          await tellSignedIn([mine.page.origin, ...(open.profile?.signed_in_origins ?? [])]);
        }
        if (typeof how !== 'string') await askPerson(how);
      } catch (error) {
        if (state !== 'live') return;
        const fault = faultOf(error);
        log.warn({ error: fault, session_id }, 'A session came up, and its first page did not');
        // The person who takes it finds the page as it stands.
        if (hands !== 'agent') return;
        if (open.kind === 'signed_in') {
          await askPerson({
            reason: 'sign_in',
            detail: 'The platform could not finish the sign-in by itself.',
            origin: mine.page.origin === 'null' ? null : mine.page.origin,
          });
        } else tellRunning();
      }
    });
  }

  /* ------------------------------------------------------------------------------------ the steps */

  function ready(): Up {
    if (state === 'closing' || state === 'over') throw new FaultError('no_session', 'The session is over');
    if (up === null || state === 'starting') {
      throw new FaultError('state', 'The browser of this session is not up yet');
    }
    gate();
    return up;
  }
  function countAction(): void {
    if (actions >= limits.actions_most) {
      end('budget', `It has done ${limits.actions_most} steps`);
      throw new FaultError('limit', `A session has ${limits.actions_most} steps, and this one has used them`);
    }
    actions += 1;
  }
  /** By the rate that the rule of the place states, over every session here. */
  function keepPace({ rules, step }: Args<'read'>): void {
    if (step.kind !== 'open' && step.kind !== 'follow_link' && step.kind !== 'press') return;
    if (rules.reads_per_hour_most === null) return;
    const key = [...rules.hosts].sort().join(' ');
    const at = clock.now();
    const before = (parts.reads.get(key) ?? []).filter((one) => at.getTime() - one.getTime() < 3_600_000);
    const next = nextRead(before, rules, at);
    if (next > at) throw new FaultError('limit', 'This place has had its reads for the hour', next);
    parts.reads.set(key, [...before, at]);
  }
  async function hasProgress(page: Page): Promise<boolean> {
    const mark = createHash('sha256')
      .update(await page.mark())
      .digest('base64');
    const isNew = !marks.has(mark);
    marks.add(mark);
    if (isNew) progress();
    return isNew;
  }
  async function lookAtCookies(): Promise<void> {
    if (up === null || open.profile === null) return;
    const changed = await up.cookies.haveChanged().catch(() => cookiesChanged);
    if (changed === cookiesChanged) return;
    cookiesChanged = changed;
    parts.onCookies(changed);
  }
  const answered = () => {
    deadSince = null;
  };
  const silent = (error: unknown) => {
    if (error instanceof FaultError && error.fault.code === 'page_dead') deadSince ??= now();
  };

  async function read(args: Args<'read'>): Promise<Answer<'read'>> {
    ready();
    return inTurn(async () => {
      const { desk, page, tabs, capture } = ready();
      countAction();
      await uncover();
      const { step } = args;
      const what = lineOfStep(step);
      const wanted = 'address' in step ? step.address : null;
      try {
        keepPace(args);
        const next = () => takeStep(desk, args);
        const { element } = await (capture === null ? next() : capture.step(step, next));
        let wall = await page.wall();
        if (wall === 'consent' && (await passConsent(desk, args.rules.consent_controls))) {
          wall = await page.wall();
        }
        // The cookies may have run out in the middle. A sign-in by the rule goes on where it stood.
        if (
          open.profile !== null &&
          (wall === 'sign_in' || wall === 'code' || wall === 'passkey' || wall === 'device_approval')
        ) {
          const at = page.url;
          const stop = await passWalls(desk);
          if (stop === null) {
            await tellSignedIn([page.origin]);
            if (page.url !== at && wanted !== null) await page.open(wanted);
            wall = await page.wall();
          }
        }
        const text =
          wall === 'consent'
            ? { tree: '', element_count: 0, is_cut: false }
            : await page.read(wall === 'code');
        const { n } = line(
          { what, address: page.url, element: element === '' ? null : element },
          { is_progress: await hasProgress(page) },
        );
        await lookAtCookies();
        answered();
        // Nobody is asked to sign in to a site that is read as a stranger: the reader is told what stands there.
        const isStrangers = open.kind === 'open_web' && wall !== 'captcha' && wall !== 'device_approval';
        if (wall !== null && wall !== 'consent' && !isStrangers) await askPerson(handOffOfWall(desk, wall));
        return {
          url: veil.hide(page.url),
          title: veil.hide(await page.title()),
          tree: veil.hide(text.tree),
          element_count: text.element_count,
          is_cut: text.is_cut,
          tabs: tabs.count,
          wall,
          step: n,
        };
      } catch (error) {
        const fault = faultOf(error);
        silent(fault);
        if (fault.fault.code !== 'state' && fault.fault.code !== 'no_session') {
          const outcome = fault.fault.code === 'blocked' ? 'blocked' : 'failed';
          line({ what, address: wanted ?? page.url, outcome, reason: fault.message });
        }
        throw fault;
      }
    });
  }

  /** The page in which a write that was not finished left its text. */
  let touched: string | null = null;
  /** The write that is filled in and waits for a person's check in its form. */
  let held: string | null = null;
  async function act(args: Act): Promise<Acted> {
    // What was done under this key is answered whoever has the keyboard now.
    const before = written.get(args.once);
    if (before !== undefined && !(args.again && before.isOver)) return before.outcome;
    ready();
    const entry = { pressed: false, isOver: false, outcome: undefined as unknown as Promise<Acted> };
    entry.outcome = inTurn(async () => {
      const { desk, browser, page, capture } = ready();
      countAction();
      const is_held = held === args.once && !args.again;
      held = null;
      try {
        const whole = {
          act: args,
          cdp: browser.cdp,
          home,
          fetch: parts.fetch,
          is_touched: touched === page.url,
          is_held,
          onHeld() {
            held = args.once;
          },
          onTouch() {
            touched = page.url;
          },
          onPress() {
            entry.pressed = true;
          },
        };
        const next = () => carryOut(desk, whole);
        const done = await (capture === null ? next() : capture.act(next));
        await hasProgress(page).catch(() => false);
        await lookAtCookies();
        answered();
        return done.outcome === 'done'
          ? { ...done, url: done.url === null ? null : veil.hide(done.url) }
          : { ...done, detail: veil.hide(done.detail) };
      } catch (error) {
        const fault = faultOf(error);
        silent(fault);
        throw fault;
      }
    });
    written.set(args.once, entry);
    // While nothing was pressed it may be tried again, such as after a person. After the press it never is.
    const settled = () => {
      entry.isOver = true;
      if (!entry.pressed) written.delete(args.once);
    };
    entry.outcome.then(settled, settled);
    return entry.outcome;
  }

  async function frame({ bytes_most }: Args<'frame'>): Promise<Answer<'frame'>> {
    if (up === null || state !== 'live') throw new FaultError('no_session', 'The session has no page');
    if (hands === 'person') throw new FaultError('state', 'A person has the keyboard');
    if (isSecret) throw new FaultError('state', 'A secret is being filled in');
    try {
      const picture = await up.page.picture(bytes_most);
      // It may have begun in the time of the picture.
      if (isSecret || (hands as Hands) === 'person') {
        throw new FaultError('state', 'The page cannot be shown now');
      }
      return { ...picture, url: veil.hide(picture.url) };
    } catch (error) {
      throw faultOf(error);
    }
  }

  /** The person's movements, one behind the other, whatever socket they came over. */
  let moving: Promise<void> = Promise.resolve();
  function input({ events }: Args<'live_input'>): Promise<void> {
    const next = moving
      .catch(() => {})
      .then(async () => {
        if (hands !== 'person') throw new FaultError('state', 'The keyboard is not with a person now');
        if (up === null || state !== 'live') throw new FaultError('no_session', 'The session is over');
        const { tabs, browser, personHands } = up;
        const { cssVisualViewport: view } = await browser.cdp.send(
          'Page.getLayoutMetrics',
          undefined,
          tabs.front.session,
        );
        const size = { width: view.clientWidth, height: view.clientHeight };
        for (const event of events) {
          if ((hands as Hands) !== 'person') return;
          if (event.kind === 'tab') tabs.change(event.tab);
          else await personHands.person(event, size);
        }
      })
      .catch((error: unknown) => {
        // What the person typed is in no error.
        throw error instanceof FaultError
          ? error
          : new FaultError('failed', 'The page did not take the input');
      });
    moving = next.catch(() => {});
    return next;
  }

  /* -------------------------------------------------------------------------------- limits and end */

  /** It asks the platform to end it, which then asks for the close (21 section 14). */
  function end(why: Ending, detail: string): void {
    if (endingSince !== null || state === 'closing' || state === 'over') return;
    endingSince = now();
    aside(link.report('ending', { session_id, why, detail }), 'ending');
  }

  async function watch(): Promise<void> {
    while (state === 'live') {
      await clock.wait(watchEveryMs, over.signal);
      if (covered !== null) void inTurn(uncover).catch(() => {});
      if (state !== 'live') return;
      if (endingSince !== null) {
        if (now() - endingSince < endingWaitsMs) continue;
        log.warn({ session_id }, 'The platform did not end a session that asked for it');
        void close();
        return;
      }
      if (hands !== 'agent') continue;
      const worked = work();
      const minutes = (ms: number) => `${Math.round(ms / 60_000)} minutes`;
      if (worked >= limits.working_ms) end('deadline', `It worked for ${minutes(limits.working_ms)}`);
      else if (deadSince !== null && now() - deadSince >= sessionLimits.dead_page_ms) {
        end('no_progress', 'The page stopped answering');
      } else if (worked - progressAt >= limits.no_progress_ms) {
        end('no_progress', `Nothing new for ${minutes(limits.no_progress_ms)}`);
      }
    }
  }

  /** To an address of the file store, a new one for each try. No address: nobody wants the file any more. */
  async function putFile(
    file: { readonly path: string; readonly content_type: string; readonly size_bytes: number },
    addressOf: () => Promise<string | null>,
  ): Promise<boolean> {
    const { path, content_type, size_bytes } = file;
    for (let tries = 1; ; tries += 1) {
      try {
        const address = await addressOf();
        if (address === null) return false;
        const answer = await parts.fetch(address, {
          method: 'PUT',
          headers: { 'content-type': content_type, 'content-length': String(size_bytes) },
          body: await openAsBlob(path),
        });
        if (answer.ok) return true;
        throw new Error(`The file store answered ${answer.status}`);
      } catch (error) {
        if (tries >= uploadTries || error instanceof FaultError) throw error;
        await pace.wait(tries * 2_000);
      }
    }
  }
  /** One take of a capture, which is ready for the platform when this is over. */
  async function bringCapture({ file_id, content_type, path, was_open }: Captured): Promise<void> {
    const { size: size_bytes } = await stat(path);
    const isThere = await putFile({ path, content_type, size_bytes }, async () => {
      const to = { session_id, file_id, content_type, size_bytes, was_open };
      const said = await link.report('capture_upload', to);
      return said.may ? said.link : null;
    });
    if (isThere) await link.report('capture_stored', { session_id, file_id, size_bytes });
    await rm(path, { force: true });
  }

  async function finishFilm(): Promise<{ size_bytes: number; duration_ms: number } | null> {
    const film = await up?.film.finish().catch((error: unknown) => {
      log.error({ error, session_id }, 'The film of a session was not finished');
      return null;
    });
    if (film == null) return null;
    const { recording_id } = open;
    const { path, size_bytes, duration_ms } = film;
    const content_type = 'video/webm' as const;
    const upload = () =>
      putFile({ path, content_type, size_bytes }, async () => {
        const to = { session_id, recording_id, content_type, size_bytes };
        return (await link.report('recording_upload', to)).link;
      });
    try {
      await place.keepFilm({ recording_id, session_id, path, content_type, size_bytes }, async () => {
        await upload();
      });
      return { size_bytes, duration_ms };
    } catch (error) {
      log.error({ error, session_id }, 'The film of a session was not stored');
      return null;
    }
  }

  /** The profile goes back when the platform says so, and what it said is final. */
  async function writeBack(): Promise<boolean> {
    const { profile } = open;
    if (profile === null) return false;
    const changed = cookiesChanged || signedInHere;
    try {
      const file = place.profile(open);
      if (file === null) return changed;
      const { id: profile_id } = profile;
      const said = await link.report('profile_save', {
        session_id,
        profile_id,
        signed_in_here: signedInHere,
      });
      if (!said.may) return cookiesChanged;
      const key = await file.key();
      try {
        await packProfile({ from: home, file: file.path, key, revision: said.revision });
      } finally {
        key.fill(0);
      }
      return false;
    } catch (error) {
      log.error({ error, session_id }, 'A profile was not written back');
      // The platform counts a revision that no file has, so what lies here is no longer the profile.
      return true;
    }
  }

  /** Everything that takes room is gone: the browser, its connections, its files. Asked twice, it is done once. */
  let emptying: Promise<void> | null = null;
  function empty(): Promise<void> {
    emptying ??= (async () => {
      up?.live.end();
      up?.film.drop();
      up?.capture?.drop();
      up?.browser.kill();
      await up?.browser.exited;
      await up?.proxy.close();
      // Its last processes may still write while the kernel ends them.
      await rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
      parts.onRoom();
    })();
    return emptying;
  }
  async function cleanUp(): Promise<void> {
    if (state === 'over') return;
    state = 'over';
    over.abort();
    stopSteps('The session is over');
    try {
      await empty();
    } finally {
      parts.onOver();
    }
  }

  async function fail(
    reason: 'profile_not_opened' | 'browser_not_started' | 'signed_out' | 'crashed',
    detail: string,
  ): Promise<void> {
    if (state === 'closing' || state === 'over') return;
    state = 'closing';
    over.abort();
    stopSteps('The session failed');
    up?.live.end();
    up?.browser.kill();
    await up?.browser.exited;
    // The takes that were finished before are whole.
    await up?.capture?.end(false);
    const film = await finishFilm();
    // The platform places the next session as soon as it hears of this one, so the room is free before.
    await empty();
    const told = link.report('session_failed', {
      session_id,
      reason,
      detail: veil.hide(detail).slice(0, 1_000),
      cookies_changed: cookiesChanged,
    });
    aside(told, 'session_failed');
    if (film !== null) {
      const recording = {
        recording_id: open.recording_id,
        content_type: 'video/webm',
        ...film,
        ended_at: clock.now().toISOString(),
      };
      aside(link.report('closed', { session_id, profile_lost: false, recording }), 'closed');
    }
    await cleanUp();
  }

  function browserIsGone(): void {
    if (state === 'closing' || state === 'over') return;
    log.warn({ session_id }, 'The browser of a session ended by itself');
    if (state === 'starting') return void fail('browser_not_started', 'The browser ended while it started');
    void fail('crashed', 'The browser crashed');
  }

  let closing: Promise<void> | null = null;
  /** Ends it with the write-back. A second call waits for the first. */
  function close(): Promise<void> {
    closing ??= (async () => {
      if (state === 'over' || state === 'closing') return;
      const wasStarting = state === 'starting';
      state = 'closing';
      over.abort();
      stopSteps('The session ends');
      await coming;
      const mine = up;
      if (mine === null || wasStarting) {
        // No site has seen it, so there is nothing to write back.
        const last = { session_id, profile_lost: false, recording: null };
        await empty();
        aside(link.report('closed', last), 'closed');
        await cleanUp();
        return;
      }
      await turn.catch(() => {});
      mine.live.end();
      await mine.capture?.end(true);
      await mine.film.pause();
      if (open.profile !== null) {
        cookiesChanged = await mine.cookies.haveChanged().catch(() => true);
        parts.onCookies(cookiesChanged);
        await mine.cookies.keep().catch((error: unknown) => {
          log.warn({ error, session_id }, 'The cookies that end with a browser were not kept');
        });
      }
      await mine.browser.close();
      const profile_lost = await writeBack();
      const film = await finishFilm();
      const recording =
        film === null
          ? null
          : {
              recording_id: open.recording_id,
              content_type: 'video/webm',
              ...film,
              ended_at: clock.now().toISOString(),
            };
      // The platform places the next session as soon as it hears of this one, so the room is free before.
      await empty();
      const told = link.report('closed', { session_id, profile_lost, recording });
      aside(told, 'closed');
      // It is named in every sign of life until the platform knows that it is over.
      await told.catch(() => {});
      await cleanUp();
    })().catch(async (error: unknown) => {
      log.error({ error, session_id }, 'A session did not close as it should');
      await cleanUp();
    });
    return closing;
  }

  return {
    session_id,
    org_id: open.org_id,
    get cookies_changed() {
      return cookiesChanged;
    },
    get isOver() {
      return state === 'over';
    },
    start,
    read,
    act,
    frame,
    input,
    changeHands,
    lookAtSignIn,
    close,
    /** With no write-back: the machine was revoked. */
    destroy: cleanUp,
    liveStart(args: Args<'live_start'>): void {
      if (state === 'closing' || state === 'over') throw new FaultError('no_session', 'The session is over');
      if (up === null) throw new FaultError('state', 'The browser of this session is not up yet');
      up.live.start(args);
    },
    liveStop(live_id: string): void {
      up?.live.stop(live_id);
    },
    memory: () => up?.browser.memory() ?? Promise.resolve(0),
    get refused() {
      return up?.proxy.refused ?? 0;
    },
  };
}
export type Session = ReturnType<typeof createSession>;
