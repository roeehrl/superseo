/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
/**
 * What runs inside a page, in the broker's own world there. Each function is sent as its text, so it uses its
 * arguments and `kit`, and nothing else of this file. None of them changes the page unless its name says so, and
 * none is ever given a secret.
 */

export interface FieldFacts {
  readonly name: string | null;
  readonly label: string | null;
  readonly type: string;
  readonly autocomplete: string | null;
  readonly characters_most: number | null;
  /** How it is filled in. */
  readonly how: 'text' | 'select' | 'choice' | 'tick' | 'rich' | 'moment' | 'file';
  /** For a choice among several and for a tick: what this one stands for. */
  readonly option: string | null;
  readonly is_empty: boolean;
  /** The site did not offer it to be written in. */
  readonly is_closed: boolean;
}
export interface ControlFacts {
  readonly label: string;
  readonly is_closed: boolean;
}

export function makeKit() {
  const clean = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();

  /** Every element with one of these selectors, those in open shadow roots too. */
  function all(selector: string, root: Document | ShadowRoot = document): HTMLElement[] {
    const found = [...root.querySelectorAll<HTMLElement>(selector)];
    for (const host of root.querySelectorAll('*')) {
      if (host.shadowRoot !== null) found.push(...all(selector, host.shadowRoot));
    }
    return found;
  }
  function isShown(element: Element): boolean {
    const { width, height } = element.getBoundingClientRect();
    if (width < 2 || height < 2) return false;
    return element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  }
  const textOf = (element: Element | null) =>
    // biome-ignore lint/performance/useDomNodeTextContent: what a person sees, with its line breaks and nothing hidden
    clean((element as HTMLElement | null)?.innerText ?? element?.textContent);

  function ownLabel(element: HTMLElement): string {
    const by = element.getAttribute('aria-labelledby');
    if (by !== null) {
      const root = element.getRootNode() as Document | ShadowRoot;
      const text = clean(
        by
          .split(/\s+/)
          .map((id) => textOf(root.getElementById(id)))
          .join(' '),
      );
      if (text !== '') return text;
    }
    const said = clean(element.getAttribute('aria-label'));
    if (said !== '') return said;
    const labels = [...((element as HTMLInputElement).labels ?? [])].map((label) => {
      // A label around its field has the entries of a list in its own text.
      const words = label.cloneNode(true) as HTMLElement;
      for (const inside of words.querySelectorAll('select, textarea, button, script, style')) inside.remove();
      return clean(words.textContent);
    });
    return clean(labels.join(' '));
  }
  function labelOf(element: HTMLElement): string {
    return (
      ownLabel(element) ||
      clean(element.getAttribute('placeholder')) ||
      clean(element.getAttribute('data-placeholder')) ||
      clean(element.getAttribute('title'))
    );
  }
  /** A file field and a tick are often hidden behind something drawn in their place. */
  const isReachable = (element: HTMLElement) =>
    isShown(element) || [...((element as HTMLInputElement).labels ?? [])].some(isShown);

  const fieldSelector =
    'input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]):not([type=image]), textarea, select, [contenteditable=""], [contenteditable=true], [contenteditable=plaintext-only]';

  function factsOf(element: HTMLElement): FieldFacts {
    const input = element as HTMLInputElement;
    const tag = element.tagName.toLowerCase();
    const type = tag === 'input' ? input.type : tag;
    const isRich = tag !== 'input' && tag !== 'textarea' && tag !== 'select';
    const how = isRich
      ? 'rich'
      : tag === 'select'
        ? 'select'
        : type === 'radio'
          ? 'choice'
          : type === 'checkbox'
            ? 'tick'
            : type === 'file'
              ? 'file'
              : /^(?:date|time|datetime-local|month|week|color|range)$/.test(type)
                ? 'moment'
                : 'text';
    const name = clean(isRich ? element.id : input.name || element.id) || null;
    let label: string | null = labelOf(element) || null;
    let option: string | null = null;
    if (how === 'choice') {
      option = label ?? clean(input.value);
      const group = element.closest('fieldset, [role=radiogroup], [role=group]');
      label =
        group === null
          ? null
          : ownLabel(group as HTMLElement) || textOf(group.querySelector(':scope > legend')) || null;
    }
    const isEmpty = isRich
      ? // biome-ignore lint/performance/useDomNodeTextContent: what a person sees, with its line breaks and nothing hidden
        clean(element.innerText) === ''
      : how === 'tick' || how === 'choice'
        ? !input.checked
        : input.value === '';
    return {
      name,
      label,
      type,
      autocomplete: element.getAttribute('autocomplete'),
      characters_most: input.maxLength > 0 ? input.maxLength : null,
      how,
      option,
      is_empty: isEmpty,
      is_closed: input.disabled === true || input.readOnly === true,
    };
  }
  return { all, clean, isShown, isReachable, textOf, labelOf, fieldSelector, factsOf };
}
export type Kit = ReturnType<typeof makeKit>;

/** What a function that names elements gives back: they become references, and the rest plain data. */
export interface Found<Facts> {
  readonly nodes: readonly Element[];
  readonly facts: readonly Facts[];
}

export function fieldsOfPage(kit: Kit): Found<FieldFacts> {
  const nodes = kit.all(kit.fieldSelector).filter(kit.isReachable);
  return { nodes, facts: nodes.map(kit.factsOf) };
}

export function controlsOfPage(kit: Kit): Found<ControlFacts> {
  const nodes = kit
    .all('button, input[type=submit], input[type=button], input[type=image], [role=button], a[href]')
    .filter(kit.isShown);
  const facts = nodes.map((node) => {
    const input = node as HTMLInputElement;
    const own = node.tagName === 'INPUT' ? kit.clean(input.value || input.alt) : kit.textOf(node);
    return {
      label: kit.clean(node.getAttribute('aria-label')) || own || kit.labelOf(node),
      is_closed: input.disabled === true || node.getAttribute('aria-disabled') === 'true',
    };
  });
  return { nodes, facts };
}

/** Interactive elements that can switch between authentication methods on a sign-in or challenge screen. */
export function signInChoicesOfPage(kit: Kit): Found<ControlFacts> {
  const nodes = kit
    .all(
      'button, input[type=submit], input[type=button], input[type=image], [role=button], [role=link], [role=option], [role=menuitem], a[href], [data-challengetype], [data-identifier], [data-email]',
    )
    .filter(kit.isShown);
  const facts = nodes.map((node) => {
    const input = node as HTMLInputElement;
    const own = node.tagName === 'INPUT' ? kit.clean(input.value || input.alt) : kit.textOf(node);
    const base = kit.clean(node.getAttribute('aria-label')) || own || kit.labelOf(node);
    const idAttr = kit.clean(node.getAttribute('data-identifier') || node.getAttribute('data-email'));
    const label =
      idAttr !== '' && !base.toLowerCase().includes(idAttr.toLowerCase())
        ? kit.clean(`${base} ${idAttr}`)
        : base;
    return {
      label,
      is_closed: input.disabled === true || node.getAttribute('aria-disabled') === 'true',
    };
  });
  return { nodes, facts };
}

/** The button that belongs to a field: that of its form, or the one that stands beside it. */
export function submitterOf(kit: Kit, field: HTMLElement): Found<ControlFacts> {
  const form = (field as HTMLInputElement).form ?? field.closest('form, [role=search], [role=form]');
  const scope = form ?? field.parentElement?.parentElement ?? field.parentElement;
  const own = (one: Element | null) =>
    one === null ? [] : [...one.querySelectorAll<HTMLElement>('button, input[type=submit], [role=button]')];
  const node = own(scope).find(
    (one) =>
      kit.isShown(one) &&
      !(one as HTMLButtonElement).disabled &&
      (one as HTMLButtonElement).type !== 'reset' &&
      (form === null || (one as HTMLButtonElement).type === 'submit' || one.tagName !== 'BUTTON'),
  );
  if (node === undefined) return { nodes: [], facts: [] };
  return { nodes: [node], facts: [{ label: kit.textOf(node) || kit.labelOf(node), is_closed: false }] };
}

export interface FrameFacts {
  readonly title: string;
  readonly text: string;
  readonly text_length: number;
  readonly headings: string;
  readonly path: string;
  /** Frames that stand on the page large enough to be seen, by their address. */
  readonly frames: readonly string[];
  /**
   * The hidden fields in which a check that a person is there leaves its answer, one for each check that can be
   * seen. Some checks draw themselves where a script of the page cannot see their frame.
   */
  readonly answers: readonly { readonly is_filled: boolean }[];
  /** The text of something that lies over most of the page, and how much stands outside it. */
  readonly over: { readonly text: string; readonly behind: number } | null;
}
export function factsOfFrame(kit: Kit): FrameFacts {
  const body = document.body as HTMLElement | null;
  // biome-ignore lint/performance/useDomNodeTextContent: what a person sees, with its line breaks and nothing hidden
  const text = body?.innerText ?? '';
  const screen = innerWidth * innerHeight;
  let over: FrameFacts['over'] = null;
  for (const element of kit.all('dialog[open], [role=dialog], [aria-modal=true], div, section, aside')) {
    const { position } = getComputedStyle(element);
    if (position !== 'fixed' && !element.matches('dialog, [aria-modal=true]')) continue;
    if (!kit.isShown(element)) continue;
    const { width, height } = element.getBoundingClientRect();
    const own = kit.textOf(element);
    if (own === '' || width * height < screen / 6) continue;
    over = { text: own.slice(0, 2000), behind: Math.max(0, kit.clean(text).length - own.length) };
    break;
  }
  const answers = kit
    .all('[name=g-recaptcha-response], [name=h-captcha-response], [name=cf-turnstile-response]')
    .filter((one) => {
      // The box that the check is drawn in. An invisible check has none, or one of no height.
      const box = one.closest('.g-recaptcha, .h-captcha, .cf-turnstile') ?? one.parentElement;
      const { width, height } = box?.getBoundingClientRect() ?? { width: 0, height: 0 };
      const isInvisible = box?.getAttribute('data-size') === 'invisible' || one.closest('.grecaptcha-badge');
      return !isInvisible && width >= 60 && height >= 40;
    })
    .map((one) => ({ is_filled: (one as HTMLInputElement).value !== '' }));
  return {
    title: document.title,
    text: text.slice(0, 6000),
    text_length: kit.clean(text).length,
    headings: kit.all('h1, h2, legend').filter(kit.isShown).slice(0, 10).map(kit.textOf).join(' | '),
    path: location.pathname,
    frames: kit
      .all('iframe')
      .filter((one) => {
        const { width, height } = one.getBoundingClientRect();
        return kit.isShown(one) && width >= 60 && height >= 40;
      })
      .map((one) => (one as HTMLIFrameElement).src),
    answers,
    over,
  };
}

/** What stands in a field now, to the character. Never asked of a field that held a secret. */
export function valueIn(kit: Kit, field: HTMLElement): string {
  const input = field as HTMLInputElement;
  if (input.type === 'checkbox' || input.type === 'radio') return input.checked ? 'true' : 'false';
  if (field.tagName === 'SELECT') {
    const chosen = (field as unknown as HTMLSelectElement).selectedOptions[0];
    return kit.clean(chosen?.textContent);
  }
  if ('value' in field) return input.value;
  // biome-ignore lint/performance/useDomNodeTextContent: what a person sees, with its line breaks and nothing hidden
  return field.innerText.replace(/\n$/, '');
}

export function focusOn(_kit: Kit, field: HTMLElement): void {
  field.focus();
}

/** Selects what stands in the field, so that what is typed takes its place. */
export function selectAllOf(_kit: Kit, field: HTMLElement): void {
  field.focus();
  if ('select' in field) (field as HTMLInputElement).select();
  else getSelection()?.selectAllChildren(field);
}

/** Empties a field as the page would hear it from a person, also one that is closed now. */
export function emptyField(_kit: Kit, field: HTMLElement): void {
  if ('value' in field) {
    // The page may have put a setter of its own on the element. The browser's is the one that shows.
    const type = field.tagName === 'TEXTAREA' ? HTMLTextAreaElement : HTMLInputElement;
    Object.getOwnPropertyDescriptor(type.prototype, 'value')?.set?.call(field, '');
  } else field.textContent = '';
  field.dispatchEvent(new Event('input', { bubbles: true }));
  field.dispatchEvent(new Event('change', { bubbles: true }));
}

/** Chooses the option with this value or this text. False: the list has none, or it has two. */
export function chooseOption(kit: Kit, field: HTMLElement, wanted: string): boolean {
  const select = field as unknown as HTMLSelectElement;
  const same = (text: string) => kit.clean(text).toLowerCase() === kit.clean(wanted).toLowerCase();
  const options = [...select.options].filter(({ disabled }) => !disabled);
  const byText = options.filter(({ textContent }) => same(textContent ?? ''));
  const found = byText.length > 0 ? byText : options.filter(({ value }) => same(value));
  if (found.length !== 1 || found[0] === undefined) return false;
  select.value = found[0].value;
  found[0].selected = true;
  select.dispatchEvent(new Event('input', { bubbles: true }));
  select.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}

/** A date, a time, a color or a number on a scale, which have no keys that every layout shares. */
export function setMoment(_kit: Kit, field: HTMLElement, value: string): boolean {
  const input = field as HTMLInputElement;
  input.focus();
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  return input.value === value;
}

/** What the browser itself says is wrong with the form of these fields. Null: nothing. */
export function wrongInForm(kit: Kit, ...fields: HTMLElement[]): string | null {
  for (const form of new Set(fields.map((one) => (one as HTMLInputElement).form))) {
    if (form == null || form.noValidate) continue;
    for (const one of form.elements) {
      const input = one as HTMLInputElement;
      if (input.willValidate && !input.checkValidity()) {
        return `"${kit.labelOf(input) || input.name}": ${input.validationMessage}`;
      }
    }
  }
  return null;
}

/** What a page says of what was sent to it, in the places where forms say so. */
export interface Said {
  /** Marked as an error by the page itself. */
  readonly errors: readonly string[];
  /** Announced, and no more than that: `role=alert` says "sent" as often as it says "refused". */
  readonly notices: readonly string[];
  /** Fields that the page calls wrong. */
  readonly invalid: number;
}
export function saidOf(kit: Kit): Said {
  const errorSigns =
    '[aria-invalid=true] ~ *, .error, .errors, .error-message, .field-error, .form-error, .alert-error, .alert-danger, .invalid-feedback, .errorlist';
  const textsOf = (nodes: readonly HTMLElement[]) => [
    ...new Set(nodes.map((one) => kit.textOf(one).slice(0, 300)).filter((text) => text !== '')),
  ];
  const errors = kit.all(errorSigns).filter(kit.isShown);
  const notices = kit
    .all('[role=alert]')
    .filter(
      (one) =>
        kit.isShown(one) &&
        !errors.some((error) => error === one || error.contains(one) || one.contains(error)),
    );
  return {
    errors: textsOf(errors),
    notices: textsOf(notices),
    invalid: kit.all('[aria-invalid=true]').filter(kit.isReachable).length,
  };
}

/** Whether it opens something on the page and sends nothing: that, and only that, a read may press. */
export function opensMore(kit: Kit, element: HTMLElement): 'opens' | 'is_open' | 'sends' {
  const summary = element.closest('summary');
  if (summary !== null) return (summary.parentElement as HTMLDetailsElement).open ? 'is_open' : 'opens';
  const control = element.closest<HTMLElement>(
    '[aria-expanded], [role=tab], button, [role=button], a, label, input, select',
  );
  if (control === null) return 'sends';
  const button = control as HTMLButtonElement;
  const isForm = button.form != null && control.tagName === 'BUTTON' && button.type === 'submit';
  const isInput = /^(?:INPUT|SELECT|LABEL)$/.test(control.tagName);
  if (isForm || isInput) return 'sends';
  if (control.tagName === 'A') {
    const link = control as HTMLAnchorElement;
    const here = link.href === '' || link.href.replace(/#.*$/, '') === location.href.replace(/#.*$/, '');
    if (!here) return 'sends';
  }
  if (control.getAttribute('aria-expanded') === 'true') return 'is_open';
  if (control.getAttribute('aria-expanded') === 'false') return 'opens';
  if (control.getAttribute('role') === 'tab') return 'opens';
  const more =
    /^(?:(?:show|see|read|view|load|expand|\d+|[+▸▾▼›…]+)\b.*\b(?:more|all|full|repl(?:y|ies)|comments?|answers?|thread|details)|(?:more|expand|details|read more|show all)[.…]*|(?:mehr|voir plus|ver más|mostra altro).*)$/i;
  return more.test(kit.textOf(control) || kit.labelOf(control)) ? 'opens' : 'sends';
}

export function scrollPage(_kit: Kit, to: 'down' | 'up' | 'end' | 'top'): boolean {
  /** The page itself, or the largest part of it that scrolls when the page does not. */
  const page = document.scrollingElement as HTMLElement;
  const parts = [...document.querySelectorAll<HTMLElement>('main, [role=main], div, section')].filter(
    (one) =>
      one.scrollHeight > one.clientHeight + 40 &&
      one.clientHeight > innerHeight / 2 &&
      /auto|scroll/.test(getComputedStyle(one).overflowY),
  );
  const box = page.scrollHeight > innerHeight + 40 ? page : (parts[0] ?? page);
  const before = box.scrollTop;
  const step = Math.round(innerHeight * 0.85);
  const top = { down: before + step, up: before - step, end: box.scrollHeight, top: 0 }[to];
  box.scrollTo({ top, behavior: 'instant' });
  return box.scrollTop !== before;
}
