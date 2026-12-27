/**
 * What the frame hears of the whole window of a browser: the keys of the design, a press with a key held, and
 * that the page moved. On a phone there is no such window, and none of it happens.
 */
export function onWindow<Name extends keyof DocumentEventMap>(
  name: Name,
  run: (event: DocumentEventMap[Name]) => void,
  /** Before the control under it hears of it. */
  isFirst = false,
): () => void {
  if (typeof document === 'undefined') return () => {};
  document.addEventListener(name, run, isFirst);
  return () => document.removeEventListener(name, run, isFirst);
}

export function onResize(run: () => void): () => void {
  if (typeof document === 'undefined') return () => {};
  window.addEventListener('resize', run);
  return () => window.removeEventListener('resize', run);
}

/** True when the browser takes the document away, and false when it brings back one that it had put aside. */
export function onLeaving(run: (isLeaving: boolean) => void): () => void {
  if (typeof document === 'undefined') return () => {};
  const leave = () => run(true);
  const back = () => run(false);
  window.addEventListener('pagehide', leave);
  window.addEventListener('pageshow', back);
  return () => {
    window.removeEventListener('pagehide', leave);
    window.removeEventListener('pageshow', back);
  };
}

/** Whether a key that is pressed now writes something. */
export function isWriting(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLInputElement)
    return !['button', 'checkbox', 'radio', 'submit', 'reset', 'range'].includes(target.type);
  return target instanceof HTMLTextAreaElement || target.isContentEditable;
}

/** ⌘ on a Mac and Ctrl elsewhere: the page takes both. */
export const isCommand = (event: { readonly metaKey: boolean; readonly ctrlKey: boolean }): boolean =>
  event.metaKey || event.ctrlKey;
