/**
 * Recording a scene of a capture plan (chapter 11 section 5.5): the Operator works the scene once for each size and
 * language, and each time gives one file. A take begins when the address of the scene is opened, in a browser that
 * remembers nothing of the take before, with a page as large as the take asks for and in its language. It ends when
 * the next one begins, or with the session.
 *
 * What is made goes to the file store beside the work. A take that fails is told to nobody: its file waits, and the
 * platform gives it up when the session is over.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Clock } from '@superseo/api-contract/primitives';
import type { CaptureTake, CaptureToMake } from '@superseo/browser-protocol';
import type { Cdp } from '../chrome/cdp.ts';
import type { Log } from '../log.ts';
import { originOf } from '../page/page.ts';
import type { Tab, Tabs } from '../page/tabs.ts';
import type { Step } from './read.ts';
import { createSceneFilm, picturesPerSecond, type SceneFilm } from './scene-film.ts';

export interface Captured {
  readonly file_id: string;
  readonly content_type: CaptureTake['content_type'];
  readonly path: string;
  /** Nothing but the end of the session ended it. */
  readonly was_open: boolean;
}

/** So long the page stands still in the film after each step, so that a person can see what it did. */
const standsMs = 1_000;
/** A page that is on its way to another one gives no picture, and the film shows the one before. */
const pictureWaitsMs = 5_000;
/** The browser draws nothing larger. */
const sideMost = 8_192;

/** The size of a PNG file, from its own head. */
const sizeOf = (png: Buffer) => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) });

const sameAddress = (one: string, other: string) => {
  const href = URL.parse(one)?.href;
  return href !== undefined && href === URL.parse(other)?.href;
};

export function createCapture(options: {
  readonly capture: CaptureToMake;
  readonly cdp: Cdp;
  readonly tabs: Tabs;
  readonly ffmpeg: string;
  /** The directory of the session. */
  readonly dir: string;
  readonly pace: Clock;
  readonly log: Log;
  /** No picture is taken while a person has the keyboard, or while something is typed that nobody may see. */
  readonly maySee: () => boolean;
  /** Brings a finished file to the platform. */
  readonly bring: (made: Captured) => Promise<void>;
}) {
  const { capture, cdp, tabs, ffmpeg, dir, pace, log, maySee, bring } = options;
  const { address, takes } = capture;
  let at = 0;
  /** The Operator has done something in this take. */
  let isBegun = false;
  let isDropped = false;
  let film: SceneFilm | null = null;
  /** The last still, where the scene takes one in its middle. */
  let still: Buffer | null = null;
  let bringing: Promise<void> = Promise.resolve();
  let browserName: string | null = null;

  const take = (): CaptureTake | undefined => (isDropped ? undefined : takes[at]);
  const isVideo = ({ content_type }: CaptureTake) => content_type === 'video/mp4';
  const failed = (error: unknown, { file_id }: CaptureTake) => {
    if (!isDropped) log.warn({ error, file_id }, 'A take of a capture was not made');
  };

  /** The page of this tab is as large as the take asks for, and its reader speaks the language of the take. */
  async function shape({ session }: Tab, { width, height, scale, is_mobile, language }: CaptureTake) {
    const device = { width: width / scale, height: height / scale, deviceScaleFactor: scale };
    await cdp.send('Emulation.setDeviceMetricsOverride', { ...device, mobile: is_mobile }, session);
    await cdp.send('Emulation.setScrollbarsHidden', { hidden: true }, session);
    // Its own name stands as it is. The language can only be given together with it.
    browserName ??= (await cdp.send('Browser.getVersion', undefined, null)).userAgent;
    const says = { userAgent: browserName, ...(language === null ? {} : { acceptLanguage: language }) };
    await cdp.send('Emulation.setUserAgentOverride', says, session);
    await cdp.send('Emulation.setLocaleOverride', {}, session);
    if (language !== null) {
      await cdp.send('Emulation.setLocaleOverride', { locale: language }, session);
    }
  }

  /** The scene begins anew: nothing that the take before left in the browser is there any more. */
  async function forget(): Promise<void> {
    await tabs.closeOthers();
    const { session } = tabs.front;
    // The page would write down what it knows when it is left.
    await cdp.send('Page.navigate', { url: 'about:blank' }, session);
    await tabs.settle(5_000);
    await cdp.send('Network.clearBrowserCookies', undefined, session);
    await cdp.send('Network.clearBrowserCache', undefined, session);
    await cdp.send('Storage.clearDataForOrigin', { origin: originOf(address), storageTypes: 'all' }, session);
  }

  async function prepare(): Promise<void> {
    const next = take();
    isBegun = false;
    still = null;
    film = null;
    if (next === undefined) return;
    if (Math.max(next.width, next.height) > sideMost) {
      return log.warn({ file_id: next.file_id }, 'A take of a capture is larger than the browser draws');
    }
    await shape(tabs.front, next);
    if (isVideo(next)) {
      const { width, height } = next;
      await mkdir(join(dir, 'capture'), { recursive: true, mode: 0o700 });
      film = createSceneFilm({ ffmpeg, file: join(dir, 'capture', `${next.file_id}.mp4`), width, height });
    }
  }

  /** The page in front as a picture, or null while it may not be seen or cannot be drawn. */
  async function picture(format: 'png' | 'jpeg'): Promise<Buffer | null> {
    if (!maySee()) return null;
    const how = format === 'png' ? { format } : { format, quality: 92, optimizeForSpeed: true };
    const shot = await cdp
      .send('Page.captureScreenshot', how, tabs.front.session, pictureWaitsMs)
      .catch(() => null);
    // Somebody may have taken the keyboard meanwhile.
    return shot === null || !maySee() ? null : Buffer.from(shot.data, 'base64');
  }

  /** Films while `work` goes on, and the moment after it. What the film meets is no concern of the step. */
  async function filmed<Result>(reel: SceneFilm, work: () => Promise<Result>): Promise<Result> {
    const over = new AbortController();
    let last = pace.now().getTime();
    const look = async () => {
      const seen = await picture('jpeg');
      const now = pace.now().getTime();
      if (seen === null) return;
      await reel.look(seen, now - last);
      last = now;
    };
    const filming = (async () => {
      while (!over.signal.aborted) {
        const from = pace.now().getTime();
        await look();
        const rest = 1000 / picturesPerSecond - (pace.now().getTime() - from);
        await pace.wait(Math.max(5, rest), over.signal).catch(() => {});
      }
      await look();
      await reel.hold(standsMs);
    })();
    filming.catch(() => {});
    try {
      return await work();
    } finally {
      over.abort();
      const mine = take();
      await filming.catch((error: unknown) => {
        if (mine !== undefined) failed(error, mine);
        reel.drop();
        if (film === reel) film = null;
      });
    }
  }

  /** Ends the take that is open, and brings its file without holding up the next one. */
  async function finish(was_open: boolean): Promise<void> {
    const mine = take();
    if (mine === undefined || !isBegun) return;
    const { file_id, content_type, width, height } = mine;
    const reel = film;
    const made = { file_id, content_type, was_open };
    const { duration_seconds } = capture;
    if (isVideo(mine)) {
      if (reel === null) return;
      const path = join(dir, 'capture', `${file_id}.mp4`);
      const work = async () => {
        if (await reel.finish(duration_seconds)) await bring({ ...made, path });
      };
      bringing = bringing.then(work).catch((error: unknown) => failed(error, mine));
      return;
    }
    const png = capture.picture === 'last_look' ? still : await picture('png');
    if (png === null) return failed(new Error('There was no page to take a picture of'), mine);
    const is = sizeOf(png);
    if (is.width !== width || is.height !== height) {
      return failed(new Error(`The picture is ${is.width} by ${is.height}`), mine);
    }
    const work = async () => {
      const path = join(dir, 'capture', `${file_id}.png`);
      await mkdir(join(dir, 'capture'), { recursive: true, mode: 0o700 });
      await writeFile(path, png, { mode: 0o600 });
      await bring({ ...made, path });
    };
    bringing = bringing.then(work).catch((error: unknown) => failed(error, mine));
  }

  /** What the Operator does on the page, as a part of the scene. */
  async function act<Result>(work: () => Promise<Result>): Promise<Result> {
    if (take() === undefined) return work();
    const result = await (film === null ? work() : filmed(film, work));
    isBegun = true;
    return result;
  }

  return {
    act,
    /** Before the first page is opened. */
    begin: prepare,
    /** A window that the page opened is as large as the one before it. */
    turnTo(tab: Tab): void {
      const mine = take();
      if (mine !== undefined) void shape(tab, mine).catch(() => {});
    },
    /** Does one step of the Operator, as a part of the take that it belongs to. */
    async step<Result>(step: Step, work: () => Promise<Result>): Promise<Result> {
      const opensScene = step.kind === 'open' && sameAddress(step.address, address);
      if (opensScene && isBegun && take() !== undefined) {
        await finish(false);
        at += 1;
        if (take() !== undefined) await forget();
        await prepare();
      }
      const mine = take();
      if (mine === undefined) return work();
      if (step.kind === 'look') {
        const result = await work();
        if (capture.picture === 'last_look' && !isVideo(mine)) still = (await picture('png')) ?? still;
        return result;
      }
      if (!opensScene) return act(work);
      // The film begins when the page is there, and not while it comes.
      const result = await work();
      isBegun = true;
      if (film !== null) await filmed(film, async () => {});
      return result;
    },
    /**
     * The session ends. Resolves when everything that was made is with the platform. The take that is open is a part
     * of it only while the page still stands there.
     */
    async end(isPageThere: boolean): Promise<void> {
      if (isPageThere) {
        await finish(true).catch((error: unknown) => log.warn({ error }, 'The last take was not made'));
      }
      await bringing;
      isDropped = true;
    },
    /** The session is thrown away, and what is not with the platform yet goes with it. */
    drop(): void {
      isDropped = true;
      film?.drop();
    },
  };
}
export type Capture = ReturnType<typeof createCapture>;
