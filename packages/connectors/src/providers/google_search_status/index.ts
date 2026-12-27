/**
 * Google Search Status Dashboard: the ranking updates that are announced, running or finished, which the
 * collector records as annotations. Chapter 09 sections 3 and 4.
 *
 * The dashboard publishes its whole history as one JSON file, with its schema next to it. It is public, is
 * read with no credential, and has no pages.
 *
 * https://status.search.google.com/incidents.json and https://status.search.google.com/incidents.schema.json
 */
import { z } from 'zod';
import { type ConnectorContext, defineConnector, read } from '../../core/adapter.ts';

const provider = 'google_search_status';
const site = 'https://status.search.google.com';
/** The product “Ranking” of `products.json`. Its id is stable, and its title is not. */
const rankingProduct = 'rGHU1u87FJnkP6W2GwMi';

const update = z.object({ when: z.iso.datetime({ offset: true }), text: z.string() });
const incidentsSchema = z.array(
  z.object({
    id: z.string(),
    begin: z.iso.datetime({ offset: true }),
    end: z.iso.datetime({ offset: true }).optional(),
    modified: z.iso.datetime({ offset: true }),
    external_desc: z.string(),
    uri: z.string(),
    updates: z.array(update),
    most_recent_update: update,
    affected_products: z.array(z.object({ id: z.string() })),
  }),
);
type Incident = z.infer<typeof incidentsSchema>[number];

const argsSchema = z.strictObject({
  /** Leaves out the updates that had finished before this day. */
  since: z.iso.date().optional(),
});

export interface RankingUpdate {
  /** Stays the same from the announcement to the end. */
  readonly id: string;
  /** As Google names it: text from outside. */
  readonly title: string;
  readonly kind: 'core' | 'spam' | 'other';
  readonly state: 'announced' | 'running' | 'finished';
  /** When Google first wrote of it. All days are those of California, as Search Console counts them. */
  readonly announced_on: string;
  /**
   * The day the rollout began. Null while it is only announced, and for an announced one that ended without a
   * word of its release: it was called off, or its first day is not known.
   */
  readonly starts_on: string | null;
  readonly ends_on: string | null;
  /** Google's latest words about it: text from outside. */
  readonly latest_text: string;
  readonly url: string;
  readonly modified_at: string;
}

const californian = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' });
const dayOf = (moment: string) => californian.format(new Date(moment));

const months = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
/** "Released the December 2026 core update on December 2, 2026": the day, where the words name it. */
const namedDay = new RegExp(`\\bon (${months.join('|')}) (\\d{1,2}), (\\d{4})`);

/**
 * Google's words are the only sign of what an update of an entry means. Words that are not known say
 * nothing: an update that was announced then stays announced, and never gets a first day that is a guess,
 * because that day freezes the verdicts of every customer (chapter 09 section 7).
 */
const announces =
  /^\s*(?:pre-?announc|we plan|we are planning)|\b(?:is|are) (?:scheduled|planned|expected) (?:for|to (?!take|last|complete|finish))/i;
const released = /^(?:we(?: have|'ve)? )?released\b/i;
const begins = new RegExp(
  [
    "^(?:we are |we're |now )?(?:releasing|rolling out|start(?:ing|ed) (?:to roll out|the rollout|rolling out))\\b",
    '^(?:we )?(?:began|started) (?:to roll out|the rollout|rolling out)\\b',
    '\\b(?:update|rollout) (?:has )?(?:now )?(?:began|begun|started|was released|been released|is (?:now )?rolling out)\\b',
  ].join('|'),
  'i',
);
const putOff =
  /\b(?:postpon|delay|paus|cancel|schedul|plann)|\b(?:not|once|when|before|after|if)\b|\b(?:will|expected to)\b(?! (?:take|last|complete|finish|be complete))/i;

type Update = z.infer<typeof update>;

/** The day that these words name after "on". */
function dayIn(text: string): string | null {
  const [, month, of, year] = namedDay.exec(text) ?? [];
  if (month === undefined || of === undefined) return null;
  return `${year}-${String(months.indexOf(month) + 1).padStart(2, '0')}-${of.padStart(2, '0')}`;
}

/** The sentence that says that the rollout has begun. */
const startIn = (text: string): string | undefined =>
  text
    .trim()
    .split(/(?<=[.!?])\s+/)
    .find((sentence) => released.test(sentence) || (begins.test(sentence) && !putOff.test(sentence)));

/** The first day of the rollout, as an update that says so gives it. Null where it says nothing of it. */
function startOf({ when, text }: Update): string | null {
  const sentence = startIn(text);
  if (sentence === undefined) return null;
  const written = dayOf(when);
  const day = dayIn(sentence) ?? written;
  // A day that is still to come is a plan.
  return day > written ? null : day;
}

function rankingUpdate(incident: Incident): RankingUpdate {
  const { id, external_desc: title, end, begin } = incident;
  const updates = incident.updates.toSorted((a, b) => Date.parse(a.when) - Date.parse(b.when));
  const [oldest, ...later] = updates;
  const announcedAhead =
    oldest !== undefined && startIn(oldest.text) === undefined && announces.test(oldest.text);
  let starts: string | null;
  if (announcedAhead) {
    // `begin` is the announcement here. The first of the days counts: a later one is a wider release.
    starts = later.flatMap((one) => startOf(one) ?? []).sort()[0] ?? null;
  } else {
    // The schema of the file calls `begin` the time when it started, and `when` that of the writing.
    const named = oldest === undefined ? undefined : startIn(oldest.text);
    starts = (named === undefined ? null : dayIn(named)) ?? dayOf(begin);
  }
  return {
    id,
    title,
    kind: /\bcore update\b/i.test(title) ? 'core' : /\bspam update\b/i.test(title) ? 'spam' : 'other',
    state: end !== undefined ? 'finished' : starts === null ? 'announced' : 'running',
    announced_on: dayOf(announcedAhead ? begin : (oldest?.when ?? begin)),
    starts_on: starts,
    ends_on: end === undefined ? null : dayOf(end),
    latest_text: incident.most_recent_update.text,
    url: new URL(incident.uri, `${site}/`).href,
    modified_at: incident.modified,
  };
}

async function incidents(context: ConnectorContext) {
  const { body } = await context.http.send({ url: `${site}/incidents.json`, answer: incidentsSchema });
  return body;
}

export default defineConnector({
  provider,
  hosts: ['status.search.google.com'],
  capabilities: ['updates.read'],
  // Google states no limit for the file. It is read once a day.
  limits: [{ name: 'files', scope: 'app', amount: 10, per_ms: 60_000 }],
  credential_place: 'none',
  connect: { kind: 'none' },
  async check(context) {
    await incidents(context);
    return { capabilities: { 'updates.read': { state: 'works' } }, quota_used: null };
  },
  reads: {
    ranking_updates: read({
      args: argsSchema,
      capability: 'updates.read',
      async run(context, { since }): Promise<RankingUpdate[]> {
        const all = await incidents(context);
        return all
          .filter((incident) => incident.affected_products.some(({ id }) => id === rankingProduct))
          .map(rankingUpdate)
          .filter(({ ends_on }) => since === undefined || ends_on === null || ends_on >= since)
          .sort((a, b) => a.announced_on.localeCompare(b.announced_on) || a.id.localeCompare(b.id));
      },
    }),
  },
  writes: {},
});
