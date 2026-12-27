/** The marks of an agent: what each points at, where that is now, and how it is said. 18b section 4.6. */
import { type markAnswerSchema, markLimits, markSchema } from '@superseo/api-contract/ops/main/gui';
import { type Locale, markWord } from '@superseo/i18n';
import type { Anchored, AnchorRegistry, Box, ShownMark } from '@superseo/ui';
import type { z } from 'zod';
import { type PagePlace, placeOf } from './look.ts';

export type Mark = z.infer<typeof markSchema>;
export type MarkAnswer = z.infer<typeof markAnswerSchema>;
type MarkAnchor = Extract<Mark, { shape: 'arrow' }>['from'];

export const marksOnScreen = 40;

/** A mark whose anchors were found. It is measured again whenever the page moves under it. */
export interface HeldMark {
  readonly key: string;
  readonly mark: Mark;
  readonly said: string;
  readonly ends: readonly Target[];
}

type Target =
  | { readonly kind: 'piece'; readonly piece: Anchored }
  | { readonly kind: 'place'; readonly place: PagePlace };

const plain = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase();

/** By its test id, by its visible label, or by a place of the page. An exact label goes before a part of one. */
function targetOf(anchors: AnchorRegistry, anchor: MarkAnchor): Target | null {
  if ('testid' in anchor) {
    const piece = anchors.byTestId(anchor.testid);
    return piece === undefined ? null : { kind: 'piece', piece };
  }
  if ('text' in anchor) {
    const wanted = plain(anchor.text);
    const named = anchors
      .all()
      .filter(({ kind, label }) => label !== '' && (anchor.kind === undefined || kind === anchor.kind));
    const same = named.filter(({ label }) => plain(label) === wanted);
    const like = anchor.exact === true ? [] : named.filter(({ label }) => plain(label).includes(wanted));
    const piece = (same.length > 0 ? same : like)[(anchor.nth ?? 1) - 1];
    return piece === undefined ? null : { kind: 'piece', piece };
  }
  const { x, y, width = 0, height = 0 } = anchor;
  return { kind: 'place', place: { x, y, width, height } };
}

const anchorsOf = (mark: Mark): readonly MarkAnchor[] =>
  mark.shape === 'stroke' ? [] : mark.shape === 'arrow' ? [mark.from, mark.to] : [mark.anchor];

/** In points of the page. */
async function boxOf(target: Target, page: Box): Promise<Box | null> {
  if (target.kind === 'place') {
    const { x, y, width, height } = target.place;
    return { x: x * page.width, y: y * page.height, width: width * page.width, height: height * page.height };
  }
  const box = await target.piece.measure();
  return box === null ? null : { ...box, x: box.x - page.x, y: box.y - page.y };
}

const around = (points: readonly { readonly x: number; readonly y: number }[]): PagePlace => {
  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
};

const labelOf = (target: Target | undefined) => (target?.kind === 'piece' ? target.piece.label : null);

export interface Found {
  readonly answers: readonly MarkAnswer[];
  readonly marks: readonly HeldMark[];
  /** In points of the page: the first of them, which the page is moved to. */
  readonly first: Box | null;
}

/** One answer for each mark that was asked for. Those that are found are drawn although another is not. */
export async function findMarks(options: {
  readonly asked: readonly unknown[];
  readonly anchors: AnchorRegistry;
  readonly page: Box | null;
  readonly locale: Locale;
  /** What a place of the page is called that no piece stands at. */
  readonly nowhere: string;
  readonly keyOf: (number: number) => string;
}): Promise<Found> {
  const { asked, anchors, page, locale, nowhere, keyOf } = options;
  let first: Box | null = null;
  const marks: HeldMark[] = [];
  const answers: MarkAnswer[] = [];
  for (const [place, one] of asked.slice(0, markLimits.per_call).entries()) {
    const number = place + 1;
    const read = markSchema.safeParse(one);
    if (!read.success) {
      answers.push({ number, answer: 'unsupported', place: null });
      continue;
    }
    const mark = read.data;
    const ends = anchorsOf(mark).map((anchor) => targetOf(anchors, anchor));
    const found = ends.filter((end) => end !== null);
    const boxes = page === null ? [] : await Promise.all(found.map((end) => boxOf(end, page)));
    if (page === null || found.length < ends.length || boxes.some((box) => box === null)) {
      answers.push({ number, answer: 'not_found', place: null });
      continue;
    }
    const last = boxes.at(-1) ?? null;
    first ??= boxes[0] ?? null;
    answers.push({
      number,
      answer: 'ok',
      place:
        mark.shape === 'stroke'
          ? around(mark.points)
          : placeOf(last === null ? null : { ...last, x: last.x + page.x, y: last.y + page.y }, page),
    });
    const what = labelOf(found.at(-1)) ?? nowhere;
    marks.push({
      key: keyOf(number),
      mark,
      ends: found,
      said: markWord(locale, mark.shape, mark.shape === 'step' ? { what, n: mark.number } : { what }),
    });
  }
  return { answers, marks, first };
}

/** Where a mark is now. Null while what it points at is not drawn. */
export async function drawnMark({ key, mark, said, ends }: HeldMark, page: Box): Promise<ShownMark | null> {
  const fields = { key, said, colour: mark.colour, text: mark.text };
  if (mark.shape === 'stroke')
    return {
      ...fields,
      shape: 'stroke',
      points: mark.points.map(({ x, y }) => ({ x: x * page.width, y: y * page.height })),
    };
  const [from, to = from] = await Promise.all(ends.map((end) => boxOf(end, page)));
  if (from === undefined || from === null || to === undefined || to === null) return null;
  if (mark.shape === 'arrow') return { ...fields, shape: 'arrow', from, to };
  if (mark.shape === 'step') return { ...fields, shape: 'step', box: from, number: mark.number };
  return { ...fields, shape: mark.shape, box: from };
}
