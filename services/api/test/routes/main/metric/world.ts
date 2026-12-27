/** What the tests of `metric` and `insight` share: rows of numbers, runs and answers. */
import { codonic, type TestApp } from '@superseo/api/testing';
import { buildConnection } from '@superseo/testing/builders/connections_browser';
import {
  buildCollectorRun,
  buildMetricSnapshot,
  buildMetricSource,
  buildSample,
} from '@superseo/testing/builders/measurement';
import { buildProduct } from '@superseo/testing/builders/product';
import { buildPrompt, buildPromptSet, buildSampleRound } from '@superseo/testing/builders/search_answers';

export const org_id = codonic.id;
/** The clock stands at Tuesday 12 January 2027. */
export const today = '2027-01-12';
export const window = { from: '2026-12-15', to: '2027-01-11' };
export const before = { from: '2026-11-17', to: '2026-12-14' };

/** A product that is older than every window. */
export const oldProduct = async (app: TestApp, values: Partial<Parameters<typeof buildProduct>[1]> = {}) =>
  buildProduct(app.build, { org_id, created_at: new Date('2025-01-01T00:00:00Z'), ...values });

export function addDays(day: string, days: number): string {
  return new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);
}
export const daysOf = ({ from, to }: { from: string; to: string }): string[] => {
  const days: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  return days;
};

type Snapshot = Partial<Parameters<typeof buildMetricSnapshot>[1]>;

/** One value on each of the days. */
export async function fill(
  app: TestApp,
  days: readonly string[],
  values: Snapshot & { readonly product_id: string; readonly metric_key: string },
): Promise<void> {
  for (const day of days) await buildMetricSnapshot(app.build, { org_id, day, ...values });
}

/** Search Console, turned on and read to a day. */
export async function searchConsole(
  app: TestApp,
  product_id: string,
  values: Partial<Parameters<typeof buildMetricSource>[1]> = {},
) {
  const connection = await buildConnection(app.build, {
    org_id,
    provider: 'google_search_console',
    state: 'healthy',
    selected_resources: ['sc-domain:pad.dev'],
  });
  const source = await buildMetricSource(app.build, {
    org_id,
    product_id,
    connection_id: connection.id,
    source: 'search_console',
    target: 'sc-domain:pad.dev',
    ...values,
  });
  return { source, connection };
}

export const run = (
  app: TestApp,
  source: { id: string; product_id: string },
  values: Partial<Parameters<typeof buildCollectorRun>[1]> = {},
) =>
  buildCollectorRun(app.build, {
    org_id,
    product_id: source.product_id,
    metric_source_id: source.id,
    ...values,
  });

const engines = ['chatgpt', 'perplexity', 'gemini', 'claude'];

/**
 * Eight answers of each engine to one prompt of each need, in one window. `named` says of how many of the eight
 * each need's prompt was named in.
 */
export async function answers(
  app: TestApp,
  product_id: string,
  prompts: readonly { id: string }[],
  day: string,
  named: (need: number) => number,
  only: readonly string[] = engines,
): Promise<void> {
  const set = await buildPromptSet(app.build, { org_id, product_id, setting: { set: app.build.next() } });
  const round = await buildSampleRound(app.build, { org_id, product_id, prompt_set_id: set.id });
  for (const [n, prompt] of prompts.entries()) {
    for (const engine of only) {
      for (let one = 0; one < 8; one++) {
        await buildSample(app.build, {
          org_id,
          product_id,
          kind: 'ai_answer',
          engine,
          interface: 'consumer',
          state: 'ok',
          searched: 'yes',
          prompt_id: prompt.id,
          round_id: round.id,
          run_no: one + 1,
          sampled_at: new Date(`${day}T10:0${one}:00Z`),
          named: one < named(n),
          named_first: false,
          in_headline: true,
        });
      }
    }
  }
}

export const prompts = async (app: TestApp, product_id: string, needs: number) => {
  const made: { id: string }[] = [];
  for (let n = 0; n < needs; n++) {
    made.push(await buildPrompt(app.build, { org_id, product_id, need: `need ${n}` }));
  }
  return made;
};
