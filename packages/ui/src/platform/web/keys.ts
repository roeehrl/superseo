/** Moving among things of one kind with the keys of the keyboard, as each kind is used to it. */
import type { ViewProps } from 'react-native';

export type Moving = 'radio' | 'tab' | 'menuitem' | 'row';

const next: Record<Moving, readonly string[]> = {
  radio: ['ArrowDown', 'ArrowRight'],
  tab: ['ArrowRight'],
  menuitem: ['ArrowDown'],
  // J and K move in a list, and Enter opens (18a section 5).
  row: ['ArrowDown', 'j', 'J'],
};
const before: Record<Moving, readonly string[]> = {
  radio: ['ArrowUp', 'ArrowLeft'],
  tab: ['ArrowLeft'],
  menuitem: ['ArrowUp'],
  row: ['ArrowUp', 'k', 'K'],
};
const picks = (moving: Moving) => (moving === 'row' ? '[data-row]' : `[role="${moving}"]`);

interface KeyOfBrowser {
  readonly key: string;
  readonly target: unknown;
  readonly currentTarget: unknown;
  readonly metaKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly altKey?: boolean;
  preventDefault(): void;
}

/** For the box around them. A radio is also chosen when it is reached. */
export function movingKeys(moving: Moving): Pick<ViewProps, 'onKeyDown'> {
  const onKeyDown = (event: KeyOfBrowser) => {
    const { target, currentTarget: box } = event;
    if (!(target instanceof HTMLElement) || !(box instanceof HTMLElement)) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (target.closest('input, textarea, select, [contenteditable]') !== null) return;
    const turned = getComputedStyle(box).direction === 'rtl' && (moving === 'tab' || moving === 'radio');
    const key =
      turned && event.key === 'ArrowLeft'
        ? 'ArrowRight'
        : turned && event.key === 'ArrowRight'
          ? 'ArrowLeft'
          : event.key;
    const all = [...box.querySelectorAll<HTMLElement>(picks(moving))].filter(
      (one) => one.getAttribute('aria-disabled') !== 'true',
    );
    const at = all.findIndex((one) => one === target || one.contains(target));
    const to = next[moving].includes(key)
      ? at + 1
      : before[moving].includes(key)
        ? at < 0
          ? all.length - 1
          : at - 1
        : moving !== 'row' && key === 'Home'
          ? 0
          : moving !== 'row' && key === 'End'
            ? all.length - 1
            : undefined;
    if (to === undefined || all.length === 0) return;
    event.preventDefault();
    // Only a list has an end: the others go round.
    const found =
      moving === 'row' ? all[Math.max(0, Math.min(to, all.length - 1))] : all[(to + all.length) % all.length];
    found?.focus();
    if (moving === 'radio') found?.click();
  };
  return { onKeyDown: onKeyDown as unknown as ViewProps['onKeyDown'] };
}

/** Says that an element is one of the rows that J and K go through. */
export const rowMark = { dataSet: { row: '' } } as const;
