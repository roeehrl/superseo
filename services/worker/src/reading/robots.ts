/** What a site's robots.txt lets the platform's fetcher read (09 section 4). The rules are those of RFC 9309. */

/** The name by which the fetcher tells every site who it is. */
export const fetcherName = 'superseo-fetcher';

interface Rule {
  readonly allows: boolean;
  readonly path: string;
}

/** The rules for one crawler: those of the groups that name it, and only without one those for everybody. */
export function rulesFor(robots: string, crawler: string = fetcherName): readonly Rule[] {
  const groups: { crawlers: string[]; rules: Rule[] }[] = [];
  let isNaming = false;
  for (const line of robots.split(/\r?\n|\r/)) {
    const [, field = '', value = ''] = /^\s*([a-z-]+)\s*:\s*([^#]*)/i.exec(line) ?? [];
    const name = field.toLowerCase();
    if (name === 'user-agent') {
      if (!isNaming) groups.push({ crawlers: [], rules: [] });
      groups.at(-1)?.crawlers.push(value.trim().toLowerCase());
      isNaming = true;
    } else if (name === 'allow' || name === 'disallow') {
      // An empty rule closes nothing.
      if (value.trim() !== '') groups.at(-1)?.rules.push({ allows: name === 'allow', path: value.trim() });
      isNaming = false;
    }
  }
  const named = groups.filter(({ crawlers }) => crawlers.includes(crawler.toLowerCase()));
  const own = named.length > 0 ? named : groups.filter(({ crawlers }) => crawlers.includes('*'));
  return own.flatMap(({ rules }) => rules);
}

/** `*` is anything, and `$` at the end is the end. Read without a pattern that a site could make slow. */
function fits(path: string, rule: string): boolean {
  const isWhole = rule.endsWith('$');
  const parts = (isWhole ? rule.slice(0, -1) : rule).split('*');
  const [first = '', ...rest] = parts;
  if (!path.startsWith(first)) return false;
  let at = first.length;
  for (const [index, part] of rest.entries()) {
    const isLast = index === rest.length - 1;
    if (isLast && isWhole) return path.length - part.length >= at && path.endsWith(part);
    const found = path.indexOf(part, at);
    if (found === -1) return false;
    at = found + part.length;
  }
  return !isWhole || at === path.length;
}

/** The longest rule that fits decides, and of two as long the one that allows. */
export function mayCrawl(rules: readonly Rule[], address: string): boolean {
  const { pathname, search } = new URL(address);
  const path = `${pathname}${search}`;
  let decided: Rule | null = null;
  for (const rule of rules) {
    if (!fits(path, rule.path)) continue;
    const length = decided?.path.length ?? -1;
    if (rule.path.length > length || (rule.path.length === length && rule.allows)) decided = rule;
  }
  return decided?.allows ?? true;
}
