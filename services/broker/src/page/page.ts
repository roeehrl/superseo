/**
 * The page in front: opened, waited for, read, pictured. Every question about it that a session or a sign-in has
 * goes through here.
 */

import type { Clock } from '@superseo/api-contract/primitives';
import type { Picture } from '@superseo/browser-protocol';
import { type Answer, mayOpen, type RequestKind } from '@superseo/guardrails/browser';
import { type Cdp, CdpError } from '../chrome/cdp.ts';
import {
  emptyField,
  type FieldFacts,
  type FrameFacts,
  factsOfFrame,
  fieldsOfPage,
  type Said,
  saidOf,
} from './in-page.ts';
import type { AddressList, Tabs } from './tabs.ts';
import { createNames, framesOf, type PageText, readTree } from './tree.ts';
import { type AsksFor, asksFor, type Check, checkOf, holdsCode, type Wall, wallOf } from './wall.ts';
import { createWorld, type FrameRef, type NodeRef } from './world.ts';

export interface FieldOnPage {
  readonly ref: NodeRef;
  readonly facts: FieldFacts;
  readonly origin: string;
}
/** Its site is not on the list, or is never opened at all. */
export class BlockedError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'BlockedError';
  }
}
/** The site did not answer, or not with a page. */
export class NotOpenedError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'NotOpenedError';
  }
}

export const originOf = (address: string): string => URL.parse(address)?.origin ?? 'null';
export const hostOf = (address: string): string => URL.parse(address)?.hostname ?? '';

export function createPage(options: {
  readonly cdp: Cdp;
  readonly tabs: Tabs;
  readonly rules: AddressList;
  readonly clock: Clock;
  readonly pace: Clock;
}) {
  const { cdp, tabs, rules, clock, pace } = options;
  const world = createWorld(cdp);
  const names = createNames();

  const loaderOf = async (session: string): Promise<string> => {
    const { frameTree } = await cdp.send('Page.getFrameTree', undefined, session);
    return frameTree.frame.loaderId;
  };

  /** The page that stands in the tab, as the browser's own history has it. */
  async function standing(session: string): Promise<number | null> {
    const { currentIndex, entries } = await cdp.send('Page.getNavigationHistory', undefined, session);
    const entry = entries[currentIndex];
    return entry !== undefined && /^https?:/.test(entry.url) ? entry.id : null;
  }

  const page = {
    world,
    names,
    get url(): string {
      return tabs.front.url;
    },
    get origin(): string {
      return originOf(tabs.front.url);
    },
    get host(): string {
      return hostOf(tabs.front.url);
    },
    may: (address: string, kind: RequestKind = 'navigation'): Answer => mayOpen(address, rules, kind),

    async open(address: string): Promise<void> {
      const may = mayOpen(address, rules);
      if (!may.ok) throw new BlockedError(may.reason);
      const tab = tabs.front;
      const stood = await standing(tab.session);
      tab.blocked = null;
      const isBlank = () => tabs.front.url === 'about:blank';
      let failed: string | undefined;
      // The first page of a new browser can be lost to the empty one that the browser itself was still opening. It
      // says that the opening was cancelled, and what stands there then is nothing.
      for (let tries = 1; tries <= 2; tries += 1) {
        failed = undefined;
        try {
          const answer = await cdp.send(
            'Page.navigate',
            { url: address, transitionType: 'link' },
            tab.session,
            40_000,
          );
          failed = answer.errorText;
        } catch (error) {
          if (!(error instanceof CdpError)) throw error;
          failed = 'the address was not taken';
        }
        await tabs.settle();
        if (tab.blocked !== null || !isBlank() || (failed !== undefined && failed !== 'net::ERR_ABORTED'))
          break;
      }
      if (tab.blocked !== null || failed === 'net::ERR_BLOCKED_BY_ADMINISTRATOR') {
        const reason = tab.blocked ?? 'This page goes on to a site that is not on the list of this task';
        // The browser's own policy saw it first, and shows a page of its own in place of the one before.
        if (tabs.front.url.startsWith('chrome-error:') && stood !== null) {
          await cdp.send('Page.navigateToHistoryEntry', { entryId: stood }, tab.session);
          await tabs.settle();
        }
        throw new BlockedError(reason);
      }
      // A page that sends its reader on at once cancels its own opening.
      if (failed !== undefined && failed !== 'net::ERR_ABORTED') {
        throw new NotOpenedError(`${hostOf(address)} did not open: ${failed.replace(/^net::/, '')}`);
      }
      if (tabs.front.url.startsWith('chrome-error:') || isBlank()) {
        throw new NotOpenedError(`${hostOf(address)} did not open`);
      }
    },

    /** Leaves the page of the browser that says that an address was stopped, for the one before it. */
    async leaveError(): Promise<void> {
      const { session, url } = tabs.front;
      if (!url.startsWith('chrome-error:')) return;
      const { currentIndex, entries } = await cdp.send('Page.getNavigationHistory', undefined, session);
      const before = entries[currentIndex - 1];
      if (before === undefined || !/^https?:/.test(before.url)) return;
      await cdp.send('Page.navigateToHistoryEntry', { entryId: before.id }, session);
      await tabs.settle();
    },

    async frames(): Promise<(FrameRef & { readonly url: string })[]> {
      return framesOf(cdp, tabs.front);
    },
    /** The fields of every frame that belongs to a site of the list. */
    async fields(): Promise<FieldOnPage[]> {
      const found: FieldOnPage[] = [];
      for (const { url, ...frame } of await page.frames()) {
        // A frame with no address of its own belongs to the page around it.
        const own = /^about:|^$/.test(url) ? tabs.front.url : url;
        if (!mayOpen(own, rules, 'frame').ok) continue;
        try {
          const refs = await world.find(frame, fieldsOfPage);
          found.push(...refs.map((one) => ({ ...one, origin: originOf(own) })));
        } catch (error) {
          if (frame.frame === tabs.front.target) throw error;
        }
      }
      return found;
    },
    /**
     * Takes a code out of the fields it was typed into, those that the page has closed meanwhile too. False: one
     * still stands there in clear, so the page may not be shown.
     */
    async takeCodesOut(): Promise<boolean> {
      if (!/^https?:/.test(page.url)) return true;
      const left = async () => {
        const fields = await page.fields();
        const codes = new Set(holdsCode(fields.map(({ facts }) => facts)));
        return fields.filter(({ facts }) => codes.has(facts));
      };
      for (const { ref } of await left()) await world.withNodes([ref], emptyField);
      return (await left()).length === 0;
    },
    async facts(): Promise<FrameFacts[]> {
      const all: FrameFacts[] = [];
      for (const frame of await page.frames()) {
        try {
          const { session, frame: id } = frame;
          all.push(await world.run({ session, frame: id }, factsOfFrame));
        } catch (error) {
          if (frame.frame === tabs.front.target) throw error;
        }
      }
      return all;
    },
    async wall(): Promise<Wall | null> {
      if (!/^https?:/.test(page.url)) return null;
      const frames = await page.facts();
      const fields = await page.fields();
      return wallOf({ frames, fields: fields.map(({ facts }) => facts), host: page.host });
    },
    /** Whether the page has a check that a person is there, and how it stands. */
    async check(): Promise<Check> {
      return /^https?:/.test(page.url) ? checkOf(await page.facts()) : 'none';
    },
    /**
     * The same, after a moment in which a check may pass by itself: many need nobody to press them.
     */
    async checkInTime(signal: AbortSignal): Promise<Check> {
      for (let turn = 0; ; turn += 1) {
        const check = await page.check();
        if (check !== 'asks' || turn >= 12) return check;
        await pace.wait(500, signal);
      }
    },
    /** What the page says of what was sent to it, in every frame that belongs to a site of the list. */
    async said(): Promise<Said> {
      const all: Said[] = [];
      for (const { url, session, frame } of await page.frames()) {
        const own = /^about:|^$/.test(url) ? tabs.front.url : url;
        if (!mayOpen(own, rules, 'frame').ok) continue;
        const said = await world.run({ session, frame }, saidOf).catch(() => null);
        if (said !== null) all.push(said);
      }
      return {
        errors: all.flatMap(({ errors }) => errors),
        notices: all.flatMap(({ notices }) => notices),
        invalid: all.reduce((sum, { invalid }) => sum + invalid, 0),
      };
    },
    async asksFor(): Promise<AsksFor> {
      return asksFor(await page.facts());
    },
    /** Something that changes when the page does, for what counts as progress. */
    async mark(): Promise<string> {
      const [main] = await page.facts();
      return `${page.url}\n${main?.title}\n${main?.text_length}\n${main?.text.slice(0, 3_000)}`;
    },
    async title(): Promise<string> {
      const [main] = await page.facts();
      return (main?.title ?? '').slice(0, 1000);
    },

    /** `has_code`: the page asks for a code, so no value of any field is told. */
    async read(has_code: boolean): Promise<PageText> {
      const tab = tabs.front;
      names.turnTo(`${tab.target}:${await loaderOf(tab.session)}`);
      return readTree({ cdp, tab, names, has_code });
    },

    /** The page as one picture that takes at most so many bytes. */
    async picture(bytes_most: number, width_most = 1280, quality_first = 75): Promise<Picture> {
      const { session, url } = tabs.front;
      const { cssVisualViewport: view } = await cdp.send('Page.getLayoutMetrics', undefined, session);
      const width = Math.max(1, Math.round(view.clientWidth));
      const height = Math.max(1, Math.round(view.clientHeight));
      let quality = quality_first;
      let scale = Math.min(1, width_most / width);
      for (;;) {
        const { data } = await cdp.send(
          'Page.captureScreenshot',
          {
            format: 'jpeg',
            quality: Math.round(quality),
            optimizeForSpeed: true,
            clip: { x: view.pageX, y: view.pageY, width, height, scale },
          },
          session,
        );
        if (Buffer.byteLength(data, 'base64') <= bytes_most || scale < 0.05) {
          return {
            url,
            at: clock.now().toISOString(),
            width: Math.max(1, Math.round(width * scale)),
            height: Math.max(1, Math.round(height * scale)),
            content_type: 'image/jpeg',
            base64: data,
          };
        }
        if (quality > 45) quality -= 20;
        else scale *= 0.7;
      }
    },
  };
  return page;
}
export type Page = ReturnType<typeof createPage>;
