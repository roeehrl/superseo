import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { HostInstance } from 'react-native';

export interface OverlayProps {
  open: boolean;
  /** Escape, a press beside it, or the Back of a phone. */
  onClose: () => void;
  /** `menu`: a dialog that holds a menu, and begins at its first item. */
  role: 'dialog' | 'alertdialog' | 'menu';
  label: string;
  /** What lies over the page behind it. */
  scrim: string;
  /** Points at the top of the window that stay free and in use: the bar of a linked agent (18b section 4.6). */
  top: number;
  /** Whether a press beside it closes it. */
  loose: boolean;
  children: ReactNode;
}

const reachable =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]';

const within = (box: HTMLElement) =>
  [...box.querySelectorAll<HTMLElement>(reachable)].filter(
    (one) => one.tabIndex >= 0 && one.getAttribute('aria-disabled') !== 'true',
  );

/** The open ones, the last on top. Only that one hears the keyboard. */
const open: HTMLElement[] = [];
/** Those that wait for an answer of the person. */
const asking = new Set<HTMLElement>();

/** How many are open now: a page is held while one is. */
export const overlaysOpen = (): number => open.length;
/** Whether one that is open asks the person something, so that nothing else may open over it. */
export const isAsking = (): boolean => asking.size > 0;

/** What stays in use over every overlay: the bar of a linked agent. */
const free: HTMLElement[] = [];
/** What is out of use because of the overlay on top. */
const shut = new Set<Element>();
let watching: MutationObserver | undefined;

/**
 * Puts the page out of use, all but the overlay on top and what stays free. It is done to the elements and not said
 * with `aria-modal`, which would hide the bar of an agent from a screen reader although it can be used.
 */
function settle() {
  const top = open.at(-1);
  const wanted = new Set<Element>();
  if (top !== undefined) {
    const kept = [top, ...free];
    const shutAround = (box: Element) => {
      for (const child of box.children) {
        if (kept.some((one) => one === child)) continue;
        if (kept.some((one) => child.contains(one))) shutAround(child);
        else if (shut.has(child) || !child.hasAttribute('inert')) wanted.add(child);
      }
    };
    shutAround(document.body);
  }
  for (const one of shut) if (!wanted.has(one)) one.removeAttribute('inert');
  for (const one of wanted) if (!shut.has(one)) one.setAttribute('inert', '');
  shut.clear();
  for (const one of wanted) shut.add(one);
  if (top === undefined) {
    watching?.disconnect();
    watching = undefined;
  } else if (watching === undefined) {
    // What the page adds while an overlay is open is out of use too.
    watching = new MutationObserver(settle);
    watching.observe(document.body, { childList: true, subtree: true });
  }
}

/** Keeps a piece of the page in use while an overlay is open: it can be reached with Tab, and is read. */
export function useStaysFree(box: RefObject<HostInstance | null>): void {
  useLayoutEffect(() => {
    const element = box.current;
    if (!(element instanceof HTMLElement)) return;
    free.push(element);
    settle();
    return () => {
      free.splice(free.indexOf(element), 1);
      settle();
    };
  }, [box]);
}

/** Whether there is one of them on that side, so that the browser finds it by itself. */
const goesOn = (group: readonly HTMLElement[], at: Element, back: boolean) =>
  group.some((one) => {
    const side = at.compareDocumentPosition(one);
    return back
      ? (side & Node.DOCUMENT_POSITION_PRECEDING) !== 0 && !one.contains(at)
      : (side & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
  });

/** Tab goes round what is in the overlay and what stays free over it, and never to the page. */
function goRound(inside: HTMLElement, event: KeyboardEvent) {
  const boxes = [inside, ...free];
  const groups = boxes.map(within);
  const at = document.activeElement;
  const here = boxes.findIndex((box) => at !== null && box.contains(at));
  if (at !== null && here >= 0 && goesOn(groups[here] ?? [], at, event.shiftKey)) return;
  event.preventDefault();
  const step = event.shiftKey ? -1 : 1;
  const from = here < 0 ? (event.shiftKey ? 0 : -1) : here;
  for (let away = 1; away <= boxes.length; away += 1) {
    const group = groups[(from + step * away + 2 * boxes.length) % boxes.length] ?? [];
    const next = event.shiftKey ? group.at(-1) : group[0];
    if (next === undefined) continue;
    next.focus();
    return;
  }
}

/**
 * Over the page: it takes the focus, keeps it off the page, and gives it back to where it was. Escape closes it and is then
 * used up, so that it does not also clear an agent's marks.
 */
export function Overlay({ open: shown, ...props }: OverlayProps) {
  return shown ? <Opened {...props} /> : null;
}

function Opened({ onClose, role, label, scrim, top, loose, children }: Omit<OverlayProps, 'open'>) {
  const [host] = useState(() => document.createElement('div'));
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  // Before anything inside takes the focus by itself, and before the browser draws.
  useLayoutEffect(() => {
    const before = document.activeElement;
    document.body.append(host);
    open.push(host);
    settle();
    const inside = box.current;
    if (inside !== null && !inside.contains(document.activeElement)) {
      const wanted = inside.querySelector<HTMLElement>('[data-first]');
      (wanted ?? (role === 'menu' ? within(inside)[0] : undefined) ?? inside).focus();
    }
    return () => {
      open.splice(open.indexOf(host), 1);
      host.remove();
      settle();
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, [host, role]);

  useLayoutEffect(() => {
    if (role !== 'alertdialog') return;
    asking.add(host);
    return () => {
      asking.delete(host);
    };
  }, [host, role]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const inside = box.current;
      if (inside === null || open.at(-1) !== host) return;
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault();
        event.stopPropagation();
        close.current();
      }
      if (event.key === 'Tab') goRound(inside, event);
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [host]);

  return createPortal(
    <div style={{ position: 'fixed', insetInline: 0, bottom: 0, top, zIndex: 100, display: 'flex' }}>
      <div
        aria-hidden="true"
        data-scrim=""
        style={{ position: 'absolute', inset: 0, background: scrim }}
        onPointerDown={(event) => {
          if (!loose) return;
          event.preventDefault();
          close.current();
        }}
      />
      <div
        ref={box}
        {...{ role: role === 'menu' ? 'dialog' : role, 'aria-label': label }}
        tabIndex={-1}
        data-quiet=""
        style={{ position: 'absolute', inset: 0, display: 'flex', pointerEvents: 'none' }}
      >
        {children}
      </div>
    </div>,
    host,
  );
}
