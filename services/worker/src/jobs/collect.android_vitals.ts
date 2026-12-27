/**
 * Android vitals of an app, by Google's reporting API. Daily. Chapter 11 sections 2 row 4, 4.3 and 7, chapter 08
 * `store.vitals`.
 *
 * Chapter 15 has no metric for them, so no day of theirs is in the numbers. The newest figures, each with its users,
 * are on the source, and the two rates that Play has a gate for are findings of the listing. The memory figures have
 * no gate that Google published. When a rate nears its gate or passes it, the Planner is started on the product with the
 * open findings, so that the plan gets its item. A rate of few users is withheld by Google and is told as unknown, never as zero. The
 * users of two days are partly the same people and are never added up.
 */
import { isConnectorError } from '@superseo/connectors';
import { addDays } from '../api.ts';
import { collectNumbers } from '../collecting/index.ts';
import { planFindings, unplan } from '../report_numbers_jobs/plan_findings.ts';
import { afterRun, createBrought } from '../report_numbers_jobs/run_row.ts';
import { keepStoreFinding, listingOf } from '../report_numbers_jobs/store_findings.ts';
import {
  findingOf,
  gates,
  type LatestVitals,
  latestOf,
  type VitalsSet,
  vitalsSets,
  vitalsShape,
} from '../report_numbers_jobs/vitals.ts';
import { openRunOf, putSettings } from '../search_numbers_jobs/rows.ts';

/** The window of the gates. */
const windowDays = 28;
const gated: ReadonlySet<VitalsSet> = new Set(gates.map(({ set }) => set));

const kind = 'collect.android_vitals';
const checks = gates.map(({ check }) => check);

interface Answer {
  readonly found: Partial<Record<VitalsSet, LatestVitals>>;
  /** The day of each row that was read. */
  readonly days: readonly string[];
}

const brought = createBrought();
const collect = collectNumbers<Answer>({
  kind,
  zone: 'America/Los_Angeles',
  async read(run) {
    const { to } = run.days;
    const found: Partial<Record<VitalsSet, LatestVitals>> = {};
    const days: string[] = [];
    for (const set of vitalsSets) {
      const asked = { package_name: run.source.target, set, from: addDays(to, 1 - windowDays), to };
      try {
        const read = await run.ask('vitals', asked, vitalsShape);
        found[set] = latestOf(read);
        days.push(...read.rows.map(({ date }) => date));
      } catch (error) {
        // A set that Google does not have for the app says nothing against the two that count.
        if (gated.has(set) || !isConnectorError(error, 'not_found')) throw error;
      }
    }
    return { found, days };
  },
  points: () => [],
  async also(call, { found, days }, run) {
    await putSettings(call, run.source.id, { vitals: found });
    for (const gate of gates) {
      const latest = found[gate.set];
      if (latest !== undefined) await keepStoreFinding(call, run, 'google_play', findingOf(gate, latest));
    }
    await unplan(call, run, { checks, address: listingOf('google_play', run.source.target) });
    const run_id = await openRunOf(call, run.source.id);
    if (run_id !== null) brought.say(run.ctx, { org_id: run.org_id, run_id, days });
  },
});

export default afterRun(collect, brought, (ctx, payload) =>
  planFindings(ctx, payload, { checks, addressOf: (target) => listingOf('google_play', target) }),
);
