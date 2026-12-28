import { type CasesOfRule, post, text } from '../given.ts';

const suggestion =
  'I build a reader for the iPad. It shows your notes beside every page, so you never lose the thread of a long paper. I would like to hear how other people here read theirs.';
const rewritten =
  'Fourteen papers a week was too much for my old setup, honestly. So over the winter I coded my own reader, and my margin scribbles finally sit where I expect them. Curious which apps you all settled on?';
const assisted = { venue: { text_tier: 'assisted_draft' } } as const;
const byPerson = (body: string) => ({
  ...assisted,
  version: { author: 'person', body } as const,
  earlier: [{ version: 1, author: 'platform_agent', text: suggestion }] as const,
});

export const cases = {
  brief_only_prose: {
    triggers: [
      text('prose for a Brief only place', post, { venue: { text_tier: 'brief_only' } }),
      text('an organization made the place stricter', post, { override: { text_tier: 'brief_only' } }),
    ],
    passes: [
      text('a brief for a Brief only place', post, {
        venue: { text_tier: 'brief_only' },
        draft: { kind: 'brief' },
        version: { body: null },
      }),
      text('the switch opens it for one account', post, {
        draft: { route: 'browser' },
        venue: { text_tier: 'brief_only' },
        override: { autopost: true },
      }),
    ],
  },
  agent_version: {
    triggers: [
      text("an agent's version for an Assisted place", post, assisted),
      text('a Draft ok place whose entry nobody verified', post, { venue: { verify_state: 'unverified' } }),
      text('a coding agent counts as an agent', post, { ...assisted, version: { author: 'person_agent' } }),
    ],
    passes: [
      text("a person's own words", post, { ...assisted, version: { author: 'person', body: rewritten } }),
    ],
  },
  too_close_to_suggestion: {
    triggers: [
      text('the text is still the suggestion', post, byPerson(suggestion)),
      text('two words were changed', post, byPerson(suggestion.replace('every page', 'each page'))),
    ],
    passes: [text('the person rewrote it', post, byPerson(rewritten))],
  },
} satisfies Record<string, CasesOfRule>;
