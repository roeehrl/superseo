/** `sample.set_get`: the version that runs, the next one with what it changes, and what they are made of. */
import { answerSampling } from '@superseo/api-contract/manifest/metrics';
import { type MainData, type MainInput, refuse, type Wire } from '@superseo/api-contract/ops';
import type { ReadContext } from '../../context.ts';
import { readPrices } from './cost.ts';
import { findProduct, readPrompts, readVersions } from './set.ts';
import { changesOf, showSet, versionBefore } from './show.ts';

type Got = Wire<MainData<'sample.set_get'>>;

const tally = (values: readonly string[]): [string, number][] => {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
};

export async function getSet(ctx: ReadContext, input: MainInput<'sample.set_get'>): Promise<Got> {
  const product = await findProduct(ctx, input.product_id);
  const versions = await readVersions(ctx, product.id, input.setting);
  const current =
    input.version === undefined
      ? versions.released
      : (versions.all.find(({ version }) => version === input.version) ?? null);
  if (input.version !== undefined && current === null) throw refuse.notFound('version');
  const { next } = versions;
  const prices = await readPrices(ctx);
  const made = current ?? versions.latest;
  const prompts = [...(await readPrompts(ctx, made?.prompt_ids ?? [])).values()];
  return {
    product_id: product.id,
    setting: versions.setting,
    settings: [...versions.settings],
    current: current === null ? null : await showSet(ctx, current, prices),
    next:
      next === null
        ? null
        : {
            ...(await showSet(ctx, next, prices)),
            changes: await changesOf(ctx, next, versionBefore(versions, next), prices),
          },
    versions: versions.all.map((set) => ({
      id: set.id,
      version: set.version,
      state: set.state as Got['versions'][number]['state'],
      prompt_count: set.prompt_ids.length,
      released_at: set.released_at?.toISOString() ?? null,
      ends_on: set.ends_on,
    })),
    counts: {
      needs: new Set(prompts.map(({ need }) => need).filter((need) => need !== '')).size,
      by_kind: tally(prompts.map(({ kind }) => kind)).map(([kind, count]) => ({
        kind: kind as Got['counts']['by_kind'][number]['kind'],
        prompts: count,
      })),
      by_origin: tally(prompts.map(({ origin }) => origin)).map(([origin, count]) => ({
        origin,
        prompts: count,
      })),
    },
    prompts_max: answerSampling.prompts_per_product_max,
  };
}
