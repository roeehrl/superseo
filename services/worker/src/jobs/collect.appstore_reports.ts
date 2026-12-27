/**
 * The analytics reports of an app in the App Store: impressions, page views, first-time downloads and use. Daily.
 * Chapter 04 section 5, chapter 11 sections 4.1, 4.3 and 12, chapter 15 section 7.4.
 *
 * The standing request for reports is made once, by a person who connects with a key of the role Admin. Apple stops one
 * that nobody reads, and deletes each file after 35 days. A request that is missing or stopped is an alert and a task:
 * no key that is kept can start it again. The days for which Apple made no report until then are marked as a gap. What
 * Apple leaves out because of few people is withheld and never a zero.
 */
import { isConnectorError } from '@superseo/connectors';
import { annotate, type CollectorRun, collectNumbers } from '../collecting/index.ts';
import { GiveUpError } from '../define.ts';
import {
  type AppleDays,
  appleMetrics,
  applePoints,
  awaitedShape,
  filesShape,
  gapsOf,
  type LastDays,
  lastDaysOf,
  newestOfEachDay,
  type ReadFile,
  reportKinds,
  reportShape,
  reports,
} from '../report_numbers_jobs/apple.ts';
import { askForRepair, repaired } from '../report_numbers_jobs/attention.ts';
import { type Kept, keptOf, type Subject, spanOf } from '../report_numbers_jobs/splits.ts';
import { putSettings } from '../search_numbers_jobs/rows.ts';

const kind = 'collect.appstore_reports';

const subjectOf = ({ source }: CollectorRun): Subject => ({ dimension: 'app', name: source.target });
const which = (run: CollectorRun) => ({
  metrics: appleMetrics,
  source: 'appstore_reports',
  subject: subjectOf(run),
});

type Trouble = 'missing' | 'stopped';
const said = {
  missing: 'The analytics reports of this app were never started at Apple',
  stopped: 'Apple stopped the analytics reports of this app, because nobody read them for a while',
} as const satisfies Record<Trouble, string>;
const next =
  'An Admin of the App Store Connect account connects it again with a key of the role Admin, which starts the reports and is not kept';
const restored =
  'Days that Apple forgot after 35 days are lost. A one-time snapshot, requested at Apple, can restore the history by month';

async function tell(run: CollectorRun, trouble: Trouble): Promise<void> {
  run.ctx.log.error(
    {
      alert: 'apple_reports_stopped',
      level_of_alert: 'warn',
      org_id: run.org_id,
      metric_source_id: run.source.id,
      trouble,
    },
    'Apple makes no analytics reports for an app',
  );
  await run.ctx.inOrg(run.org_id, async (call) => {
    await askForRepair(call, run, {
      title: 'Start the App Store reports again',
      reason: `${said[trouble]}. ${next}. ${restored}.`,
    });
    await putSettings(call, run.source.id, { reports_awaited: reportKinds });
  });
}

/** The reports that brought no new day yet since Apple was found to make none. */
const awaitedIn = ({ source }: CollectorRun) =>
  awaitedShape.parse((source.settings as { reports_awaited?: unknown }).reports_awaited ?? []);

interface Answer {
  readonly days: AppleDays;
  readonly kept: readonly Kept[];
  readonly is_running: boolean;
  /** Of each report that is awaited, the last day that was kept before this run. */
  readonly last_days: LastDays;
}

export default collectNumbers<Answer>({
  kind,
  keeps_repair: true,
  async read(run) {
    const app_id = run.source.target;
    // The days on which Apple made the files, and a file made since the last good run completes what was open then.
    const { from } = run.days;
    const files: ReadFile[] = [];
    let trouble: Trouble | null = null;
    for (const { report, detail } of reports) {
      const asked = { app_id, report, detail, ...(from === null ? {} : { from }) };
      const found = await run.ask('report_files', asked, filesShape);
      if (found.request === null || found.request.stopped) {
        trouble = found.request === null ? 'missing' : 'stopped';
        if (trouble === 'missing') break;
      }
      for (const { id: file_id, made_on } of found.files) {
        try {
          const read = await run.ask('report', { app_id, report, file_id }, reportShape);
          files.push({ detail, made_on, report: read });
        } catch (error) {
          // Apple deleted it between the list and the read. The next file has its newer days again.
          if (!isConnectorError(error, 'not_found')) throw error;
        }
      }
    }
    if (trouble !== null) await tell(run, trouble);
    // While files of a stopped request are left they are read. After the last one the source is late, and says why.
    if (trouble !== null && files.length === 0) throw new GiveUpError(`${said[trouble]}. ${next}`);
    const days = newestOfEachDay(files);
    const span = spanOf([...days.values()].map(({ day }) => day));
    const kept =
      span === null ? [] : await run.ctx.inOrg(run.org_id, (call) => keptOf(call, run, which(run), span));
    const awaited = trouble === null ? awaitedIn(run) : [];
    const last_days =
      awaited.length === 0
        ? {}
        : await run.ctx.inOrg(run.org_id, (call) => lastDaysOf(call, run, subjectOf(run), awaited));
    return { days, kept, is_running: trouble === null, last_days };
  },
  points: ({ days, kept }, run) => applePoints(subjectOf(run), days, kept),
  async also(call, { days, is_running, last_days }, run) {
    if (!is_running) return;
    await repaired(call, run);
    const awaited = awaitedIn(run);
    if (awaited.length === 0) return;
    const { gaps, left } = gapsOf(awaited, last_days, days);
    for (const { subject, from, to } of gaps) {
      await annotate(call, {
        product_id: run.product_id,
        kind: 'gap',
        subject,
        starts_on: from,
        ends_on: to,
        source: kind,
        note: 'Apple made no analytics reports for these days, because it had stopped them or nobody had started them',
      });
    }
    await putSettings(call, run.source.id, { reports_awaited: left });
  },
});
