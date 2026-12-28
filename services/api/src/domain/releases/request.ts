/**
 * What `approval.request` asks for: one version of a draft, exactly as it would leave, for one place, account and
 * route. Chapter 24 section 7, chapter 19 sections 7 and 8, chapter 21 section 6.
 */
import { emailPacing, guardrailCheck } from '@superseo/api-contract/manifest/guardrails';
import type { StandingKind } from '@superseo/api-contract/manifest/standing-kinds';
import { type MainData, type MainInput, refuse, type Wire } from '@superseo/api-contract/ops';
import type { releasePayloadSchema } from '@superseo/api-contract/ops/main/approval';
import type { ActsOn, ApprovedItem, ReleaseItem } from '@superseo/api-contract/ports';
import type { z } from 'zod';
import type { ReadContext, WriteContext } from '../../context.ts';
import { flagged, readChecks } from '../release/checks.ts';
import { payloadHash } from '../release/index.ts';
import { isInOwnThread, type Place, postsAs, readPlace, tierOn } from '../release/place.ts';
import { zoneOf } from '../release/slots.ts';
import { momentOf } from '../release/zone.ts';
import { assertAccount, isPromotional } from '../tasks_drafts/create.ts';
import { type DraftView, draftOfVersion, findDraft } from '../tasks_drafts/drafts.ts';
import { recordOf, type Shape, standingKindOf } from './kinds.ts';

export type TextPayload = z.output<typeof releasePayloadSchema>;
type Route = Shape['route'];
type Input = MainInput<'approval.request'>;

/** What is asked for, by its ids alone: the release job builds the payload again from it. */
export interface Wanted {
  readonly draft_version_id: string;
  readonly venue_id: string;
  readonly account_id: string | null;
  readonly route: Route;
  readonly send_at: string | null;
}

async function readTask(ctx: ReadContext, id: string | null) {
  if (id === null) return null;
  const task = await ctx.trx
    .selectFrom('tasks')
    .select(['kind', 'due_date', 'due_time', 'record_kind', 'record_id', 'opportunity_id'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  return task ?? null;
}
type Task = Awaited<ReturnType<typeof readTask>>;

function actionOf(shape: Shape, kind: StandingKind | null): TextPayload['action'] {
  if (shape.route === 'pull_request') return 'pull_request';
  if (shape.task?.kind === 'stores.store_event') return 'store_event';
  if (shape.task?.kind === 'stores.featuring_nomination') return 'featuring_nomination';
  if (shape.task?.kind === 'stores.custom_page') return 'custom_page';
  if (shape.task?.kind === 'stores.listing_locale') return 'listing_change';
  if (kind === 'review_reply' || kind === 'listing_change' || kind === 'directory_form') return kind;
  return shape.draft.answers_url === null && kind !== 'reply_api' ? 'post' : 'reply';
}

async function readImages(ctx: ReadContext, ids: readonly string[]): Promise<TextPayload['images']> {
  if (ids.length === 0) return [];
  const rows = await ctx.trx
    .selectFrom('assets')
    .select(['id', 'name', 'file_id', 'state'])
    .where('org_id', '=', ctx.orgId)
    .where('id', 'in', [...ids])
    .execute();
  return ids.map((id) => {
    const asset = rows.find((row) => row.id === id);
    if (asset === undefined) throw refuse.notFound('asset');
    if (asset.file_id === null || asset.state === 'missing') {
      throw refuse.state('missing', `The file of ${asset.name || 'an image'} is not there.`, 'draft.save');
    }
    return { asset_id: id, file_id: asset.file_id };
  });
}

async function readLink(ctx: ReadContext, id: string | null): Promise<TextPayload['link']> {
  if (id === null) return null;
  const link = await ctx.trx
    .selectFrom('links')
    .select(['id', 'url', 'retired_at'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (link === undefined) throw refuse.notFound('link');
  if (link.retired_at !== null) {
    throw refuse.state('retired', 'The link of this text leads nowhere. Mint another one.', 'link.mint');
  }
  return { id: link.id, url: link.url };
}

/**
 * The payload of a version, read from the records as they are now. The sender builds it again with what the stored
 * one names, and sends nothing when the two differ.
 */
export async function buildTextPayload(ctx: ReadContext, wanted: Wanted): Promise<TextPayload> {
  const draft = await findDraft(ctx, await draftOfVersion(ctx, wanted.draft_version_id));
  const place = await placeOf(ctx, wanted.venue_id);
  const task = await readTask(ctx, draft.task_id);
  const version = await ctx.trx
    .selectFrom('draft_versions')
    .select(['body', 'fields', 'change_set', 'language', 'asset_ids'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', wanted.draft_version_id)
    .executeTakeFirstOrThrow();
  const account =
    wanted.account_id === null
      ? undefined
      : await ctx.trx
          .selectFrom('accounts')
          .select(['id', 'handle'])
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', wanted.account_id)
          .executeTakeFirst();
  const shape = { draft, task, place, route: wanted.route };
  const action = actionOf(shape, standingKindOf(shape));
  const record = recordOf(task);
  let not_after: string | null | undefined;
  let store_reply_text: string | null | undefined;
  if (action === 'review_reply' && record?.kind === 'store_review') {
    const review = await ctx.trx
      .selectFrom('store_reviews')
      .select(['store', 'written_at', 'changed_at', 'store_reply_text'])
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', record.id)
      .executeTakeFirst();
    if (review !== undefined) {
      store_reply_text = review.store_reply_text;
      if (review.store === 'google_play') {
        const base = review.changed_at ?? review.written_at;
        if (base !== null) {
          not_after = new Date(base.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
        }
      }
    }
  }
  return {
    action,
    draft_version_id: wanted.draft_version_id,
    venue: { id: place.id, network: place.network, community: place.community },
    account: account ?? null,
    route: wanted.route,
    answers_url: draft.answers_url,
    record,
    language: version.language ?? draft.language,
    title: draft.title,
    text: version.body,
    fields: version.fields as Record<string, unknown> | null,
    change_set: version.change_set as unknown[] | null,
    link: await readLink(ctx, draft.link_id),
    images: await readImages(ctx, version.asset_ids),
    send_at: wanted.send_at,
    ...(not_after !== undefined ? { not_after } : {}),
    ...(store_reply_text !== undefined ? { store_reply_text } : {}),
  };
}

/** What the stored payload names, to build it again. */
export const wantedOf = (payload: TextPayload): Wanted => ({
  draft_version_id: payload.draft_version_id,
  venue_id: payload.venue.id,
  account_id: payload.account?.id ?? null,
  route: payload.route,
  send_at: payload.send_at,
});

async function placeOf(ctx: ReadContext, venueId: string): Promise<Place> {
  const place = await readPlace(ctx.trx, ctx.orgId, venueId);
  if (place === null) throw refuse.notFound('place');
  return place;
}

/** An email has its own operations, which know the mailbox and the person. A brief is written by the person. */
function assertText(draft: DraftView, versionId: string): void {
  if (draft.kind === 'brief') {
    throw refuse.state('a brief', 'The person writes this text and posts it by hand.', 'placement.record');
  }
  if (draft.mail_thread_id !== null) {
    throw refuse.state('an answer to an email', 'Send it in its thread.', 'thread.reply_send');
  }
  if (draft.lead_person_id !== null || draft.mailbox_id !== null) {
    throw refuse.state('an email to a person', 'Send it as a note.', 'outreach.note_send');
  }
  if (draft.version_id !== versionId) {
    throw refuse.state('an older version', 'Ask for the newest version of the draft.', 'draft.get');
  }
}

/** The route that is asked for, that of the draft, or that of the place, held against what the place takes. */
function routeOf(input: Input, draft: DraftView, place: Place, accountId: string | null): Route {
  const usual = draft.answers_url === null ? place.post_route : place.reply_route;
  const route = input.route ?? draft.route ?? usual;
  if (route === 'none') throw refuse.state('closed to this', `${place.name} takes no such text.`);
  if (route === 'by_hand') {
    throw refuse.state(
      'by hand',
      'A person posts it, so there is no approval to ask for.',
      'placement.record',
    );
  }
  if (route === 'api' && usual !== 'api') {
    throw refuse.invalid('route', `${place.name} does not take this through its API.`);
  }
  if (route === 'pull_request' && usual !== 'pull_request') {
    throw refuse.invalid('route', `${place.name} takes no pull request.`);
  }
  const isSwitchedOn = postsAs(place, accountId, draft.answers_url === null ? 'post' : 'reply');
  if (route === 'browser' && usual !== 'browser' && usual !== 'api' && !isSwitchedOn) {
    throw refuse.invalid('route', `The platform does not post in ${place.name}. A person does it by hand.`);
  }
  return route as Route;
}

/** The place of the draft. One listing text goes to many directories: chapter 13 section 5.14. */
async function targetOf(ctx: ReadContext, input: Input, draft: DraftView): Promise<Place> {
  const own = await placeOf(ctx, draft.venue_id);
  if (input.venue_id === undefined || input.venue_id === own.id) return own;
  const other = await placeOf(ctx, input.venue_id);
  if (own.directory_kind === null || other.directory_kind === null) {
    throw refuse.invalid('venue_id', 'The text was written for another place, by the rules of that place.');
  }
  return other;
}

function accountOf(input: Input, draft: DraftView, route: string | null): string | null {
  const { account_id } = input;
  if (account_id === undefined || account_id === draft.account_id) return draft.account_id;
  if (draft.account_id !== null && account_id !== null) {
    throw refuse.invalid('account_id', 'The draft was written for another account.');
  }
  if (account_id === null && route !== 'browser') {
    throw refuse.invalid('account_id', 'Only a form in a browser needs no account.');
  }
  return account_id;
}

/** When its task is due, where that is still to come. The day has its first hour for sending. */
async function dueAt(ctx: ReadContext, task: Task): Promise<Date | null> {
  if (task === null) return null;
  const [hours, minutes] = (task.due_time ?? emailPacing.sending_hours.from).split(':').map(Number);
  const zone = await zoneOf(ctx.trx, ctx.orgId);
  const at = momentOf({ date: task.due_date, minutes: (hours ?? 0) * 60 + (minutes ?? 0) }, zone);
  return at > ctx.now ? at : null;
}

async function prepare(ctx: ReadContext, input: Input, lock = false) {
  const draftId = await draftOfVersion(ctx, input.draft_version_id);
  if (input.draft_id !== undefined && input.draft_id !== draftId) {
    throw refuse.invalid('draft_version_id', 'It is a version of another draft.');
  }
  const draft = await findDraft(ctx, draftId, lock);
  assertText(draft, input.draft_version_id);
  const place = await targetOf(ctx, input, draft);
  const wantedRoute = input.route ?? draft.route ?? place.post_route;
  const accountId = accountOf(input, draft, wantedRoute);
  const route = routeOf(input, draft, place, accountId);
  if (accountId === null && route === 'api') {
    throw refuse.invalid('account_id', 'Say from which account it is posted.');
  }
  // The admin let the platform post here as this account, so its own draft may go out. Chapter 28 section 3.
  const isSwitchedOn =
    route === 'browser' && postsAs(place, accountId, draft.answers_url === null ? 'post' : 'reply');
  const { answers_url: url } = draft;
  const isOwn =
    place.own_channel_tier !== null &&
    (url === null || (await isInOwnThread(ctx.trx, ctx.orgId, { url, account_id: accountId })));
  const tier = tierOn(place, accountId, isOwn ? 'own_channel' : 'elsewhere');
  if (!isSwitchedOn && tier === 'brief_only') {
    throw refuse.guardrail('text_tier', `${place.name} takes only what a person wrote and posts by hand.`, {
      operation: 'placement.record',
    });
  }
  if (!isSwitchedOn && tier === 'assisted_draft' && draft.author_kind !== 'person') {
    throw refuse.guardrail(
      'text_tier',
      `Text for ${place.name} has to be written over by a person. Save your own version first.`,
      { operation: 'draft.save', screen: 'Draft' },
    );
  }
  const task = await readTask(ctx, draft.task_id);
  if (accountId !== null) {
    await assertAccount(ctx, accountId, place, {
      answers: draft.answers_url !== null,
      promotes: task !== null && isPromotional(task.kind),
    });
  }
  if (input.send_at !== undefined && new Date(input.send_at) <= ctx.now) {
    throw refuse.invalid('send_at', 'A moment ahead. Leave it out to send it once it is approved.');
  }
  const sendAt = input.send_at === undefined ? await dueAt(ctx, task) : new Date(input.send_at);
  const payload = await buildTextPayload(ctx, {
    draft_version_id: input.draft_version_id,
    venue_id: place.id,
    account_id: accountId,
    route,
    send_at: sendAt?.toISOString() ?? null,
  });
  const isEmpty = (payload.text ?? '').trim() === '' && !payload.fields && !payload.change_set?.length;
  if (isEmpty) throw refuse.invalid('draft_version_id', 'The draft holds no text yet.');
  return { draft, task, place, payload, shape: { draft, task, place, route } };
}

export async function requestActsOn(ctx: ReadContext, input: Input): Promise<ActsOn> {
  const { draft, place, payload } = await prepare(ctx, input);
  return {
    product_id: draft.product_id,
    venue_id: place.id,
    account_id: payload.account?.id ?? null,
    record: { kind: 'draft', id: draft.id },
  };
}

/**
 * The release step says why a request waits, and names a check only where a standing approval would have let the
 * text go. A text that came back too often waits because of its check either way, so the request says that too.
 */
async function noteOfCheck(ctx: ReadContext, { draft_version_id, note }: Input): Promise<string> {
  const checks = await readChecks(ctx.trx, ctx.orgId, draft_version_id);
  const found = checks.find(({ stands }) => stands === 'fail') ?? flagged(checks);
  if (found === undefined) {
    throw refuse.invalid('waits_because', 'No check of this version found anything. Leave it out.');
  }
  const says = `A check asks for your eye: ${guardrailCheck(found.check).name}.`;
  return note === undefined ? says : `${says} ${note}`;
}

export async function askForRelease(ctx: WriteContext, input: Input): Promise<ReleaseItem<TextPayload>> {
  const { draft, place, payload, shape } = await prepare(ctx, input, true);
  const note = input.waits_because === undefined ? input.note : await noteOfCheck(ctx, input);
  return {
    payload,
    product_id: draft.product_id,
    campaign_id: draft.campaign_id,
    task_id: draft.task_id,
    draft_version_id: input.draft_version_id,
    record: payload.record,
    standing_kind: standingKindOf(shape),
    text_kind: draft.text_kind,
    venue_id: place.id,
    account_id: payload.account?.id ?? null,
    route: payload.route,
    sends_total: 1,
    note: note ?? null,
    ...(input.waits_because === undefined ? {} : { waits_because: input.waits_because }),
  };
}

/** Approved, or released: the release job takes it up at `leaves_at`. What changed since is refused first. */
export async function releaseApproved(
  ctx: WriteContext,
  { approval_id, payload, leaves_at, product_id }: ApprovedItem<TextPayload>,
): Promise<Wire<MainData<'approval.request'>>> {
  const draft = await findDraft(ctx, await draftOfVersion(ctx, payload.draft_version_id));
  const now = await buildTextPayload(ctx, wantedOf(payload));
  if (payloadHash(now) !== payloadHash(payload)) {
    throw refuse.state(
      'something else by now',
      'The title, the link, an image or the account changed. Ask for it again.',
      'approval.request',
    );
  }
  const account_id = payload.account?.id ?? null;
  await ctx.enqueue({
    kind: 'send.approved',
    payload: { approval_id },
    key: `send.approved:${approval_id}`,
    ...(account_id === null ? {} : { queue: `account:${account_id}` }),
    run_at: leaves_at,
  });
  ctx.record({ kind: 'draft', id: draft.id, product_id });
  ctx.audit({ details: { approval_id, route: payload.route } });
  return {
    approval_id,
    draft_id: draft.id,
    draft_version_id: payload.draft_version_id,
    venue_id: payload.venue.id,
    account_id,
    route: payload.route,
    language: payload.language as MainData<'approval.request'>['language'],
    leaves_at,
  };
}
