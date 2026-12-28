/**
 * Store listing visitors and acquisitions of an app on Google Play, by country, traffic source, search term and
 * campaign. Daily. Chapter 04 section 5, chapter 11 section 4.3, chapter 15 section 7.4.
 *
 * Google writes one file for a month and a breakdown, 3 to 7 days late, and writes it anew while the month changes.
 * Each file that is another than the one that was read last is read whole, and a day that it corrects takes the place
 * of the one before. The right to the bucket is one of its own at Google: without it the connection says so.
 */
import { type CollectorRun, collectNumbers } from '../collecting/index.ts';
import {
  fileKey,
  filesShape,
  finalOn,
  isBreakdown,
  isDue,
  performanceShape,
  playMetrics,
  playPoints,
  type ReadBefore,
  type ReadMonth,
  readBefore,
} from '../report_numbers_jobs/play.ts';
import { type Kept, keptOf, type Subject, spanOf } from '../report_numbers_jobs/splits.ts';
import { putSettings } from '../search_numbers_jobs/rows.ts';

const subjectOf = ({ source }: CollectorRun): Subject => ({ dimension: 'app', name: source.target });

interface Answer {
  readonly months: readonly ReadMonth[];
  readonly kept: readonly Kept[];
  readonly before: ReadBefore;
}

export default collectNumbers<Answer>({
  kind: 'collect.play_reports',
  zone: 'America/Los_Angeles',
  async read(run) {
    const package_name = run.source.target;
    const settings = run.source.settings as Readonly<Record<string, unknown>>;
    const before = readBefore.catch({}).parse(settings.report_files ?? {});
    const { files } = await run.ask(
      'report_files',
      { package_name, kinds: ['store_performance'] },
      filesShape,
    );
    const months: ReadMonth[] = [];
    for (const { breakdown, month, generation } of files) {
      if (!isBreakdown(breakdown) || !isDue(before, { breakdown, month, generation }, run.days.to)) continue;
      const read = await run.ask('store_performance', { package_name, month, breakdown }, performanceShape);
      const has_totals =
        breakdown === 'country' ||
        !files.some((file) => file.month === month && file.breakdown === 'country');
      months.push({ breakdown, month, has_totals, ...read });
    }
    const span = spanOf(months.flatMap(({ rows }) => rows.map(({ date }) => date)));
    const which = { metrics: playMetrics, source: 'play_reports', subject: subjectOf(run) };
    const kept =
      span === null ? [] : await run.ctx.inOrg(run.org_id, (call) => keptOf(call, run, which, span));
    return { months, kept, before };
  },
  points: ({ months, kept }, run) => playPoints(subjectOf(run), months, kept, run.days.to),
  async also(call, { months, before }, run) {
    if (months.length === 0) return;
    const read = months.map((month) => [
      fileKey(month),
      { generation: month.generation, final_on: finalOn(month, run.days.to) },
    ]);
    await putSettings(call, run.source.id, { report_files: { ...before, ...Object.fromEntries(read) } });
  },
});
