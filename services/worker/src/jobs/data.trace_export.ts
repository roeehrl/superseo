/**
 * Exports a run's trace: into the file that `run.trace_export` listed for it, or, where it listed none, to
 * the organization's own trace store. Chapter 03 section 8, chapter 27 section 22.
 */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { z } from 'zod';
import type { JobContext } from '../context.ts';
import { defineJob, GiveUpError, later } from '../define.ts';
import { failFile, placeOf, storeFile } from '../export/file.ts';
import { type Carries, readTrace } from '../export/trace.ts';

const waitingFile = (trx: Trx, orgId: string, runId: string) =>
  trx
    .selectFrom('files')
    .select(['id', 'r2_key', 'content_type'])
    .where('org_id', '=', orgId)
    .where('kind', '=', 'trace')
    .where('run_id', '=', runId)
    .where('state', '=', 'preparing')
    .orderBy('created_at')
    .executeTakeFirst();

/** `Name: value`, or a value alone, which goes into `Authorization`. */
function headerOf(text: string): Record<string, string> {
  const named = /^([A-Za-z0-9-]+):\s*(.+)$/.exec(text.trim());
  const [name, value] = named === null ? ['authorization', text.trim()] : [named[1], named[2]];
  if (name === undefined || value === undefined || value === '' || /[\r\n]/.test(value)) {
    throw new GiveUpError('The header of the trace store cannot be sent');
  }
  return { [name.toLowerCase()]: value };
}

async function destinationOf(ctx: JobContext, call: PortCall<Trx>, orgId: string) {
  const row = await call.trx
    .selectFrom('trace_destinations as d')
    .leftJoin('connection_secrets as s', (join) =>
      join.onRef('s.org_id', '=', 'd.org_id').onRef('s.id', '=', 'd.header_secret_id'),
    )
    .select(['d.url', 'd.carries', 'd.header_secret_id', 's.ciphertext'])
    .where('d.org_id', '=', orgId)
    .executeTakeFirst();
  if (row === undefined) return null;
  const { url, carries, header_secret_id: id, ciphertext } = row;
  if (id === null) return { url, carries: carries as Carries, headers: {} };
  if (ciphertext === null) throw new GiveUpError('The header of the trace store is gone');
  const header = await ctx.ports.secrets.open(call, { table: 'connection_secrets', id }, ciphertext);
  return { url, carries: carries as Carries, headers: headerOf(header.toString('utf8')) };
}

export default defineJob({
  kind: 'data.trace_export',
  payload: z.object({ org_id: z.uuid(), run_id: z.uuid() }),
  async run(ctx, { org_id: orgId, run_id: runId }) {
    const { file, target, trace } = await ctx.inOrg(orgId, async (call) => {
      const file = await waitingFile(call.trx, orgId, runId);
      const target = file === undefined ? await destinationOf(ctx, call, orgId) : null;
      const carries = target?.carries ?? 'content';
      const trace = await readTrace(call.trx, { orgId, runId, carries, now: ctx.now });
      return { file, target, trace };
    });
    if (trace === null) throw new GiveUpError('There is no such run');
    if (file !== undefined) {
      await storeFile(ctx, placeOf(ctx, orgId), file, new TextEncoder().encode(trace));
      return;
    }
    // Its destination was taken away since it was asked for.
    if (target === null) return;
    const { code } = await ctx.sender.post({
      url: target.url,
      headers: {
        ...target.headers,
        'content-type': 'application/json',
        'idempotency-key': `trace-export-${runId}`,
      },
      body: trace,
    });
    if (code === 429) {
      return later(new Date(ctx.clock.now().getTime() + 10 * 60_000), 'The trace store asked to wait');
    }
    if (code === null) throw new Error('The trace store did not answer');
    if (code < 200 || code > 299) throw new Error(`The trace store answered ${code}`);
    return undefined;
  },
  async gaveUp(ctx, { org_id: orgId, run_id: runId }, error) {
    const file = await ctx.inOrg(orgId, ({ trx }) => waitingFile(trx, orgId, runId));
    if (file === undefined) return;
    const reason = error instanceof GiveUpError ? error.message : 'The trace could not be stored. Try again';
    await failFile(ctx, placeOf(ctx, orgId), file.id, reason);
  },
});
