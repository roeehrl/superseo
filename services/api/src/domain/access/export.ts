/** `audit.export`: a file of the platform with a range of its own audit log. Chapter 24 section 13. */
import { refuse } from '@superseo/api-contract/ops';
import { json } from '@superseo/db';
import type { WriteContext } from '../../context.ts';
import { countRows } from './audit.ts';

type Format = 'csv' | 'json';
const contentTypes: Readonly<Record<Format, string>> = { csv: 'text/csv', json: 'application/json' };
const day = 86_400_000;

/** `audit-log-2027-01-01-to-2027-01-12.csv`. An end that was left open is not in the name. */
const nameOf = (format: Format, from: string | null, to: string | null): string =>
  `${['audit-log', ...(from === null ? [] : [from]), ...(to === null ? [] : ['to', to])].join('-')}.${format}`;

/** The row says what the file holds. The job `data.export` makes it, and says for how long it is kept. */
export async function startAuditExport(
  ctx: WriteContext,
  asked: { from?: string | undefined; to?: string | undefined; format: Format },
) {
  const { format } = asked;
  const [from, to] = [asked.from ?? null, asked.to ?? null];
  if (from !== null && to !== null && from > to) {
    throw refuse.invalid('to', 'The last day is not before the first.');
  }
  const { total: row_count } = await countRows(ctx, {
    ...(from === null ? {} : { from: `${from}T00:00:00.000Z` }),
    ...(to === null ? {} : { to: new Date(Date.parse(to) + day).toISOString() }),
  });
  const file_id = ctx.ids.next();
  const name = nameOf(format, from, to);
  await ctx.trx
    .insertInto('files')
    .values({
      id: file_id,
      org_id: null,
      kind: 'export',
      name,
      r2_key: `platform/export/${file_id}`,
      content_type: contentTypes[format],
      holds: json({ records: ['audit_log'], from, to }) as never,
      made_by_identity_id: ctx.who.identity_id,
      made_via_login_id: ctx.who.login_id,
    })
    .execute();
  await ctx.created({ table: 'files', id: file_id, state: 'preparing' });
  ctx.record({ kind: 'file', id: file_id, name });
  ctx.audit({ details: { from, to, format, row_count } });
  await ctx.enqueue({ kind: 'data.export', payload: { file_id }, key: `data.export:${file_id}` });
  return {
    file_id,
    name,
    format,
    state: 'preparing' as const,
    from,
    to,
    row_count,
    path: `/v1/files/${file_id}`,
  };
}
