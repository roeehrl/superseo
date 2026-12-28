/**
 * A change of the site that was seen live is told to the IndexNow engines by itself (09 sections 4 and 5.3, 19
 * section 9). `source.indexnow_submit` is the same by hand. A site whose key was never given out has no key file, so
 * the engines would take nothing from it: the audit asks for the file, and the first submission gives the key.
 */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { askIndexNow, sitesOf, toldLately, touchedBy } from './indexnow.ts';

interface Changed {
  readonly table: string;
  readonly to: string;
  readonly row: Readonly<Record<string, unknown>>;
}

export async function tellOfLive(call: PortCall<Trx>, { table, to, row }: Changed): Promise<void> {
  const { trx, orgId } = call;
  if (table !== 'placements' || to !== 'live' || row.route !== 'pull_request' || orgId === null) return;
  const at = { trx, orgId };
  const placement = await trx
    .selectFrom('placements')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('id', '=', String(row.id))
    .executeTakeFirstOrThrow();
  if (placement.product_id === null) return;
  const touched = await touchedBy(at, placement);
  if (touched.length === 0) return;
  const { sites } = await sitesOf(at, placement.product_id, touched, true);
  const now = call.clock.now();
  const today = now.toISOString().slice(0, 10);
  const task =
    placement.task_id === null
      ? undefined
      : await trx
          .selectFrom('tasks')
          .select('kind')
          .where('org_id', '=', orgId)
          .where('id', '=', placement.task_id)
          .executeTakeFirst();
  const annotationKind = task?.kind.includes('merge')
    ? 'pages_merged'
    : task?.kind.includes('refresh')
      ? 'page_refreshed'
      : 'page_live';
  await trx
    .insertInto('annotations')
    .values({
      org_id: orgId,
      product_id: placement.product_id,
      subject: touched[0] === undefined ? placement.url : String(touched[0]),
      kind: annotationKind,
      starts_on: today,
      ends_on: today,
      source: 'placement',
      note: placement.url,
      created_at: now,
    })
    .execute();
  const told = await toldLately(
    at,
    sites.flatMap(({ urls }) => urls),
    now,
  );
  const toSend = sites
    .filter(({ source }) => source.indexnow_key !== null)
    .map((site) => ({ ...site, urls: site.urls.filter((url) => !told.has(url)) }))
    .filter(({ urls }) => urls.length > 0);
  if (toSend.length === 0) return;
  await askIndexNow(at, placement, toSend, now);
  await call.enqueue({
    kind: 'send.indexnow',
    payload: { placement_id: placement.id },
    key: `send.indexnow:${placement.id}`,
  });
}
