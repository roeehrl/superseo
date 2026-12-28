/** Finds the fields and the controls of a page by the name that a person reads there. */
import type { FieldOnPage } from '../page/page.ts';

/** One case, one form of each letter, one space, and no mark behind a label that says it must be filled in. */
export const plain = (text: string): string =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/\s*[*:]+\s*$/, '')
    .trim();
export const isSame = (one: string | null, other: string): boolean =>
  one !== null && plain(one) !== '' && plain(one) === plain(other);

/** By its label first. By its name in the page's own text only when no label fits. */
export function findFields(fields: readonly FieldOnPage[], name: string): FieldOnPage[] {
  const byLabel = fields.filter(({ facts }) => isSame(facts.label, name));
  return byLabel.length > 0 ? byLabel : fields.filter(({ facts }) => isSame(facts.name, name));
}
