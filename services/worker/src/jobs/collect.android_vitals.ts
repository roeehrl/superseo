/**
 * Android vitals of an app, by Google's reporting API. Daily. Chapter 11 sections 2 row 4, 4.3 and 7, chapter 08
 * `store.vitals`.
 *
 * Chapter 15 has no metric for them, so no day of theirs is in the numbers. The newest figures, each with its users,
 * are on the source, and the two rates that Play has a gate for are findings of the listing. The memory figures have
 * no gate that Google published. A rate of few users is withheld by Google and is told as unknown, never as zero. The
 * users of two days are partly the same people and are never added up.
 */
import { isConnectorError } from '@superseo/connectors';
import { addDays } from '../api.ts';
import { collectNumbers } from '../collecting/index.ts';
import { keepStoreFinding } from '../report_numbers_jobs/store_findings.ts';
import {
  findingOf,
  gates,
  type LatestVitals,
  latestOf,
  type VitalsSet,
  vitalsSets,
  vitalsShape,
} from '../report_numbers_jobs/vitals.ts';
import { putSettings } from '../search_numbers_jobs/rows.ts';

/** The window of the gates. */
const windowDays = 28;
const gated: ReadonlySet<VitalsSet> = new Set(gates.map(({ set }) => set));

export default collectNumbers<Partial<Record<VitalsSet, LatestVitals>>>({
  kind: 'collect.android_vitals',
  zone: 'America/Los_Angeles',
  async read(run) {
    const { to } = run.days;
    const found: Partial<Record<VitalsSet, LatestVitals>> = {};
    for (const set of vitalsSets) {
      const asked = { package_name: run.source.target, set, from: addDays(to, 1 - windowDays), to };
      try {
        found[set] = latestOf(await run.ask('vitals', asked, vitalsShape));
      } catch (error) {
        // A set that Google does not have for the app says nothing against the two that count.
        if (gated.has(set) || !isConnectorError(error, 'not_found')) throw error;
      }
    }
    return found;
  },
  points: () => [],
  async also(call, found, run) {
    await putSettings(call, run.source.id, { vitals: found });
    for (const gate of gates) {
      const latest = found[gate.set];
      if (latest !== undefined) await keepStoreFinding(call, run, 'google_play', findingOf(gate, latest));
    }
  },
});
