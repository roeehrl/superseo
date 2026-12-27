/**
 * Impressions, page views, installs, uninstalls and weekly users of an extension, and its standing in the Chrome Web
 * Store. Daily. Chapter 04 section 5, chapter 11 section 4.3, chapter 15 sections 4.2 and 7.4.
 *
 * The store keeps two months. The API takes one dimension for each call: the totals, the source of the install and the
 * tags of our links. The store does not say in which zone it counts a day, and that of Google's other reports is
 * assumed.
 */

import { collector } from '@superseo/api-contract/manifest/collectors';
import { isConnectorError } from '@superseo/connectors';
import { addDays, localTime } from '../api.ts';
import { type CollectorRun, collectNumbers } from '../collecting/index.ts';
import {
  chromeMetrics,
  chromePoints,
  dimensions,
  divided,
  metricsShape,
  type ReadSplit,
  type Status,
  standingOf,
  statusShape,
} from '../report_numbers_jobs/chrome.ts';
import { type Kept, keptOf, type Subject, spanOf } from '../report_numbers_jobs/splits.ts';
import { keepStoreFinding } from '../report_numbers_jobs/store_findings.ts';
import { putSettings } from '../search_numbers_jobs/rows.ts';

const kind = 'collect.chrome_web_store';
const zone = 'America/Los_Angeles';
const { rereads_days, expires_after_days } = collector(kind);
/** A day is read again until the last of these, and is final then. */
const openDays = Number(rereads_days) - 1;
const keptDays = Number(expires_after_days);

const subjectOf = ({ source }: CollectorRun): Subject => ({ dimension: 'item', name: source.target });

/** The days that were open at the last good run are read again, also when none followed for a while. */
function daysOf({ days: { to }, source }: CollectorRun): { from: string; to: string } {
  const oldest = addDays(to, 1 - keptDays);
  if (source.last_ok_at === null) return { from: oldest, to };
  const open = addDays(localTime(source.last_ok_at, zone).date, -openDays);
  const [, from = oldest] = [open, oldest].sort();
  return { from, to };
}

interface Answer {
  readonly splits: readonly ReadSplit[];
  readonly status: Status;
  readonly kept: readonly Kept[];
}

export default collectNumbers<Answer>({
  kind,
  zone,
  async read(run) {
    const item_id = run.source.target;
    const about = { item_id, ...daysOf(run) };
    const splits: ReadSplit[] = [{ dimension: null, found: await run.ask('metrics', about, metricsShape) }];
    for (const dimension of dimensions) {
      try {
        const found = await run.ask('metrics', { ...about, dimension, metrics: divided }, metricsShape);
        splits.push({ dimension, found });
      } catch (error) {
        // The store divides none of the metrics by this one. The totals were read with the same item and days.
        if (!isConnectorError(error, 'invalid')) throw error;
      }
    }
    const status = await run.ask('status', { item_id }, statusShape);
    const span = spanOf(splits.flatMap(({ found }) => found.rows.map(({ date }) => date)));
    const which = { metrics: chromeMetrics, source: 'chrome_web_store', subject: subjectOf(run) };
    const kept =
      span === null ? [] : await run.ctx.inOrg(run.org_id, (call) => keptOf(call, run, which, span));
    return { splits, status, kept };
  },
  points: ({ splits, kept }, run) =>
    chromePoints(subjectOf(run), splits, kept, (day) => day > addDays(run.days.to, -openDays)),
  async also(call, { status }, run) {
    await putSettings(call, run.source.id, { status });
    await keepStoreFinding(call, run, 'chrome_web_store', standingOf(status));
  },
});
