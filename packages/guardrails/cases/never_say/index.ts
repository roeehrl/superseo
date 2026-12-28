import type { NeverSayInput } from '../../src/input.ts';
import { ago, body, type CasesOfRule, fact, facts, id, listing, mail, post, text } from '../given.ts';

const entry = (kind: NeverSayInput['kind'], value: string): Pick<typeof post, 'never_say'> => ({
  never_say: [{ id: id(41), kind, value, added_by: 'Dana', added_at: ago(20) }],
});
const says = (words: string, list: Pick<typeof post, 'never_say'>) => ({ version: { body: words }, ...list });
const phrase = entry('phrase', 'game changer');

export const cases = {
  never_say_phrase: {
    triggers: [
      text('the phrase', post, says('I make Pad, a game changer for reading.', phrase), {
        words: 'game changer',
      }),
      text('in another case', post, says('I make Pad, a GAME Changer.', phrase)),
      text('with other spacing', post, says('I make Pad, a game\u00a0 changer.', phrase)),
      text('with look-alike letters', post, says('I make Pad, a g\u0430me ch\u0430nger.', phrase)),
      text('a fact marked as not public', post, {
        facts: [...facts, fact(16, 'Codonic is raising money', { is_public: false })],
        version: { body: 'I make Pad, and Codonic is raising money.' },
      }),
      ...(
        [
          ['with a digit for a letter', 'military', 'I make Pad. It is mi1itary grade.'],
          ['with a capital I for an l', 'military', 'I make Pad. It is miIitary grade.'],
          ['with a digit at the start', 'cloud', 'I make Pad. It is a c1oud reader.'],
          ['with a doubled letter before the ending', 'ship', 'I make Pad. We shipped it.'],
          ['with a doubled letter, another word', 'scam', 'I make Pad. I was scammed before.'],
          ['with a doubled n', 'plan', 'I make Pad. We planned it for long.'],
          ['as a superlative', 'fast', 'I make Pad, the fastest one I know.'],
        ] as const
      ).map(([name, value, words]) => text(name, post, says(words, entry('phrase', value)))),
    ],
    passes: [
      text('the same text without it', post, says('I make Pad, a reader for papers.', phrase)),
      text(
        'another word that looks close to it',
        post,
        says('I make Pad. Send it by mail.', entry('phrase', 'mall')),
      ),
    ],
  },
  never_say_pattern: {
    triggers: [
      text(
        'a form with a free word',
        post,
        says('I make Pad. Get two months free.', entry('pattern', '* months free')),
        {
          words: 'two months free',
        },
      ),
      text('a form in words', post, says('I make Pad. It costs $4.99.', entry('pattern', 'any price')), {
        words: '$4.99',
      }),
      text(
        'with a character nobody sees in it',
        post,
        says('I make Pad. Get two months\u200b free.', entry('pattern', '* months free')),
      ),
      text(
        'with a look-alike letter in it',
        post,
        says('I make Pad. Get two m\u043enths free.', entry('pattern', '* months free')),
      ),
    ],
    passes: [
      text(
        'no such form',
        post,
        says('I make Pad. It has been out for months.', entry('pattern', '* months free')),
      ),
    ],
  },
  never_say_name: {
    triggers: [
      text(
        'a name on the list',
        post,
        says('I make Pad, with help from Rolf Adler.', entry('name', 'Rolf Adler')),
      ),
    ],
    passes: [
      text('another name', post, says('I make Pad, with help from Rolf.', entry('name', 'Rolf Adler'))),
    ],
  },
  unlisted_product_named: {
    triggers: [
      body('a product that may not be named', 'I make Pad. I came from Inkwell.', { words: 'Inkwell' }),
    ],
    passes: [body('a product on the list', 'I make Pad. I came from GoodNotes.')],
  },
  trademark_spelling: {
    triggers: [
      body('written in the wrong case', 'I make Pad, a reader for the IPAD.', { words: 'IPAD' }),
      body('the own name with a hyphen', 'I work at Co-donic on Pad for the Ipad.', { words: 'Ipad' }),
    ],
    passes: [
      body('as its owner writes it', 'I make Pad, a reader for all iPads.'),
      text('inside an address and a handle', post, {
        names: { own: ['Pad', 'Codonic', 'MrFix'] },
        venue: { hosts: ['reddit.com', 'mrfix.example'] },
        version: { body: 'I make Pad. Write to dana@mrfix.example or @mrfix, or say #mrfix.' },
      }),
    ],
  },
  trademark_forbidden_here: {
    triggers: [
      text(
        'in the name of a listing',
        listing,
        { version: { fields: { name: 'Pad for Apple' } } },
        { words: 'Apple' },
      ),
      text('in the keyword field', listing, { version: { fields: { keywords: 'annotate,apple' } } }),
      text("another product's name in the keyword field", listing, {
        version: { fields: { keywords: 'annotate,goodnotes' } },
      }),
      text("another party's mark in the keyword field, whatever its own rules name", listing, {
        trademarks: [{ mark: 'Photoshop', spelling: 'Photoshop', not_in: [] }],
        version: { fields: { keywords: 'photoshop,annotate' } },
      }),
    ],
    passes: [
      text('in the description, where it may stand', listing, {
        version: { fields: { description: 'Pad works with Apple Pencil.' } },
      }),
    ],
  },
  customer_beyond_permission: {
    triggers: [
      body('a customer who gave no permission', 'I make Pad. Studio Nord reads with it.', {
        words: 'Studio Nord',
      }),
      body('one who may be named in mail only', 'I make Pad. Atelier Blau reads with it.'),
    ],
    passes: [
      body('a customer with a case study', 'I make Pad. Harbor Lane reads with it.'),
      text('named in mail', mail, {
        version: { body: 'I am Dana from Codonic. Atelier Blau reads with Pad.' },
      }),
    ],
  },
} satisfies Record<string, CasesOfRule>;
