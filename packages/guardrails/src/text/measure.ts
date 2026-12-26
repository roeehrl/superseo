/** How far apart two texts are. Chapter 23 sections 3 and 9. */
import { plainWords, wordsOf } from './fold.ts';

/** The words both texts hold in the same order, as marks on the words of the first. */
function sharedInOrder(a: readonly string[], b: readonly string[]): boolean[] {
  const width = b.length + 1;
  const lengths = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      lengths[i * width + j] =
        a[i] === b[j]
          ? (lengths[(i + 1) * width + j + 1] ?? 0) + 1
          : Math.max(lengths[(i + 1) * width + j] ?? 0, lengths[i * width + j + 1] ?? 0);
    }
  }
  const marks = a.map(() => false);
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      marks[i] = true;
      i += 1;
      j += 1;
    } else if ((lengths[(i + 1) * width + j] ?? 0) >= (lengths[i * width + j + 1] ?? 0)) i += 1;
    else j += 1;
  }
  return marks;
}

/**
 * 1 - L / N: L is the length of the longest sequence of words that both hold in the same order, N the
 * number of words of the person's text. 1 for a text with no words, which holds nothing of the other.
 */
export function distanceFrom(own: string, suggestion: string): { distance: number; shared: string[] } {
  const words = wordsOf(own);
  if (words.length === 0) return { distance: 1, shared: [] };
  const marks = sharedInOrder(
    words.map(({ word }) => word),
    plainWords(suggestion),
  );
  const same = marks.filter(Boolean).length;
  const shared: string[] = [];
  for (let first = 0; first < words.length; first += 1) {
    if (!marks[first]) continue;
    let last = first;
    while (marks[last + 1]) last += 1;
    const from = words[first];
    const to = words[last];
    // A passage: four words in a row or more. Less is what any two texts share.
    if (from && to && last - first >= 3) shared.push(own.slice(from.start, to.end));
    first = last;
  }
  return { distance: 1 - same / words.length, shared };
}

/** The runs of `size` words of a text. A text shorter than that is one run. */
export function shingles(words: readonly string[], size: number): Set<string> {
  if (words.length === 0) return new Set();
  if (words.length <= size) return new Set([words.join(' ')]);
  const runs = new Set<string>();
  for (let first = 0; first + size <= words.length; first += 1) {
    runs.add(words.slice(first, first + size).join(' '));
  }
  return runs;
}

/** The share of the shorter text's runs that the other holds too, so that a text inside a longer one counts. */
export function overlap(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  if (small.size === 0) return 0;
  let common = 0;
  for (const run of small) if (large.has(run)) common += 1;
  return common / small.size;
}

/** The passages of the first text whose runs the second holds too. */
export function sharedPassages(own: string, other: string, size: number): string[] {
  const words = wordsOf(own);
  const theirs = shingles(plainWords(other), size);
  const covered = words.map(() => false);
  for (let first = 0; first + size <= words.length; first += 1) {
    const run = words.slice(first, first + size);
    if (theirs.has(run.map(({ word }) => word).join(' '))) covered.fill(true, first, first + size);
  }
  const passages: string[] = [];
  for (let first = 0; first < words.length; first += 1) {
    if (!covered[first]) continue;
    let last = first;
    while (covered[last + 1]) last += 1;
    const from = words[first];
    const to = words[last];
    if (from && to) passages.push(own.slice(from.start, to.end));
    first = last;
  }
  return passages;
}

/** The cosine of two vectors of one model. Null when they cannot be compared. */
export function cosine(a: readonly number[], b: readonly number[]): number | null {
  if (a.length === 0 || a.length !== b.length) return null;
  let product = 0;
  let left = 0;
  let right = 0;
  for (let n = 0; n < a.length; n += 1) {
    const x = a[n] ?? 0;
    const y = b[n] ?? 0;
    product += x * y;
    left += x * x;
    right += y * y;
  }
  return left === 0 || right === 0 ? null : product / Math.sqrt(left * right);
}
