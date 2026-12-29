/**
 * The analytics reports: impressions, page views, downloads and use. Chapter 11 section 4.1.
 *
 * Apple makes files and no numbers. An Admin starts the reports of an app once; from then on there is a new
 * file for each report and day, which holds days again that an older file had. So files are never merged: for
 * each day the newest file that has it counts, and the caller goes over them in the order of `files`. Reports
 * that nobody reads are stopped by Apple. Rows of few people are left out by Apple, and are no zeros.
 *
 * Only a key of the role Admin starts reports, and no connection keeps one: `report_files` and the check say
 * that they do not run, and a person starts them by connecting again with such a key.
 */
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { z } from 'zod';
import { type ConnectorContext, read } from '../../core/adapter.ts';
import { ConnectorError } from '../../core/errors.ts';
import {
  type Api,
  apiOf,
  appId,
  bare,
  day,
  flag,
  isRefusedAddress,
  ofApp,
  recordId,
  ref,
  resource,
  unexpected,
  wrong,
} from './client.ts';

const reportNames = {
  discovery: 'App Store Discovery and Engagement',
  downloads: 'App Downloads',
  sessions: 'App Sessions',
} as const;
const reportKinds = ['discovery', 'downloads', 'sessions'] as const;

const requestSchema = resource('analyticsReportRequests', {
  accessType: z.string(),
  stoppedDueToInactivity: flag,
});

/** The request that makes a file every day: one that runs, or else one that Apple stopped. */
export async function ongoingRequest(api: Api, app: string) {
  const { items } = await api.list(
    `/v1/apps/${app}/analyticsReportRequests`,
    { 'filter[accessType]': 'ONGOING' },
    requestSchema,
  );
  const all = items.map((item) => ({
    id: item.id,
    stopped: item.attributes.stoppedDueToInactivity === true,
  }));
  return all.find(({ stopped }) => !stopped) ?? all[0] ?? null;
}

/** Starts the reports of an app, if they do not run. */
export async function startReports(api: Api, app: string): Promise<void> {
  const request = await ongoingRequest(api, app);
  if (request !== null && !request.stopped) return;
  try {
    await api.send(
      'POST',
      '/v1/analyticsReportRequests',
      {
        data: {
          type: 'analyticsReportRequests',
          attributes: { accessType: 'ONGOING' },
          relationships: { app: ref('apps', app) },
        },
      },
      bare('analyticsReportRequests'),
    );
  } catch (error) {
    if (!(error instanceof ConnectorError) || error.kind !== 'forbidden') throw error;
    throw wrong('invalid', `Only a key of the role Admin starts the analytics reports. ${error.message}`);
  }
}

const reportAccessHelp =
  'Enable Additional Permissions -> Access to Reports (Sales and Reports) for this API key in App Store Connect. To start ONGOING analytics reports, connect again once with an Admin key (it is not kept).';

function withReportAccessHelp(error: unknown): never {
  if (error instanceof ConnectorError && error.kind === 'forbidden') {
    throw wrong('forbidden', `${reportAccessHelp} ${error.message}`);
  }
  throw error;
}

const reportFiles = read({
  capability: 'reports.read',
  args: z.strictObject({
    app_id: appId,
    report: z.enum(reportKinds),
    /** `detailed` has the campaign and the page, and leaves out more rows of few people. */
    detail: z.enum(['standard', 'detailed']),
    /** The days on which Apple made the files, both included. */
    from: day.optional(),
    to: day.optional(),
  }),
  async run(context, { app_id, report, detail, from, to }) {
    const api = apiOf(context, 'read');
    const request = await ongoingRequest(api, app_id).catch(withReportAccessHelp);
    if (request === null) return { request: null, files: [] };
    const { items: reports } = await api.list(
      `/v1/analyticsReportRequests/${request.id}/reports`,
      { 'filter[name]': `${reportNames[report]} ${detail === 'detailed' ? 'Detailed' : 'Standard'}` },
      bare('analyticsReports'),
    );
    const files: { id: string; made_on: string }[] = [];
    for (const { id } of reports) {
      const { items } = await api.list(
        `/v1/analyticsReports/${id}/instances`,
        { 'filter[granularity]': 'DAILY' },
        resource('analyticsReportInstances', { processingDate: day }),
      );
      files.push(...items.map((item) => ({ id: item.id, made_on: item.attributes.processingDate })));
    }
    return {
      request,
      files: files
        .filter(({ made_on }) => (!from || made_on >= from) && (!to || made_on <= to))
        .sort((a, b) => (a.made_on < b.made_on ? -1 : 1)),
    };
  },
});

// ---------------------------------------------------------------------------------------- one file of rows

const segmentSchema = resource('analyticsReportSegments', { checksum: z.string(), url: z.url() });

const fileLasts = 60_000;
const largestFile = 200 * 1024 * 1024;
const largestText = 400 * 1024 * 1024;

async function download(context: ConnectorContext, url: string): Promise<Buffer> {
  // Without the token: the address is signed, and its server refuses a request that has both.
  const { body } = await context.http.send({
    url,
    headers: { accept: '*/*' },
    answer: 'bytes',
    timeout_ms: fileLasts,
    max_bytes: largestFile,
  });
  return Buffer.from(body);
}

/** One part of a file as text. The address in a list may have ended while the parts before it were read. */
async function readSegment(context: ConnectorContext, api: Api, segment: z.infer<typeof segmentSchema>) {
  let { checksum, url } = segment.attributes;
  let bytes: Buffer;
  try {
    bytes = await download(context, url);
  } catch (error) {
    if (!isRefusedAddress(error)) throw error;
    const { data } = await api.get(`/v1/analyticsReportSegments/${segment.id}`, {}, segmentSchema);
    ({ checksum, url } = data.attributes);
    try {
      bytes = await download(context, url);
    } catch (again) {
      if (!isRefusedAddress(again)) throw again;
      throw wrong('unavailable', 'Apple does not give out the file of this report at the moment');
    }
  }
  let file = bytes;
  // Storage may name the packing in a header, and then the transport has unpacked it on the way.
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    try {
      file = gunzipSync(bytes, { maxOutputLength: largestText });
    } catch {
      throw unexpected('the report file cannot be unpacked');
    }
    const sums = [bytes, file].map((part) => createHash('md5').update(part).digest('hex'));
    if (/^[0-9a-f]{32}$/i.test(checksum) && !sums.includes(checksum.toLowerCase())) {
      throw unexpected('the checksum of the report file is another one');
    }
  }
  return file.toString('utf8');
}

type Row = (column: string) => string;

/** Goes over the rows of a file with tabs. Columns are found by their name: Apple may add some at any place. */
function eachRow(file: string, needed: readonly string[], row: (cell: Row) => void): void {
  const [head = '', ...lines] = file.replace(/^\uFEFF/, '').split(/\r?\n/);
  const places = new Map(head.split('\t').map((name, index) => [name.trim().toLowerCase(), index]));
  const gone = needed.find((name) => !places.has(name));
  if (gone !== undefined) throw unexpected(`the report has no column "${gone}"`);
  for (const line of lines) {
    if (line === '') continue;
    const cells = line.split('\t');
    if (cells.length < places.size) throw unexpected('a row of the report is cut off');
    row((column) => cells[places.get(column) ?? -1]?.trim() ?? '');
  }
}

function numberIn(cell: string, column: string): number {
  const value = Number(cell);
  if (cell === '' || !Number.isFinite(value) || value < 0) {
    throw unexpected(`the column "${column}" of the report has no number`);
  }
  return value;
}

function dayIn(cell: string, column: string): string {
  if (!day.safeParse(cell).success) throw unexpected(`the column "${column}" of the report has no day`);
  return cell;
}

/** `First-time download` as `first_time_download`: Apple writes the same kind with other capitals elsewhere. */
function kindIn(cell: string, column: string): string {
  const kind = cell
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  if (kind === '') throw unexpected(`the column "${column}" of the report is empty`);
  return kind;
}

/** Where a person came from. A column that a report does not have is null, and so is an empty cell. */
const originOf = (cell: Row) => ({
  source: cell('source type') || null,
  source_info: cell('source info') || null,
  campaign: cell('campaign') || null,
  page_type: cell('page type') || null,
  page_title: cell('page title') || null,
  territory: cell('territory'),
});

/**
 * Adds up what differs only in the device, the version of the system or that of the app. A device has one of
 * each on a day, so no device is counted twice by it.
 */
function adder<Facts extends object, Count extends string>(names: readonly Count[]) {
  const rows = new Map<string, Facts & Record<Count, number>>();
  return {
    add(facts: Facts, counts: Record<Count, number>) {
      const key = JSON.stringify(facts);
      const held = rows.get(key);
      if (held === undefined) {
        rows.set(key, { ...facts, ...counts });
        return;
      }
      const sums: Record<Count, number> = held;
      for (const name of names) sums[name] += counts[name];
    },
    rows: () => [...rows.values()],
  };
}

const report = read({
  capability: 'reports.read',
  args: z.strictObject({ ...ofApp(), report: z.enum(reportKinds), file_id: recordId }),
  async run(context, { report: kind, file_id }) {
    const api = apiOf(context, 'read');
    // A file comes in parts, and the numbers of a day are spread over them: all or none.
    const { items } = await api.list(`/v1/analyticsReportInstances/${file_id}/segments`, {}, segmentSchema);
    const each = async (needed: readonly string[], row: (cell: Row) => void) => {
      for (const segment of items) eachRow(await readSegment(context, api, segment), needed, row);
    };

    if (kind === 'discovery') {
      const sums = adder<
        { date: string; event: string; engagement: string | null } & ReturnType<typeof originOf>,
        'count' | 'devices'
      >(['count', 'devices']);
      const needed = ['date', 'event', 'source type', 'page type', 'territory', 'counts', 'unique counts'];
      await each(needed, (cell) =>
        sums.add(
          {
            date: dayIn(cell('date'), 'date'),
            event: kindIn(cell('event'), 'event'),
            engagement: cell('engagement type') || null,
            ...originOf(cell),
          },
          {
            count: numberIn(cell('counts'), 'counts'),
            devices: numberIn(cell('unique counts'), 'unique counts'),
          },
        ),
      );
      return { report: kind, rows: sums.rows() };
    }

    if (kind === 'downloads') {
      const sums = adder<{ date: string; kind: string } & ReturnType<typeof originOf>, 'count'>(['count']);
      await each(['date', 'download type', 'source type', 'territory', 'counts'], (cell) =>
        sums.add(
          {
            date: dayIn(cell('date'), 'date'),
            kind: kindIn(cell('download type'), 'download type'),
            ...originOf(cell),
          },
          { count: numberIn(cell('counts'), 'counts') },
        ),
      );
      return { report: kind, rows: sums.rows() };
    }

    const sums = adder<
      { date: string; downloaded_on: string | null } & ReturnType<typeof originOf>,
      'sessions' | 'seconds' | 'devices'
    >(['sessions', 'seconds', 'devices']);
    const needed = [
      'date',
      'app download date',
      'source type',
      'territory',
      'sessions',
      'total session duration',
      'unique devices',
    ];
    await each(needed, (cell) => {
      const downloaded = cell('app download date');
      sums.add(
        {
          date: dayIn(cell('date'), 'date'),
          // Only people who had the app for less than a while have one. It is what "kept" is counted from.
          downloaded_on: downloaded === '' ? null : dayIn(downloaded, 'app download date'),
          ...originOf(cell),
        },
        {
          sessions: numberIn(cell('sessions'), 'sessions'),
          seconds: numberIn(cell('total session duration'), 'total session duration'),
          devices: numberIn(cell('unique devices'), 'unique devices'),
        },
      );
    });
    return { report: kind, rows: sums.rows() };
  },
});

export const reads = { report_files: reportFiles, report };

/** What the check says about the reports of one app. */
export async function reportsState(api: Api, app: string): Promise<string | null> {
  const request = await ongoingRequest(api, app).catch(withReportAccessHelp);
  const how = 'Connect again and give a key of the role Admin, which starts them and is not kept';
  if (request === null) return `The analytics reports were never started. ${how}`;
  if (request.stopped) {
    return `Apple stopped the analytics reports, because nobody read them for a while. ${how}`;
  }
  return null;
}
