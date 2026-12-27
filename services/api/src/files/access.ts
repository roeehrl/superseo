/**
 * Who may read a file, the address it is given, and the log of the reading. The download route, `file.get`,
 * `file.list` and the tools of the connector all go through here. Chapter 24 sections 2, 10 and 13.
 */
import { mainRoleReaches } from '@superseo/api-contract/manifest/access';
import { refuse } from '@superseo/api-contract/ops';
import type { ApiCaller, FileStore } from '@superseo/api-contract/ports';
import type { Clock } from '@superseo/api-contract/primitives';
import type { Trx } from '@superseo/db';
import { callerKey, namedBy } from '../pipeline/who.ts';
import { addressSeconds } from './kept.ts';

/** What the functions of this folder work with. The context of a handler is one. */
export interface FileCall {
  /** With the caller set. */
  readonly trx: Trx;
  readonly caller: ApiCaller;
  readonly orgId: string;
  readonly clock: Clock;
  readonly files: FileStore;
  /** The operation that runs, or null for a download. */
  readonly operation: string | null;
}

/** A row of `files`, or a recording that is in the file store. */
export interface FoundFile {
  readonly source: 'file' | 'recording';
  readonly id: string;
  readonly name: string;
  readonly kind: 'export' | 'upload' | 'capture' | 'trace' | 'recording';
  readonly state: 'preparing' | 'ready' | 'failed' | 'deleted';
  readonly content_type: string;
  readonly size_bytes: number | null;
  readonly key: string;
  readonly product_id: string | null;
  /** The membership that made it. */
  readonly made_by: string | null;
  readonly expires_at: Date | null;
  readonly created_at: Date;
}

/** Null for a file that is in another organization, was deleted, or is on a runner. */
export async function findFile(call: Pick<FileCall, 'trx' | 'orgId'>, id: string): Promise<FoundFile | null> {
  const { trx, orgId } = call;
  const row = await trx
    .selectFrom('files')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('id', '=', id)
    .where('state', '<>', 'deleted')
    .executeTakeFirst();
  if (row !== undefined) {
    return {
      source: 'file',
      id: row.id,
      name: row.name,
      kind: row.kind as FoundFile['kind'],
      state: row.state as FoundFile['state'],
      content_type: row.content_type,
      size_bytes: row.size_bytes === null ? null : Number(row.size_bytes),
      key: row.r2_key,
      product_id: row.product_id,
      made_by: row.made_by,
      expires_at: row.expires_at,
      created_at: row.created_at,
    };
  }
  const recording = await trx
    .selectFrom('recordings')
    .innerJoin('browser_sessions', (join) =>
      join
        .onRef('browser_sessions.org_id', '=', 'recordings.org_id')
        .onRef('browser_sessions.id', '=', 'recordings.session_id'),
    )
    .select([
      'recordings.id',
      'recordings.state',
      'recordings.place',
      'recordings.file_key',
      'recordings.size_bytes',
      'recordings.kept_until',
      'recordings.created_at',
      'browser_sessions.product_id',
    ])
    .where('recordings.org_id', '=', orgId)
    .where('recordings.id', '=', id)
    .executeTakeFirst();
  // A runner's recording stays on its machine and is streamed from there.
  if (recording === undefined || recording.place !== 'cloud' || recording.file_key === null) return null;
  return {
    source: 'recording',
    id: recording.id,
    name: `recording-${recording.id}`,
    kind: 'recording',
    state: recording.state === 'stored' ? 'ready' : 'preparing',
    content_type: 'application/octet-stream',
    size_bytes: recording.size_bytes === null ? null : Number(recording.size_bytes),
    key: recording.file_key,
    product_id: recording.product_id,
    made_by: null,
    expires_at: recording.kept_until,
    created_at: recording.created_at,
  };
}

/** A role that is at least `lowest`. A platform agent and a job have their fixed operations instead. */
function reaches(caller: ApiCaller, lowest: 'viewer' | 'member' | 'admin'): boolean {
  if (caller.kind === 'platform_agent' || caller.kind === 'job') return true;
  if (caller.server !== 'main' || caller.role === null) return false;
  return mainRoleReaches(caller.role as Parameters<typeof mainRoleReaches>[0], lowest);
}

/**
 * The role a file takes. An export or a trace holds what an admin chose to take out (`org.export_start`,
 * `run.trace_export`), so it is an admin's, or the one's who made it. A recording is a member's
 * (`browser.recording_get`). An upload or a capture is anyone's of the organization.
 */
export function mayRead(
  caller: ApiCaller,
  file: Pick<FoundFile, 'kind' | 'made_by' | 'product_id'>,
): boolean {
  if (caller.kind === 'platform_agent') {
    return caller.productId === null || file.product_id === null || caller.productId === file.product_id;
  }
  if (file.kind === 'recording') return reaches(caller, 'member');
  if (file.kind === 'upload' || file.kind === 'capture') return reaches(caller, 'viewer');
  const own = 'membershipId' in caller && file.made_by !== null && caller.membershipId === file.made_by;
  return reaches(caller, own ? 'viewer' : 'admin');
}

/** The rows of `files` that the caller may read, for `file.list` to filter and page. */
export function readableFiles(call: Pick<FileCall, 'trx' | 'orgId' | 'caller'>) {
  const { trx, orgId, caller } = call;
  let query = trx.selectFrom('files').where('org_id', '=', orgId).where('state', '<>', 'deleted');
  if (caller.kind === 'platform_agent') {
    const { productId } = caller;
    if (productId !== null) {
      query = query.where((eb) => eb.or([eb('product_id', 'is', null), eb('product_id', '=', productId)]));
    }
    return query;
  }
  if (reaches(caller, 'admin')) return query;
  const own = 'membershipId' in caller ? caller.membershipId : null;
  return query.where((eb) =>
    eb.or([eb('kind', 'in', ['upload', 'capture']), ...(own === null ? [] : [eb('made_by', '=', own)])]),
  );
}

/** The file, for a caller who may read it now. Every other answer is a refusal. */
export async function fileFor(call: FileCall, id: string): Promise<FoundFile> {
  const file = await findFile(call, id);
  if (file === null) throw refuse.notFound('file');
  if (!mayRead(call.caller, file)) {
    if (call.caller.kind === 'platform_agent') throw refuse.scope();
    throw refuse.role(file.kind === 'recording' ? 'member' : 'admin');
  }
  if (file.expires_at !== null && file.expires_at <= call.clock.now()) {
    throw refuse.expired('This file is past the time it is kept for. Make it again.', { screen: 'Data' });
  }
  return file;
}

/** What the access log says of a reading, or null for a reading that it does not record (24 section 13). */
async function recorded(call: FileCall, file: FoundFile) {
  // Watching a recording is logged whoever watches.
  if (file.source === 'recording') {
    return { kind: 'recording', record_kind: 'recording', record_id: file.id, subject: file.name };
  }
  const { kind } = call.caller;
  if (kind !== 'person_agent' && kind !== 'platform_agent') return null;
  const mail = await call.trx
    .selectFrom('mail_messages')
    .select('thread_id')
    .where('org_id', '=', call.orgId)
    .where('body_file_id', '=', file.id)
    .executeTakeFirst();
  if (mail !== undefined) {
    return { kind: 'mail_thread', record_kind: 'mail_thread', record_id: mail.thread_id, subject: file.name };
  }
  const source = await call.trx
    .selectFrom('product_sources')
    .select('id')
    .where('org_id', '=', call.orgId)
    .where('file_id', '=', file.id)
    .executeTakeFirst();
  if (source === undefined) return null;
  return { kind: 'repository_file', record_kind: 'product_source', record_id: source.id, subject: file.name };
}

/** Writes the access log where this reading belongs in it. The transaction of the call must take writes. */
export async function logReading(call: FileCall, file: FoundFile): Promise<void> {
  const row = await recorded(call, file);
  if (row === null) return;
  await call.trx
    .insertInto('access_log')
    .values({ org_id: call.orgId, operation: call.operation, ...row, ...namedBy(call.caller) })
    .execute();
}

/**
 * A new short-lived address for a file that is ready, with the reading logged. It is made for this caller
 * after the check above, and names them in its signature. Null while the file is not ready.
 */
export async function downloadAddress(
  call: FileCall,
  file: FoundFile,
): Promise<{ link: string; expires_at: Date } | null> {
  if (file.state !== 'ready') return null;
  await logReading(call, file);
  const as = { name: file.name, lasts_seconds: addressSeconds, caller: callerKey(call.caller) };
  const link = await call.files.downloadLink(file.key, as);
  return { link, expires_at: new Date(call.clock.now().getTime() + addressSeconds * 1000) };
}
