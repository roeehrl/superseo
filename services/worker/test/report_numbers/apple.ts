/** App Store Connect with the analytics reports of one app, in the form of Apple's documentation. */
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import type { Answered, Answers } from './world.ts';

export const app_id = '6740000001';
const names = {
  discovery: 'App Store Discovery and Engagement',
  downloads: 'App Downloads',
  sessions: 'App Sessions',
} as const;
type Report = keyof typeof names;
type Detail = 'Standard' | 'Detailed';
type Cells = Readonly<Record<string, string | number>>;

export interface AppleFile {
  readonly report: Report;
  readonly detail: Detail;
  readonly made_on: string;
  readonly rows: readonly Cells[];
}

const heads: Record<Report, readonly string[]> = {
  discovery: ['Date', 'App Name', 'Event', 'Page Type', 'Source Type', 'Engagement Type', 'Territory'],
  downloads: ['Date', 'App Name', 'Download Type', 'Page Type', 'Source Type', 'Territory'],
  sessions: ['Date', 'App Name', 'App Download Date', 'Source Type', 'Page Type', 'Territory'],
};
const counts: Record<Report, readonly string[]> = {
  discovery: ['Counts', 'Unique Counts'],
  downloads: ['Counts'],
  sessions: ['Sessions', 'Total Session Duration', 'Unique Devices'],
};
const usual: Cells = {
  'App Name': 'Pad',
  'Page Type': 'Product page',
  'Source Type': 'App Store search',
  Territory: 'US',
  'Unique Counts': 1,
  'Total Session Duration': 60,
  'Unique Devices': 1,
};

const listOf = (data: readonly unknown[]): Answered => ({
  json: { data, links: { self: 'https://a.test/' } },
});

export function apple(state: {
  request: 'running' | 'stopped' | 'missing';
  files: readonly AppleFile[];
}): Answers {
  return ({ url }) => {
    if (url.host.startsWith('asc-reports')) {
      const file = state.files[Number(url.pathname.slice(1))];
      if (file === undefined) return { status: 404, bytes: Buffer.from('') };
      return { bytes: packed(file) };
    }
    const path = url.pathname;
    if (path === `/v1/apps/${app_id}/analyticsReportRequests`) {
      return listOf(
        state.request === 'missing'
          ? []
          : [
              {
                type: 'analyticsReportRequests',
                id: 'request-1',
                attributes: { accessType: 'ONGOING', stoppedDueToInactivity: state.request === 'stopped' },
              },
            ],
      );
    }
    if (path === '/v1/analyticsReportRequests/request-1/reports') {
      const name = url.searchParams.get('filter[name]') ?? '';
      return listOf([{ type: 'analyticsReports', id: name.replaceAll(' ', '_'), attributes: { name } }]);
    }
    const [, report] = /^\/v1\/analyticsReports\/([^/]+)\/instances$/.exec(path) ?? [];
    if (report !== undefined) {
      return listOf(
        state.files.flatMap((file, at) =>
          `${names[file.report]} ${file.detail}`.replaceAll(' ', '_') === report
            ? [
                {
                  type: 'analyticsReportInstances',
                  id: `file-${at}`,
                  attributes: { granularity: 'DAILY', processingDate: file.made_on },
                },
              ]
            : [],
        ),
      );
    }
    const [, at] = /^\/v1\/analyticsReportInstances\/file-(\d+)\/segments$/.exec(path) ?? [];
    const file = state.files[Number(at)];
    if (at === undefined || file === undefined) return undefined;
    const checksum = createHash('md5').update(packed(file)).digest('hex');
    return listOf([
      {
        type: 'analyticsReportSegments',
        id: `part-${at}`,
        attributes: { checksum, sizeInBytes: 1, url: `https://asc-reports-example.s3.amazonaws.com/${at}` },
      },
    ]);
  };
}

function packed({ report, detail, rows }: AppleFile): Buffer {
  const more = detail === 'Detailed' ? ['Source Info', 'Campaign', 'Page Title'] : [];
  const head = [...heads[report], ...more, ...counts[report]];
  const lines = rows.map((row) => head.map((name) => row[name] ?? usual[name] ?? '').join('\t'));
  return gzipSync(`${[head.join('\t'), ...lines].join('\n')}\n`);
}

/** A refusal in the form of Apple. */
export const refused = (status: number, code: string, headers: Record<string, string> = {}): Answered => ({
  status,
  headers,
  json: { errors: [{ id: '8f5b7f0e', status: String(status), code, title: code, detail: 'Made up' }] },
});
