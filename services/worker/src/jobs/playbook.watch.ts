/**
 * Looks each day at the playbooks and the platform layers that were promoted in the last 28 days, and raises the
 * alert `playbook_worsened` for one that does worse than what served before it. Chapter 16 section 11.3, chapter
 * 25 section 9. It changes no version: a person decides.
 *
 * An alert is a line in the log with the field `alert`, which the monitoring sends on. Which signals were raised
 * for which version is kept in `platform_settings`, so that each is raised once.
 */
import { json, type Trx } from '@superseo/db';
import { z } from 'zod';
import { readWorsened, readWorsenedLayers } from '../api.ts';
import type { JobContext } from '../context.ts';
import { defineJob } from '../define.ts';
import { contextFor } from '../operation-context.ts';

const key = 'worker.playbook_worsened';
/** Longer than the 28 days of a watch, after which nothing can be raised for a version. */
const keptMs = 60 * 86_400_000;
const raisedSchema = z.record(z.string(), z.object({ signals: z.array(z.string()), at: z.iso.datetime() }));
type Raised = z.infer<typeof raisedSchema>;

interface Worse {
  readonly id: string;
  readonly what: Readonly<Record<string, unknown>>;
  readonly risen: readonly { readonly signal: string; readonly before: unknown; readonly since: unknown }[];
}

const readRaised = async (trx: Trx): Promise<Raised> => {
  const row = await trx
    .selectFrom('platform_settings')
    .select('value')
    .where('key', '=', key)
    .executeTakeFirst();
  return raisedSchema.parse(row?.value ?? {});
};

async function read(ctx: JobContext): Promise<{ worse: Worse[]; raised: Raised }> {
  return ctx.asPlatform(async (call) => {
    const reading = contextFor(call, ctx);
    const playbooks = await readWorsened(reading);
    const layers = await readWorsenedLayers(reading);
    return {
      worse: [
        ...playbooks.map(({ playbook_version_id: id, product_type, version, risen }) => ({
          id,
          what: { playbook: product_type, version },
          risen,
        })),
        ...layers.map(({ instruction_version_id: id, layer, version, risen }) => ({
          id,
          what: { layer, version },
          risen,
        })),
      ],
      raised: await readRaised(call.trx),
    };
  });
}

export default defineJob<Record<string, never>>({
  kind: 'playbook.watch',
  payload: z.strictObject({}),
  async run(ctx) {
    const { worse, raised } = await read(ctx);
    const next = new Map(
      Object.entries(raised).filter(([, { at }]) => Date.parse(at) > ctx.now.getTime() - keptMs),
    );
    let isNew = false;
    for (const { id, what, risen } of worse) {
      const told = raised[id]?.signals ?? [];
      const signals = risen.filter(({ signal }) => !told.includes(signal));
      if (signals.length === 0) continue;
      isNew = true;
      ctx.log.error(
        { alert: 'playbook_worsened', level_of_alert: 'warn', version_id: id, ...what, risen: signals },
        'A promoted version does worse than the one before it',
      );
      next.set(id, { signals: [...told, ...signals.map(({ signal }) => signal)], at: ctx.now.toISOString() });
    }
    if (!isNew) return;
    // After the alert: one that is raised twice does less harm than one that nobody heard.
    const value = json(Object.fromEntries(next));
    await ctx.asPlatform(({ trx }) =>
      trx
        .insertInto('platform_settings')
        .values({ key, value, changed_at: ctx.now })
        .onConflict((conflict) => conflict.column('key').doUpdateSet({ value, changed_at: ctx.now }))
        .execute(),
    );
  },
});
