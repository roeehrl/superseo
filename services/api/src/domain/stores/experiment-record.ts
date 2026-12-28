/** The result of an experiment, as the store's console shows it. Chapter 11 section 5.3, 21 section 25.1. */
import { type MainInput, refuse } from '@superseo/api-contract/ops';
import { json } from '@superseo/db';
import type { ReadContext, WriteContext } from '../../context.ts';
import { closeReadTasks } from './experiment-release.ts';
import { dayOf, daysAfter, type ExperimentRow, experimentDays, findExperiment } from './experiment-row.ts';
import { experimentName } from './experiment-save.ts';
import { undecided } from './experiment-show.ts';

type Input = MainInput<'store.experiment_record'>;

async function checkScreenshot(ctx: ReadContext, id: string, productId: string): Promise<void> {
  const file = await ctx.trx
    .selectFrom('files')
    .select(['kind', 'state', 'product_id', 'content_type'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (file === undefined || (file.product_id !== null && file.product_id !== productId)) {
    throw refuse.notFound('file');
  }
  if (!['upload', 'capture'].includes(file.kind) || !file.content_type.startsWith('image/')) {
    throw refuse.invalid('file_id', 'The screenshot is an uploaded image or a capture.');
  }
  if (file.state === 'deleted' || file.state === 'failed') {
    throw refuse.state(file.state, 'Upload the file again.', 'file.upload_start');
  }
}

/** The dates between which a result counts: the figures have to cover both full weeks, or each one after. */
function checkDates(ctx: ReadContext, row: ExperimentRow, input: Input) {
  const today = dayOf(ctx.now);
  const { started_at, read_after } = row;
  if (started_at === null || read_after === null) throw new Error(`${row.id} runs without its dates`);
  if (read_after > today) {
    throw refuse.state(
      row.state,
      `Its result is read on ${read_after}, and not before. An early look is the commonest way to fool oneself.`,
      'store.experiment_get',
    );
  }
  if (input.figures_until > today) throw refuse.invalid('figures_until', 'The day is still to come.');
  const covered = daysAfter(read_after, -1);
  if (input.figures_until < covered) {
    throw refuse.invalid(
      'figures_until',
      `The figures of the console have to reach ${covered}. Google Play runs about three days behind.`,
    );
  }
  return { today, read_after, most: daysAfter(started_at, experimentDays.most) };
}

/** Another look, a step of 7 days later, on the last possible day at the latest. */
function nextLook({ today, read_after, most }: ReturnType<typeof checkDates>): string {
  let next = read_after;
  while (next <= today) next = daysAfter(next, experimentDays.step);
  return next > most ? most : next;
}

export async function recordResult(ctx: WriteContext, input: Input): Promise<'recorded' | 'runs_on'> {
  const row = await findExperiment(ctx, input.experiment_id, true);
  if (row.state !== 'running' && row.state !== 'ended') {
    throw refuse.state(
      row.state.replaceAll('_', ' '),
      ['read', 'applied'].includes(row.state) ? 'Its result is recorded.' : 'It has no result to record.',
      'store.experiment_get',
    );
  }
  const dates = checkDates(ctx, row, input);
  if (input.verdict === 'better' || input.verdict === 'worse') {
    const disturbed = await ctx.trx
      .selectFrom('annotations')
      .select('starts_on')
      .where('org_id', '=', ctx.orgId)
      .where('product_id', '=', row.product_id)
      .where('kind', '=', 'experiment_disturbed')
      .where('subject', '=', `store_experiment:${row.id}`)
      .orderBy('starts_on')
      .limit(1)
      .executeTakeFirst();
    if (disturbed !== undefined) {
      throw refuse.invalid(
        'verdict',
        `The listing was changed outside the platform on ${disturbed.starts_on} while the experiment ran, so its result cannot be recorded as ${input.verdict}. Record it with verdict 'none'.`,
      );
    }
  }
  if (input.file_id !== undefined) await checkScreenshot(ctx, input.file_id, row.product_id);
  const runsOn = input.verdict === 'none' && row.state === 'running' && dates.today < dates.most;
  // Nothing can be added to a result, so its evidence comes with it (15 section 10, 27 section 9).
  if (!runsOn && input.file_id === undefined) {
    throw refuse.invalid(
      'file_id',
      'A result is stored with the screenshot of the console. Upload it first.',
    );
  }
  const { product_id } = row;
  ctx.record({ kind: 'store_experiment', id: row.id, name: experimentName(row), product_id });
  if (runsOn) {
    const next = nextLook(dates);
    await ctx.trx
      .updateTable('store_experiments')
      .set({ read_after: next, last_day: next })
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', row.id)
      .execute();
    await closeReadTasks(ctx, row.id, true);
    ctx.audit({ details: { outcome: 'runs_on', read_after: next } });
    return 'runs_on';
  }
  const { verdict, words, figures_until, current = null, variant = null, difference_percent = null } = input;
  const result = {
    // The sweep writes the same words when 42 days pass with nothing recorded.
    verdict: verdict === 'none' ? undecided : verdict,
    words,
    figures_until,
    current,
    variant,
    difference_percent,
  };
  if (row.state === 'running') {
    await ctx.transition({ table: 'store_experiments', id: row.id, from: ['running'], to: 'ended' });
  }
  await ctx.transition({
    table: 'store_experiments',
    id: row.id,
    from: ['ended'],
    to: 'read',
    set: {
      result: json(result),
      result_file_id: input.file_id ?? null,
      result_recorded_at: ctx.now,
      result_recorded_by: ctx.who.membership_id,
      result_recorded_by_via_login_id: ctx.who.login_id,
      result_recorded_by_run_id: ctx.who.run_id,
    },
  });
  await closeReadTasks(ctx, row.id, true);
  ctx.audit({ details: { outcome: 'recorded', verdict, figures_until } });
  return 'recorded';
}
