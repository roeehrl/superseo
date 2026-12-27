/**
 * A layer as its rules: read from a version, changed one at a time, and held against another version. Chapter 16
 * sections 3 and 8. A version of the platform's and one of an organization's are the same here.
 */
import { refuse } from '@superseo/api-contract/ops';
import type {
  InstructionDiff,
  InstructionItem,
  ItemChange,
} from '@superseo/api-contract/ops/main/instruction';
import type { JsonObject } from '@superseo/db';
import { z } from 'zod';

const storedItemSchema = z.looseObject({
  id: z.string(),
  version: z.int().positive().default(1),
  text: z.string(),
  source: z.unknown().optional(),
});
/** One rule as `instruction_versions.items` keeps it. What another writer added to it stays with it. */
export type StoredItem = JsonObject & {
  readonly id: string;
  readonly version: number;
  readonly text: string;
};

/** Where a rule of an organization came from: its `source`. */
export type ItemSource =
  { readonly kind: 'person' | 'coding_agent' } | { readonly kind: 'lesson'; readonly lesson_id: string };

export const itemsOf = (stored: unknown): StoredItem[] =>
  z.array(storedItemSchema).parse(stored) as unknown as StoredItem[];

const sourceSchema = z.object({
  kind: z.enum(['person', 'coding_agent', 'lesson']),
  lesson_id: z.string().nullish(),
});

/** The lesson that wrote a rule as it stands. Null: somebody else did. */
export const lessonBehind = (item: StoredItem): string | null => {
  const source = sourceSchema.safeParse(item.source).data;
  return source?.kind === 'lesson' ? (source.lesson_id ?? null) : null;
};

/** `writer` stands in for a rule that says nothing of itself: whoever wrote its version. */
export function showItem(item: StoredItem, writer: InstructionItem['from']): InstructionItem {
  const source = sourceSchema.safeParse(item.source).data;
  return {
    id: item.id,
    version: item.version,
    text: item.text,
    from: item.source === 'platform' ? 'platform' : (source?.kind ?? writer),
    lesson_id: source?.lesson_id ?? null,
  };
}

/** About how many tokens a text is: a provider counts a little differently, and the screens say "about". */
export const tokensOf = (text: string): number => Math.ceil(text.length / 4);
/** As the prompt writes them, one line for each. */
export const tokensOfItems = (items: readonly StoredItem[]): number =>
  tokensOf(items.map(({ text }) => `- ${text}`).join('\n'));

export interface ChangeOptions<Change> {
  /** The rules that runs read now: a rule is one version later than there, however often a draft is changed. */
  readonly current: readonly StoredItem[];
  /** The id of a new rule. */
  readonly newId: () => string;
  /** The source of a rule that this change writes, or undefined to leave the one it had. */
  readonly sourceOf: (change: Change) => unknown;
}

/** Of the platform's rules the source is words, and new words are a change of their own. */
const isTextSource = (source: unknown, live: StoredItem): boolean =>
  typeof source === 'string' && source !== live.source;

/** The rules after the changes. What they do not name stays word for word. */
export function changeItems<Change extends ItemChange>(
  base: readonly StoredItem[],
  changes: readonly Change[],
  { current, newId, sourceOf }: ChangeOptions<Change>,
): StoredItem[] {
  let items = [...base];
  const placeOf = (id: string): number => {
    const place = items.findIndex((item) => item.id === id);
    if (place < 0) throw refuse.invalid('items', `This version has no rule ${id}.`);
    return place;
  };
  for (const change of changes) {
    if (change.do === 'retire') {
      items = items.toSpliced(placeOf(change.id), 1);
      continue;
    }
    const source = sourceOf(change);
    if (change.do === 'add') {
      const item = { id: newId(), version: 1, text: change.text, source } as StoredItem;
      const place = change.after === undefined ? items.length : placeOf(change.after) + 1;
      items = items.toSpliced(place, 0, item);
      continue;
    }
    const place = placeOf(change.id);
    const old = items[place] as StoredItem;
    const live = current.find(({ id }) => id === change.id);
    // Written back to what runs read now, it is that rule again.
    items = items.with(
      place,
      live !== undefined && live.text === change.text && (source === undefined || !isTextSource(source, live))
        ? live
        : ({
            ...old,
            text: change.text,
            version: live === undefined ? old.version : live.version + 1,
            ...(source === undefined ? {} : { source }),
          } as StoredItem),
    );
  }
  return items;
}

/** Whether two lists are the same rules in the same order. */
export const areSame = (one: readonly StoredItem[], other: readonly StoredItem[]): boolean =>
  one.length === other.length &&
  one.every((item, at) => item.id === other[at]?.id && item.text === other[at]?.text);

export interface Difference {
  readonly added: readonly StoredItem[];
  readonly rewritten: readonly { id: string; before: string; after: string }[];
  readonly retired: readonly StoredItem[];
  readonly same: number;
}

/** Read from the rules themselves, so that it is right whoever wrote the version. */
export function differenceOf(before: readonly StoredItem[], after: readonly StoredItem[]): Difference {
  const old = new Map(before.map((item) => [item.id, item]));
  const now = new Set(after.map(({ id }) => id));
  const rewritten = after.flatMap((item) => {
    const was = old.get(item.id);
    return was === undefined || was.text === item.text
      ? []
      : [{ id: item.id, before: was.text, after: item.text }];
  });
  const added = after.filter(({ id }) => !old.has(id));
  return {
    added,
    rewritten,
    retired: before.filter(({ id }) => !now.has(id)),
    same: after.length - added.length - rewritten.length,
  };
}

/** What `instruction_versions.diff` keeps, for the versions of an organization and of the platform. */
export const storedDiff = (
  from: { version: number; items: readonly StoredItem[] } | null,
  items: readonly StoredItem[],
): JsonObject => {
  const { added, rewritten, retired } = differenceOf(from?.items ?? [], items);
  return {
    from_version: from?.version ?? null,
    added: added.map(({ id }) => id),
    rewritten: rewritten.map((one) => ({ ...one })),
    retired: retired.map(({ id, text }) => ({ id, text })),
  };
};

const fromSchema = z.object({ from_version: z.int().positive().nullable() });
/** The version that a stored difference names, where its writer named one. */
export const fromVersionOf = (diff: unknown): number | null | undefined =>
  fromSchema.safeParse(diff).data?.from_version;

export function showDifference(
  from: { version: number; items: readonly StoredItem[] } | null,
  items: readonly StoredItem[],
  writer: InstructionItem['from'],
): InstructionDiff {
  const { added, rewritten, retired } = differenceOf(from?.items ?? [], items);
  return {
    from_version: from?.version ?? null,
    added: added.map((item) => showItem(item, writer)),
    rewritten: [...rewritten],
    retired: retired.map((item) => showItem(item, writer)),
  };
}
