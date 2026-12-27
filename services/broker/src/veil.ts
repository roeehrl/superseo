/**
 * Keeps a secret that was typed out of whatever leaves this program afterwards: a page may show it in clear, in
 * an address or in a text. The secret itself is not kept. What is kept is a hash, with a salt of this session, by
 * which any text can be searched for it.
 */
import { createHmac, randomBytes } from 'node:crypto';

const cover = '[hidden]';
/** Shorter ones would hide plain words and numbers everywhere. */
const shortest = 4;

export function createVeil() {
  const salt = randomBytes(32);
  const hashed = (text: string) => createHmac('sha256', salt).update(text).digest('base64');
  const known = new Map<string, number>();
  const formsOf = (secret: string) =>
    new Set([secret, encodeURIComponent(secret), JSON.stringify(secret).slice(1, -1)]);
  /** Two numbers of its first letters keep the search short: nearly every place is ruled out by them. */
  const starts = new Set<string>();

  return {
    add(secret: string): void {
      for (const form of formsOf(secret)) {
        if (form.length < shortest) continue;
        known.set(hashed(form), form.length);
        starts.add(hashed(`start:${form.slice(0, 3)}`));
      }
    },
    hide(text: string): string {
      if (known.size === 0) return text;
      const lengths = [...new Set(known.values())].sort((a, b) => b - a);
      const seen = new Map<string, boolean>();
      const mayStart = (three: string) => {
        const before = seen.get(three);
        if (before !== undefined) return before;
        const answer = starts.has(hashed(`start:${three}`));
        seen.set(three, answer);
        return answer;
      };
      let out = '';
      let at = 0;
      while (at < text.length) {
        const length = mayStart(text.slice(at, at + 3))
          ? lengths.find((one) => known.has(hashed(text.slice(at, at + one))))
          : undefined;
        if (length === undefined) {
          out += text[at];
          at += 1;
        } else {
          out += cover;
          at += length;
        }
      }
      return out;
    },
  };
}
export type Veil = ReturnType<typeof createVeil>;
