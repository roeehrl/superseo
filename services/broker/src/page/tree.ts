/**
 * A page as text and structure: what a screen reader is told, with an identifier for each thing that can be used
 * (chapter 23 section 14). No value of a password field or of a code field is ever in it, and while a page asks for
 * a code, none of any field: a code may stand in boxes that say nothing of what they are for. Every word of it is
 * text from outside, and the platform marks it so (23 section 11).
 */
import { isCodeField } from '@superseo/guardrails/browser';
import type { Protocol } from 'devtools-protocol';
import type { Cdp } from '../chrome/cdp.ts';
import type { Tab } from './tabs.ts';
import type { FrameRef, NodeRef } from './world.ts';

export const charactersMost = 40_000;
const nodesMost = 20_000;
const textMost = 2_000;

type AxNode = Protocol.Accessibility.AXNode;
type DomNode = Protocol.DOM.Node;

/** The names that elements have in this session. A new page gives new ones, so an old one never fits it. */
export function createNames() {
  let last = 0;
  let page = '';
  const names = new Map<string, string>();
  const refs = new Map<string, NodeRef>();
  return {
    /** Forgets the elements of the page before, when this is another one. */
    turnTo(current: string): void {
      if (current === page) return;
      page = current;
      names.clear();
      refs.clear();
    },
    of(ref: NodeRef): string {
      const key = `${ref.session}:${ref.node}`;
      const known = names.get(key);
      if (known !== undefined) return known;
      last += 1;
      const name = `e${last}`;
      names.set(key, name);
      refs.set(name, ref);
      return name;
    },
    find: (name: string): NodeRef | null => refs.get(name) ?? null,
  };
}
export type Names = ReturnType<typeof createNames>;

/** The frames of the page in front, the main one first. */
export async function framesOf(cdp: Cdp, tab: Tab): Promise<(FrameRef & { readonly url: string })[]> {
  const found: (FrameRef & { url: string })[] = [];
  const walk = (session: string, { frame, childFrames = [] }: Protocol.Page.FrameTree) => {
    found.push({ session, frame: frame.id, url: frame.url });
    for (const child of childFrames) walk(session, child);
  };
  for (const session of [tab.session, ...tab.frames.values()]) {
    try {
      walk(session, (await cdp.send('Page.getFrameTree', undefined, session)).frameTree);
    } catch (error) {
      // A frame may be gone by now. The page itself may not.
      if (session === tab.session) throw error;
    }
  }
  return found.filter(({ frame }, at) => found.findIndex((one) => one.frame === frame) === at);
}

const fieldRoles = new Set([
  'textbox',
  'searchbox',
  'combobox',
  'spinbutton',
  'slider',
  'Date',
  'DateTime',
  'InputTime',
  'ColorWell',
  'listbox',
]);
const usedRoles = new Set([
  'link',
  'button',
  'checkbox',
  'radio',
  'switch',
  'tab',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
  'treeitem',
  'DisclosureTriangle',
  'PopUpButton',
  'popupbutton',
  ...fieldRoles,
]);
const plainRoles = new Set([
  'none',
  'generic',
  'presentation',
  'InlineTextBox',
  'LineBreak',
  'ListMarker',
  'LayoutTable',
  'LayoutTableRow',
  'LayoutTableCell',
  'paragraph',
  'LabelText',
  'Section',
  'Abbr',
  'emphasis',
  'strong',
  'superscript',
  'subscript',
  'time',
  'mark',
]);
const roleWords: Readonly<Record<string, string>> = {
  RootWebArea: 'document',
  Iframe: 'frame',
  IframePresentational: 'frame',
  DisclosureTriangle: 'summary',
  PopUpButton: 'combobox',
  popupbutton: 'combobox',
};

const said = (value: Protocol.Accessibility.AXValue | undefined): string =>
  String(value?.value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
const quoted = (text: string) =>
  JSON.stringify(text.length > textMost ? `${text.slice(0, textMost)}…` : text);

interface Line {
  readonly text: string;
  readonly ref: NodeRef | null;
  readonly is_element: boolean;
}

export interface PageText {
  readonly tree: string;
  readonly element_count: number;
  readonly is_cut: boolean;
}

export async function readTree(options: {
  readonly cdp: Cdp;
  readonly tab: Tab;
  readonly names: Names;
  readonly has_code: boolean;
}): Promise<PageText> {
  const { cdp, tab, names, has_code } = options;
  const lines: Line[] = [];
  let seen = 0;

  const describe = async (ref: NodeRef): Promise<DomNode | null> => {
    try {
      return (await cdp.send('DOM.describeNode', { backendNodeId: ref.node }, ref.session)).node;
    } catch {
      return null;
    }
  };
  const attribute = (node: DomNode | null, name: string): string | null => {
    const all = node?.attributes ?? [];
    for (let at = 0; at < all.length; at += 2) if (all[at] === name) return all[at + 1] ?? '';
    return null;
  };

  async function frame({ session, frame: frameId }: FrameRef, depth: number): Promise<void> {
    const { nodes } = await cdp.send('Accessibility.getFullAXTree', { frameId }, session);
    const byId = new Map(nodes.map((node) => [node.nodeId, node]));
    const root = nodes.find(({ parentId }) => parentId === undefined);
    if (root === undefined) return;

    const refOf = (node: AxNode): NodeRef | null =>
      node.backendDOMNodeId === undefined ? null : { session, frame: frameId, node: node.backendDOMNodeId };
    const children = (node: AxNode): AxNode[] =>
      (node.childIds ?? []).map((id) => byId.get(id)).filter((one) => one !== undefined);
    const property = (node: AxNode, name: string): unknown =>
      node.properties?.find((one) => one.name === name)?.value.value;
    /** Whether something that can be used stands inside. */
    const holdsUse = (node: AxNode): boolean =>
      children(node).some((child) => (!child.ignored && usedRoles.has(said(child.role))) || holdsUse(child));

    let words: { text: string[]; ref: NodeRef | null; depth: number } | null = null;
    const endWords = () => {
      if (words === null) return;
      const text = words.text.join(' ').replace(/\s+/g, ' ').trim();
      if (text !== '') {
        lines.push({
          text: `${'  '.repeat(words.depth)}${text.length > textMost * 4 ? `${text.slice(0, textMost * 4)}…` : text}`,
          ref: words.ref,
          is_element: false,
        });
      }
      words = null;
    };

    async function walk(node: AxNode, level: number): Promise<void> {
      seen += 1;
      if (seen > nodesMost) return;
      const role = said(node.role);
      const ref = refOf(node);
      const inside = async (at: number) => {
        for (const child of children(node)) await walk(child, at);
      };
      if (node.ignored) return inside(level);
      if (role === 'StaticText') {
        words ??= { text: [], ref, depth: level };
        words.text.push(said(node.name));
        return;
      }
      if (plainRoles.has(role)) {
        // A paragraph is a line of its own. A word inside one is not.
        const breaks = role === 'paragraph' || role === 'generic' || role === 'Section';
        if (breaks) endWords();
        await inside(level);
        if (breaks) endWords();
        return;
      }
      endWords();
      const name = said(node.name);
      const parts = [roleWords[role] ?? role];
      const isUsed = usedRoles.has(role) && ref !== null;
      if (isUsed) parts.push(names.of(ref));
      if (role === 'heading') parts.push(String(property(node, 'level') ?? ''));
      if (name !== '') parts.push(quoted(name));

      if (role === 'link') {
        const url = property(node, 'url');
        if (typeof url === 'string') parts.push(`-> ${url.slice(0, 2000)}`);
      }
      if (isUsed && fieldRoles.has(role)) {
        const own = await describe(ref);
        const field = {
          name: attribute(own, 'name') ?? attribute(own, 'id'),
          label: name,
          type: attribute(own, 'type'),
          autocomplete: attribute(own, 'autocomplete'),
        };
        if (field.name !== null && field.name !== name) parts.push(`name=${quoted(field.name)}`);
        const isSecret = field.type === 'password' || /password/.test(field.autocomplete ?? '');
        if (isSecret) parts.push('password');
        else if (isCodeField(field)) parts.push('one-time code');
        // One box for one character is one of several for a code.
        else if (has_code || attribute(own, 'maxlength') === '1') {
          if (said(node.value) !== '') parts.push('filled in');
        } else if (said(node.value) !== '') parts.push(`value=${quoted(said(node.value))}`);
      }
      for (const state of ['checked', 'expanded', 'selected', 'pressed'] as const) {
        const value = property(node, state);
        if (value === undefined || (state === 'selected' && value === false)) continue;
        parts.push(
          state === 'expanded' && value === false
            ? 'collapsed'
            : value === true || value === 'true'
              ? state
              : `${state}=${value}`,
        );
      }
      if (property(node, 'disabled') === true) parts.push('disabled');
      if (property(node, 'required') === true) parts.push('required');

      const isDull =
        !isUsed &&
        name === '' &&
        /^(?:cell|gridcell|row|rowgroup|list|listitem|table|group|figure|none|separator|status)$/.test(role);
      const kids = children(node);
      if (isDull && kids.length === 0) return;
      const ownDepth = level;
      if (role !== 'RootWebArea' || depth === 0) {
        lines.push({
          text: `${'  '.repeat(ownDepth)}${parts.filter((part) => part !== '').join(' ')}`,
          ref,
          is_element: isUsed,
        });
      }
      if (role === 'Iframe' || role === 'IframePresentational') {
        const owner = ref === null ? null : await describe(ref);
        const id = owner?.frameId ?? owner?.contentDocument?.frameId;
        if (id !== undefined && depth < 5) {
          await frame({ session: tab.frames.get(id) ?? session, frame: id }, depth + 1).catch(() => {});
        }
        return;
      }
      // The name of these is their text already.
      const isTold =
        (/^(?:link|button|heading|tab|option|image|img|checkbox|radio|menuitem)$/.test(role) ||
          fieldRoles.has(role)) &&
        !holdsUse(node) &&
        name !== '';
      const isField = fieldRoles.has(role) && role !== 'listbox' && role !== 'combobox';
      if (isTold || isField) return;
      await inside(level + 1);
      endWords();
    }
    await walk(root, depth);
    endWords();
  }

  await frame({ session: tab.session, frame: tab.target }, 0);

  const whole = lines.reduce((sum, { text }) => sum + text.length + 1, 0);
  const element_count = lines.filter((line) => line.is_element).length;
  if (whole <= charactersMost) {
    return {
      tree: lines.map(({ text }) => text).join('\n'),
      element_count,
      is_cut: seen > nodesMost,
    };
  }

  // Too long: from what stands at the top of the window on, so that scrolling shows the rest.
  const isBelowTop = async (at: number): Promise<boolean> => {
    for (const { ref } of lines.slice(at, at + 25)) {
      if (ref === null || ref.session !== tab.session) continue;
      try {
        const { model } = await cdp.send('DOM.getBoxModel', { backendNodeId: ref.node }, ref.session);
        return Math.max(...model.border.filter((_, index) => index % 2 === 1)) > 0;
      } catch {
        // It has no box. The next one may.
      }
    }
    return true;
  };
  let low = 1;
  let high = lines.length - 1;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (await isBelowTop(middle)) high = middle;
    else low = middle + 1;
  }
  const kept: Line[] = lines.slice(0, 1);
  let size = kept[0]?.text.length ?? 0;
  // At the end of a page that fits no more, the room goes to what stands before.
  const tail = lines.slice(low).reduce((sum, { text }) => sum + text.length + 1, 0);
  let from = low;
  for (let spare = charactersMost - tail - size; from > 1; from -= 1) {
    spare -= (lines[from - 1]?.text.length ?? 0) + 1;
    if (spare < 0) break;
  }
  for (const line of lines.slice(from)) {
    size += line.text.length + 1;
    if (size > charactersMost) break;
    kept.push(line);
  }
  return {
    tree: kept.map(({ text }) => text).join('\n'),
    element_count: kept.filter((line) => line.is_element).length,
    is_cut: true,
  };
}
