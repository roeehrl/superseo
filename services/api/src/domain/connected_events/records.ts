/**
 * The record that a notice is about: how it stands now, and the page that shows it. The pages are those that
 * the emails and the pushes open (chapter 18b sections 6.0 and 6.8), so a notice leads to one place wherever
 * it is read.
 */
import { screenPath } from '@superseo/api-contract/ops';
import type { Notifications } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import type { ReadContext } from '../../context.ts';

export type NoticeRow = Selectable<Notifications>;

export interface NoticePage {
  readonly screen: string;
  readonly params: Record<string, string>;
  readonly path: string;
}

export interface NoticeRecord {
  readonly state: string | null;
  readonly page: NoticePage;
  /** The sentence of an insight, which the notice itself does not hold. */
  readonly sentence: string | null;
}

interface Found {
  readonly id: string;
  readonly state: string | null;
  readonly params: Record<string, string>;
  readonly screen?: string;
  readonly sentence?: string;
}

interface Place {
  readonly table: string;
  readonly screen: string;
  /** The parameter that takes the record's id. */
  readonly param?: string;
  /** The page has the product's key in its address. */
  readonly ofProduct?: true;
  readonly fixed?: Readonly<Record<string, string>>;
}

const places: Readonly<Record<string, Place>> = {
  standing_approval: { table: 'standing_approvals', screen: 'StandingApprovalDetail', param: 'standing' },
  approval: { table: 'approvals', screen: 'ApprovalDetail', param: 'approval' },
  mailbox: { table: 'mailboxes', screen: 'Mailboxes', param: 'mailbox' },
  sequence: { table: 'sequences', screen: 'SequenceDetail', param: 'sequence' },
  connection: { table: 'connections', screen: 'Connections', param: 'connection' },
  webhook: { table: 'webhooks', screen: 'Data', fixed: { part: 'webhooks' } },
  mail_thread: { table: 'mail_threads', screen: 'Inbox', param: 'thread' },
  plan_item: { table: 'plan_items', screen: 'ProductPlan', param: 'item', ofProduct: true },
  campaign: { table: 'campaigns', screen: 'Campaign', param: 'campaign', ofProduct: true },
  audience: { table: 'audiences', screen: 'Campaign', ofProduct: true },
  revision: { table: 'revisions', screen: 'Revision', param: 'revision' },
  org_lesson: { table: 'org_lessons', screen: 'Lessons', param: 'lesson' },
  prompt_set: { table: 'prompt_sets', screen: 'AnswerPrompt', ofProduct: true },
  product_profile: { table: 'product_profile', screen: 'ProductProfile', ofProduct: true },
  placement: { table: 'placements', screen: 'Placements', param: 'placement' },
  store_experiment: { table: 'store_experiments', screen: 'ProductStores', ofProduct: true },
};

type Read = (ctx: ReadContext, ids: readonly string[]) => Promise<readonly Found[]>;

/** The kinds whose page needs more than the record and its product. */
const readers: Readonly<Record<string, Read>> = {
  async product(ctx, ids) {
    const rows = await ctx.trx
      .selectFrom('products')
      .select(['id', 'state', 'key'])
      .where('org_id', '=', ctx.orgId)
      .where('id', 'in', ids)
      .execute();
    return rows.map(({ id, state, key }) => ({
      id,
      state,
      screen: 'ProductProfile',
      params: { product: key },
    }));
  },
  async handoff(ctx, ids) {
    const rows = await ctx.trx
      .selectFrom('handoffs')
      .select(['id', 'state', 'session_id'])
      .where('org_id', '=', ctx.orgId)
      .where('id', 'in', ids)
      .execute();
    return rows.map(({ id, state, session_id }) => ({
      id,
      state,
      screen: 'BrowserSession',
      params: { session: session_id },
    }));
  },
  /** A task by hand is its brief. One without a brief is a row of the queue on Today. */
  async task(ctx, ids) {
    const rows = await ctx.trx
      .selectFrom('tasks as t')
      .select(['t.id', 't.state'])
      .select((eb) =>
        eb
          .selectFrom('drafts as d')
          .select('d.id')
          .whereRef('d.org_id', '=', 't.org_id')
          .whereRef('d.task_id', '=', 't.id')
          .where('d.kind', '=', 'brief')
          .orderBy('d.created_at', 'desc')
          .limit(1)
          .as('brief'),
      )
      .where('t.org_id', '=', ctx.orgId)
      .where('t.id', 'in', ids)
      .execute();
    return rows.map(
      ({ id, state, brief }): Found =>
        brief === null
          ? { id, state, screen: 'Main', params: {} }
          : { id, state, screen: 'Brief', params: { draft: brief } },
    );
  },
  async insight(ctx, ids) {
    const rows = await ctx.trx
      .selectFrom('insights')
      .select(['id', 'state', 'sentence'])
      .where('org_id', '=', ctx.orgId)
      .where('id', 'in', ids)
      .execute();
    return rows.map(({ id, state, sentence }) => ({
      id,
      state,
      sentence,
      screen: 'Insights',
      params: { insight: id },
    }));
  },
  async budget(ctx, ids) {
    const rows = await ctx.trx
      .selectFrom('budgets')
      .select('id')
      .where('org_id', '=', ctx.orgId)
      .where('id', 'in', ids)
      .execute();
    return rows.map(({ id }) => ({ id, state: null, screen: 'Control', params: {} }));
  },
  async chat_thread(ctx, ids) {
    const rows = await ctx.trx
      .selectFrom('chat_threads')
      .select(['id', 'archived_at'])
      .where('org_id', '=', ctx.orgId)
      .where('id', 'in', ids)
      .execute();
    return rows.map(({ id, archived_at }) => ({
      id,
      state: archived_at === null ? 'open' : 'archived',
      screen: 'Chats',
      params: { thread: id },
    }));
  },
  async metric_source(ctx, ids) {
    const rows = await ctx.trx
      .selectFrom('metric_sources as r')
      .leftJoin('products as p', (join) =>
        join.onRef('p.org_id', '=', 'r.org_id').onRef('p.id', '=', 'r.product_id'),
      )
      .select(['r.id', 'r.state', 'p.key as product_key'])
      .where('r.org_id', '=', ctx.orgId)
      .where('r.id', 'in', ids)
      .execute();
    return rows.map(({ id, state, product_key }) => {
      const params: Record<string, string> = product_key === null ? {} : { product: product_key };
      return {
        id,
        state,
        screen: product_key === null ? 'Data' : 'ProductNumbers',
        params,
      };
    });
  },
};

async function readPlace(ctx: ReadContext, place: Place, ids: readonly string[]): Promise<readonly Found[]> {
  const { rows } = await sql<{ id: string; state: string; product_key: string | null }>`
    select r.id, r.state, p.key as product_key
    from ${sql.table(place.table)} r
    left join products p on p.org_id = r.org_id and p.id = ${
      place.ofProduct === true ? sql`r.product_id` : sql`null::uuid`
    }
    where r.org_id = ${ctx.orgId}::uuid and r.id = any(${[...ids]}::uuid[])`.execute(ctx.trx);
  return rows.map(({ id, state, product_key }) => ({
    id,
    state,
    params: {
      ...place.fixed,
      ...(product_key === null ? {} : { product: product_key }),
      ...(place.param === undefined ? {} : { [place.param]: id }),
    },
  }));
}

function pageOf(screen: string, params: Record<string, string>): NoticePage {
  const path = screenPath('main', screen, params);
  if (path === undefined) throw new Error(`The main app has no page ${screen} for ${Object.keys(params)}`);
  return { screen, params, path };
}

/**
 * Reads the records of some notices at once, and answers the one of each. Null: the record is gone. A pause
 * of all outbound work is a setting or a switch of the platform, which is there as long as the organization.
 */
export async function recordsOf(
  ctx: ReadContext,
  notices: readonly NoticeRow[],
): Promise<(notice: NoticeRow) => NoticeRecord | null> {
  const wanted = new Map<string, Set<string>>();
  for (const { event, record_kind, record_id } of notices) {
    if (event === 'pause.started') continue;
    wanted.set(record_kind, (wanted.get(record_kind) ?? new Set()).add(record_id));
  }
  const found = new Map<string, NoticeRecord>();
  for (const [kind, ids] of wanted) {
    const place = places[kind];
    const rows =
      place === undefined ? await readers[kind]?.(ctx, [...ids]) : await readPlace(ctx, place, [...ids]);
    for (const { id, state, params, screen = place?.screen ?? 'Main', sentence = null } of rows ?? []) {
      found.set(`${kind} ${id}`, { state, sentence, page: pageOf(screen, params) });
    }
  }
  return ({ event, record_kind, record_id }) => {
    if (event === 'pause.started') return { state: null, sentence: null, page: pageOf('Control', {}) };
    const record = found.get(`${record_kind} ${record_id}`) ?? null;
    // The end of a stream is moved on Today, where the product's streams are.
    if (record !== null && event === 'runway.low') {
      return { ...record, page: pageOf('Main', record.page.params) };
    }
    if (record !== null && event === 'search.manual_action') {
      return { ...record, page: pageOf('ProductSearch', record.page.params) };
    }
    return record;
  };
}
