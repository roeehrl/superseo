/**
 * What is on the page, as the pieces themselves say it. An agent's mark is anchored to one of these, and what an
 * agent reads of a page comes from here alone (18b section 4.6): the document is never read, so a password, a
 * chosen file and markup cannot leave by this way.
 */

/** The kinds that `gui.view_result_post` knows. `part` is no control: a card, a row or a figure to point at. */
export type AnchorKind = 'heading' | 'button' | 'link' | 'tab' | 'field' | 'column' | 'part';

/** In points of the window. */
export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface FieldReading {
  readonly kind: 'text' | 'number' | 'date' | 'choice' | 'checkbox';
  readonly value: string;
}

/** The call that a coding agent would make for a control (18b section 4.7). */
export interface ShownCall {
  readonly operation: string;
  readonly input: unknown;
}

export interface Anchored {
  readonly testId: string | null;
  readonly label: string;
  readonly kind: AnchorKind;
  /** Of a heading, from 1. */
  readonly level?: number | undefined;
  readonly call?: ShownCall | undefined;
  /** What a field holds. Null for a password, a secret and a chosen file. */
  field(): FieldReading | null;
  /** Where it is now. Null when it is not drawn. */
  measure(): Promise<Box | null>;
  focus(): void;
  /** Whether it was drawn into this element of the page. For the web alone. */
  isAt(element: unknown): boolean;
}

export interface TableReading {
  readonly label: string;
  readonly columns: readonly string[];
  readonly rows: readonly { readonly testId: string | null; readonly cells: readonly string[] }[];
}

/** What the page says beside its controls. Text from outside is a kind of its own, and never among ours. */
export type Reading =
  | { readonly kind: 'text'; readonly testId: string | null; readonly text: string }
  | { readonly kind: 'table'; readonly table: TableReading }
  | {
      readonly kind: 'outside';
      readonly testId: string | null;
      readonly caption: string;
      readonly text: string;
    };

/** Read when it is asked for, and not each time it changes. */
export type Readable = () => Reading | null;

export interface AnchorRegistry {
  add(anchored: Anchored): () => void;
  addReadable(readable: Readable): () => void;
  /** Everything that can be pointed at, in the order in which it appeared. */
  all(): readonly Anchored[];
  byTestId(testId: string): Anchored | undefined;
  /** The title of the page: focus goes there when a screen opens. */
  title(): Anchored | undefined;
  read(): readonly Reading[];
  /** Told when something appears or goes. */
  subscribe(listener: () => void): () => void;
}

export function createAnchorRegistry(): AnchorRegistry {
  const anchors = new Set<Anchored>();
  const readables = new Set<Readable>();
  const listeners = new Set<() => void>();
  const tell = () => {
    for (const listener of listeners) listener();
  };
  const within =
    <Item>(set: Set<Item>) =>
    (item: Item) => {
      set.add(item);
      tell();
      return () => {
        set.delete(item);
        tell();
      };
    };
  const all = () => [...anchors];
  return {
    add: within(anchors),
    addReadable: within(readables),
    all,
    byTestId: (testId) => all().find((one) => one.testId === testId),
    title: () => all().findLast((one) => one.kind === 'heading' && one.level === 1),
    read: () => [...readables].map((readable) => readable()).filter((reading) => reading !== null),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
