/** Recording one scene: the Operator works its script in an open-web session. Chapter 11 section 5.5. */
import { type MainData, type MainInput, refuse, type Wire } from '@superseo/api-contract/ops';
import { type CaptureScripts, json } from '@superseo/db';
import type { Selectable } from 'kysely';
import type { WriteContext } from '../../context.ts';
import { findProduct, mustBeInUse } from '../products/index.ts';
import { deskOf, follow } from '../release/desk.ts';
import { dataOf } from '../sources/index.ts';
import { openStates } from '../tasks_drafts/tasks.ts';
import { findDemoSource, storedSizes, storedSteps, whyNotRecorded } from './capture.ts';
import { makeFiles } from './capture-files.ts';
import { wantedOf } from './slots.ts';

type Script = Selectable<CaptureScripts>;
type Started = Wire<MainData<'asset.capture_start'>>;

async function findScript(ctx: WriteContext, id: string): Promise<Script> {
  const script = await ctx.trx
    .selectFrom('capture_scripts')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst();
  if (script === undefined) throw refuse.notFound('scene of the capture plan');
  ctx.inScope(script.product_id);
  return script;
}

/** What is to be done, in words that the Operator follows and that code can check at the end. */
function goalOf(script: Script, address: string): string {
  const sizes = storedSizes.parse(script.sizes);
  const languages =
    script.languages.length === 0 ? '' : ` In each of these languages: ${script.languages.join(', ')}.`;
  const steps = storedSteps
    .parse(script.steps)
    .map(({ text, still }, at) => `${at + 1}. ${text}${still === true ? ' Take a still after it.' : ''}`);
  const shots = sizes.map(
    ({ kind, store, store_size, width_px, height_px }) =>
      `${kind.replaceAll('_', ' ')} ${width_px} by ${height_px}${store_size === undefined ? '' : ` (${store_size})`}${store === undefined ? '' : ` for ${store}`}`,
  );
  const length = script.duration_seconds === null ? '' : ` It takes ${script.duration_seconds} seconds.`;
  return [
    `Record the scene "${script.name}" at ${address}, which holds demo data, and at no other address.${length}`,
    `Work it once in each of these sizes: ${shots.join('; ')}.${languages}`,
    'Each size and language gives one file: a picture is the last still, and a video is the whole scene.',
    'The steps:',
    ...steps,
    'The goal is met when every step was done in every size and language.',
  ].join('\n');
}

/** A scene is recorded once at a time. */
async function mustNotRun(ctx: WriteContext, script: Script): Promise<void> {
  if (script.last_run_id === null) return;
  const run = await ctx.trx
    .selectFrom('runs')
    .select('state')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', script.last_run_id)
    .where('state', 'in', ['queued', 'running', 'waiting'])
    .executeTakeFirst();
  if (run !== undefined) {
    throw refuse.state(run.state, 'The scene is being recorded. Wait for that run, or stop it.', 'run.get');
  }
}

/** The work of recording this scene: the task that is open for it, or a new one. */
async function taskFor(ctx: WriteContext, script: Script): Promise<string> {
  const open = await ctx.trx
    .selectFrom('tasks')
    .select(['id', 'route'])
    .where('org_id', '=', ctx.orgId)
    .where('kind', '=', 'stores.asset_capture')
    .where('record_kind', '=', 'capture_script')
    .where('record_id', '=', script.id)
    .where('state', 'in', [...openStates])
    .orderBy('created_at')
    .limit(1)
    .executeTakeFirst();
  const id =
    open?.route === 'browser'
      ? open.id
      : dataOf(
          await ctx.call('task.create', {
            product_id: script.product_id,
            kind: 'stores.asset_capture',
            route: 'browser',
            title: `Record the scene "${script.name}"`.slice(0, 300),
            why: 'The capture plan asks for its pictures and videos.',
            record: { kind: 'capture_script', id: script.id },
          }),
        ).id;
  await follow(deskOf(ctx), 'tasks', id, { from: ['scheduled'], to: 'preparing', event: 'task.preparing' });
  return id;
}

export async function startCapture(
  ctx: WriteContext,
  { capture_script_id }: MainInput<'asset.capture_start'>,
): Promise<Started> {
  const script = await findScript(ctx, capture_script_id);
  mustBeInUse(await findProduct(ctx, script.product_id));
  const source =
    script.demo_source_id === null
      ? null
      : await findDemoSource(ctx, script.demo_source_id, script.product_id);
  const why = whyNotRecorded(script, source);
  if (why !== null) throw refuse.state(why.state, why.text, why.operation);
  if (source === null || source.url === null) throw new Error(`${script.id} can be recorded without a site`);
  await mustNotRun(ctx, script);
  const goal = goalOf(script, source.url);
  const task_id = await taskFor(ctx, script);
  // The open web, with no sign-in: a demo workspace is open to whoever has its address (04 section 7.1).
  const session = dataOf(await ctx.call('browser.session_open', { task_id, account_id: null, goal }));
  const run = dataOf(
    await ctx.call('run.start', {
      agent_type: 'operator',
      product_id: script.product_id,
      mode: 'open_web',
      brief: { session_id: session.id, goal, task_id },
    }),
  );
  const wanted = wantedOf(script.id, storedSizes.parse(script.sizes), script.languages);
  const files = await makeFiles(ctx, script, wanted, run.run_id);
  await ctx.trx
    .updateTable('capture_scripts')
    .set({
      last_run_id: run.run_id,
      last_run_at: ctx.now,
      last_run_error: null,
      last_run_source_id: source.id,
      last_run_files: json(files),
    })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', script.id)
    .execute();
  ctx.record({ kind: 'capture_script', id: script.id, name: script.name, product_id: script.product_id });
  ctx.audit({
    details: {
      run_id: run.run_id,
      session_id: session.id,
      task_id,
      source_id: source.id,
      files: files.length,
    },
  });
  return {
    capture_script_id: script.id,
    run_id: run.run_id,
    session_id: session.id,
    task_id,
    started_at: ctx.now,
    files,
  };
}
