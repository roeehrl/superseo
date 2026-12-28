/** The daily digest, which on the person's review day is the weekly review's email. 18b section 3.9, 28 section 8.3. */
import { pageUrl } from '../links.ts';
import type { Settings } from '../people.ts';
import type { FirstStop, Stream } from '../streams.ts';
import type { Page } from '../things.ts';
import { hour } from '../timing.ts';
import { type WordKey, type Words, wordsFor } from '../words/index.ts';
import type { Letter, Line, Part, Section } from './letter.ts';

export interface DigestLine {
  readonly title: string;
  readonly detail?: string;
  readonly page: Page;
}
export interface WaitingLine extends DigestLine {
  readonly urgency: string;
  readonly ends_at: Date | null;
  readonly since: Date;
  readonly left: { readonly until: Date; readonly by: string } | null;
}
export interface DigestProduct {
  readonly name: string;
  readonly key: string;
  readonly until: Date | null;
  readonly streams: readonly Stream[];
}

/** What one person's digest tells. */
export interface DigestFacts {
  readonly organization: string;
  readonly runs_alone_until: Date | null;
  readonly first_stop_at: Date | null;
  readonly first_stop: FirstStop | null;
  readonly products: readonly DigestProduct[];
  readonly waiting: readonly WaitingLine[];
  readonly went_out: readonly { readonly count: number; readonly place: string }[];
  readonly went_out_items?: readonly DigestLine[];
  readonly held: { readonly by_check: number; readonly by_reader: number };
  readonly decided: readonly DigestLine[];
  readonly info: readonly DigestLine[];
  /** On the review day alone: of the last 7 days. */
  readonly review: {
    readonly went_out: number;
    readonly decided: number;
    readonly renew: number;
    readonly questions: number;
    readonly by_hand: number;
  } | null;
}

export const isEmpty = (facts: DigestFacts): boolean =>
  facts.waiting.length + facts.went_out.length + facts.decided.length + facts.info.length === 0 &&
  facts.held.by_check + facts.held.by_reader === 0;

/** So many lines of one list. The rest is counted, and is on the page. */
const most = 12;

export function digestLetter(options: {
  facts: DigestFacts;
  settings: Settings;
  email: string;
  at: Date;
  appOrigin: string;
}): Letter {
  const { facts, settings, email, at, appOrigin } = options;
  const words = wordsFor(settings);
  const isReview = facts.review !== null;
  const { organization } = facts;
  const until = facts.runs_alone_until;
  const url = (page: Page) => pageUrl(appOrigin, page);
  const link = (key: WordKey, name: string) => ({ label: words(key), url: url({ name, params: {} }) });
  const rows = (lines: readonly Line[]): readonly Part[] => {
    if (lines.length === 0) return [];
    const more = lines.length - most;
    return [
      { kind: 'rows', rows: lines.slice(0, most) },
      ...(more > 0 ? [{ kind: 'text', text: words('digest.more', { count: more }) } as const] : []),
    ];
  };
  const line = ({ title, detail, page }: DigestLine): Line => ({
    title,
    ...(detail === undefined ? {} : { detail }),
    url: url(page),
  });

  const said = (key: WordKey): readonly Part[] => [{ kind: 'text', text: words(key) }];
  const all: readonly Section[] = [
    ...(facts.review === null ? [] : [review(words, facts.review)]),
    products(words, facts, url),
    {
      heading: words('digest.needs_you'),
      side: String(facts.waiting.length),
      parts:
        facts.waiting.length === 0
          ? said('digest.needs_you.none')
          : rows(facts.waiting.map((one) => ({ ...line(one), ...sideOf(words, one) }))),
    },
    wentOut(words, facts, rows, line),
    {
      heading: words('digest.decided'),
      side: String(facts.decided.length),
      parts:
        facts.decided.length === 0
          ? said('digest.decided.none')
          : [...rows(facts.decided.map(line)), ...said('digest.decided.undo')],
    },
    ...(facts.info.length === 0
      ? []
      : [
          {
            heading: words('digest.info'),
            side: String(facts.info.length),
            parts: rows(facts.info.map(line)),
          },
        ]),
  ];
  const sections = all.filter((section) => section.parts.length > 0);

  const chipKind = facts.waiting.some(({ urgency }) => urgency === 'stop')
    ? 'stop'
    : facts.waiting.length > 0
      ? 'needs_you'
      : 'plain';
  return {
    locale: settings.locale,
    subject: subject(words, facts),
    chip: words(isReview ? 'digest.eyebrow.review' : 'digest.eyebrow', { at }),
    chipKind,
    top: null,
    about: words('digest.products', { organization, count: facts.products.length }),
    title:
      until === null
        ? words('digest.title.none', { organization })
        : words('digest.title.alone', { organization, until }),
    lead: firstStop(words, facts, at),
    sections,
    button: isReview ? link('digest.start', 'WeeklyReview') : link('digest.open', 'Main'),
    links: isReview ? [link('digest.open', 'Main')] : [],
    promise: words('mail.nothing_here'),
    footer: [
      words('digest.footer.daily', { time: settings.digest_at.slice(0, 5) }),
      words('digest.footer.review', { day: settings.review_day }),
      words('digest.footer.sent', { email }),
    ],
    settings: link('digest.settings', 'Notifications'),
  };
}

const stopName = (stop: FirstStop | null): string | null => stop?.name ?? stop?.stream ?? null;

function subject(words: Words, facts: DigestFacts): string {
  if (facts.review !== null) return words('digest.subject.review');
  const { organization, runs_alone_until: until, first_stop_at: first } = facts;
  if (until !== null) {
    const what = stopName(facts.first_stop);
    return words('digest.subject.alone', { until, first: what === null ? null : first, what });
  }
  const hasStopped = facts.waiting.some(({ urgency }) => urgency === 'stop');
  return words(hasStopped ? 'digest.subject.stopped' : 'digest.subject.none', { organization });
}

function firstStop(
  words: Words,
  { first_stop_at: first, first_stop: stop }: DigestFacts,
  at: Date,
): string[] {
  const what = stopName(stop);
  if (first === null || what === null) return [];
  const said = [words('digest.first', { first, what })];
  if (first.getTime() - at.getTime() < 48 * hour) said.push(words('digest.first.soon'));
  const move = stop?.move ?? null;
  return [said.join(' '), ...(move === null ? [] : [words('digest.move', { move })])];
}

function products(words: Words, facts: DigestFacts, url: (page: Page) => string): Section {
  return {
    heading: words('mail.block.runs'),
    parts:
      facts.products.length === 0
        ? []
        : [
            {
              kind: 'rows',
              rows: facts.products.map(({ name, key, until, streams }) => {
                const running = streams.filter((one) => !one.stopped && one.name !== null);
                const first = running.toSorted(
                  (a, b) => (a.until?.getTime() ?? Infinity) - (b.until?.getTime() ?? Infinity),
                )[0];
                const stopped = streams
                  .filter((one) => one.stopped)
                  .map((one) => words('digest.product.stopped', { what: one.name, who: one.waits_for }));
                const detail = [...(first?.name == null ? [] : [first.name]), ...stopped].join('. ');
                return {
                  title: name,
                  ...(detail === '' ? {} : { detail }),
                  side:
                    until === null ? words('digest.product.none') : words('digest.product.until', { until }),
                  url: url({ name: 'ProductOverview', params: { product: key } }),
                };
              }),
            },
          ],
  };
}

/** A stop says that it has stopped and since when, and a request by when. */
function sideOf(words: Words, one: WaitingLine): Pick<Line, 'side' | 'detail'> {
  if (one.left !== null) {
    return { detail: words('digest.left', one.left), side: words('digest.since', { since: one.since }) };
  }
  if (one.urgency === 'stop') {
    return { detail: words('digest.stopped'), side: words('digest.since', { since: one.since }) };
  }
  if (one.ends_at === null) return { side: words('digest.since', { since: one.since }) };
  return { side: words('mail.by', { ends_at: one.ends_at }) };
}

function wentOut(
  words: Words,
  { went_out, went_out_items = [], held }: DigestFacts,
  rows: (lines: readonly Line[]) => readonly Part[],
  line: (item: DigestLine) => Line,
): Section {
  const total = went_out.reduce((sum, { count }) => sum + count, 0);
  const { by_check: checks, by_reader: readers } = held;
  const both = checks > 0 && readers > 0 ? 'yes' : 'no';
  const heldLine = words('digest.held', { count: checks + readers, checks, readers, both });
  return {
    heading: words('digest.went_out'),
    side: String(total),
    parts: [
      went_out.length === 0
        ? { kind: 'text', text: words('digest.went_out.none') }
        : { kind: 'rows', rows: went_out.map((one) => ({ title: words('digest.went_out.at', one) })) },
      ...rows(went_out_items.map(line)),
      ...(checks + readers === 0 ? [] : [{ kind: 'text', text: heldLine } as const]),
    ],
  };
}

function review(words: Words, counts: NonNullable<DigestFacts['review']>): Section {
  return {
    heading: words('digest.review'),
    parts: [
      {
        kind: 'rows',
        rows: [
          { title: words('digest.review.went_out', { count: counts.went_out }) },
          { title: words('digest.review.decided', { count: counts.decided }) },
          { title: words('digest.review.renew', { count: counts.renew }) },
          { title: words('digest.review.questions', { count: counts.questions }) },
          { title: words('digest.review.by_hand', { count: counts.by_hand }) },
        ],
      },
    ],
  };
}
