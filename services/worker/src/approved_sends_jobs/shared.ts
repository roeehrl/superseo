/** What the routes of an approved item share. Chapter 19 sections 7 and 8, chapter 21 sections 4, 8 and 9. */

import { actOf, follow } from '@superseo/api/domain/release/desk';
import { launchesNotMade, releaseFollowers } from '@superseo/api/domain/tasks_drafts/let-go';
import { raiseTask } from '@superseo/api/machines';
import { replyDays } from '@superseo/api/placements';
import type { ApprovalRow } from '@superseo/api/release';
import type { TextPayload } from '@superseo/api/releases';
import type { TaskKind } from '@superseo/api-contract/manifest/task-kinds';
import type { FileStore, PortCall } from '@superseo/api-contract/ports';
import { ConnectorError } from '@superseo/connectors';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { deskFor, markRefused, type WriteContext } from '../api.ts';
import type { JobContext } from '../context.ts';
import { type Placed, recordSent } from '../sending/index.ts';

export type { TextPayload };

const day = 86_400_000;

/** What no provider takes, or what no longer may go out. The sender hands the task to a person with these words. */
export const cannot = (provider: string, words: string): ConnectorError =>
  new ConnectorError('invalid', words, { provider });

/** The names of the networks as a sentence has them. */
const names: Readonly<Record<string, string>> = {
  bluesky: 'Bluesky',
  mastodon: 'Mastodon',
  threads: 'Threads',
  x: 'X',
  linkedin: 'LinkedIn',
  dev_to: 'dev.to',
  youtube: 'YouTube',
  github: 'GitHub',
  app_store: 'the App Store',
  google_play: 'Google Play',
  chrome_web_store: 'the Chrome Web Store',
};
export const networkName = (network: string): string => names[network] ?? network.replaceAll('_', ' ');

export interface Picture {
  readonly asset_id: string;
  readonly kind: string;
  readonly store_size: string | null;
  readonly name: string;
  readonly is_ai_made: boolean;
  readonly width: number | null;
  readonly height: number | null;
  readonly video_url: string | null;
  readonly file: {
    readonly key: string;
    readonly name: string;
    readonly content_type: string;
    readonly size_bytes: number;
  } | null;
}

/** The assets of a payload in its order, with where their bytes are. */
export async function picturesOf(ctx: WriteContext, ids: readonly string[]): Promise<Picture[]> {
  if (ids.length === 0) return [];
  const rows = await ctx.trx
    .selectFrom('assets as a')
    .leftJoin('files as f', (join) => join.onRef('f.org_id', '=', 'a.org_id').onRef('f.id', '=', 'a.file_id'))
    .select([
      'a.id',
      'a.kind',
      'a.store_size',
      'a.name',
      'a.ai_made_or_edited',
      'a.width_px',
      'a.height_px',
      'a.video_url',
      'f.r2_key',
      'f.name as file_name',
      'f.content_type',
      'f.size_bytes',
      'f.state',
    ])
    .where('a.org_id', '=', ctx.orgId)
    .where('a.id', 'in', [...ids])
    .execute();
  return ids.flatMap((id) => {
    const row = rows.find((one) => one.id === id);
    if (row === undefined) return [];
    const { r2_key: key, file_name, content_type, size_bytes } = row;
    const isThere = row.state === 'ready' && key !== null && file_name !== null && content_type !== null;
    return {
      asset_id: id,
      kind: row.kind,
      store_size: row.store_size,
      name: row.name,
      is_ai_made: row.ai_made_or_edited,
      width: row.width_px,
      height: row.height_px,
      video_url: row.video_url,
      file: isThere ? { key, name: file_name, content_type, size_bytes: Number(size_bytes) } : null,
    };
  });
}

export async function openFile(files: FileStore, { file, name }: Picture, provider: string) {
  const found = file === null ? null : await files.get(file.key);
  if (file === null || found === null)
    throw cannot(provider, `The file of ${name || 'a picture'} is not there`);
  return { ...file, body: found.body };
}

export async function bytesOf(files: FileStore, picture: Picture, provider: string): Promise<Buffer> {
  const pieces: Uint8Array[] = [];
  for await (const piece of (await openFile(files, picture, provider)).body) pieces.push(piece);
  return Buffer.concat(pieces);
}

/** The product's row in a directory, a registry or a list, by the kind of the task (12 section 5.4). */
const listingKinds: Readonly<Record<string, string>> = {
  'oss.list_submission': 'curated_list',
  'oss.registry_listing': 'registry',
  'answers.agent_directory_submission': 'assistant_directory',
  'communities.directory_submission': 'directory',
};

/** What was posted, and when: the provider's own time, for an item that is found there afterwards. */
export type Posted = Omit<Placed, 'parent_placement_id'> & { readonly posted_at?: Date | null };

/**
 * The placement of an item, and what follows from it as from a post that a person records: the conversation is
 * answered, the thread under it is read for 14 days, and what waited for a launch goes on.
 */
export async function recordPost(
  ctx: WriteContext,
  row: ApprovalRow,
  { posted_at = null, ...placed }: Posted,
): Promise<string> {
  const { trx, orgId, now } = ctx;
  // The clock of a provider may be ahead of ours.
  const at = posted_at !== null && posted_at < now ? posted_at : now;
  const desk = actOf(ctx.port);
  const task =
    row.task_id === null
      ? undefined
      : await trx
          .selectFrom('tasks as t')
          .leftJoin('opportunities as o', (join) =>
            join.onRef('o.org_id', '=', 't.org_id').onRef('o.id', '=', 't.opportunity_id'),
          )
          .select(['t.kind', 't.opportunity_id', 'o.origin', 'o.placement_id'])
          .where('t.org_id', '=', orgId)
          .where('t.id', '=', row.task_id)
          .executeTakeFirst();
  const id = await recordSent(ctx, row, {
    ...placed,
    parent_placement_id: task?.origin === 'reply' ? task.placement_id : null,
  });
  if (at < now) {
    // The limits of a place count it on the day it was posted. The looks at it count from now on (21 section 9).
    await trx
      .updateTable('placements')
      .set({ posted_at: at })
      .where('org_id', '=', orgId)
      .where('id', '=', id)
      .where('approval_id', '=', row.id)
      .execute();
  }
  if (placed.is_shared_url !== true) {
    await trx
      .updateTable('placements')
      .set({ replies_until: new Date(at.getTime() + replyDays * day) })
      .where('org_id', '=', orgId)
      .where('id', '=', id)
      .where('replies_until', 'is', null)
      .execute();
  }
  const { product_id, venue_id } = row;
  if (product_id === null || venue_id === null) return id;
  const kind = listingKinds[task?.kind ?? ''];
  if (kind !== undefined) {
    await trx
      .insertInto('venue_listings')
      .values({ org_id: orgId, product_id, venue_id, kind })
      .onConflict((oc) => oc.columns(['org_id', 'product_id', 'venue_id']).doNothing())
      .execute();
    const listing = await trx
      .selectFrom('venue_listings')
      .select('id')
      .where('org_id', '=', orgId)
      .where('product_id', '=', product_id)
      .where('venue_id', '=', venue_id)
      .executeTakeFirstOrThrow();
    // A curated list allows one PR per list and never resubmits a declined entry automatically (12 §5.4).
    const allowedFrom = kind === 'curated_list' ? (['absent'] as const) : (['absent', 'rejected'] as const);
    await follow(desk, 'venue_listings', listing.id, { from: allowedFrom, to: 'submitted' });
  }
  if (task?.opportunity_id != null) {
    await follow(desk, 'opportunities', task.opportunity_id, {
      from: ['queued'],
      to: 'answered',
      event: 'opportunity.answered',
    });
  }
  await releaseFollowers(
    desk,
    row.task_id === null ? await launchesNotMade(desk, { product_id, venue_id }) : [row.task_id],
  );
  await trx
    .updateTable('product_venues')
    .set({ last_activity_at: sql<Date>`greatest(last_activity_at, ${at}::timestamptz)` })
    .where('org_id', '=', orgId)
    .where('product_id', '=', product_id)
    .where('venue_id', '=', venue_id)
    .execute();
  return id;
}

/** The kind of the task that asks a person about an item which has none of its own. */
export const kindFor = ({
  mailbox_id,
  record_kind,
}: Pick<ApprovalRow, 'mailbox_id' | 'record_kind'>): TaskKind =>
  mailbox_id !== null
    ? 'outreach.unsorted'
    : record_kind === 'store_experiment'
      ? 'stores.listing_experiment'
      : 'communities.venue_review';

/** How a person answers an item that nobody knows the end of. `approved_sends_jobs/doubt.ts` hears it. */
export const howToAnswer =
  'If it is there, record its address, or mark the task as done. If it is not, skip the task: then it can be asked for again.';

/**
 * The words on an item that may be at its provider. It stays marked as sending, so that it is never sent blindly,
 * and `approval.get` and the task say what is not known.
 */
export async function sayUnknown(
  { trx, clock }: PortCall<Trx>,
  { org_id, id }: Pick<ApprovalRow, 'id' | 'org_id'>,
  reason: string,
): Promise<void> {
  await trx
    .updateTable('approvals')
    .set({ refused_at: clock.now(), refused_reason: reason })
    .where('org_id', '=', org_id)
    .where('id', '=', id)
    .where('state', '=', 'approved')
    .where('sending_since', 'is not', null)
    // The first time counts: what a person says of it is newer than that.
    .where('refused_at', 'is', null)
    .execute();
}

/**
 * Hands an item that did not leave to a person, under "Would move faster with you". It may be sent again until its
 * `use_by`. `keepsMark`: it may be at the provider, so it stays marked as sending and is never sent blindly.
 */
export async function handBack(
  ctx: JobContext,
  row: Pick<ApprovalRow, 'id' | 'org_id'>,
  why: string,
  { keepsMark = false }: { readonly keepsMark?: boolean } = {},
): Promise<void> {
  const { ports, hard } = ctx;
  const reason = keepsMark ? `${why} ${howToAnswer}` : why;
  await ctx.inOrg(row.org_id, async (call) => {
    const desk = deskFor(call, ports.machines, hard);
    const now = await desk.trx
      .selectFrom('approvals')
      .selectAll()
      .where('org_id', '=', row.org_id)
      .where('id', '=', row.id)
      .forUpdate()
      .executeTakeFirst();
    if (now?.state !== 'approved') return;
    if (keepsMark) await sayUnknown(call, row, reason);
    else await markRefused(desk, row.id, reason);
    const task =
      now.task_id === null
        ? undefined
        : await desk.trx
            .selectFrom('tasks')
            .select('state')
            .where('org_id', '=', row.org_id)
            .where('id', '=', now.task_id)
            .forUpdate()
            .executeTakeFirst();
    if (now.task_id !== null) {
      if (task?.state !== 'sending') return;
      await desk.transition({
        table: 'tasks',
        id: now.task_id,
        from: ['sending'],
        to: 'needs_person',
        event: 'task.send_refused',
        set: { queue_group: 'unblock', reason },
      });
      return;
    }
    if (now.product_id === null) return;
    await raiseTask(call, {
      product_id: now.product_id,
      campaign_id: now.campaign_id,
      kind: kindFor(now),
      title: 'Something you approved did not leave',
      reason,
      record: { kind: 'approval', id: now.id },
    });
  });
}
