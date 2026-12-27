/** What a session recorded of a scene of the capture plan. Chapter 11 section 5.5. */
import type { Reference, RunAbout, RunKit } from '../../define.ts';
import { type Read, type Row, read, readAll, referenceOf, rowOf, rowsOf, textOf } from '../shared.ts';

interface Recorded {
  readonly session: Read | null;
  /** Null: the session recorded no scene. */
  readonly scene: Row | null;
  /** One for each size and language that the session was to record. */
  readonly files: readonly Row[];
}

export async function recordedIn(sessionId: string, about: RunAbout, kit: RunKit): Promise<Recorded> {
  const session = await read(kit, 'browser.session_get', { session_id: sessionId });
  const nothing = { session, scene: null, files: [] };
  const task_id = textOf(rowOf(session?.data, 'task'), 'id');
  if (task_id === null) return nothing;
  const task = (await read(kit, 'task.get', { task_id }))?.data ?? null;
  if (task?.kind !== 'stores.asset_capture') return nothing;
  const of = { product_id: about.productId };
  const plan = (await read(kit, 'asset.capture_plan_get', of))?.data ?? null;
  const scene = rowsOf(plan, 'scenes').find(({ id }) => id === rowOf(task, 'record')?.id) ?? null;
  // A scene with many sizes is recorded in several sessions, each with a run of its own.
  const run_id = textOf(session?.data, 'run_id') ?? textOf(rowOf(scene, 'last_run'), 'run_id');
  if (scene === null || run_id === null) return nothing;
  const files = await readAll(kit, 'file.list', { ...of, kind: 'capture' });
  return { session, scene, files: files.filter((file) => file.run_id === run_id) };
}

/** For the model, where a picture did not come or could not be kept. */
export async function captureReference(
  sessionId: string,
  about: RunAbout,
  kit: RunKit,
): Promise<Reference[]> {
  const { session, scene, files } = await recordedIn(sessionId, about, kit);
  const pictures = files.map(({ file_id, name, state, failed_reason }) => ({
    file_id,
    name,
    state,
    failed_reason,
  }));
  return [
    ...referenceOf(`browser_session ${sessionId}`, session, [
      'state',
      'goal',
      'end_reason',
      'step_count',
      'blocked_count',
      'task',
    ]),
    ...referenceOf('The scene that it recorded', scene),
    ...(scene === null ? [] : referenceOf('Its pictures and videos', { pictures })),
  ];
}
