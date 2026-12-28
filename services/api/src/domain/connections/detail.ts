/** The rest of `connection.get`: what was granted, what works, and the work that waits or goes on. */
import { isProviderKey, provider } from '@superseo/api-contract/manifest/providers';
import { z } from 'zod';
import { actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { readRunway, type StoredStream } from '../runway/index.ts';
import { adapters, givesOf, limitsOf } from './adapters.ts';
import { changesOf } from './changes.ts';
import { type ConnectionRow, providerName, showConnection } from './record.ts';

const capabilitiesSchema = z.record(
  z.string(),
  z.object({ state: z.enum(['works', 'refused']), reason: z.string().optional() }),
);
export const grantedSchema = z.array(
  z.object({ ref: z.string(), name: z.string(), kind: z.string().optional() }),
);

/** Whether the stream stands still, or holds a part, until this connection works again. */
const waitsFor = (stream: StoredStream, connectionId: string): boolean => {
  const held = stream.held.map(({ move }) => move);
  return [...(stream.stopped ? [stream.move] : []), ...held].some(
    (move) => move?.record?.kind === 'connection' && move.record.id === connectionId,
  );
};

/** What stands still because of the connection, and what goes on beside it (18b section 3.1). */
async function workOf(ctx: ReadContext, row: ConnectionRow, steps: string) {
  const { orgId, productId } = ctx;
  const open = await ctx.trx
    .selectFrom('tasks')
    .select(['id', 'title', 'product_id', 'due_date', 'minutes', 'state', 'record_kind', 'record_id'])
    .where('org_id', '=', orgId)
    .where((eb) =>
      eb.or([
        eb.and([
          eb('record_kind', '=', 'connection'),
          eb('record_id', '=', row.id),
          eb('state', 'in', ['scheduled', 'preparing', 'needs_person', 'held']),
        ]),
        eb.and([
          eb('state', '=', 'held'),
          eb('account_id', 'in', (inner) =>
            inner
              .selectFrom('accounts')
              .select('id')
              .where('org_id', '=', orgId)
              .where('connection_id', '=', row.id)
              .where('removed_at', 'is', null),
          ),
        ]),
      ]),
    )
    .$if(productId !== null, (query) => query.where('product_id', '=', productId ?? ''))
    .orderBy('due_date')
    .orderBy('id')
    .execute();
  const repair = open.find((task) => task.record_id === row.id && task.state === 'needs_person');
  const { products } = await readRunway(ctx.trx, orgId, productId === null ? {} : { product_id: productId });
  const streams = products.flatMap(({ product_id, streams: held }) =>
    held.map((stream) => ({ product_id, stream })),
  );
  const show = ({ product_id, stream }: (typeof streams)[number]) => ({
    product_id,
    key: stream.key,
    name: stream.name,
    until: stream.until,
  });
  return {
    repair: repair === undefined ? null : { task_id: repair.id, minutes: repair.minutes, steps },
    waiting_tasks: open
      .filter(({ state }) => state === 'held')
      .map(({ id, title, product_id, due_date }) => ({ id, title, product_id, due_date })),
    waiting_streams: streams.filter(({ stream }) => waitsFor(stream, row.id)).map(show),
    running_streams: streams.filter(({ stream }) => !stream.stopped && !waitsFor(stream, row.id)).map(show),
  };
}

export async function showDetail(ctx: ReadContext, row: ConnectionRow) {
  if (!isProviderKey(row.provider)) throw new Error(`${row.provider} is not in the list of providers`);
  const key = row.provider;
  const adapter = (await adapters()).get(key);
  const shown = await showConnection(ctx, row);
  const capabilities = Object.entries(capabilitiesSchema.parse(row.capabilities));
  for (const [name, { state, reason }] of capabilities) {
    if (state === 'refused' && reason !== undefined) {
      ctx.outside({
        from: providerName(key),
        source: `connection:${row.id}:${name}`,
        read_at: row.last_checked_at ?? row.state_at,
        text: reason,
      });
    }
  }
  const credentials = await ctx.connectors.host.credentials(ctx.port, row.id);
  const named = await actorsOf(
    ctx,
    credentials.flatMap(({ membership_id, set_by }) => [{ by: membership_id }, { by: set_by }]),
  );
  return {
    ...shown,
    gives: givesOf(key),
    capabilities: capabilities.map(([name, { state }]) => ({ key: name, works: state === 'works' })),
    limits: limitsOf(key, adapter),
    granted: grantedSchema.parse(row.granted_resources).map(({ ref, name, kind }) => ({
      ref,
      name,
      kind: kind ?? null,
      // Nobody chose: the adapters read all that was granted.
      is_read: row.selected_resources.length === 0 || row.selected_resources.includes(ref),
    })),
    credentials: credentials.flatMap(({ slot, membership_id, set_by, ...facts }) =>
      slot === 'consent'
        ? []
        : [
            {
              slot,
              label: facts.label,
              member: named({ by: membership_id }),
              set_by: named({ by: set_by }),
              set_at: facts.set_at,
              expires_at: facts.expires_at,
              last_used_at: facts.last_used_at,
            },
          ],
    ),
    work: await workOf(ctx, row, provider(key).connect.steps),
    dated_changes: changesOf(ctx.now, key),
  };
}
