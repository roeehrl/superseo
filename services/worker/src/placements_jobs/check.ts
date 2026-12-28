/**
 * The live check of one placement. Chapter 13 sections 5.9 and 8, chapter 21 section 9. The look is made outside
 * every transaction (`look.ts`), and what it means is written here in one.
 */

import { askForReading } from '@superseo/api/domain/placements/change-account';
import { actOf, follow } from '@superseo/api/domain/release/desk';
import { readAddress } from '@superseo/api/domain/venues/conversation';
import { raiseTask } from '@superseo/api/machines';
import { askForLook, findAccount, findPlacement, holdTasks, recordRemoval } from '@superseo/api/placements';
import type { TaskKind } from '@superseo/api-contract/manifest/task-kinds';
import { type JsonArray, json } from '@superseo/db';
import { sql } from 'kysely';
import { z } from 'zod';
import type { WriteContext } from '../api.ts';
import { networkName } from '../approved_sends_jobs/shared.ts';
import type { JobContext } from '../context.ts';
import type { Later } from '../define.ts';
import { ensureSearchIndexedDue } from '../mechanism_checks.ts';
import { contextFor } from '../operation-context.ts';
import { readPage } from '../reading/page.ts';
import { isLater } from '../reading/session.ts';
import { keepCapture } from './capture.ts';
import { type Look, lookFor, type ToLookFor } from './look.ts';
import { readerFor } from './networks.ts';
import { reactionsOf, writeNumbers } from './numbers.ts';
import { type PullRequestLook, pullRequestLook } from './pull-request.ts';
import { distanceFrom, type Said } from './text.ts';

export interface PlacementOf {
  readonly org_id: string;
  readonly placement_id: string;
}
type Placement = Awaited<ReturnType<typeof findPlacement>>;

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
/** "Four checks over 48 hours never find it" (13 section 5.9). */
const missesMost = 4;
const lookedForMs = 48 * hour;
/** The queue is not on time to the minute, so a day is a little less than one. */
const dayApartMs = day - 10 * minute;
/** The last of a run that was cut off may have been written already. */
const sameRunMs = 15 * minute;
const checksKept = 200;

/** What a version says: its body, or the words of its fields. */
function saidIn(version: { readonly body: string | null; readonly fields: unknown }): Said | null {
  if (version.body !== null && version.body.trim() !== '') return { text: version.body, fields: [] };
  const fields = Object.values((version.fields ?? {}) as Record<string, unknown>).filter(
    (value): value is string => typeof value === 'string' && value.trim() !== '',
  );
  return fields.length === 0 ? null : { text: fields.join('\n'), fields };
}

async function versionsOf({ trx, orgId }: Pick<WriteContext, 'trx' | 'orgId'>, row: Placement) {
  if (row.draft_version_id === null) return { approved: null, suggestions: [] };
  const own = await trx
    .selectFrom('draft_versions')
    .select(['draft_id', 'version', 'body', 'fields'])
    .where('org_id', '=', orgId)
    .where('id', '=', row.draft_version_id)
    .executeTakeFirst();
  if (own === undefined) return { approved: null, suggestions: [] };
  const written = await trx
    .selectFrom('draft_versions')
    .select(['body', 'fields'])
    .where('org_id', '=', orgId)
    .where('draft_id', '=', own.draft_id)
    .where('version', '<=', own.version)
    // A coding agent's version counts as an agent's (23 section 3).
    .where('author_kind', '!=', 'person')
    .execute();
  return { approved: saidIn(own), suggestions: written.flatMap((one) => saidIn(one)?.text ?? []) };
}

const lookedForOf = (row: Placement, said: Said | null): ToLookFor => ({
  url: row.url,
  provider_ref: row.provider_ref,
  is_shared_url: row.is_shared_url,
  product_id: row.product_id,
  venue_id: row.venue_id,
  handle: row.account_handle,
  said,
  seen_as: row.live_text,
  may_differ: row.route === 'by_hand' && row.state !== 'live' && row.live_text === null,
  link:
    row.link_url === null || row.link_tag === null || row.link_form === 'store_token'
      ? null
      : { url: row.link_url, tag: row.link_tag },
});

/** It opened in another community than the one that the task named, as after somebody moved it. */
function isElsewhere({ venue_community }: Placement, url: string | null): boolean {
  if (url === null || venue_community === null) return false;
  try {
    const { community } = readAddress(url);
    return community !== null && community.toLowerCase() !== venue_community.toLowerCase();
  } catch {
    return false;
  }
}

/** Null: it opens, or nobody could say. */
async function deadLink(ctx: JobContext, org_id: string, url: string): Promise<string | null> {
  const page = await readPage(ctx, { org_id, url });
  if (isLater(page) || page.ok) return null;
  return page.reason === 'not_found' ? 'Its link leads to a page that is not there' : null;
}

interface Written {
  readonly look: Look;
  readonly note: string | null;
  readonly capture_id: string | null;
  /** The approved text, and what an agent had suggested for it. */
  readonly approved: Said | null;
  readonly suggestions: readonly string[];
}

const append = (row: Placement, now: Date, look: Pick<Look, 'kind' | 'by'>, note: string | null) =>
  json(
    [
      ...(row.checks as JsonArray),
      { at: now.toISOString(), found: look.kind === 'seen', by: look.by, note },
    ].slice(-checksKept) as JsonArray,
  );

const update = (ctx: WriteContext, id: string, set: Readonly<Record<string, unknown>>) =>
  ctx.trx.updateTable('placements').set(set).where('org_id', '=', ctx.orgId).where('id', '=', id).execute();

/** The earlier of the next look by the timer and this one. */
const lookAgainAt = (row: Placement, at: Date): Date =>
  row.next_check_at !== null && row.next_check_at < at ? row.next_check_at : at;

async function wasSeen(ctx: WriteContext, row: Placement, written: Written): Promise<void> {
  const { look, note, approved, suggestions, capture_id } = written;
  if (look.kind !== 'seen') return;
  const { now } = ctx;
  const differs_from_approved = look.is_as_said === null ? null : !look.is_as_said;
  const isByHand = row.route === 'by_hand';
  const posted = look.text ?? (look.is_as_said === true ? (approved?.text ?? null) : null);
  const distance =
    isByHand && posted !== null && suggestions.length > 0
      ? Math.min(...suggestions.map((one) => distanceFrom(posted, one)))
      : null;
  const set = {
    last_checked_at: now,
    checks: append(row, now, look, note),
    live_text: look.text ?? row.live_text,
    differs_from_approved,
    missed_checks: 0,
    first_missed_at: null,
    ...(capture_id === null ? {} : { capture: capture_id }),
    ...(distance === null ? {} : { suggestion_distance: distance.toFixed(3) }),
  };
  const seen = {
    verified_by: look.by,
    live_verified_at: now,
    verified_by_member: null,
    verified_via_login_id: null,
  };
  if (row.state === 'live') {
    // "You said so, then it was seen": what the platform saw is worth more than what somebody said.
    await update(ctx, row.id, { ...(row.verified_by === 'person' ? seen : {}), ...set });
  } else {
    // The row of the machine names the supervisor and a member for what a check found, so it is the platform's step.
    await follow(actOf(ctx.port), 'placements', row.id, {
      from: ['recorded', 'not_found', 'removed'],
      to: 'live',
      set: { ...seen, ...set },
      event: 'placement.live',
    });
    if (row.pr_state !== null && row.product_id !== null) {
      await ensureSearchIndexedDue(ctx.port, {
        product_id: row.product_id,
        task_id: row.task_id,
        placement_id: row.id,
        live_verified_at: now,
      });
    }
  }
  // The suggestion went out unchanged where the place wants a person's own words (23 section 3).
  if (distance === 0 && row.suggestion_distance === null && row.account_id !== null) {
    await sql`
      update accounts set unchanged_suggestion_at = ${now}
      where org_id = ${ctx.orgId} and id = ${row.account_id} and exists (
        select from venues v left join org_venue_overrides o on o.org_id = ${ctx.orgId} and o.venue_id = v.id
        where v.id = ${row.venue_id} and 'assisted_draft' = any(array[v.text_tier, o.text_tier]))`.execute(
      ctx.trx,
    );
  }
  // Asked once: whoever posted it by hand knows what they wrote. What was cut out of a page can hold words of the
  // site, so it says that something differs and not that somebody edited it.
  const isEdit = differs_from_approved === true && !look.is_cut_out;
  if (isEdit && row.differs_from_approved !== true && !isByHand && row.product_id) {
    await raiseTask(ctx.port, {
      product_id: row.product_id,
      campaign_id: row.campaign_id,
      kind: 'communities.venue_review',
      title: `Did you edit the post on ${row.venue_name}?`,
      reason:
        'What stands there differs from what was approved. The placement is kept with the text as found. If it was not your edit, look at the post and at the account.',
      record: { kind: 'placement', id: row.id },
      minutes: 3,
    });
  }
}

/** Nobody could see it in 48 hours. The person says whether the address is right, and nothing is posted again. */
async function notFound(ctx: WriteContext, row: Placement, look: Look): Promise<void> {
  if (row.product_id !== null) {
    if (row.pr_state === 'merged') {
      await raiseTask(ctx.port, {
        product_id: row.product_id,
        campaign_id: row.campaign_id,
        kind: 'search.site_fix',
        title: `Was pull request ${row.pr_number} published?`,
        reason:
          'It was merged, and the site still does not show its change. Check whether the site was deployed or if the build failed.',
        record: { kind: 'placement', id: row.id },
        minutes: 5,
      });
    } else {
      await raiseTask(ctx.port, {
        product_id: row.product_id,
        campaign_id: row.campaign_id,
        kind: 'communities.standing_check',
        title: `Is this the address of your post on ${row.venue_name}?`,
        reason:
          look.kind === 'missed' && look.is_hidden
            ? 'Its author sees the post, and nobody else does: it is held or filtered. Nothing is posted again in its place.'
            : 'Four checks over 48 hours did not find it. If you can see the post and a stranger cannot, it is held or filtered. Nothing is posted again in its place.',
        record: { kind: 'placement', id: row.id },
        minutes: 5,
      });
    }
  }
  if (row.account_id === null) return;
  const account = await findAccount(ctx, row.account_id, true);
  if (account.removed_at !== null) return;
  await askForReading(ctx, account.id);
  if (look.kind !== 'missed' || !look.is_hidden) return;
  await holdTasks(ctx, account.id, 'removal');
  await askForLook(
    ctx,
    account,
    `Nobody but the account sees its post on ${row.venue_name}. Its tasks wait until you decide.`,
    row.product_id,
  );
}

async function wasMissed(ctx: WriteContext, row: Placement, { look, note, capture_id }: Written) {
  const { now } = ctx;
  const set = {
    last_checked_at: now,
    checks: append(row, now, look, note),
    ...(capture_id === null ? {} : { capture: capture_id }),
  };
  if (row.state === 'removed' || row.state === 'not_found') {
    await update(ctx, row.id, set);
    return;
  }
  const first_missed_at = row.first_missed_at ?? now;
  const missed_checks = row.missed_checks + 1;
  const counted = { ...set, missed_checks, first_missed_at };
  if (row.state === 'live') {
    if (now.getTime() - first_missed_at.getTime() < dayApartMs) {
      const again = lookAgainAt(row, new Date(first_missed_at.getTime() + day));
      await update(ctx, row.id, { ...counted, next_check_at: again });
      return;
    }
    await update(ctx, row.id, counted);
    await recordRemoval(ctx, {
      placement_id: row.id,
      reason: 'Two checks a day apart no longer found it.',
    });
    // It counts as gone on the day it was first seen gone.
    await update(ctx, row.id, { removed_at: first_missed_at });
    return;
  }
  const isOver = now.getTime() - row.created_at.getTime() >= lookedForMs;
  if (isOver && missed_checks >= missesMost) {
    await ctx.transition({
      table: 'placements',
      id: row.id,
      from: ['recorded'],
      to: 'not_found',
      set: counted,
    });
    await notFound(ctx, row, look);
    return;
  }
  // The four of the timer may have found the place closed, so the missing ones are made up day by day.
  await update(ctx, row.id, {
    ...counted,
    ...(isOver ? { next_check_at: lookAgainAt(row, new Date(now.getTime() + day)) } : {}),
  });
}

const unread = 'It could not be checked.';
const unreadMost = 4;
/** So many of the last looks said nothing, this one among them. */
function unreadInRow(row: Placement): number {
  const notes = z.array(z.looseObject({ note: z.string().nullish() })).parse(row.checks);
  const last = notes.findLastIndex(({ note }) => note?.startsWith(unread) !== true);
  return notes.length - last;
}

/** Asked once for a placement, whatever was answered: a person may not be able to say. */
async function askOnce(
  ctx: WriteContext,
  row: Placement,
  task: {
    readonly kind: TaskKind;
    readonly title: string;
    readonly reason: string;
    readonly minutes: number;
  },
): Promise<void> {
  if (row.product_id === null) return;
  const asked = await ctx.trx
    .selectFrom('tasks')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('record_kind', '=', 'placement')
    .where('record_id', '=', row.id)
    .where('kind', '=', task.kind)
    .limit(1)
    .executeTakeFirst();
  if (asked !== undefined) return;
  await raiseTask(ctx.port, {
    ...task,
    product_id: row.product_id,
    campaign_id: row.campaign_id,
    record: { kind: 'placement', id: row.id },
  });
}
const askWhetherSeen = (ctx: WriteContext, row: Placement): Promise<void> =>
  askOnce(ctx, row, {
    kind: 'communities.standing_check',
    title: `Can you see the post on ${row.venue_name}?`,
    reason:
      'The platform could not look at it from outside, so nobody has confirmed that it is there. Open the address and say what you see. Nothing is posted again in its place.',
    minutes: 3,
  });

/** Nobody could look: no miss is counted. What was begun goes on, and what nobody can see is a person's word. */
async function wasUnread(ctx: WriteContext, row: Placement, { look, note }: Written): Promise<void> {
  const { now } = ctx;
  const set = {
    last_checked_at: now,
    checks: append(row, now, look, `${unread} ${note ?? ''}`.trim()),
  };
  const isOver = row.state === 'recorded' && now.getTime() - row.created_at.getTime() >= lookedForMs;
  const isMissed = row.first_missed_at !== null && row.missed_checks > 0;
  if (!isOver && !(row.state === 'live' && isMissed)) {
    await update(ctx, row.id, set);
    return;
  }
  if (isOver && !isMissed && look.kind === 'unread' && look.is_closed === true) {
    if (row.route !== 'by_hand') {
      await update(ctx, row.id, set);
      await askWhetherSeen(ctx, row);
      return;
    }
    // "The person said so, and the screen says that is all we know" (13 section 5.9).
    await follow(actOf(ctx.port), 'placements', row.id, {
      from: ['recorded'],
      to: 'live',
      set: {
        ...set,
        verified_by: 'person',
        live_verified_at: now,
        verified_by_member: row.posted_by,
        verified_via_login_id: null,
      },
      event: 'placement.live',
    });
    return;
  }
  if (unreadInRow(row) >= unreadMost) {
    await update(ctx, row.id, set);
    await askWhetherSeen(ctx, row);
    return;
  }
  // The timer may have none left, or one in some weeks.
  await update(ctx, row.id, { ...set, next_check_at: lookAgainAt(row, new Date(now.getTime() + day)) });
}

/** The second look is due although the timer has none left, as for one that a person asked for. */
const isDone = (ctx: JobContext, row: Placement, now: Date): boolean =>
  ctx.attempt > 1 &&
  row.last_checked_at !== null &&
  now.getTime() - row.last_checked_at.getTime() < sameRunMs;

async function write(ctx: JobContext, { org_id, placement_id }: PlacementOf, written: Written) {
  const { look } = written;
  await ctx.inOrg(org_id, async (call) => {
    const at = contextFor(call, ctx);
    const row = await findPlacement(at, placement_id, true);
    if (isDone(ctx, row, at.now)) return;
    if (look.kind === 'seen') await wasSeen(at, row, written);
    else if (look.kind === 'missed') await wasMissed(at, row, written);
    else await wasUnread(at, row, written);
    // Whether it is live is counted from the placement itself. What the place counts under it is written.
    if (look.kind === 'seen') {
      await writeNumbers(
        call,
        { product_id: row.product_id, kind: 'placement.check_live', provider: 'network' },
        reactionsOf(row.id, look.numbers),
      );
    }
  });
}

const notYet = 'It is merged, and the site does not show it yet.';
/** Since the first look after the merge. */
function waitedFor(row: Placement, now: Date): number {
  const looks = z.array(z.looseObject({ at: z.string(), note: z.string().nullish() })).parse(row.checks);
  const first = looks.find(({ note }) => note?.startsWith(notYet) === true);
  return first === undefined ? 0 : now.getTime() - Date.parse(first.at);
}
const askWhetherPublished = (ctx: WriteContext, row: Placement): Promise<void> =>
  askOnce(ctx, row, {
    kind: 'search.site_fix',
    title: `Was pull request ${row.pr_number} published?`,
    reason:
      'It was merged two days ago, and the site still does not show its change. The build of the site may have failed. The platform goes on looking once a day.',
    minutes: 5,
  });

/** A change that its site does not show yet is waited for: the site may take hours, or days, to publish it. */
async function writePullRequest(
  ctx: JobContext,
  of: PlacementOf,
  { look, note }: PullRequestLook,
): Promise<void> {
  if (look !== null) {
    await write(ctx, of, { look, note, capture_id: null, approved: null, suggestions: [] });
    return;
  }
  await ctx.inOrg(of.org_id, async (call) => {
    const at = contextFor(call, ctx);
    const row = await findPlacement(at, of.placement_id, true);
    if (isDone(ctx, row, at.now)) return;
    const { now } = at;
    const waited = waitedFor(row, now);
    await update(at, row.id, {
      last_checked_at: now,
      checks: append(row, now, { kind: 'unread', by: 'listener' }, `${notYet} ${note}`),
      next_check_at: lookAgainAt(
        row,
        new Date(now.getTime() + (waited < 2 * hour ? 10 * minute : waited < 2 * day ? hour : day)),
      ),
    });
    if (waited >= 2 * day) await askWhetherPublished(at, row);
  });
}

export async function checkLive(ctx: JobContext, of: PlacementOf): Promise<Later | undefined> {
  const { org_id, placement_id } = of;
  const found = await ctx.inOrg(org_id, async (call) => {
    const { trx } = call;
    const at = contextFor(call, ctx);
    const known = await trx
      .selectFrom('placements')
      .select('id')
      .where('org_id', '=', org_id)
      .where('id', '=', placement_id)
      .executeTakeFirst();
    if (known === undefined) return null;
    const row = await findPlacement(at, placement_id);
    const reader = await readerFor(trx, org_id, row.venue_network, row.account_id);
    return { row, reader, ...(await versionsOf(at, row)) };
  });
  if (found === null) {
    ctx.log.info({ placement_id }, 'The placement is gone with its product');
    return undefined;
  }
  const { row, reader, approved, suggestions } = found;
  if (isDone(ctx, row, ctx.now)) return undefined;
  const key = `placement:${row.id}:${row.last_checked_at?.getTime() ?? 0}`;
  if (row.pr_state !== null) {
    const look = await pullRequestLook(ctx, org_id, row, key);
    if (look === null) return undefined;
    if (isLater(look)) return look;
    await writePullRequest(ctx, of, look);
    return undefined;
  }
  const asked = lookedForOf(row, approved);
  let look = await lookFor(ctx, org_id, reader, { ...asked, key });
  if (isLater(look)) return look;
  if (look.kind === 'seen' && isElsewhere(row, look.url)) {
    const note = `It is in another community than ${row.venue_community} on ${networkName(row.venue_network)}`;
    look = { kind: 'missed', by: look.by, note, capture: look.capture };
  }
  const notes =
    look.kind !== 'seen'
      ? [look.note]
      : [
          look.has_link === false ? 'The tagged link is not in the post' : null,
          look.has_link === true && row.state !== 'live' && asked.link !== null
            ? await deadLink(ctx, org_id, asked.link.url)
            : null,
        ].filter((one) => one !== null);
  const isNews = look.kind === 'seen' ? row.state !== 'live' || row.capture === null : look.kind === 'missed';
  const capture_id =
    isNews && look.kind !== 'unread' && look.capture !== undefined
      ? await keepCapture(ctx, { org_id, row, capture: look.capture, key })
      : null;
  const note = notes.length === 0 ? null : notes.join('. ');
  await write(ctx, of, { look, note, capture_id, approved, suggestions });
  return undefined;
}

/** After the last try the record says that it was looked for, and by whom it could not be read. */
export async function checkGaveUp(ctx: JobContext, { org_id, placement_id }: PlacementOf, error: unknown) {
  await ctx.inOrg(org_id, async (call) => {
    const at = contextFor(call, ctx);
    const row = await findPlacement(at, placement_id, true);
    const look: Look = {
      kind: 'unread',
      by: 'api',
      note: error instanceof Error ? error.message : String(error),
    };
    await wasUnread(at, row, { look, note: look.note, capture_id: null, approved: null, suggestions: [] });
  });
}
