/**
 * The monthly files in the bucket of the developer account: visitors and acquisitions, ratings, and the
 * reviews that the API has forgotten. Chapter 11 section 4.3, chapter 15 section 4.2.
 *
 * A file appears 3 to 7 days late and is written again as long as its month changes. So a collector lists
 * the files, and reads each whose `generation` is another than the one it read last.
 *
 * https://support.google.com/googleplay/android-developer/answer/6135870
 * https://docs.cloud.google.com/storage/docs/json_api/v1/objects/list
 */
import { z } from 'zod';
import type { CapabilityState, ConnectorContext } from '../../core/adapter.ts';
import { ConnectorError, isConnectorError } from '../../core/errors.ts';
import { readPages } from '../../core/pages.ts';
import { tried } from '../google/sign-in.ts';
import { bucketOf, packageName, provider, readSignedIn, storageHost } from './account.ts';
import { type Row, readRows } from './csv.ts';

const kinds = ['store_performance', 'ratings', 'reviews'] as const;
type Kind = (typeof kinds)[number];

const folders: Readonly<Record<Kind, string>> = {
  store_performance: 'stats/store_performance/store_performance_',
  ratings: 'stats/ratings/ratings_',
  reviews: 'reviews/reviews_',
};

const month = z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])$/, 'A month is written 2027-01');

const noBucket = 'The Cloud Storage URI of the monthly reports was not given when Google Play was connected';
const reportAccessHelp =
  'In Play Console, grant Account permissions -> View app information and download bulk reports (read-only) to the service account (Google can take ~24 hours to sync bucket permissions).';

const objectsUrl = (bucket: string) => `https://${storageHost}/storage/v1/b/${bucket}/o`;

function bucket(context: ConnectorContext): string {
  const found = bucketOf(context);
  if (found === null) throw new ConnectorError('forbidden', noBucket, { provider });
  return found;
}

export async function tryReports(context: ConnectorContext): Promise<CapabilityState> {
  const found = bucketOf(context);
  if (found === null) return { state: 'refused', reason: noBucket };
  const result = await tried(() =>
    context.http.send({
      url: objectsUrl(found),
      query: { prefix: 'stats/', maxResults: 1, fields: 'items(name)' },
      answer: 'nothing',
    }),
  );
  if (result.state === 'refused') {
    return { state: 'refused', reason: `${reportAccessHelp} ${result.reason}` };
  }
  return result;
}

// ---------------------------------------------------------------------------------------- what there is

const objectSchema = z.object({
  name: z.string().min(1),
  generation: z.string().min(1),
  updated: z.iso.datetime({ offset: true }),
  size: z.coerce.number().nonnegative(),
});
const objectsSchema = z
  .object({
    items: z.array(objectSchema).default([]),
    nextPageToken: z.string().optional(),
  })
  .default({ items: [] });

export interface ReportFile {
  readonly kind: Kind;
  /** `country`, `traffic_source` and so on. Null for the reviews. */
  readonly breakdown: string | null;
  readonly month: string;
  /** Another one each time the file is written. */
  readonly generation: string;
  readonly updated_at: string;
  readonly bytes: number;
}

async function listKind(context: ConnectorContext, app: string, kind: Kind) {
  const prefix = `${folders[kind]}${app}_`;
  const { items, next } = await readPages<z.infer<typeof objectSchema>, string>({
    provider: 'google_play',
    most_pages: 20,
    async page(from) {
      const { body } = await context.http
        .send({
          url: objectsUrl(bucket(context)),
          query: {
            prefix,
            maxResults: 1000,
            fields: 'items(name,generation,updated,size),nextPageToken',
            pageToken: from,
          },
          answer: objectsSchema,
        })
        .catch((error: unknown) => {
          if (error instanceof ConnectorError && error.kind === 'forbidden') {
            throw new ConnectorError('forbidden', `${reportAccessHelp} ${error.message}`, {
              provider,
              ...(error.status === null ? {} : { status: error.status }),
            });
          }
          throw error;
        });
      return { items: body.items, next: body.nextPageToken || null };
    },
  });
  const files = items.flatMap(({ name, generation, updated, size }): ReportFile[] => {
    // Another app may have a name that goes on with an underscore.
    const found = /^(\d{4})(\d{2})(?:_([a-z_]+))?\.csv$/.exec(name.slice(prefix.length));
    if (found === null) return [];
    const [, year, of, breakdown = null] = found;
    return [
      {
        kind,
        breakdown,
        month: `${year}-${of}`,
        generation,
        updated_at: new Date(updated).toISOString(),
        bytes: size,
      },
    ];
  });
  return { files, is_complete: next === null };
}

export const report_files = readSignedIn({
  args: z.strictObject({
    package_name: packageName,
    kinds: z
      .array(z.enum(kinds))
      .min(1)
      .default([...kinds]),
    /** Left out: every month that is kept. */
    from_month: month.optional(),
  }),
  capability: 'reports.read',
  async run(context, { package_name, kinds: asked, from_month = '' }) {
    const files: ReportFile[] = [];
    let is_complete = true;
    for (const kind of new Set(asked)) {
      const found = await listKind(context, package_name, kind);
      files.push(...found.files.filter((file) => file.month >= from_month));
      is_complete &&= found.is_complete;
    }
    return { files, is_complete };
  },
});

// ------------------------------------------------------------------------------------------------ one file

/** How often a file is described again that Google wrote anew before it was fetched. */
const mostWrittenAnew = 2;

/** The file as it is now, with the generation that says which one that was. */
async function readFile(
  context: ConnectorContext,
  of: { app: string; kind: Kind; month: string; breakdown?: string },
  needs: readonly (readonly string[])[],
): Promise<{ file: { generation: string; updated_at: string }; rows: Row[] }> {
  const ending = of.breakdown === undefined ? '' : `_${of.breakdown}`;
  const name = `${folders[of.kind]}${of.app}_${of.month.replace('-', '')}${ending}.csv`;
  const url = `${objectsUrl(bucket(context))}/${encodeURIComponent(name)}`;
  for (let anew = 0; anew <= mostWrittenAnew; anew += 1) {
    // `not_found` of this one is the answer for a month without a file.
    const { body: about } = await context.http.send({
      url,
      query: { fields: 'name,generation,updated,size' },
      answer: objectSchema,
    });
    const bytes = await contentOf(context, url, about.generation);
    if (bytes === null) continue;
    return {
      file: { generation: about.generation, updated_at: new Date(about.updated).toISOString() },
      rows: readRows(bytes, needs),
    };
  }
  throw new ConnectorError('in_progress', 'Google is writing this file anew at the moment', {
    provider,
    code: 'file_changes',
  });
}

/**
 * The content of the very file that was described, or null when a newer one has taken its place: a bucket
 * without versions keeps no older one. https://docs.cloud.google.com/storage/docs/object-versioning
 */
async function contentOf(
  context: ConnectorContext,
  url: string,
  generation: string,
): Promise<Uint8Array | null> {
  try {
    const { body } = await context.http.send({
      url,
      query: { alt: 'media', generation },
      headers: { accept: '*/*' },
      timeout_ms: 60_000,
      answer: 'bytes',
    });
    return body;
  } catch (error) {
    if (isConnectorError(error, 'not_found')) return null;
    throw error;
  }
}

const visitors = 'Store listing visitors';
const acquisitions = 'Store listing acquisitions';
const country = ['Country / region', 'Country'] as const;

export const store_performance = readSignedIn({
  args: z.strictObject({
    package_name: packageName,
    month,
    breakdown: z.enum(['country', 'traffic_source']),
  }),
  capability: 'reports.read',
  async run(context, args) {
    const { breakdown } = args;
    const { file, rows } = await readFile(
      context,
      { app: args.package_name, kind: 'store_performance', month: args.month, breakdown },
      [
        ['Date'],
        [visitors],
        [acquisitions],
        ...(breakdown === 'country'
          ? [country]
          : [['Traffic source'], ['Search term'], ['UTM source'], ['UTM campaign']]),
      ],
    );
    return {
      ...file,
      rows: rows.map((row) => ({
        date: row.day('Date'),
        country: breakdown === 'country' ? row.text(...country) : null,
        // Google writes "Other" for a source, a term, or a campaign with small numbers.
        traffic_source: row.text('Traffic source'),
        search_term: row.text('Search term'),
        utm_source: row.text('UTM source'),
        utm_campaign: row.text('UTM campaign'),
        visitors: row.count(visitors),
        acquisitions: row.count(acquisitions),
      })),
    };
  },
});

/** What a file of the ratings can be divided by, and the column that says so. */
const ratingColumns = {
  country: country,
  language: ['Language'],
  app_version: ['App Version Code'],
  os_version: ['Android OS Version'],
  device: ['Device'],
  carrier: ['Carrier'],
} as const;
type RatingBreakdown = keyof typeof ratingColumns;

export const ratings = readSignedIn({
  args: z.strictObject({
    package_name: packageName,
    month,
    breakdown: z
      .enum(Object.keys(ratingColumns) as [RatingBreakdown, ...RatingBreakdown[]])
      .default('country'),
  }),
  capability: 'reports.read',
  async run(context, args) {
    const column = ratingColumns[args.breakdown];
    const { file, rows } = await readFile(
      context,
      { app: args.package_name, kind: 'ratings', month: args.month, breakdown: args.breakdown },
      [['Date'], column, ['Total Average Rating']],
    );
    return {
      ...file,
      breakdown: args.breakdown,
      rows: rows.map((row) => ({
        date: row.day('Date'),
        value: row.text(...column),
        daily_average: row.number('Daily Average Rating'),
        total_average: row.number('Total Average Rating'),
      })),
    };
  },
});

// ------------------------------------------------------------------------------------------ the old reviews

const moment = (row: Row, name: string): string | null => {
  const millis = row.number(`${name} Millis Since Epoch`);
  const at = millis ?? Date.parse(row.text(`${name} Date and Time`) ?? '');
  return Number.isFinite(at) ? new Date(at).toISOString() : null;
};

/**
 * The link to the review holds the id that the API gives: `#ReviewPlace:id=` in the form that Google
 * documents, and `reviewId=` in the addresses of the console of today. A plain `id=` is that of an app.
 */
function reviewIdOf(link: string | null): string | null {
  const id = (/[?#&]reviewId=([^&#]+)/i.exec(link ?? '') ?? /:id=([^&#]+)/i.exec(link ?? ''))?.[1];
  if (id === undefined) return null;
  try {
    return decodeURIComponent(id);
  } catch {
    return id;
  }
}

export const review_file = readSignedIn({
  args: z.strictObject({ package_name: packageName, month }),
  capability: 'reports.read',
  async run(context, args) {
    const { file, rows } = await readFile(
      context,
      { app: args.package_name, kind: 'reviews', month: args.month },
      [['Star Rating'], ['Review Submit Date and Time'], ['Review Text'], ['Review Link']],
    );
    return {
      ...file,
      reviews: rows.map((row) => {
        const written_at = moment(row, 'Review Submit');
        const changed = moment(row, 'Review Last Update');
        const stars = row.count('Star Rating');
        if (written_at === null || stars < 1 || stars > 5) {
          throw new ConnectorError('unexpected_answer', 'A review of the report has no date or no stars', {
            provider,
          });
        }
        const text = row.text('Developer Reply Text');
        return {
          review_id: reviewIdOf(row.text('Review Link')),
          stars,
          title: row.text('Review Title'),
          text: row.text('Review Text') ?? '',
          language: row.text('Reviewer Language'),
          app_version: row.text('App Version Name'),
          device: row.text('Device'),
          written_at,
          changed_at: changed === written_at ? null : changed,
          reply: text === null ? null : { text, replied_at: moment(row, 'Developer Reply') },
        };
      }),
    };
  },
});
