/** The items under the word that each has, in the order in which the words come up. */
export function groupBy<Item, Word>(items: readonly Item[], wordOf: (item: Item) => Word): Map<Word, Item[]> {
  const groups = new Map<Word, Item[]>();
  for (const item of items) {
    const word = wordOf(item);
    const group = groups.get(word);
    if (group === undefined) groups.set(word, [item]);
    else group.push(item);
  }
  return groups;
}
