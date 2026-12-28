/** The relationship graph: the product in the middle, what it is joined to, and how those are joined. */
import type { DiagramNodeRow } from '@superseo/api-contract/ops/main/product';
import { sql } from 'kysely';
import type { ReadContext } from '../../../context.ts';
import { nameOf } from '../../sources/index.ts';
import { type Asked, count, type Drawing, madeId } from './drawing.ts';
import { placesById } from './records.ts';

/** How many of one kind are drawn. The node that holds them says how many there are. */
const mostOfKind = 20;

interface Child {
  readonly id: string;
  readonly title: string;
  readonly detail?: string | null;
  readonly record: string | null;
  readonly url?: string | null;
  readonly holds?: number;
  readonly route?: DiagramNodeRow['route'];
  readonly text_tier?: DiagramNodeRow['text_tier'];
}

const wayWords: Readonly<Record<string, string>> = {
  yes: 'Names the product',
  no: 'Does not name the product',
};
const stageWords = (stage: string): string =>
  stage.charAt(0).toUpperCase() + stage.slice(1).replaceAll('_', ' ');

export async function drawRelationships(
  ctx: ReadContext,
  { product }: Asked,
  drawing: Drawing,
): Promise<void> {
  const { trx, orgId } = ctx;
  drawing.node(
    { id: product.id, title: product.name, kind: 'platform', record: { kind: 'product', id: product.id } },
    { sources: [{ kind: 'product', id: product.id, name: product.name, url: null }] },
  );
  const ring = (
    key: string,
    words: readonly [string, string],
    kind: DiagramNodeRow['kind'],
    total: number,
    children: readonly Child[],
  ) => {
    if (total === 0) return;
    const id = madeId(product.id, 'relationships', key);
    const drawn = children.slice(0, mostOfKind);
    drawing.node({
      id,
      title: count(total, ...words),
      detail: total > drawn.length && key !== 'leads' ? `${drawn.length} of them are drawn` : null,
      kind,
      holds: total,
    });
    drawing.link(product.id, id);
    for (const child of drawn) {
      const { record, url = null, detail = null, title } = child;
      drawing.node(
        {
          id: child.id,
          title,
          detail,
          kind,
          holds: child.holds ?? null,
          route: child.route ?? null,
          text_tier: child.text_tier ?? null,
          record: record === null ? null : { kind: record, id: child.id },
        },
        { what: detail, sources: record === null ? [] : [{ kind: record, id: child.id, name: title, url }] },
      );
      drawing.link(id, child.id);
    }
  };

  const audiences = await trx
    .selectFrom('audiences')
    .select(['id', 'name', 'state'])
    .where('org_id', '=', orgId)
    .where('product_id', '=', product.id)
    .where('state', '<>', 'removed')
    .orderBy('created_at')
    .orderBy('id')
    .execute();
  ring(
    'audiences',
    ['audience', 'audiences'],
    'person',
    audiences.length,
    audiences.map(({ id, name, state }) => ({
      id,
      title: name,
      detail: state === 'proposed' ? 'Proposed' : null,
      record: 'audience',
    })),
  );

  const { rows: leads } = await sql<{ stage: string; n: number }>`
    select stage, count(*)::integer as n from leads
    where org_id = ${orgId} and product_id = ${product.id} group by stage
    order by array_position(array['found', 'qualified', 'in_sequence', 'replied', 'in_conversation', 'won',
      'closed'], stage)`.execute(trx);
  ring(
    'leads',
    ['lead', 'leads'],
    'person',
    leads.reduce((sum, { n }) => sum + n, 0),
    leads.map(({ stage, n }) => ({
      id: madeId(product.id, 'relationships', `leads ${stage}`),
      title: stageWords(stage),
      record: null,
      holds: n,
    })),
  );

  const venues = await trx
    .selectFrom('product_venues')
    .select(['venue_id', 'account_id', 'state', 'state_reason', 'fit_reason'])
    .where('org_id', '=', orgId)
    .where('product_id', '=', product.id)
    .where('state', '<>', 'closed')
    .orderBy(sql`fit desc nulls last`)
    .orderBy('id')
    .execute();
  const places = await placesById(
    ctx,
    venues.map(({ venue_id }) => venue_id),
  );
  ring(
    'places',
    ['place', 'places'],
    'outside',
    venues.length,
    venues.flatMap(({ venue_id, fit_reason }) => {
      const place = places.get(venue_id);
      if (place === undefined) return [];
      const { id, name, url, route, text_tier } = place;
      return [{ id, title: name, detail: fit_reason || null, record: 'venue', url, route, text_tier }];
    }),
  );

  const accountIds = venues.flatMap(({ account_id }) => (account_id === null ? [] : [account_id]));
  const accounts =
    accountIds.length === 0
      ? []
      : await trx
          .selectFrom('accounts')
          .select(['id', 'handle', 'label'])
          .where('org_id', '=', orgId)
          .where('id', 'in', accountIds)
          .where('removed_at', 'is', null)
          .orderBy('handle')
          .orderBy('id')
          .execute();
  ring(
    'accounts',
    ['account', 'accounts'],
    'person',
    accounts.length,
    accounts.map(({ id, handle, label }) => ({
      id,
      title: handle,
      detail: label || null,
      record: 'account',
    })),
  );
  for (const { venue_id, account_id } of venues) {
    if (account_id !== null) drawing.link(venue_id, account_id, { label: 'takes part as', dashed: true });
  }

  const cited = await trx
    .selectFrom('cited_sources')
    .select(['id', 'host', 'url', 'names_us', 'venue_id'])
    .select(sql<number>`(count(*) over ())::integer`.as('total'))
    .where('org_id', '=', orgId)
    .where('product_id', '=', product.id)
    .orderBy('created_at', 'desc')
    .orderBy('id')
    .limit(mostOfKind)
    .execute();
  ring(
    'cited',
    ['cited page', 'cited pages'],
    'outside',
    cited[0]?.total ?? 0,
    cited.map(({ id, host, url, names_us }) => ({
      id,
      title: host,
      detail: wayWords[names_us] ?? null,
      record: 'cited_source',
      url,
    })),
  );
  for (const { id, venue_id } of cited) {
    if (venue_id !== null) drawing.link(id, venue_id, { label: 'is at', dashed: true });
  }

  const sources = await trx
    .selectFrom('product_sources as s')
    .leftJoin('files as f', (join) => join.onRef('f.org_id', '=', 's.org_id').onRef('f.id', '=', 's.file_id'))
    .selectAll('s')
    .select('f.name as file_name')
    .where('s.org_id', '=', orgId)
    .where('s.product_id', '=', product.id)
    .where('s.removed_at', 'is', null)
    .orderBy('s.created_at')
    .orderBy('s.id')
    .execute();
  ring(
    'sources',
    ['source', 'sources'],
    'stored',
    sources.length,
    sources.map((source) => ({
      id: source.id,
      title: nameOf(source, source.file_name),
      detail: source.read_state === 'read' ? null : (source.read_error ?? 'Not read yet'),
      record: 'product_source',
      url: source.url,
    })),
  );
}
