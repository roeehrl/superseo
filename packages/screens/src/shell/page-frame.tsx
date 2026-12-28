/**
 * What a page tells the frame around it: the way to it where a record stands between, and on a phone the head over
 * it. Without a word from the page the frame uses the screen list.
 */
import { useTheme } from '@superseo/ui';
import { createContext, type ReactNode, useContext, useEffect, useLayoutEffect } from 'react';
import { createStore, useStore, type WritableStore } from '../define/store.ts';

export interface CrumbPart {
  readonly label: string;
  readonly href?: string | undefined;
}
export interface PhoneHeadWords {
  readonly title?: string | undefined;
  readonly sub?: string | undefined;
  /** At the end of the head, before the bell. */
  readonly trail?: ReactNode;
}
export interface BareFrameLook {
  /** The page reaches the edges of the window, and has its own space inside. */
  readonly flush?: boolean | undefined;
  /** At the end of the head, in small capitals: the host. */
  readonly end?: string | undefined;
  /** What each onboarding step produced, shown under its label in the bare frame ladder. */
  readonly stepNotes?: Readonly<Partial<Record<1 | 2 | 3 | 4 | 5, string>>> | undefined;
}
interface PageFrame {
  readonly crumbs: WritableStore<readonly CrumbPart[] | null>;
  readonly head: WritableStore<PhoneHeadWords | null>;
  readonly bare: WritableStore<BareFrameLook | null>;
}

export const createPageFrame = (): PageFrame => ({
  crumbs: createStore<readonly CrumbPart[] | null>(null),
  head: createStore<PhoneHeadWords | null>(null),
  bare: createStore<BareFrameLook | null>(null),
});
const none = createPageFrame();
const Context = createContext<PageFrame>(none);
export const PageFrameProvider = Context.Provider;

/**
 * Between the organization and this page. A draft gives its product and its campaign, whatever its address is
 * (18a section 3): `useCrumbs([{ label: 'MrFix', href: '/p/mrfix' }, { label: 'Spring', href }])`.
 */
export function useCrumbs(parts: readonly CrumbPart[] | null): void {
  const { crumbs } = useContext(Context);
  const text = JSON.stringify(parts);
  useEffect(() => {
    crumbs.set(JSON.parse(text) as readonly CrumbPart[] | null);
    return () => crumbs.set(null);
  }, [crumbs, text]);
}

/** Whether the frame of a phone draws the head. A test of a screen alone has no frame. */
export function useIsPhoneFrame(): boolean {
  const { width } = useTheme();
  return useContext(Context) !== none && width === 'phone';
}

/** The head of a phone screen: the name of the lead, "2 of 4 waiting". */
export function usePhoneHead({ title, sub, trail }: PhoneHeadWords): void {
  const { head } = useContext(Context);
  useEffect(() => {
    head.set({ title, sub, trail });
    return () => head.set(null);
  }, [head, title, sub, trail]);
}

/** Of a page in the bare frame: `useBareFrame({ flush: true, end: 'superseo.example' })`. */
export function useBareFrame({ flush, end, stepNotes }: BareFrameLook): void {
  const { bare } = useContext(Context);
  const notesKey = JSON.stringify(stepNotes ?? null);
  // Before it is seen, so that the page does not move.
  useLayoutEffect(() => {
    const parsedNotes = JSON.parse(notesKey) as BareFrameLook['stepNotes'] | null;
    bare.set({ flush, end, ...(parsedNotes === null ? {} : { stepNotes: parsedNotes }) });
    return () => bare.set(null);
  }, [bare, flush, end, notesKey]);
}

export const usePageBare = () => useStore(useContext(Context).bare);
export const usePageCrumbs = () => useStore(useContext(Context).crumbs);
export const usePageHeadWords = () => useStore(useContext(Context).head);
