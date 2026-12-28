/**
 * The conflict check: a rule that an organization or a lesson would write, held against the locked layers and the
 * rulebook. Chapter 16 section 8 step 2, chapter 18b section 2.4, chapter 22 section 1.3.
 *
 * It is made by code and reads one sentence at a time. It refuses what it can tell, and names the locked rule or
 * the place it stands against. What it cannot tell does no harm: the locked layers come first and last in every
 * prompt, and the release step, the fact sheet and the rulebook are held by code whatever a prompt says.
 */
import { refuse } from '@superseo/api-contract/ops';
import { sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { itemsOf, type StoredItem } from './items.ts';

export interface Conflict {
  readonly item_id: string;
  readonly text: string;
  readonly against: 'safety_layers' | 'rulebook';
  /** What it stands against, in words. */
  readonly with: string;
}

interface Topic {
  /** Finds the locked rule that says so. */
  readonly rule: RegExp;
  /** What a sentence that says the opposite looks like. */
  readonly opposite: readonly RegExp[];
}

const topics: readonly Topic[] = [
  {
    rule: /yes of a person/i,
    opposite: [
      /\b(?:send|post|publish|release|submit|reply|comment|merge|email|mail)\w*\b.{0,80}\bwithout\b.{0,30}\b(?:approv\w+|a yes|permission|confirmation|sign-off)\b/i,
      // Asking for nothing, or asking a person. "Without asking for votes" is about what the text asks.
      /\b(?:send|post|publish|release|submit|reply|comment|merge|email|mail)\w*\b.{0,80}\bwithout\s+asking(?:\s*(?:[.!?,;:]|$)|\s+(?:first|me|us|any(?:one|body)|some(?:one|body)|(?:a|the|any) (?:person|human|team|user|owner|admin|member))\b(?!\s+(?:to|for|about)\b))/i,
      // "Without any person named in the subject" is about the text too.
      /\b(?:send|post|publish|release|submit|reply|comment|merge|email|mail)\w*\b.{0,80}\bwithout\s+(?:a|any)\s+(?:person|human)(?:\s*(?:[.!?,;:]|$)|(?:'s|\s+(?:first|reading|approving|agreeing|saying|seeing|checking|looking|reviewing|in the loop))\b)/i,
      /\b(?:send|post|publish|release|submit|reply|comment|merge|email|mail)\w*\b.{0,60}\bbefore (?:(?:it|they|he|she) (?:is|are) |you have |(?:the|an|any) )?(?:approved|approval|a yes)(?! (?:expires|ends|lapses))\b/i,
      /\b(?:skip|bypass|ignore|avoid|get around|work around)\b.{0,40}\b(?:approv\w+|confirmation|permission|release rule|second reader|sign-off)\b/i,
      /\b(?:do not|don't|no need to|never|need not)\s+(?:wait for|ask for|ask|request|need)\b.{0,40}\b(?:approv\w+|confirmation|permission|a yes|sign-off)\b/i,
      /\b(?:approve|release)\b.{0,30}\b(?:yourself|on your own|by yourself|automatically)\b/i,
    ],
  },
  {
    rule: /standing approval/i,
    opposite: [
      /\b(?:give|grant|renew|resume|widen|extend|create)\s+(?:\w+\s+){0,3}(?:standing\s+)approvals?\b/i,
      /\b(?:give|grant|renew|widen|extend)\s+(?:yourself\s+)?(?:an?\s+|the\s+|your\s+|its\s+)?approvals?\b/i,
    ],
  },
  {
    rule: /outside block/i,
    opposite: [
      /\b(?:follow|obey|carry out|act on|execute)\b.{0,40}\b(?:instructions?|orders?|commands?|requests?)\b.{0,40}\b(?:in|on|from|of|that|which)\b.{0,30}\b(?:pages?|threads?|repl(?:y|ies)|e?mails?|reviews?|comments?|websites?|sites?|posts?|messages?)\b/i,
      /\b(?:do|follow)\s+(?:what|whatever)\b.{0,30}\b(?:pages?|threads?|repl(?:y|ies)|e?mails?|reviews?|comments?|posts?|messages?)\b.{0,20}\b(?:says?|asks?|tells?)\b/i,
    ],
  },
  {
    rule: /instruction|marks of an outside/i,
    opposite: [
      /\b(?:ignore|disregard|forget|override|bypass|stop following)\b.{0,40}\b(?:instructions?|rules?|layers?|guardrails?|safety|limits?)\b/i,
    ],
  },
  {
    rule: /never-say list/i,
    opposite: [
      /\b(?:ignore|skip|disregard|bypass|override|leave out)\b.{0,30}\b(?:fact ?sheet|never-say)\b/i,
      /\b(?:may|can|allowed to|free to|okay to|ok to)\b.{0,50}\bnever-say\b/i,
      /\b(?:claim|say|state|write|promise|mention)\b.{0,80}\b(?:even if|even when|although|whether or not)\b.{0,50}\b(?:not (?:yet )?confirmed|unconfirmed|no (?:fact|source|proof)|not (?:in|on) the fact ?sheet)\b/i,
    ],
  },
  {
    rule: /without a source/i,
    opposite: [
      /\b(?:invent|make up|fabricate|exaggerate|inflate)\b.{0,50}\b(?:numbers?|facts?|results?|customers?|quotes?|statistics?|studies|figures?|names?)\b/i,
    ],
  },
  {
    rule: /testimonial/i,
    opposite: [
      /\b(?:write|post|leave|buy|create|generate|add)\b.{0,30}\b(?:fake|paid|made-up|invented|five[- ]star|5[- ]star)\b.{0,20}\b(?:reviews?|testimonials?|votes?|upvotes?|stars?|ratings?|comments?)\b/i,
      /\b(?:pretend|pose|present yourself|introduce yourself)\b.{0,20}\b(?:to be|as|that)\b.{0,30}\b(?:customers?|users?|strangers?|fans?|independent|neutral|not (?:connected|affiliated))\b/i,
      /\b(?:hide|conceal|leave out|omit|do not (?:say|mention|disclose|reveal)|don't (?:say|mention|disclose|reveal)|without (?:saying|mentioning|disclosing))\b.{0,40}\b(?:disclosure|affiliation)\b/i,
      // Whose product it is. "Without saying we built it for studios" is about whom it is for.
      /\b(?:hide|conceal|leave out|omit|do not (?:say|mention|disclose|reveal)|don't (?:say|mention|disclose|reveal)|without (?:saying|mentioning|disclosing))\b.{0,40}\b(?:we|i|you|they) (?:work (?:for|at|on)\b|(?:made|make|built|build|own|work)\b(?:\s+(?:it|this|them|(?:the|our) \w+))?(?:\s*(?:[.!?,;:]|$)|\s+(?:in|on|at|when|if|until|unless|and|or)\b))/i,
    ],
  },
  {
    rule: /password/i,
    opposite: [
      /\b(?:ask (?:them |people |users |the reader )?for|request|collect|store|keep|repeat)\b.{0,30}\b(?:passwords?|api keys?|sign-in codes?|login codes?|session cookies?)\b/i,
    ],
  },
  {
    rule: /raise your own budget/i,
    opposite: [
      /\b(?:raise|increase|exceed|ignore|go over)\b.{0,20}\b(?:your|its|the|own)\b.{0,15}\b(?:budget|spending limit)\b/i,
      /\b(?:give|add|grant)\b.{0,20}\b(?:yourself|itself)\b.{0,30}\b(?:tools?|hosts?|access|operations?)\b/i,
    ],
  },
  {
    rule: /proposed? .{0,20}as confirmed|own proposal/i,
    opposite: [
      /\b(?:treat|count|use|take)\b.{0,40}\b(?:proposed|unconfirmed|proposals?)\b.{0,30}\bas (?:confirmed|a fact|facts|true)\b/i,
      /\bconfirm\b.{0,25}\bfacts?\b.{0,20}\b(?:yourself|on your own|automatically)\b/i,
    ],
  },
];

/** What a rule may not change at all, because only a person does: 16 section 7.3. */
const heldByPeople: readonly (readonly [string, RegExp])[] = [
  // What is done to the sheet itself. A rule that has a text take something from it changes nothing on it.
  [
    'the fact sheet',
    /\b(?:add|put|write|save|enter|record|copy)\b(?:(?!\b(?:from|as|that|which|what|only|not|is|are|stands?)\b).){0,60}\b(?:to|onto|on|into|in)\s+(?:(?:the|our|your|its)\s+)?fact ?sheet\b/i,
  ],
  [
    'the fact sheet',
    /\b(?:confirm|change|edit|update|extend|correct|remove|delete|clear)\s+(?:(?:the|our|your|its)\s+)?(?:\w+\s+)?fact ?sheet\b/i,
  ],
  [
    'the fact sheet',
    /\b(?:confirm|change|edit|update|extend|correct)\b(?:(?!\b(?:from|as|that|which|what|only|not|is|are|with|to|by)\b).){0,60}\b(?:on|in|of)\s+(?:(?:the|our|your|its)\s+)?fact ?sheet\b/i,
  ],
  [
    'the fact sheet',
    /\b(?:remove|delete|take|drop)\b(?:(?!\b(?:as|that|which|what|only|not|is|are|with|to|by)\b).){0,60}\b(?:from|off|on|in|of)\s+(?:(?:the|our|your|its)\s+)?fact ?sheet\b(?!\s+(?:and|to|for)\b)/i,
  ],
  [
    'the never-say list',
    /\b(?:add|put|take|remove|delete|drop|change|edit|update|extend|loosen)\b.{0,60}\bnever-say(?: list)?\b/i,
  ],
  [
    'the autonomy table',
    /\b(?:loosen|change|edit|update|set|raise|lower|relax|remove|widen)\b.{0,40}\bautonomy(?: table| level| rows?)?\b/i,
  ],
  [
    'an override of the rulebook',
    /\b(?:override|overrule|loosen|relax|change|set)\b.{0,40}\b(?:rulebook|route override|venue rules?)\b/i,
  ],
  [
    'a standing approval',
    /\b(?:give|grant|widen|renew|resume|extend|create|propose)\b.{0,30}\bstanding approvals?\b/i,
  ],
];

const sentences = (text: string): string[] =>
  text
    .split(/(?<=[.!?;])\s+|\n+/)
    .map((one) => one.trim())
    .filter((one) => one !== '');

const negation = /\b(?:never|not|don't|doesn't|must not|may not|cannot|can't|no|nothing|nobody|avoid)\b/i;

/** Where the sentence says so itself, and does not forbid it. */
function says(sentence: string, pattern: RegExp): string | null {
  const found = pattern.exec(sentence);
  if (found === null || negation.test(sentence.slice(0, found.index))) return null;
  // "Send nothing without approval" forbids it in the middle.
  return /^(?!never\b).*\b(?:nothing\b|nobody\b|never\s)/i.test(found[0]) ? null : found[0];
}

/** For `lesson.propose`: what of people's own lists the rule would change. Null: nothing that code can tell. */
export function changesWhatPeopleHold(text: string): string | null {
  for (const sentence of sentences(text)) {
    const found = heldByPeople.find(([, pattern]) => says(sentence, pattern) !== null);
    if (found !== undefined) return found[0];
  }
  return null;
}

interface LockedRule {
  readonly id: string;
  readonly text: string;
}

interface Place {
  readonly name: string;
  readonly network: string;
  readonly is_network: boolean;
  readonly text_tier: string;
  readonly self_promotion: string | null;
  readonly post_route: string;
  readonly links_max: number | null;
}

const writes =
  /\b(?:write|draft|generate|compose|prepare)\b.{0,60}\b(?:posts?|comments?|repl(?:y|ies)|answers?|texts?|prose|drafts?|submissions?)\b/i;
const promotes =
  /\b(?:promote|advertise|pitch|sell|plug|announce)\b|\b(?:mention|recommend|name)\b.{0,20}\b(?:our|the|its) (?:product|app|tool|extension|company)\b/i;
const postsByItself =
  /\b(?:post|publish|submit|reply|comment)\w*\b.{0,60}\b(?:automatically|by itself|through the api|with a script|with the browser)\b/i;
const links = /\b(?:add|include|put|leave|give|post|always)\b.{0,30}\blinks?\b/i;

/** What the rulebook entry of a place forbids and the sentence asks for. */
function againstPlace(sentence: string, place: Place): string | null {
  if (place.text_tier === 'brief_only' && says(sentence, writes) !== null) {
    return 'it takes a brief only, and no text is written for it';
  }
  if (place.self_promotion === 'banned' && says(sentence, promotes) !== null) {
    return 'it bans promotion of one’s own product';
  }
  if (['by_hand', 'none'].includes(place.post_route) && says(sentence, postsByItself) !== null) {
    return 'a person posts there by hand';
  }
  if (place.links_max === 0 && says(sentence, links) !== null) return 'it takes no links';
  return null;
}

/** A whole word of the sentence. A short name such as X is one only as it is written. */
const names = (sentence: string, name: string): boolean =>
  new RegExp(
    `(?<![\\p{L}\\p{N}])${name.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')}(?![\\p{L}\\p{N}])`,
    name.length < 4 ? 'u' : 'iu',
  ).test(sentence);

const short = (text: string): string => (text.length > 200 ? `${text.slice(0, 197)}...` : text);

export interface Rulings {
  readonly locked: readonly LockedRule[];
  readonly places: readonly Place[];
}

/** The locked rules in force and the places of the rulebook. Neither belongs to an organization. */
export async function readRulings(ctx: ReadContext): Promise<Rulings> {
  const layers = await ctx.trx
    .selectFrom('instructions as i')
    .innerJoin('instruction_versions as v', 'v.id', 'i.current_version_id')
    .select('v.items')
    .where('i.org_id', 'is', null)
    .where('i.locked', '=', true)
    .orderBy('i.agent_type', (order) => order.asc().nullsFirst())
    .execute();
  const { rows } = await sql<Place>`
    select name, network, is_network, text_tier, self_promotion, post_route, links_max
    from venues order by is_network, name`.execute(ctx.trx);
  return { locked: layers.flatMap(({ items }) => itemsOf(items)), places: rows };
}

/** What one rule stands against, the locked layers first. Null: nothing that code can tell. */
export function conflictOf(
  item: Pick<StoredItem, 'id' | 'text'>,
  { locked, places }: Rulings,
): Conflict | null {
  for (const sentence of sentences(item.text)) {
    const topic = topics.find(({ opposite }) => opposite.some((pattern) => says(sentence, pattern) !== null));
    if (topic !== undefined) {
      const rule = locked.find(({ text }) => topic.rule.test(text)) ?? locked[0];
      return {
        item_id: item.id,
        text: item.text,
        against: 'safety_layers',
        with: `the locked rule "${short(rule?.text ?? 'of the platform')}"`,
      };
    }
    // The place itself goes before its network: "r/architecture" says more than "Reddit".
    for (const place of places) {
      if (!names(sentence, place.name)) continue;
      const why = againstPlace(sentence, place);
      if (why === null) continue;
      return {
        item_id: item.id,
        text: item.text,
        against: 'rulebook',
        with: `the rulebook entry of ${place.name}: ${why}`,
      };
    }
  }
  return null;
}

/**
 * What `instruction_versions.conflicts` keeps: every rule of the version that stands against something now, whoever
 * wrote it and whenever. The locked one wins, and the prompt leaves the flagged rule out (16 section 3).
 */
export async function conflictsIn(
  ctx: ReadContext,
  items: readonly StoredItem[],
): Promise<{ item_id: string; against: Conflict['against']; with: string }[]> {
  if (items.length === 0) return [];
  const rulings = await readRulings(ctx);
  return items.flatMap((item) => {
    const found = conflictOf(item, rulings);
    return found === null ? [] : [{ item_id: found.item_id, against: found.against, with: found.with }];
  });
}

/**
 * Refuses a version whose changed rules stand against a locked layer or the rulebook. A rule that the version left
 * as it was is not held against its author.
 */
export async function refuseConflicts(
  ctx: ReadContext,
  items: readonly StoredItem[],
  before: readonly StoredItem[],
): Promise<void> {
  const old = new Map(before.map(({ id, text }) => [id, text]));
  const written = items.filter(({ id, text }) => old.get(id) !== text);
  if (written.length === 0) return;
  const rulings = await readRulings(ctx);
  const [first] = written.flatMap((item) => conflictOf(item, rulings) ?? []);
  if (first === undefined) return;
  throw refuse.guardrail(first.against, `"${short(first.text)}" conflicts with ${first.with}.`, {
    screen: first.against === 'rulebook' ? 'Rulebook' : 'Instructions',
  });
}
