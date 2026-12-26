import { type CasesOfRule, cites, fact, facts, id, mail, post, text } from '../given.ts';

const answered = { answer: { claims: [] } };
const citing = (more: Parameters<typeof fact>[2]) => ({
  facts: [...facts, fact(15, 'Pad works offline.', more)],
  version: { cited: [{ claim: 'It works offline', fact_id: id(15), lead_fact_id: null }] },
});
const offline = text('a cited fact that holds', post, citing({}), answered);
const says = (body: string) => ({ version: { body } });

export const cases = {
  cited_fact_missing: {
    triggers: [text('the id is on no sheet', post, { version: { cited: cites(99) } }, answered)],
    passes: [offline],
  },
  cited_fact_unconfirmed: {
    triggers: [text('the fact is only proposed', post, citing({ state: 'proposed' }), answered)],
    passes: [offline],
  },
  cited_fact_elsewhere: {
    triggers: [text('the fact is about another product', post, citing({ product_id: id(9) }), answered)],
    passes: [text('a fact of the whole organization', post, citing({ product_id: null }), answered)],
  },
  cited_fact_retired: {
    triggers: [text('the fact was retired', post, citing({ state: 'retired' }), answered)],
    passes: [offline],
  },
  cited_fact_past_end: {
    triggers: [text('it held until yesterday', post, citing({ valid_until: '2027-01-11' }), answered)],
    passes: [text('it holds until the end of today', post, citing({ valid_until: '2027-01-12' }), answered)],
  },
  value_without_fact: {
    triggers: [
      text('a number that is on no fact', post, says('I make Pad. It is used by 500 studios.'), {
        ...answered,
        words: '500',
      }),
      text('another price', post, says('I make Pad. It costs $5.99 a month.'), {
        ...answered,
        words: '$5.99',
      }),
      text('pages counted in thousands', post, says('I make Pad. It has read 500K pages.'), { ...answered }),
      text('notes counted in millions', post, says('I make Pad. It holds 2M notes.'), answered),
      text(
        'full-width digits',
        post,
        says('I make Pad. It is used by \uff15\uff10\uff10 studios.'),
        answered,
      ),
      text(
        'a true number whose fact the writer did not cite',
        post,
        { version: { body: 'I make Pad. It costs $4.99 a month.', cited: cites(11) } },
        answered,
      ),
    ],
    passes: [
      text('the same price in another form', post, says('I make Pad. It is 4.99 USD a month.'), answered),
      text(
        'a person writes a true number and gives no id',
        post,
        {
          version: { body: 'I make Pad. It costs $4.99 a month.', cited: [], author: 'person' },
        },
        answered,
      ),
    ],
  },
  claim_without_fact: {
    triggers: [
      text('the model finds a feature that is on no fact', post, says('I make Pad. It reads aloud to you.'), {
        answer: { claims: [{ words: 'It reads aloud to you', about: 'product', fact_id: null }] },
        words: 'It reads aloud to you',
      }),
      text(
        'the model names a fact that does not exist',
        post,
        {},
        {
          answer: { claims: [{ words: 'It shows your notes', about: 'product', fact_id: id(98) }] },
        },
      ),
      text(
        "the model rests it on another product's fact",
        post,
        { facts: [...facts, fact(17, 'Ink reads aloud.', { product_id: id(9) })] },
        { answer: { claims: [{ words: 'It reads aloud', about: 'product', fact_id: id(17) }] } },
      ),
      text(
        'the writer cites a claim with no fact',
        post,
        {
          version: { cited: [{ claim: 'It reads aloud', fact_id: null, lead_fact_id: null }] },
        },
        answered,
      ),
    ],
    passes: [
      text(
        'every claim maps to a fact',
        post,
        {},
        {
          answer: { claims: [{ words: 'It shows your notes', about: 'product', fact_id: id(11) }] },
        },
      ),
      text('an opinion holds no claim', post, says('I make Pad. I find long papers tiring on a phone.'), {
        answer: { claims: [{ words: 'long papers are tiring', about: 'other', fact_id: null }] },
      }),
    ],
  },
  recipient_claim_without_fact: {
    triggers: [
      text(
        'nothing that was read says so',
        mail,
        {},
        {
          answer: { claims: [{ words: 'your team is growing', about: 'recipient', fact_id: null }] },
        },
      ),
      text(
        'the fact is about another lead',
        mail,
        {
          lead_facts: [{ id: id(81), lead_id: id(89), claim: 'Reads papers', is_removed: false }],
        },
        answered,
      ),
      text(
        'the model rests it on what was read about another lead',
        mail,
        {
          lead_facts: [
            { id: id(81), lead_id: id(82), claim: 'The team reads papers together', is_removed: false },
            { id: id(88), lead_id: id(89), claim: 'The team is growing', is_removed: false },
          ],
        },
        { answer: { claims: [{ words: 'your team is growing', about: 'recipient', fact_id: id(88) }] } },
      ),
    ],
    passes: [
      text(
        'it was read on their page',
        mail,
        {},
        {
          answer: { claims: [{ words: 'your team reads papers', about: 'recipient', fact_id: id(81) }] },
        },
      ),
    ],
  },
  claims_model_unavailable: {
    triggers: [text('no provider answers', post, {}, { fails_with: 'overloaded' })],
    passes: [text('the model answers', post, {}, answered)],
  },
} satisfies Record<string, CasesOfRule>;
