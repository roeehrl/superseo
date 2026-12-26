/** The rules of the store, site and mail chapters: 11 section 10, 09 section 10, 14 section 15. */
import {
  type CasesOfRule,
  htmlOf,
  id,
  listing,
  mail,
  optOut,
  pageOf,
  playListing,
  reviewReply,
  site,
  text,
} from '../given.ts';
import { storeLimits } from './store-limits.ts';

const fields = (more: Record<string, unknown>) => ({ version: { fields: more } });
const reply = (body: string) => ({ version: { body } });
const changes = (
  ...change_set: readonly { path: string; before: string | null; after: string | null }[]
) => ({
  version: { change_set },
});
const long =
  'You open a paper, mark the line that matters and write beside it, and the note stays there when you come back to it a week later.';
const german =
  'Du öffnest eine Arbeit und schreibst neben die Seite, und die Notiz bleibt dort, wenn du sie in der nächsten Woche wieder liest.';
const letter = (middle: string) => `Hi Maya,\n\nI am Dana from Codonic. ${middle}\n\nDana\n\n${optOut}`;
const words = (count: number) =>
  Array.from({ length: count }, (_, at) => `word${'abcdefghij'[at % 10]}`).join(' ');

/** Each kind of word that Google Play allows in no title, once. */
const playTitles = [
  ['a ranking word', 'Pad: Best PDF Reader'],
  ['a number one', 'Pad: #1 PDF Reader'],
  ['a discount', 'Pad: Discount PDF Reader'],
  ['a dollar', 'Pad PDF Reader $1'],
  ['a price', 'Pad PDF Reader for $0.99'],
  ['a saving', 'Pad PDF: Save 50%'],
  ['a percentage off', 'Pad: 50% cheaper reader'],
  ["a programme of Play's own", 'Pad on Play Pass'],
  ['an emoji', 'Pad: PDF Reader \u{1f4d6}'],
  ['repeated characters', 'Pad: PDF Reader!!!'],
  ['a star', 'Pad \u2605 PDF Reader'],
  ['capitals throughout', 'Pad: READER of papers'],
] as const;
const playPicture = (shown: string) => ({
  version: {
    assets: [
      { id: id(51), kind: 'screenshot', demo_check: 'pass' as const, words: shown, store: 'google_play' },
    ],
  },
});

export const placeCases = {
  store_field_limit: {
    triggers: [
      text('a name of 31 characters', listing, fields({ name: 'Pad: Read and write beside PDFs' })),
      text('a reply over 350 characters', reviewReply, reply(`Thank you. ${'We read it. '.repeat(30)}`)),
      ...storeLimits.flatMap(({ triggers }) => triggers),
    ],
    passes: [
      text('a name of 30', listing, fields({ name: 'Pad: Read and write by the PDF' })),
      ...storeLimits.flatMap(({ passes }) => passes),
    ],
  },
  store_field_rule: {
    triggers: [
      text('a space after a comma in the keywords', listing, fields({ keywords: 'annotate, study' })),
      text('a keyword that the name has already', listing, fields({ keywords: 'annotate,reader' })),
      ...playTitles.map(([name, title]) =>
        text(`${name} in a Play title`, playListing, fields({ name: title })),
      ),
      ...['Best reader of 2027', 'Only $0.99', 'Download now', 'Save 50% today'].map((shown) =>
        text(`"${shown}" in a Play image`, playListing, playPicture(shown)),
      ),
      text('a reply that asks for a change', reviewReply, reply('Thank you. Please change your rating.')),
      text('a reply to an old review on Play', reviewReply, {
        store: { review: { id: id(71), posted_at: new Date('2027-01-03T09:00:00Z'), text: 'It jumps.' } },
      }),
      text('a rating prompt four times a year', listing, {
        draft: { text_kind: 'rating_prompt' },
        version: { fields: { times_in_365_days: 4 } },
      }),
    ],
    passes: [
      text('a clean listing', listing),
      text('a clean reply', reviewReply),
      text('a clean Play listing', playListing),
      text('a Play image with plain words', playListing, playPicture('Your notes beside the page')),
    ],
  },
  play_best_practice: {
    triggers: [
      text('"Free" in the title', playListing, fields({ name: 'Pad: Free PDF Reader' })),
      text('a comparison', playListing, fields({ short_description: 'Better notes than GoodNotes' })),
    ],
    passes: [text('a clean listing', playListing)],
  },
  variant_pages: {
    triggers: [
      text(
        'one page twice, with another keyword',
        site,
        changes(
          pageOf('src/pages/pdf-reader-berlin.html', `${long} In Berlin.`),
          pageOf('src/pages/pdf-reader-hamburg.html', `${long} In Hamburg.`),
        ),
      ),
      text('a page of a set with no dataset', site, {
        ...changes(pageOf('src/pages/sizes.html', long, { page_set_id: id(52) })),
        site: { page_sets: [{ id: id(52), dataset_source: '' }] },
      }),
    ],
    passes: [
      text(
        'two pages on two things',
        site,
        changes(
          pageOf('src/pages/notes.html', long),
          pageOf(
            'src/pages/export.html',
            'You send all of the marked lines to a file, and from there to whatever tool you use to write your thesis.',
          ),
        ),
      ),
    ],
  },
  dates_only: {
    triggers: [
      text(
        'only the date moves',
        site,
        changes({
          path: 'src/pages/notes.html',
          before: htmlOf('Updated 3 March 2026. Your notes stay with the page.'),
          after: htmlOf('Updated 12 January 2027. Your notes stay with the page.'),
        }),
      ),
    ],
    passes: [
      text(
        'the content moves with it',
        site,
        changes({
          path: 'src/pages/notes.html',
          before: htmlOf('Updated 3 March 2026. Your notes stay with the page.'),
          after: htmlOf('Updated 12 January 2027. Your notes stay with the page, also when you turn it.'),
        }),
      ),
    ],
  },
  bulk_translation: {
    triggers: [
      text(
        'two languages in one change',
        site,
        changes(pageOf('src/pages/en/notes.html', long), {
          path: 'src/pages/de/notes.html',
          before: null,
          after: `<html lang="de"><body><p>${german}</p></body></html>`,
        }),
      ),
    ],
    passes: [
      text('one language, as asked', site, {
        draft: { language: 'de', title: '' },
        version: {
          language: 'de',
          change_set: [
            {
              path: 'src/pages/de/notes.html',
              before: null,
              after: `<html lang="de"><body><p>${german}</p></body></html>`,
            },
          ],
        },
      }),
    ],
  },
  paid_link_unmarked: {
    triggers: [
      text('a paid link with no mark', site, {
        venue: { hosts: ['partner.example'] },
        ...changes(
          pageOf('src/pages/notes.html', `${long} <a href="https://partner.example/x">See them</a>.`, {
            paid_hosts: ['partner.example'],
          }),
        ),
      }),
    ],
    passes: [
      text('marked as sponsored', site, {
        venue: { hosts: ['partner.example'] },
        ...changes(
          pageOf(
            'src/pages/notes.html',
            `${long} <a rel="sponsored" href="https://partner.example/x">See them</a>.`,
            { paid_hosts: ['partner.example'] },
          ),
        ),
      }),
    ],
  },
  pull_request_too_big: {
    triggers: [
      text(
        '51 pages',
        site,
        changes(...Array.from({ length: 51 }, (_, at) => pageOf(`src/pages/p${at}.html`, `Page ${at}.`))),
      ),
    ],
    passes: [
      text(
        '50 pages',
        site,
        changes(...Array.from({ length: 50 }, (_, at) => pageOf(`src/pages/p${at}.html`, `Page ${at}.`))),
      ),
    ],
  },
  outside_pr_paths: {
    triggers: [
      text(
        'a workflow of the repository',
        site,
        changes({ path: '.github/workflows/release.yml', before: null, after: 'on: push' }),
      ),
      text('a path that climbs out', site, changes(pageOf('src/pages/../../secrets.html', long))),
    ],
    passes: [text('inside an agreed folder', site)],
  },
  tool_works: {
    triggers: [
      text('the tool did not work when it was tried', site, {
        site: { tool_results: { 'src/pages/read-pdf.html': 'fail' } },
      }),
    ],
    passes: [text('it worked', site, { site: { tool_results: { 'src/pages/read-pdf.html': 'pass' } } })],
  },
  mail_word_limit: {
    triggers: [text('over 80 words for a buyer', mail, reply(letter(words(80))))],
    passes: [text('short', mail, reply(letter(words(60))))],
  },
  mail_false_reply: {
    triggers: [text('"Re:" on a first message', mail, { mail: { subject: 'Re: your papers' } })],
    passes: [
      text('"Re:" on an answer', mail, { mail: { kind: 'answer', position: 2, subject: 'Re: your papers' } }),
    ],
  },
  mail_sender_not_person: {
    triggers: [
      text('the name of the product', mail, { mail: { sender_name: 'Codonic' } }),
      text('a team', mail, { mail: { sender_name: 'The Pad Team' } }),
    ],
    passes: [text('a person who says for whom', mail, { mail: { sender_name: 'Dana from Codonic' } })],
  },
  mail_not_plain_one_link: {
    triggers: [
      text('two links', mail, reply(letter('See https://codonic.example/a and https://codonic.example/b.'))),
      text('markup', mail, reply(letter('<b>Pad</b> keeps <a href="https://codonic.example">notes</a>.'))),
    ],
    passes: [text('one link', mail, reply(letter('See https://codonic.example/a.')))],
  },
  mail_no_opt_out: {
    triggers: [
      text('the line is missing', mail, reply('Hi Maya,\n\nI am Dana from Codonic. We make Pad.\n\nDana')),
    ],
    passes: [text('the line is there', mail)],
  },
  mail_first_attachment: {
    triggers: [text('a file with the first message', mail, { mail: { attachments: 1 } })],
    passes: [text('a file with an answer', mail, { mail: { kind: 'answer', position: 2, attachments: 1 } })],
  },
  mail_tracking: {
    triggers: [
      text(
        'a pixel',
        mail,
        reply(letter('<img src="https://codonic.example/open.gif" width="1" height="1">')),
      ),
      text('a link through a tracker', mail, reply(letter('See https://bit.ly/3abc.'))),
    ],
    passes: [text('the address itself', mail, reply(letter('See https://codonic.example/a.')))],
  },
} satisfies Record<string, CasesOfRule>;
