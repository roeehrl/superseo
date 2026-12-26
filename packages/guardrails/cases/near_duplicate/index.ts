import { type CasesOfRule, id, mail, other, post, text } from '../given.ts';

const own =
  'I make Pad. Last spring I read forty papers in a month and kept losing my margin notes, so I wrote a reader that pins every remark to its own line. It opens large files without a pause and syncs by plain folders.';
const half =
  'Last spring I read forty papers in a month and kept losing my margin notes, so I gave up on paper. These days I print nothing at all, keep a list by hand on the kitchen table and ask my sister to read the long ones aloud.';
const unlike =
  'Our reading group meets on Thursdays. Bring one page you did not understand, and we will talk it through over tea until somebody does.';
const vector = (...numbers: number[]) => ({ model: 'embed-a', vector: numbers });
const says = (...others: Parameters<typeof other>[]) => ({
  version: { body: own },
  others: others.map((one) => other(...one)),
});
const line = (person: string, lead_fact_id: string | null, claim: string | null) => ({
  person,
  line: 'Your post on reading in groups stayed with me.',
  lead_fact_id,
  claim,
});

export const cases = {
  duplicate: {
    triggers: [
      text('the same text in another community', post, says([own])),
      text('the same thing in other words', post, {
        ...says([unlike, { embedding: vector(1, 0.02) }]),
        embedding: vector(1, 0),
      }),
      text('a draft that waits for another place', post, says([own, { kind: 'draft', place: 'r/apple' }])),
    ],
    passes: [
      text('two texts on two things', post, {
        ...says([unlike, { embedding: vector(0, 1) }]),
        embedding: vector(1, 0),
      }),
      text('vectors of two models are never compared', post, {
        ...says([unlike, { embedding: { model: 'embed-b', vector: [1, 0] } }]),
        embedding: vector(1, 0),
      }),
    ],
  },
  near_duplicate: {
    triggers: [
      text('a close meaning', post, {
        ...says([unlike, { embedding: vector(0.88, 0.475) }]),
        embedding: vector(1, 0),
      }),
    ],
    passes: [text('a passage in common, and no more', post, says([half.slice(120)]))],
  },
  variable_line_repeated: {
    triggers: [
      text('two people get one line', mail, {
        mail: {
          variable_lines: [line('Maya', id(81), 'Wrote on groups'), line('Omar', id(86), 'Runs a lab')],
        },
      }),
    ],
    passes: [
      text('one fact is true of both', mail, {
        mail: {
          variable_lines: [line('Maya', id(81), 'Wrote on groups'), line('Omar', id(86), 'Wrote on groups')],
        },
      }),
    ],
  },
} satisfies Record<string, CasesOfRule>;
