/**
 * What was asked for, approved and sent after the backup: the restored database has the text and no request for it,
 * so nothing else says that it went out. Chapter 25 section 8. Every text that could still be asked for is built by
 * the code that asks, and looked up. One that is at its provider gets the request that is missing, closed at once,
 * so that its placement or its mail has what it left under. Where nobody can be asked, a person is told to look
 * before it is asked for.
 */
import { type Desk, follow } from '@superseo/api/domain/release/desk';
import { aboutItem } from '@superseo/api/domain/release/facts';
import { type ApprovalRow, insertRequest, itemColumns, storedItem } from '@superseo/api/domain/release/rows';
import { askAnswer } from '@superseo/api/leads';
import { raiseTask } from '@superseo/api/machines';
import { askNote, loadPlan, payloadOf } from '@superseo/api/outreach';
import { payloadHash, readPlace } from '@superseo/api/release';
import { buildTextPayload } from '@superseo/api/releases';
import { startPayloadOf, wayTo } from '@superseo/api/stores';
import { RefusedError } from '@superseo/api-contract/ops';
import type { ReleaseItem, ReleasePayload } from '@superseo/api-contract/ports';
import { sql } from 'kysely';
import { deskFor, type WriteContext } from '../api.ts';
import type { JobContext } from '../context.ts';
import { contextFor } from '../operation-context.ts';
import { kindFor } from './shared.ts';

type Of = 'text' | 'note' | 'answer' | 'experiment' | 'sequence';

/** Something that waits to be asked for, as far as the restored rows say. */
export interface Unasked {
  readonly of: Of;
  readonly org_id: string;
  /** Of the draft, the experiment or the sequence. */
  readonly id: string;
  readonly product_id: string;
  readonly campaign_id: string | null;
  readonly version_id: string | null;
  readonly thread_id: string | null;
  readonly mailbox_id: string | null;
  readonly title: string;
  /** It cannot have left before this. */
  readonly since: Date;
}

const operations = {
  text: 'approval.request',
  note: 'outreach.note_send',
  answer: 'thread.reply_send',
  experiment: 'store.experiment_start',
  sequence: 'outreach.sequence_start',
} as const satisfies Readonly<Record<Of, string>>;

/**
 * Every text, experiment and sequence without a request that is open. What `closedBecause` ended within a day was
 * looked up by its request, by this run or by the one before it.
 */
export async function findUnasked(
  ctx: JobContext,
  orgId: string,
  closedBecause: readonly string[],
): Promise<Unasked[]> {
  return ctx.inOrg(orgId, async ({ trx, clock }) => {
    const known = sql`(a.state in ('pending', 'approved') or (a.state = 'cancelled'
      and a.cancel_reason in (${sql.join([...closedBecause])})
      and a.cancelled_at > ${clock.now()}::timestamptz - interval '1 day'))`;
    const drafts = await sql<Unasked>`
      select case when d.mail_thread_id is not null and t.draft_id = d.id then 'answer'
          when d.lead_person_id is not null then 'note' else 'text' end as of,
        d.org_id, d.id, d.product_id, d.campaign_id, v.id as version_id, d.mail_thread_id as thread_id,
        coalesce(d.mailbox_id, t.mailbox_id) as mailbox_id, d.title, v.created_at as since
      from drafts d
        join venues n on n.id = d.venue_id
        join lateral (select w.id, w.created_at from draft_versions w
          where w.org_id = d.org_id and w.draft_id = d.id order by w.version desc limit 1) v on true
        left join mail_threads t on t.org_id = d.org_id and t.id = d.mail_thread_id
      where d.org_id = ${orgId} and d.kind = 'text' and d.state in ('drafting', 'flagged', 'ready')
        and coalesce(d.route, 'api') in ('api', 'browser')
        -- The text of a sequence goes with the sequence, and that of a variant with its experiment.
        and (n.network <> 'email' or d.lead_person_id is not null or t.draft_id = d.id)
        and not exists (select from store_experiments e where e.org_id = d.org_id
          and jsonb_path_exists(e.variants, '$[*].draft_id ? (@ == $id)', jsonb_build_object('id', d.id)))
        and not exists (select from approvals a join draft_versions w
          on w.org_id = a.org_id and w.id = a.draft_version_id
          where a.org_id = d.org_id and w.draft_id = d.id and ${known})
      order by v.created_at, d.id`.execute(trx);
    const records = await sql<Unasked>`
      select x.of, x.org_id, x.id, x.product_id, x.campaign_id, null as version_id, null as thread_id,
        x.mailbox_id, x.title, x.created_at as since
      from (
        select 'sequence' as of, s.org_id, s.id, s.product_id, s.campaign_id, s.mailbox_id, s.name as title, s.created_at
          from sequences s where s.org_id = ${orgId} and s.state = 'draft' and s.mailbox_id is not null
        union all
        select 'experiment', e.org_id, e.id, e.product_id, null, null, 'A listing experiment', e.created_at
          from store_experiments e where e.org_id = ${orgId} and e.state = 'planned' and e.store = 'app_store'
      ) x
      where not exists (select from approvals a where a.org_id = x.org_id and a.record_id = x.id and ${known})
      order by x.created_at, x.id`.execute(trx);
    return [...drafts.rows, ...records.rows];
  });
}

/** Takes back what the building of a request leaves behind: nothing is asked for here. */
class Undone extends Error {
  readonly item: ReleaseItem | null;
  constructor(item: ReleaseItem | null) {
    super('Nothing was asked for');
    this.item = item;
  }
}

async function textItem(own: WriteContext, { id, version_id }: Unasked): Promise<ReleaseItem | null> {
  const { trx, orgId } = own;
  const draft = await trx
    .selectFrom('drafts')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
  const place = await readPlace(trx, orgId, draft.venue_id);
  const route = draft.route ?? (draft.answers_url === null ? place?.post_route : place?.reply_route);
  // By hand, or as a pull request, which `send.pull_request` finds by its branch.
  if (version_id === null || (route !== 'api' && route !== 'browser')) return null;
  const { account_id, task_id, product_id, campaign_id, text_kind, venue_id } = draft;
  const wanted = { draft_version_id: version_id, venue_id, account_id, route, send_at: null } as const;
  const payload = await buildTextPayload(own, wanted);
  if ((payload.text ?? '').trim() === '' && !payload.fields) return null;
  return {
    payload,
    product_id,
    campaign_id,
    task_id,
    draft_version_id: version_id,
    record: payload.record,
    standing_kind: null,
    text_kind,
    venue_id,
    account_id,
    route,
  };
}

async function sequenceItem(own: WriteContext, { id }: Unasked): Promise<ReleaseItem | null> {
  const row = await own.trx
    .selectFrom('sequences')
    .selectAll()
    .where('org_id', '=', own.orgId)
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
  const payload = payloadOf(await loadPlan(own, row as never), own.now);
  if (payload === null) return null;
  const { product_id, campaign_id, mailbox_id } = row;
  return {
    payload,
    product_id,
    campaign_id,
    mailbox_id,
    record: { kind: 'sequence', id },
    standing_kind: null,
  };
}

async function experimentItem(own: WriteContext, { id, product_id }: Unasked): Promise<ReleaseItem | null> {
  const row = await own.trx
    .selectFrom('store_experiments')
    .selectAll()
    .where('org_id', '=', own.orgId)
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
  const { venue_id, ...way } = await wayTo(own, row);
  if (way.route !== 'api') return null;
  const payload = await startPayloadOf(own, row, { ...way, start_on: null });
  return {
    payload,
    product_id,
    record: { kind: 'store_experiment', id },
    standing_kind: null,
    venue_id,
    route: 'api',
  };
}

const builders: Readonly<Record<Of, (own: WriteContext, one: Unasked) => Promise<ReleaseItem | null>>> = {
  text: textItem,
  note: (own, { version_id }) => askNote(own, { draft_version_id: version_id ?? '' }),
  answer: (own, { thread_id }) => askAnswer(own, { thread_id: thread_id ?? '' }),
  sequence: sequenceItem,
  experiment: experimentItem,
};

export interface Built {
  readonly item: ReleaseItem;
  /** The form of a request, for the code that looks one up. */
  readonly row: ApprovalRow;
  /** It has the very words that would have left. A note got its opt-out link with the request that is lost. */
  readonly is_exact: boolean;
}

/**
 * The item as it would be asked for now. Null: it leaves in no way of the platform's. `refused`: it cannot be built
 * as things are, so it cannot be looked up either.
 */
export async function buildUnasked(ctx: JobContext, one: Unasked): Promise<Built | 'refused' | null> {
  let item: ReleaseItem | null = null;
  try {
    await ctx.inOrg(one.org_id, async (call) => {
      throw new Undone(await builders[one.of](contextFor(call, ctx), one));
    });
  } catch (error) {
    if (error instanceof RefusedError) return 'refused';
    if (!(error instanceof Undone)) throw error;
    item = error.item;
  }
  if (item === null) return null;
  const built = item;
  return ctx.inOrg(one.org_id, async (call) => {
    const written = await call.trx
      .selectFrom('draft_versions')
      .select('body')
      .where('org_id', '=', one.org_id)
      .where('id', '=', one.version_id)
      .executeTakeFirst();
    const columns = itemColumns(
      deskFor(call, ctx.ports.machines, ctx.hard),
      aboutItem(built),
      payloadHash(built.payload as ReleasePayload),
      operations[one.of],
    );
    const row = {
      ...columns,
      id: ctx.ids.next(),
      kind: 'item',
      state: 'pending',
      payload: built.payload,
      created_at: one.since,
    } as unknown as ApprovalRow;
    const is_exact = one.of !== 'note' || (built.payload as { body?: unknown }).body === written?.body;
    return { item: built, row, is_exact };
  });
}

/** The request that was lost with the backup, for what turned out to have left under it. No person is told of it. */
export async function insertLost(desk: Desk, one: Unasked, item: ReleaseItem): Promise<ApprovalRow> {
  if (one.thread_id !== null && one.of === 'answer') {
    await follow(desk, 'mail_threads', one.thread_id, {
      from: ['needs_answer', 'handled'],
      to: 'answer_waiting',
    });
  }
  if (one.of === 'experiment') {
    await follow(desk, 'store_experiments', one.id, { from: ['planned'], to: 'waiting_release' });
  }
  return insertRequest(desk, {
    item: storedItem(item),
    hash: payloadHash(item.payload as ReleasePayload),
    wait: { because: 'no_standing' },
    told: false,
    operation: operations[one.of],
  });
}

/** Nobody can say whether it left. It waits for a person's yes in any case, who looks before giving it. */
export async function askToLook(ctx: JobContext, one: Unasked, words: string): Promise<void> {
  const kind = {
    text: 'draft',
    note: 'draft',
    answer: 'draft',
    sequence: 'sequence',
    experiment: 'store_experiment',
  };
  await ctx.inOrg(one.org_id, (call) =>
    raiseTask(call, {
      product_id: one.product_id,
      campaign_id: one.campaign_id,
      kind: kindFor({ mailbox_id: one.mailbox_id, record_kind: kind[one.of] }),
      title: `Look whether this went out already: ${one.title || 'a text'}`.slice(0, 200),
      reason: words,
      record: { kind: kind[one.of], id: one.id },
    }),
  );
}
