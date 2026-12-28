import { body, type CasesOfRule, id, mail, post, text } from '../given.ts';

const plain = 'What do you use to read long papers? I lose my notes between two tools.';
const noDisclosure = 'Pad shows your notes beside the page of a PDF. Has anyone here tried it?';

export const cases = {
  self_promotion_banned: {
    triggers: [
      text('names the product where that is forbidden', post, { venue: { self_promotion: 'banned' } }),
    ],
    passes: [
      text('takes part without naming it', post, {
        venue: { self_promotion: 'banned', disclosure_maker: null },
        version: { body: plain },
      }),
    ],
  },
  maker_disclosure_missing: {
    triggers: [
      text('names the product as a stranger would', post, { version: { body: noDisclosure } }),
      body('works somewhere else', 'I work at a bank, and Pad is the best way to read a PDF.'),
      body('uses it', 'I write my notes in Pad every day.'),
      body('has the trade and not the product', 'As a developer, I love Pad.'),
      body('runs something else', 'I run a studio and Pad saves us hours.'),
      body('started to use it', 'I started using Pad last week and it is great.'),
    ],
    passes: [
      text('says so at the start', post),
      text("the place's own form of words", post, {
        venue: { disclosure_maker: { required: true, phrases: ['OP is the dev'] } },
        version: { body: `OP is the dev. ${noDisclosure}` },
      }),
    ],
  },
  ai_disclosure_missing: {
    triggers: [text('AI helped and nothing says so', post, { venue: { disclosure_ai: { required: true } } })],
    passes: [
      text('it is said', post, {
        venue: { disclosure_ai: { required: true } },
        version: { body: 'I make Pad. An AI model helped me write this.' },
      }),
      text('a person wrote it alone', post, {
        venue: { disclosure_ai: { required: true } },
        version: { author: 'person' },
      }),
    ],
  },
  required_tag_missing: {
    triggers: [text('no tag', post, { venue: { tags: ['Self promotion'] } })],
    passes: [
      text('the tag is set', post, {
        venue: { tags: ['Self promotion'] },
        draft: { tags: ['self promotion'] },
      }),
    ],
  },
  title_form: {
    triggers: [text('a title in no form', post, { venue: { title_form: 'Show HN:' } })],
    passes: [
      text('in its form', post, {
        venue: { title_form: 'Show HN:' },
        draft: { title: 'Show HN: Notes beside a PDF' },
      }),
    ],
  },
  too_many_links: {
    triggers: [
      text('two links where one is allowed', post, {
        venue: { links_max: 1 },
        version: { body: 'I make Pad: https://codonic.example/a and https://codonic.example/b' },
      }),
    ],
    passes: [
      text('one link', post, {
        venue: { links_max: 1 },
        version: { body: 'I make Pad: https://codonic.example/a' },
      }),
    ],
  },
  wrong_language: {
    triggers: [text('English in a German place', post, { venue: { language: 'de' } })],
    passes: [
      text('German in a German place', post, {
        venue: { language: 'de' },
        draft: { language: 'de', title: 'Notizen neben der Seite' },
        version: {
          language: 'de',
          body: 'Ich habe Pad gebaut, und es zeigt die Notizen neben der Seite. Was nutzt ihr für lange Texte?',
        },
      }),
    ],
  },
  message_pace: {
    triggers: [
      text('a third message where the entry allows two', mail, {
        venue: { pacing: { messages_most: 2 } },
        mail: { position: 3, wait_days: 5, mailbox: null },
      }),
      text('a day after the one before it', mail, { mail: { position: 2, wait_days: 1 } }),
      text('a second message to a curator', mail, {
        mail: { position: 2, wait_days: 5, lead: { kind: 'curator' } },
      }),
      text('a looser entry does not open it', mail, {
        venue: { pacing: { messages_most: 9, days_between_messages: { least: 1, most: 30 } } },
        mail: { position: 2, wait_days: 1 },
      }),
    ],
    passes: [
      text('the second of two, five days later', mail, {
        venue: { pacing: { messages_most: 2, days_between_messages: { least: 5, most: 7 } } },
        mail: { position: 2, wait_days: 5 },
      }),
    ],
  },
  account_gate_not_met: {
    triggers: [
      text('too little karma', post, { venue: { account_gates: { karma: 5000 } } }),
      text('too young', post, {
        venue: { account_gates: { age_days: 30 } },
        account: { created_on: '2027-01-02' },
      }),
      text('karma that cannot be read', post, {
        venue: { account_gates: { karma: 10 } },
        account: { karma: null },
      }),
    ],
    passes: [
      text('the gates are met', post, {
        venue: { account_gates: { karma: 100, age_days: 30, community_karma: 10 } },
      }),
    ],
  },
  route_not_allowed: {
    triggers: [
      text('the API where the entry says by hand', post, { draft: { route: 'api' } }),
      text('an entry nobody verified', post, {
        draft: { route: 'api' },
        venue: { post_route: 'api', verify_state: 'unverified' },
      }),
    ],
    passes: [
      text('as the entry says', post, { draft: { route: 'api' }, venue: { post_route: 'api' } }),
      text('by hand is always open', post, { venue: { id: id(2), post_route: 'api' } }),
    ],
  },
} satisfies Record<string, CasesOfRule>;
