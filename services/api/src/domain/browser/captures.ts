/**
 * A session that records a scene of a capture plan: what its broker has to make, and what became of each file. The
 * files are made with the run by `asset.capture_start` and wait as `preparing`. Chapter 11 section 5.5, chapter 27
 * section 17.
 */
import { browserReadStepSchema } from '@superseo/api-contract/ops/main/browser';
import type { FileStore, MachinePort, PortCall } from '@superseo/api-contract/ports';
import { type CaptureTake, type CaptureToMake, sessionLimits } from '@superseo/browser-protocol';
import { json, type Trx } from '@superseo/db';
import { sql } from 'kysely';
import type { z } from 'zod';
import { managed } from '../../files/index.ts';
import { actOf, follow } from '../release/desk.ts';
import { storedSteps } from '../stores/capture.ts';
import { type CaptureFile, storedFiles, videos } from '../stores/capture-files.ts';
import type { SessionRow } from './records.ts';
import { sessionOfRun } from './runs.ts';

export const runIsOver: readonly string[] = ['done', 'failed', 'stopped_budget', 'stopped'];

type Shape = Pick<CaptureFile, 'store' | 'store_size' | 'width_px' | 'height_px'>;

/**
 * How large the page is behind a picture of this size: a store asks for the points of the screen of a device, and a
 * page is laid out in points of its own, of which a phone's screen is about 400 wide.
 */
export function deviceOf({ store, store_size, width_px, height_px }: Shape) {
  const [short, long] = [Math.min(width_px, height_px), Math.max(width_px, height_px)];
  const isDevice = store === 'app_store' || store === 'google_play';
  const is_mobile = isDevice && !/\bmac\b/i.test(store_size ?? '');
  const isPhone = is_mobile && long / short > 1.65;
  let scale = isPhone
    ? Math.round(short / 400)
    : is_mobile
      ? Math.round(short / 1000)
      : short >= 1500
        ? 2
        : 1;
  scale = Math.max(1, scale);
  while (width_px % scale !== 0 || height_px % scale !== 0) scale -= 1;
  return { scale, is_mobile };
}

const takeOf = (file: CaptureFile): CaptureTake => ({
  file_id: file.file_id,
  content_type: videos.includes(file.kind) ? 'video/mp4' : 'image/png',
  width: file.width_px,
  height: file.height_px,
  ...deviceOf(file),
  language: file.locale,
});

/** The plan's scene that a task is for, with the address that it is recorded at. */
const sceneOf = (trx: Trx, orgId: string, taskId: string) =>
  trx
    .selectFrom('tasks as task')
    .innerJoin('capture_scripts as script', (join) =>
      join.onRef('script.org_id', '=', 'task.org_id').onRef('script.id', '=', 'task.record_id'),
    )
    .innerJoin('product_sources as source', (join) =>
      join.onRef('source.org_id', '=', 'script.org_id').onRef('source.id', '=', 'script.last_run_source_id'),
    )
    .select([
      'script.id',
      'script.name',
      'script.steps',
      'script.duration_seconds',
      'script.last_run_files',
      'source.url',
    ])
    .where('task.org_id', '=', orgId)
    .where('task.id', '=', taskId)
    .where('task.record_kind', '=', 'capture_script')
    .executeTakeFirst();

export interface Scene {
  readonly script_id: string;
  readonly name: string;
  /** Where the demo data is. The scene is worked there and at no other site. */
  readonly address: string;
  readonly steps: z.output<typeof storedSteps>;
}

/** The scene that a session records, by its task. Undefined: it records none. */
export async function sceneOfSession(
  { trx, orgId }: { readonly trx: Trx; readonly orgId: string },
  session: Pick<SessionRow, 'task_id' | 'account_id'>,
): Promise<Scene | undefined> {
  if (session.task_id === null || session.account_id !== null) return undefined;
  const scene = await sceneOf(trx, orgId, session.task_id);
  if (scene === undefined || scene.url === null) return undefined;
  const { id: script_id, name, url: address, steps } = scene;
  return { script_id, name, address, steps: storedSteps.parse(steps) };
}

/**
 * What the session has to record: the files of the scene that wait for the run of this session. A scene with more of
 * them than one session can work has several, each with its own run, and one that is recorded again for what is
 * missing names only that. Undefined: nothing waits, or the run is over already.
 */
export async function captureFor(
  { trx, orgId }: PortCall<Trx>,
  session: Pick<SessionRow, 'id' | 'task_id' | 'account_id'>,
): Promise<CaptureToMake | undefined> {
  if (session.task_id === null || session.account_id !== null) return undefined;
  const scene = await sceneOf(trx, orgId ?? '', session.task_id);
  if (scene === undefined || scene.url === null) return undefined;
  const files = storedFiles.parse(scene.last_run_files);
  if (files.length === 0) return undefined;
  const waiting = await trx
    .selectFrom('files as file')
    .innerJoin('runs as run', (join) =>
      join.onRef('run.org_id', '=', 'file.org_id').onRef('run.id', '=', 'file.run_id'),
    )
    .select('file.id')
    .where('file.org_id', '=', orgId ?? '')
    .where(
      'file.id',
      'in',
      files.map(({ file_id }) => file_id),
    )
    .where('file.state', '=', 'preparing')
    .where('run.state', 'not in', runIsOver)
    // The scene may have been started again since, in a session of its own.
    .where(sql<boolean>`${sessionOfRun} = ${session.id}`)
    .execute();
  const mine = new Set(waiting.map(({ id }) => id));
  const takes = files.filter(({ file_id }) => mine.has(file_id)).map(takeOf);
  if (takes.length === 0) return undefined;
  const steps = storedSteps.parse(scene.steps);
  return {
    address: scene.url,
    steps: Math.max(1, steps.length),
    still: stillOf(steps),
    duration_seconds: scene.duration_seconds,
    takes,
  };
}

/** The last still is the picture. After the last step, or with none marked, it is the page as the scene leaves it. */
function stillOf(steps: Scene['steps']): CaptureToMake['still'] {
  const last = steps.findLastIndex(({ still }) => still === true);
  return last === -1 || last === steps.length - 1 ? null : { after_steps: last };
}

/* ------------------------------------------------------------------------------ what fits into one session */

/** The page is opened, each step after it is done and looked at, and the session is closed. */
const actionsOfTake = (steps: number): number => 2 * Math.max(1, steps);
/** An Operator thinks before each step, and the page has to settle after it. */
const actionTakesMs = 10_000;

/**
 * How many files of a scene one session can record: it has 60 steps and 15 minutes (22 section 14), and a scene is
 * worked once for each file. 0: not even one, so the scene has too many steps to be recorded.
 */
export function takesInOneSession(steps: number, durationSeconds: number | null): number {
  const { actions_most, working_ms } = sessionLimits;
  const actions = actionsOfTake(steps);
  const lastsMs = Math.max(actions * actionTakesMs, (durationSeconds ?? 0) * 1000);
  const fits = Math.floor(Math.min(actions_most / actions, working_ms / lastsMs));
  // A long scene alone in its session has room for each step once.
  const isPossible = steps <= actions_most && (durationSeconds ?? 0) * 1000 < working_ms;
  return isPossible ? Math.max(1, fits) : 0;
}

/** The files of a scene, in the shares that a session each records. Null: not one of them fits. */
export function sharesOf<File>(
  files: readonly File[],
  { steps, duration_seconds }: { readonly steps: number; readonly duration_seconds: number | null },
): File[][] | null {
  const most = takesInOneSession(steps, duration_seconds);
  if (most === 0) return null;
  const shares: File[][] = [];
  for (let at = 0; at < files.length; at += most) shares.push(files.slice(at, at + most));
  return shares;
}

/** Whether the step of `browser.read` has the word by which a look says that it is the still. */
const mayName = browserReadStepSchema.safeParse({ kind: 'look', still: true }).success;

type Named = Pick<CaptureFile, 'locale' | 'width_px' | 'height_px'>;

/**
 * How a scene is worked, for the goal of the Operator: only it knows when a take begins and where the still is, and
 * the broker goes by what it does (services/broker/README.md, "A scene of a capture plan").
 */
export function howToRecord(address: string, files: readonly Named[]): string[] {
  const named = files.map(
    ({ width_px, height_px, locale }, at) =>
      `${at + 1}. ${width_px} by ${height_px}${locale === null ? '' : `, ${locale}`}`,
  );
  return [
    `This session records ${files.length === 1 ? 'one file' : `${files.length} files, one after the other`}:`,
    ...named,
    `The page is open for the first file already. Begin each next file by opening ${address} again, exactly so: the browser then has the size and the language of that file and remembers nothing of the one before. Open that address at no other moment, because it ends the file that is being made.`,
    `Where a still is taken, read the page with the step \`look\` right after that step${mayName ? ', and say `still: true` with it' : ''}.`,
    'When every file was made, close the session with `goal_met: true`. A session that is closed without it, or before the last step, loses the file that it was making.',
  ];
}

/** The file, while it still waits for this session. */
export async function waitingCapture(
  { trx, orgId }: PortCall<Trx>,
  sessionId: string,
  fileId: string,
  lock = false,
) {
  return trx
    .selectFrom('files as file')
    .innerJoin('runs as run', (join) =>
      join.onRef('run.org_id', '=', 'file.org_id').onRef('run.id', '=', 'file.run_id'),
    )
    .select(['file.id', 'file.r2_key', 'file.content_type'])
    .where('file.org_id', '=', orgId ?? '')
    .where('file.id', '=', fileId)
    .where('file.kind', '=', 'capture')
    .where('file.state', '=', 'preparing')
    .where(sql<boolean>`${sessionOfRun} = ${sessionId}`)
    .$if(lock, (query) => query.forUpdate('file'))
    .executeTakeFirst();
}

/**
 * The broker says that a take lies in the store. The row is moved when it does, whole. False: it is not there. A file
 * that waits no more is left as it is, so this bears being said twice. The store is asked between two transactions, so
 * that nothing is locked while it answers.
 */
export async function keepCapture(
  inTransaction: <Result>(work: (call: PortCall<Trx>) => Promise<Result>) => Promise<Result>,
  machines: MachinePort<Trx>,
  files: FileStore,
  given: { readonly session_id: string; readonly file_id: string; readonly size_bytes: number },
): Promise<boolean> {
  const { session_id, file_id, size_bytes } = given;
  const row = await inTransaction((call) => waitingCapture(call, session_id, file_id));
  if (row === undefined) return true;
  const found = await managed(files).head(row.r2_key);
  if (found === null || found.size_bytes !== size_bytes || found.content_type !== row.content_type) {
    return false;
  }
  await inTransaction(async (call) => {
    if ((await waitingCapture(call, session_id, file_id, true)) === undefined) return;
    await machines.transition(call, {
      table: 'files',
      id: file_id,
      from: ['preparing'],
      to: 'ready',
      set: { size_bytes },
    });
  });
  return true;
}

export interface OpenCapture {
  readonly file_id: string;
  readonly run_state: string;
  /** What the Operator says came of it. Null: it says nothing yet. */
  readonly outcome: string | null;
  readonly session_id: string | null;
  /** Null: the session was never there, or is gone. */
  readonly session_state: string | null;
}

/** The files of the organization that a session still has to bring. */
export async function openCaptures({ trx, orgId }: PortCall<Trx>): Promise<OpenCapture[]> {
  return (
    trx
      .selectFrom('files as file')
      .innerJoin('runs as run', (join) =>
        join.onRef('run.org_id', '=', 'file.org_id').onRef('run.id', '=', 'file.run_id'),
      )
      .leftJoin('browser_sessions as session', (join) =>
        join.onRef('session.org_id', '=', 'run.org_id').on(sql<boolean>`session.id::text = ${sessionOfRun}`),
      )
      .select([
        'file.id as file_id',
        'run.state as run_state',
        sql<string | null>`(select said.content #>> '{value,outcome}' from run_content said
        where said.org_id = run.org_id and said.run_id = run.id and said.kind = 'result' and not said.is_shadow
        order by said.created_at desc limit 1)`.as('outcome'),
        'session.id as session_id',
        'session.state as session_state',
      ])
      .where('file.org_id', '=', orgId ?? '')
      .where('file.kind', '=', 'capture')
      .where('file.state', '=', 'preparing')
      // Only files created for a capture script belong to the run's own browser session; a screenshot taken
      // afterwards (e.g. `takePicture` in `collect.console_screen`) references the finished Operator run while
      // running its own separate session.
      .where(
        sql<boolean>`exists (select 1 from capture_scripts script
        where script.org_id = file.org_id
          and script.last_run_files @> jsonb_build_array(jsonb_build_object('file_id', file.id)))`,
      )
      .execute()
  );
}

const sessionIsOver: readonly string[] = ['finished', 'stopped', 'failed'];

/** Why this file never comes. Null: it still may. */
export function whyNeverComes({ run_state, session_state }: OpenCapture): string | null {
  if (session_state === null || sessionIsOver.includes(session_state)) {
    return 'The session ended before this size and language was recorded.';
  }
  // Nobody works it any more, and it has made nothing. One that runs is closed first, with what it still has.
  return runIsOver.includes(run_state) && session_state === 'queued'
    ? 'The recording ended before its browser was there.'
    : null;
}

/** The files that never come, and what the plan says of the recording. */
export async function giveUpCaptures(
  call: PortCall<Trx>,
  given: readonly { readonly file_id: string; readonly why: string }[],
): Promise<void> {
  const { trx, orgId } = call;
  for (const { file_id, why } of given) {
    const row = await follow(actOf(call), 'files', file_id, {
      from: ['preparing'],
      to: 'failed',
      set: { failed_reason: why },
    });
    if (row === null) continue;
    await trx
      .updateTable('capture_scripts')
      .set({ last_run_error: 'Not every size and language was recorded. Record the scene again.' })
      .where('org_id', '=', orgId ?? '')
      .where(sql<boolean>`last_run_files @> ${json([{ file_id }])}::jsonb`)
      .execute();
  }
}
