/**
 * The screens of the consoles that no API reads, what an Operator is asked for on each and how its answer is
 * understood. Chapter 09 section 4, chapter 10 section 4.4, chapter 11 section 4.3.
 */
import { z } from 'zod';
import type { Point } from '../collecting/index.ts';

export type ScreenKey =
  'ai_groups' | 'manual_actions' | 'links' | 'ai_citations' | 'play_listing' | 'experiment';

/** One of the four consoles. An account belongs to a console when its place in the rulebook has the host. */
export interface Console {
  readonly key: 'google_search_console' | 'bing_webmaster' | 'google_play' | 'app_store_connect';
  readonly host: string;
  readonly name: string;
  /** What the product needs to have there: its site, or a listing of the store. */
  readonly of: 'site' | 'google_play' | 'app_store';
  readonly screens: readonly ScreenKey[];
}

export const consoles: readonly Console[] = [
  {
    key: 'google_search_console',
    host: 'search.google.com',
    name: 'Search Console',
    of: 'site',
    screens: ['ai_groups', 'manual_actions', 'links'],
  },
  {
    key: 'bing_webmaster',
    host: 'www.bing.com',
    name: 'Bing Webmaster Tools',
    of: 'site',
    screens: ['ai_citations'],
  },
  {
    key: 'google_play',
    host: 'play.google.com',
    name: 'Play Console',
    of: 'google_play',
    screens: ['play_listing', 'experiment'],
  },
  {
    key: 'app_store_connect',
    host: 'appstoreconnect.apple.com',
    name: 'App Store Connect',
    of: 'app_store',
    screens: ['experiment'],
  },
];

const date = z.iso.date();
const count = z.int().nonnegative();
const words = z.string().trim().min(1).max(500);
/** An address that fits into the index of the links. */
const address = z.url({ protocol: /^https?$/ }).max(1_200);

/** Google shows a share in bands of 20 points, and only for groups over 100 impressions (15 section 7.1). */
const band = z
  .strictObject({ from: z.int().min(0).max(80).multipleOf(20), to: z.int().min(20).max(100).multipleOf(20) })
  .refine(({ from, to }) => to === from + 20, { error: 'A band has 20 points' });

const shapes = {
  ai_groups: z.strictObject({
    day: date,
    groups: z
      .array(z.strictObject({ group: words, impressions: count.nullable(), share_percent: band }))
      .max(200),
  }),
  manual_actions: z.strictObject({
    day: date,
    manual_actions: z.array(words).max(50),
    security_issues: z.array(words).max(50),
  }),
  links: z.strictObject({
    day: date,
    links: z.array(z.strictObject({ from_url: address, to_url: address })).max(500),
  }),
  ai_citations: z.strictObject({
    day: date,
    citations: count,
    pages: z.array(z.strictObject({ page: address, citations: count })).max(200),
    grounding_queries: z
      .array(
        z.strictObject({
          query: words,
          citations: count,
          intent: words.nullable(),
          topic: words.nullable(),
          /** Of all the citations for this phrase, whoever's they are. */
          share_percent: z.number().min(0).max(100).nullable(),
        }),
      )
      .max(200),
    intents: z.array(z.strictObject({ intent: words, citations: count })).max(50),
    topics: z.array(z.strictObject({ topic: words, citations: count })).max(200),
  }),
  play_listing: z.strictObject({
    days: z.array(z.strictObject({ day: date, install_clicks: count })).max(100),
    listing_click_rate: z.strictObject({ day: date, percent: z.number().min(0).max(100) }).nullable(),
    peer_benchmarks: z.array(z.strictObject({ day: date, measure: words, band: words })).max(50),
  }),
  experiment: z.strictObject({
    verdict: z.enum(['better', 'worse', 'none']),
    words: z.string().trim().min(1).max(4_000),
    figures_until: date,
    current: z.strictObject({ visitors: count.nullable(), installs: count.nullable() }).nullable(),
    variant: z.strictObject({ visitors: count.nullable(), installs: count.nullable() }).nullable(),
    difference_percent: z
      .strictObject({ low: z.number(), high: z.number() })
      .refine(({ low, high }) => low <= high, { error: 'The lower end first' })
      .nullable(),
  }),
} as const satisfies Record<ScreenKey, z.ZodType>;
export type ScreenValue<Key extends ScreenKey = ScreenKey> = z.output<(typeof shapes)[Key]>;

/** What is asked on each screen, and an example of the answer, so that code can check it. */
const asks: Record<ScreenKey, { readonly read: string; readonly like: string }> = {
  ai_groups: {
    read: 'Open the report on how the property appears in the AI features of Google Search and read every query group: its name, its impressions, or null where none are shown, and the band of its share. "day" is the last day that the report covers.',
    like: '{"day":"2027-01-10","groups":[{"group":"…","impressions":340,"share_percent":{"from":20,"to":40}}]}',
  },
  manual_actions: {
    read: 'Open Manual actions and then Security issues. Copy the title of each one that is shown, and give empty lists where the page says that there is none. "day" is today.',
    like: '{"day":"2027-01-12","manual_actions":[],"security_issues":[]}',
  },
  links: {
    read: 'Open the Links report and its latest external links. Read at most 500: the address that links, and the page of the property that it links to. "day" is the last day that the report covers.',
    like: '{"day":"2027-01-10","links":[{"from_url":"https://…","to_url":"https://…"}]}',
  },
  ai_citations: {
    read: 'Open AI Performance for the last 28 days and read the total of the citations, the cited pages and the grounding queries, each with its citations, at most 200 of each. Of each grounding query read also the intent and the topic that the report gives it and the citation share of the site, or null for what is not shown. Then read the intents and the topics that the report shows with a number of citations of their own, and give empty lists where it shows none. "day" is the last day that the report covers.',
    like: '{"day":"2027-01-10","citations":120,"pages":[{"page":"https://…","citations":40}],"grounding_queries":[{"query":"…","citations":12,"intent":"…","topic":"…","share_percent":18.5}],"intents":[{"intent":"…","citations":60}],"topics":[{"topic":"…","citations":25}]}',
  },
  play_listing: {
    read: 'Open the performance of the store listing for the last 28 days. Read the install clicks of each day, the click rate of the listing with the last day it covers, or null where none is shown, and each comparison with a peer group: what is measured and the band, in the words of the page.',
    like: '{"days":[{"day":"2027-01-09","install_clicks":31}],"listing_click_rate":{"day":"2027-01-09","percent":27.4},"peer_benchmarks":[{"day":"2027-01-09","measure":"…","band":"…"}]}',
  },
  experiment: {
    read: 'Open the experiment of the store listing named below and read what the console itself says. "verdict" is "better" or "worse" only where the console says so of the variant, and "none" where it shows no difference or none yet. "words" is its own sentence. "figures_until" is the last day that its figures cover. Give null for what is not shown.',
    like: '{"verdict":"none","words":"…","figures_until":"2027-01-11","current":{"visitors":900,"installs":210},"variant":{"visitors":880,"installs":230},"difference_percent":{"low":-2.1,"high":6.3}}',
  },
};

/** The goal of the Operator's session: one screen, one value, and nothing that changes the console. */
export const goalOf = (key: ScreenKey, { host, name }: Console, subject: string): string =>
  [
    `In ${name}, at https://${host}/, read one screen and change nothing.`,
    asks[key].read,
    `It is about ${subject}.`,
    'Give as the value only JSON of this form, with the days as YYYY-MM-DD and each number as it stands there:',
    asks[key].like,
    'Give as the address the page where the numbers stand. A number that you do not find is left out and never guessed.',
  ].join('\n');

export type Understood<Key extends ScreenKey> =
  { readonly value: ScreenValue<Key> } | { readonly wrong: string };

/** What the Operator found, as data. A day that is still to come is nobody's reading. */
export function understand<Key extends ScreenKey>(
  key: Key,
  found: string | null,
  today: string,
): Understood<Key> {
  let given: unknown;
  try {
    given = JSON.parse((found ?? '').trim().replace(/^```(?:json)?\s*|\s*```$/g, ''));
  } catch {
    return { wrong: 'What was read is no data' };
  }
  const read = shapes[key].safeParse(given);
  if (!read.success) {
    const where = read.error.issues[0]?.path.join('.') ?? '';
    return { wrong: `What was read has another form than expected${where && `, at ${where}`}` };
  }
  const days = [...JSON.stringify(read.data).matchAll(/"(?:day|figures_until)":"([^"]+)"/g)];
  const late = days.find(([, day = '']) => day > today);
  if (late !== undefined) return { wrong: `It names ${late[1]}, which is still to come` };
  return { value: read.data as ScreenValue<Key> };
}

/** The last of two rows with the same name stands: a list that was scrolled shows one of them twice. */
const once = <Row>(rows: readonly Row[], name: (row: Row) => string): Row[] => [
  ...new Map(rows.map((row) => [name(row), row])).values(),
];

const leastImpressions = 100;

type PointsOf = { readonly [Key in ScreenKey]?: (value: ScreenValue<Key>) => Point[] };
const points: PointsOf = {
  ai_groups: ({ day, groups }) =>
    once(groups, ({ group }) => group)
      .filter(({ impressions }) => impressions === null || impressions > leastImpressions)
      .map(({ group, share_percent: { from, to } }) => ({
        metric: 'search.ai_groups',
        day,
        // A band is no number: whoever computes with it would make a share of it that nobody measured.
        text: `${from}-${to}%`,
        dimensions: { query_group: group },
      })),
  ai_citations: ({ day, citations, pages, grounding_queries, intents, topics }) => [
    { metric: 'bing.ai_citations', day, value: citations },
    ...once(pages, ({ page }) => page).map(({ page, citations: value }) => ({
      metric: 'bing.ai_citations',
      day,
      value,
      dimensions: { page },
    })),
    ...once(grounding_queries, ({ query }) => query).map(({ query, citations: value }) => ({
      metric: 'bing.ai_citations',
      day,
      value,
      dimensions: { grounding_query: query },
    })),
    ...once(intents, ({ intent }) => intent).map(({ intent, citations: value }) => ({
      metric: 'bing.ai_citations',
      day,
      value,
      dimensions: { intent },
    })),
    ...once(topics, ({ topic }) => topic).map(({ topic, citations: value }) => ({
      metric: 'bing.ai_citations',
      day,
      value,
      dimensions: { topic },
    })),
    // What the report says of a phrase and is no count of citations is kept as words, so that no sum takes it in.
    ...once(grounding_queries, ({ query }) => query).flatMap(({ query, intent, topic, share_percent }) =>
      Object.entries({ intent, topic, share: share_percent === null ? null : `${share_percent}%` }).flatMap(
        ([says, text]) =>
          text === null
            ? []
            : [{ metric: 'bing.ai_citations', day, text, dimensions: { grounding_query: query, says } }],
      ),
    ),
  ],
  play_listing: ({ days, listing_click_rate, peer_benchmarks }) => [
    ...once(days, ({ day }) => day).map(({ day, install_clicks: value }) => ({
      metric: 'play.install_clicks',
      day,
      value,
    })),
    ...(listing_click_rate === null
      ? []
      : [
          {
            metric: 'play.listing_ctr',
            day: listing_click_rate.day,
            value: Number((listing_click_rate.percent / 100).toFixed(6)),
          },
        ]),
    ...once(peer_benchmarks, ({ day, measure }) => `${day} ${measure}`).map(
      ({ day, measure, band: text }) => ({
        metric: 'play.benchmarks',
        day,
        text,
        dimensions: { measure },
      }),
    ),
  ],
};

export const pointsOf = <Key extends ScreenKey>(key: Key, value: ScreenValue<Key>): Point[] =>
  (points[key] as ((of: ScreenValue<Key>) => Point[]) | undefined)?.(value) ?? [];
