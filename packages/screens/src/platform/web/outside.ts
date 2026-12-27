import type { Outside } from '../types.ts';

export const outside: Outside = {
  async open(address) {
    window.open(address, '_blank', 'noopener,noreferrer');
  },
  async go(address) {
    window.location.assign(address);
  },
  beforeLeaving(ask) {
    const listen = (event: BeforeUnloadEvent) => {
      if (ask()) event.preventDefault();
    };
    window.addEventListener('beforeunload', listen);
    return () => window.removeEventListener('beforeunload', listen);
  },
  setTitle(title) {
    document.title = title === '' ? 'SuperSEO' : `${title} · SuperSEO`;
  },
  focusTitle() {
    const title =
      document.querySelector<HTMLElement>('main h1, [role="main"] h1') ??
      document.querySelector<HTMLElement>('h1');
    if (title === null) return;
    // It takes the focus once and is no stop of the Tab key.
    if (!title.hasAttribute('tabindex')) title.setAttribute('tabindex', '-1');
    title.dataset.quiet = '';
    title.focus({ preventScroll: true });
  },
  reload: () => window.location.reload(),
};
