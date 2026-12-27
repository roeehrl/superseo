/**
 * A session that records a scene of a capture plan: what its broker has to make, and what became of each file. The
 * files are made with the run by `asset.capture_start` and wait as `preparing`. Chapter 11 section 5.5, chapter 27
 * section 17.
 */
import type { FileStore, MachinePort, PortCall } from '@superseo/api-contract/ports';
import type { CaptureTake, CaptureToMake } from '@superseo/browser-protocol';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { managed } from '../../files/index.ts';
import { actOf, follow } from '../release/desk.ts';
import { storedSteps } from '../stores/capture.ts';
import { type CaptureFile, storedFiles, videos } from '../stores/capture-files.ts';
import type { SessionRow } from './records.ts';

export const runIsOver: readonly string[] = ['done', 'failed', 'stopped_budget', 'stopped'];

/** The session that the run was given to work in: a part of what it was asked. `run` is the row of the run. */
const sessionOfRun = sql<string | null>`(
  select asked.content #>> '{request,brief,session_id}' from run_content asked
    where asked.org_id = run.org_id and asked.run_id = run.id and asked.step_id is null
      and asked.kind = 'job' and not asked.is_shadow and asked.content ? 'request' limit 1)`;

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

/** What the session has to record. Undefined: nothing, or the run that works it is over already. */
export async function captureFor(
  { trx, orgId }: PortCall<Trx>,
  session: Pick<SessionRow, 'id' | 'task_id' | 'account_id'>,
): Promise<CaptureToMake | undefined> {
  if (session.task_id === null || session.account_id !== null) return undefined;
  const scene = await trx
    .selectFrom('tasks as task')
    .innerJoin('capture_scripts as script', (join) =>
      join.onRef('script.org_id', '=', 'task.org_id').onRef('script.id', '=', 'task.record_id'),
    )
    .innerJoin('runs as run', (join) =>
      join.onRef('run.org_id', '=', 'script.org_id').onRef('run.id', '=', 'script.last_run_id'),
    )
    .innerJoin('product_sources as source', (join) =>
      join.onRef('source.org_id', '=', 'script.org_id').onRef('source.id', '=', 'script.last_run_source_id'),
    )
    .select(['script.steps', 'script.duration_seconds', 'script.last_run_files', 'source.url'])
    .where('task.org_id', '=', orgId ?? '')
    .where('task.id', '=', session.task_id)
    .where('task.record_kind', '=', 'capture_script')
    .where('run.state', 'not in', runIsOver)
    // The scene may have been started again since, in a session of its own.
    .where(sql<boolean>`${sessionOfRun} = ${session.id}`)
    .executeTakeFirst();
  if (scene === undefined || scene.url === null) return undefined;
  const takes = storedFiles.parse(scene.last_run_files).map(takeOf);
  if (takes.length === 0) return undefined;
  const steps = storedSteps.parse(scene.steps);
  const last = steps.findLastIndex(({ still }) => still === true);
  return {
    address: scene.url,
    picture: last === -1 || last === steps.length - 1 ? 'end' : 'last_look',
    duration_seconds: scene.duration_seconds,
    takes,
  };
}

/** The file, while it still waits for this session. */
export async function waitingCapture({ trx, orgId }: PortCall<Trx>, sessionId: string, fileId: string) {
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
    .forUpdate('file')
    .executeTakeFirst();
}

/**
 * The broker says that a take lies in the store. The row is moved when it does, whole. False: it is not there. A file
 * that waits no more is left as it is, so this bears being said twice.
 */
export async function keepCapture(
  call: PortCall<Trx>,
  machines: MachinePort<Trx>,
  files: FileStore,
  given: { readonly session_id: string; readonly file_id: string; readonly size_bytes: number },
): Promise<boolean> {
  const { session_id, file_id, size_bytes } = given;
  const row = await waitingCapture(call, session_id, file_id);
  if (row === undefined) return true;
  const found = await managed(files).head(row.r2_key);
  if (found === null || found.size_bytes !== size_bytes || found.content_type !== row.content_type) {
    return false;
  }
  await machines.transition(call, {
    table: 'files',
    id: file_id,
    from: ['preparing'],
    to: 'ready',
    set: { size_bytes },
  });
  return true;
}

export interface OpenCapture {
  readonly file_id: string;
  readonly run_state: string;
  readonly session_id: string | null;
  /** Null: the session was never there, or is gone. */
  readonly session_state: string | null;
}

/** The files of the organization that a session still has to bring. */
export async function openCaptures({ trx, orgId }: PortCall<Trx>): Promise<OpenCapture[]> {
  return trx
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
      'session.id as session_id',
      'session.state as session_state',
    ])
    .where('file.org_id', '=', orgId ?? '')
    .where('file.kind', '=', 'capture')
    .where('file.state', '=', 'preparing')
    .execute();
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
      .where('last_run_id', '=', String(row.run_id))
      .execute();
  }
}
