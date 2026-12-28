/**
 * Whom an automatic reply names in place of somebody who left: chapter 14 section 8.2, "Left, or a new address". No
 * model reads automatic mail, so what stands there plainly is taken by rule, and what does not is left to a person.
 */

const points =
  /\b(?:contact|write|reach|e-?mail|instead|successor|colleague|replac\w+|(?:tak(?:en|ing|es)|took) over|get in touch|direct(?:ed)?|forward|speak|talk|turn to|ask|refer|new (?:e-?mail )?address)\b/i;
/** Words after which a name may stand with no address. */
const before =
  /\b(?:contact|write to|reach(?: out to)?|e-?mail|speak (?:to|with)|talk to|ask|get in touch with|turn to|(?:replaced|taken over) by|(?:successor|replacement|colleague)(?: is|,)?)\s+(?:(?:my|our|the|your)\s+)?(?:new\s+)?(?:colleague|successor|replacement)?,?\s*/gi;
const ownNew = /\b(?:my|new) (?:new )?(?:e-?mail )?address\b/i;

const part = String.raw`\p{Lu}[\p{L}'’-]+`;
const name = String.raw`${part}(?: (?:(?:van|von|de|der|den|da|di|la|le|bin|al|el) )*(?:${part}|\p{Lu}\.)){0,3}`;
const nameAtEnd = new RegExp(String.raw`(${name})\s*(?:[,:–—-]|\bat|\bon|\bvia|\bunder)?\s*[<(]?\s*$`, 'u');
const nameAtStart = new RegExp(`^${name}`, 'u');
const nameInBrackets = new RegExp(String.raw`^>?\s*\((${name})\)`, 'u');
/** Words with a capital that begin a sentence, or that name no person. */
const noName =
  /^(?:please|kindly|contact|write|e-?mail|mail|reach|ask|speak|talk|forward|my|our|the|new|address|colleague|successor|instead|is|at|to|for|or|and|dear|hi|hello|with|by|via|on|you|us|me|hr|sales|support|customer|service|info|office|reception|team|press|editorial)$/i;

const address = /[^\s<>()[\]",;:]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu;
const isNobody = /^(?:no-?reply|do-?not-?reply|postmaster|mailer-daemon)@/i;
const longest = 300;

function nameOf(found: string | undefined): string | null {
  const words = (found ?? '').split(' ');
  while (words.length > 0 && noName.test(words[0] ?? '')) words.shift();
  const kept = words.join(' ');
  return kept === '' || words.some((one) => noName.test(one)) ? null : kept;
}

export interface Successor {
  /** "Mia Lund <mia@press.example>", or as much of it as stands there. */
  readonly named: string | null;
  /** The message sends us to somebody, whether or not it could be read who that is. */
  readonly points_on: boolean;
}

/**
 * `said` is the message without what it quotes. `known` holds the addresses that are not a new one, in small letters:
 * those of the lead and our own.
 */
export function successorIn(said: string, known: ReadonlySet<string>, sender: string | null): Successor {
  const points_on = points.test(said);
  for (const { 0: found, index } of said.matchAll(address)) {
    const plain = found.replace(/^mailto:/i, '').replace(/['’.]+$/, '');
    if (known.has(plain.toLowerCase()) || isNobody.test(plain)) continue;
    const ahead = said.slice(Math.max(0, index - 160), index);
    const after = said.slice(index + found.length, index + found.length + 80);
    if (!points.test(ahead) && !points.test(after)) continue;
    const who =
      nameOf(nameAtEnd.exec(ahead)?.[1]) ??
      nameOf(nameInBrackets.exec(after)?.[1]) ??
      (ownNew.test(ahead) ? sender?.trim() || null : null);
    const named = who === null ? plain : `${who} <${plain}>`;
    return { named: named.slice(0, longest), points_on };
  }
  for (const found of said.matchAll(before)) {
    const who = nameOf(nameAtStart.exec(said.slice(found.index + found[0].length))?.[0]);
    if (who !== null) return { named: who.slice(0, longest), points_on };
  }
  return { named: null, points_on };
}
