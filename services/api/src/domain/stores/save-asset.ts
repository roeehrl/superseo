/** Registering an asset, or a new picture of one that is there. Chapter 11 section 5.5, chapter 21 section 25. */
import { type InputOf, refuse } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/main/asset';
import type { AssetKind } from '@superseo/api-contract/ops/main/asset';
import { json } from '@superseo/db';
import type { ReadContext, WriteContext } from '../../context.ts';
import { kindOf } from '../machines/registry.ts';
import { deskOf, follow } from '../release/desk.ts';
import { type Asset, findAsset } from './assets.ts';
import { findDemoSource } from './capture.ts';
import { dropCapture, mustBeScene, recordedAs, videos } from './capture-files.ts';
import { askedFor, dropGaps, inSlot } from './capture-plan.ts';
import { mustNotBeFrozen } from './listings.ts';
import { type OfPlan, slotOf } from './slots.ts';

type Input = InputOf<(typeof contracts)['operations']['asset.save']>;
type Content = NonNullable<Input['content']>;

/** A picture is an image and a video is a video. A press kit is any file. An animation can be a recording. */
function mustFit(kind: AssetKind, contentType: string): void {
  if (kind === 'press_kit') return;
  const [type] = contentType.split('/');
  if (videos.includes(kind)) {
    if (type !== 'video' && contentType !== 'image/gif') {
      throw refuse.invalid('content.file_id', 'A video takes a video file, and this one is none.');
    }
  } else if (type !== 'image') {
    throw refuse.invalid('content.file_id', 'A picture takes an image file, and this one is none.');
  }
}

/**
 * An upload may still be on its way: `asset.demo_check` reads it, and until then nothing may use the asset. A
 * capture is there when its recording has stored it.
 */
async function checkFile(
  ctx: ReadContext,
  id: string,
  productId: string,
  kind: AssetKind,
  how: Content['made_how'],
): Promise<void> {
  const file = await ctx.trx
    .selectFrom('files')
    .select(['kind', 'state', 'product_id', 'content_type', 'failed_reason'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (file === undefined || (file.product_id !== null && file.product_id !== productId)) {
    throw refuse.notFound('file');
  }
  if (how === 'captured') {
    if (file.kind !== 'capture') {
      throw refuse.invalid(
        'content.made_how',
        'No recording of a scene made this file. It is `uploaded`, and a person states what it shows.',
      );
    }
    if (file.state === 'preparing') {
      throw refuse.state('preparing', 'The recording has not stored it yet.', 'asset.capture_plan_get');
    }
    if (file.state !== 'ready') {
      throw refuse.state(file.state, 'Record the scene again.', 'asset.capture_start');
    }
  } else if (file.kind !== 'upload') {
    throw refuse.invalid(
      'content.file_id',
      'An upload is an uploaded file. What the recording of a scene made is `captured`.',
    );
  } else if (file.state === 'deleted' || file.state === 'failed') {
    throw refuse.state(file.state, 'Upload the file again.', 'file.upload_start');
  }
  mustFit(kind, file.content_type);
}

const playVideo = /^https:\/\/(?:(?:www\.|m\.)?youtube\.com|youtu\.be)\//;

function checkAddress(url: string, kind: AssetKind, store: string | null): void {
  if (!videos.includes(kind)) {
    throw refuse.invalid('content.video_url', 'Only a video can be an address. Upload the picture.');
  }
  if (store === 'google_play' && kind === 'preview_video' && !playVideo.test(url)) {
    throw refuse.invalid('content.video_url', 'Google Play takes the address of a YouTube video.');
  }
}

/** What a new picture says of itself: what it is, which listing it belongs to and which scene asks for it. */
interface Placed extends OfPlan {
  readonly kind: AssetKind;
  readonly store: string | null;
  readonly store_size: string | null;
  readonly width_px?: number;
  readonly height_px?: number;
}
type Recorded = NonNullable<Awaited<ReturnType<typeof recordedAs>>>;

/**
 * The recording that made the file. Nothing else is a capture: what a capture is trusted for is that the platform
 * recorded it from a demo source, so its word alone is not enough (chapter 11 section 12).
 */
async function recordingOf(ctx: ReadContext, content: Content, productId: string): Promise<Recorded> {
  const { file_id, capture_script_id, source_id } = content;
  if (file_id === undefined || content.video_url !== undefined) {
    throw refuse.invalid('content.file_id', 'A capture is a file that the recording of a scene made.');
  }
  if (capture_script_id !== undefined) await mustBeScene(ctx, capture_script_id, productId);
  const made = await recordedAs(ctx, file_id, productId);
  if (made === null) {
    throw refuse.invalid('content.file_id', 'The last recording of a scene did not make this file.');
  }
  if (capture_script_id !== undefined && capture_script_id !== made.script_id) {
    throw refuse.invalid('content.capture_script_id', 'The file is a recording of another scene.');
  }
  if (source_id !== undefined && source_id !== made.source_id) {
    throw refuse.invalid('content.source_id', 'It was recorded from another demo source.');
  }
  return made;
}

/** A capture is what its recording says. A call may repeat that, and cannot say something else. */
function placedAs({ script_id, shows }: Recorded, input: Input): Placed {
  for (const key of ['kind', 'store', 'store_size', 'locale'] as const) {
    if (input[key] !== undefined && input[key] !== shows[key]) {
      throw refuse.invalid(key, `The recording made it for ${shows[key] ?? 'none'}.`);
    }
  }
  const { file_id: _, ...place } = shows;
  return { ...place, capture_script_id: script_id };
}

/** Where an upload belongs. With the scene that asks for it, it has to be what the scene asks for. */
async function placedBy(ctx: WriteContext, input: Input, held: Asset | null): Promise<Placed> {
  const kind = (held?.kind ?? input.kind) as AssetKind | undefined;
  if (kind === undefined) throw refuse.invalid('kind', 'Say what it is, such as screenshot.');
  const scene = input.content?.capture_script_id;
  const placed = {
    kind,
    store: input.store === undefined ? (held?.store ?? null) : input.store,
    store_size: input.store_size === undefined ? (held?.store_size ?? null) : input.store_size,
    locale: input.locale === undefined ? (held?.locale ?? null) : input.locale,
    capture_script_id: scene ?? held?.capture_script_id ?? null,
  };
  if (scene === undefined) return placed;
  await mustBeScene(ctx, scene, input.product_id);
  if ((await askedFor(ctx, placed)) === undefined) {
    throw refuse.invalid(
      'content.capture_script_id',
      'The scene does not ask for this kind, store, size and language.',
    );
  }
  return placed;
}

/** What a capture is known by: its scene, its run and the demo source that it ran against. */
async function captureOf(ctx: ReadContext, made: Recorded, productId: string) {
  if (made.source_id === null) {
    throw refuse.state(
      'no demo source',
      'Its source is gone. Record the scene again.',
      'asset.capture_start',
    );
  }
  return {
    source_id: (await findDemoSource(ctx, made.source_id, productId)).id,
    captured_by_run_id: made.run_id,
    demo_statement_by: null,
    demo_statement_by_via_login_id: null,
    demo_statement_at: null,
  };
}

/** Who stated that an upload shows demo data only. An agent of the platform is no person and cannot. */
function statementOf(ctx: ReadContext, content: Content) {
  if (content.source_id !== undefined) {
    throw refuse.invalid('content.made_how', 'What was recorded from a demo source is `captured`.');
  }
  if (content.shows_demo_data_only !== true || ctx.who.membership_id === null) {
    throw refuse.invalid(
      'content.shows_demo_data_only',
      'A person has to state that an upload shows demo data only.',
    );
  }
  return {
    source_id: null,
    captured_by_run_id: null,
    demo_statement_by: ctx.who.membership_id,
    demo_statement_by_via_login_id: ctx.who.login_id,
    demo_statement_at: ctx.now,
  };
}

async function contentOf(
  ctx: ReadContext,
  content: Content,
  { kind, store }: Placed,
  recorded: Recorded | null,
  productId: string,
) {
  const { file_id, video_url, made_how } = content;
  if (file_id === undefined && video_url === undefined) {
    throw refuse.invalid('content', 'Give the file or the address of the video.');
  }
  if (video_url !== undefined) checkAddress(video_url, kind, store);
  if (file_id !== undefined) await checkFile(ctx, file_id, productId, kind, made_how);
  const made = recorded === null ? statementOf(ctx, content) : await captureOf(ctx, recorded, productId);
  return {
    file_id: file_id ?? null,
    video_url: video_url ?? null,
    made_how,
    ai_made_or_edited: content.ai_made_or_edited,
    ...made,
    ...unseen,
    state_reason: null,
  };
}

/** Whatever the check or a person found was about the picture before. */
export const unseen = {
  demo_check_result: 'pending',
  demo_checked_at: null,
  demo_seen_by: null,
  demo_seen_at: null,
};

/** What is known about it. A field that was left out stays as it is. */
function knownOf(input: Input) {
  const { name, store, store_size, locale, place, width_px, height_px, duration_seconds } = input;
  const { shows_version, plan_item_id, where_used } = input;
  const given = {
    name,
    store,
    store_size,
    locale,
    place,
    width_px,
    height_px,
    duration_seconds,
    shows_version,
    plan_item_id,
    where_used: where_used === undefined ? undefined : json(where_used),
  };
  return Object.fromEntries(Object.entries(given).filter(([, value]) => value !== undefined)) as {
    [Key in keyof typeof given]?: Exclude<(typeof given)[Key], undefined>;
  };
}

export async function checkPlanItem(ctx: ReadContext, id: string, productId: string): Promise<void> {
  const item = await ctx.trx
    .selectFrom('plan_items')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .where('product_id', '=', productId)
    .executeTakeFirst();
  if (item === undefined) throw refuse.notFound('plan item');
}

const same = (asset: Asset, known: ReturnType<typeof knownOf>, input: Input): boolean =>
  Object.keys(known).every((key) =>
    key === 'where_used'
      ? JSON.stringify(sorted(asset.where_used)) === JSON.stringify(sorted(input.where_used))
      : asset[key as keyof Asset] === known[key as keyof typeof known],
  );
/** PostgreSQL keeps the keys of an object in its own order. */
const sorted = (places: unknown): unknown[] =>
  (Array.isArray(places) ? places : []).map((place: Record<string, unknown>) =>
    Object.entries(place).toSorted(([a], [b]) => a.localeCompare(b)),
  );

const nameIn = ({ name, kind }: { name: string; kind: string }): string => name || kind.replaceAll('_', ' ');

/** Refuses a change of the listing that it is on, and of the one that it comes to, while a test holds either. */
async function mustNotTouch(
  ctx: ReadContext,
  productId: string,
  ...places: readonly (Pick<Asset, 'store' | 'locale'> | null)[]
): Promise<void> {
  for (const place of places) {
    if (place === null || place.store === null) continue;
    await mustNotBeFrozen(ctx, { product_id: productId, store: place.store, locale: place.locale });
  }
}

/**
 * The asset that a new picture is for: the one that is named, or the one of its slot of the plan. There the gap
 * comes first. A new recording of a scene is a new picture of what was recorded before, and an upload is not.
 */
async function assetFor(ctx: WriteContext, named: Asset | null, placed: Placed, isCapture: boolean) {
  if (named !== null || placed.capture_script_id === null) return named;
  const own = await inSlot(ctx, placed);
  const found = own.find(({ state }) => state === 'missing') ?? (isCapture ? own[0] : undefined);
  return found === undefined ? null : findAsset(ctx, found.id, true);
}

/** Answers the id. The check of the picture is a job, so an answer to the call that saved it says `pending`. */
export async function saveAsset(ctx: WriteContext, input: Input): Promise<string> {
  const { product_id, asset_id, content } = input;
  const named = asset_id === undefined ? null : await findAsset(ctx, asset_id, true);
  if (named !== null && named.product_id !== product_id) throw refuse.notFound('asset');
  if (named !== null && input.kind !== undefined && input.kind !== named.kind) {
    throw refuse.invalid('kind', 'The kind of an asset does not change. Save a new one.');
  }
  if (input.plan_item_id != null) await checkPlanItem(ctx, input.plan_item_id, product_id);
  const known = knownOf(input);
  if (content === undefined) return changeKnown(ctx, input, named, known);
  if (input.demo_data_seen === true) {
    throw refuse.invalid('demo_data_seen', 'Its check comes first. Look at it when that could not run.');
  }

  const recorded = content.made_how === 'captured' ? await recordingOf(ctx, content, product_id) : null;
  const placed = recorded === null ? await placedBy(ctx, input, named) : placedAs(recorded, input);
  const { kind } = placed;
  if (named !== null && named.kind !== kind) {
    throw refuse.invalid(
      'asset_id',
      `The recording is a ${kind.replaceAll('_', ' ')}, and this asset is not.`,
    );
  }
  if (recorded !== null && named !== null && named.capture_script_id !== null) {
    if (slotOf(named) !== slotOf(placed)) {
      throw refuse.invalid('asset_id', 'The plan asks for this asset in another scene, size or language.');
    }
  }
  const held = await assetFor(ctx, named, placed, recorded !== null);
  await mustNotTouch(ctx, product_id, placed, held);
  const made = await contentOf(ctx, content, placed, recorded, product_id);
  // The version and the sizes belong to the picture before, so a new one that names none has unknown ones.
  const nothing = { shows_version: null, width_px: null, height_px: null, duration_seconds: null };
  const set = { ...nothing, ...placed, ...known, ...made };
  const id = held?.id ?? ctx.ids.next();
  if (held === null) {
    await ctx.trx
      .insertInto('assets')
      .values({ id, org_id: ctx.orgId, product_id, ...set })
      .execute();
    await ctx.created({ table: 'assets', id, state: 'current', product_id });
  } else if (held.state === 'current') {
    await ctx.trx
      .updateTable('assets')
      .set(set)
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', id)
      .execute();
  } else {
    await ctx.transition({
      table: 'assets',
      id,
      from: ['needs_update', 'missing'],
      to: 'current',
      set,
    });
  }
  // Its slot of the plan has a file now, so a gap that stood there beside it goes.
  const others = placed.capture_script_id === null ? [] : await inSlot(ctx, placed);
  await dropGaps(
    ctx,
    others.filter((other) => other.state === 'missing' && other.id !== id).map((other) => other.id),
  );
  // A capture belongs to its asset, so the recording that this one replaces goes with its picture.
  if (held?.made_how === 'captured' && held.file_id !== null && held.file_id !== made.file_id) {
    await dropCapture(ctx, held.file_id);
  }
  ctx.record({ kind: 'asset', id, name: nameIn({ name: input.name ?? held?.name ?? '', kind }), product_id });
  ctx.audit({
    details: { kind, made_how: content.made_how, demo_statement: content.made_how === 'uploaded' },
  });
  // A draft that shows it waits until the new picture has passed (23 section 6).
  if (held !== null)
    await ctx.guardrails.sheetChanged(ctx.port, { record: { kind: 'asset', id }, product_id });
  await ctx.enqueue({
    kind: 'asset.demo_check',
    payload: { asset_id: id },
    key: `asset.demo_check:${id}`,
  });
  return id;
}

/**
 * What the check cannot read stays unused until a person has looked at it (chapter 11 section 12, 23 section 6):
 * a video that is only an address has no frames. That it could not run is no finding, so a person may say what
 * they see. A check that failed found something, and nobody can accept that.
 */
function seenBy(ctx: ReadContext, held: Asset) {
  if (ctx.caller.kind !== 'person') {
    throw refuse.never({ text: 'A person looks at it and says so in the app. No agent can.' });
  }
  if (held.state === 'missing' || held.demo_check_result !== 'not_run') {
    throw refuse.state(
      `${held.state === 'missing' ? 'missing' : `checked as ${held.demo_check_result.replaceAll('_', ' ')}`}`,
      'A person looks at one whose check could not run, and at no other.',
      'asset.get',
    );
  }
  return {
    demo_check_result: 'pass',
    demo_checked_at: ctx.now,
    demo_seen_by: ctx.who.membership_id,
    demo_seen_at: ctx.now,
  };
}

/** The check that could not run is tried no more, and its task under Unblock is done. */
async function endRetries(ctx: WriteContext, assetId: string): Promise<void> {
  const checks = await ctx.trx
    .updateTable('guardrail_checks')
    .set({ retry_at: null })
    .where('org_id', '=', ctx.orgId)
    .where('asset_id', '=', assetId)
    .returning('id')
    .execute();
  if (checks.length === 0) return;
  const tasks = await ctx.trx
    .selectFrom('tasks')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('record_kind', '=', kindOf('guardrail_checks'))
    .where(
      'record_id',
      'in',
      checks.map(({ id }) => id),
    )
    .where('state', '=', 'needs_person')
    .execute();
  for (const { id } of tasks) {
    await follow(deskOf(ctx), 'tasks', id, { from: ['needs_person'], to: 'done', event: 'task.done' });
  }
}

const ofListing = ['store', 'store_size', 'locale', 'place'] as const;

async function changeKnown(
  ctx: WriteContext,
  input: Input,
  held: Asset | null,
  known: ReturnType<typeof knownOf>,
): Promise<string> {
  if (held === null) {
    if (input.kind === undefined) throw refuse.invalid('kind', 'Say what it is, such as screenshot.');
    throw refuse.invalid('content', 'Give the file or the address of the video.');
  }
  const isSeen = input.demo_data_seen === true;
  if (Object.keys(known).length === 0 && !isSeen) throw refuse.invalid('content', 'Say what changes.');
  if (same(held, known, input) && (!isSeen || held.demo_seen_at !== null)) {
    ctx.unchanged();
    return held.id;
  }
  const seen = isSeen && held.demo_seen_at === null ? seenBy(ctx, held) : null;
  // A gap is on no listing yet.
  const moves = ofListing.some((key) => known[key] !== undefined && known[key] !== held[key]);
  if (moves && held.state !== 'missing') {
    const { store = held.store, locale = held.locale } = known;
    await mustNotTouch(ctx, held.product_id, held, { store, locale });
  }
  await ctx.trx
    .updateTable('assets')
    .set({ ...known, ...seen })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', held.id)
    .execute();
  if (seen !== null) {
    await endRetries(ctx, held.id);
    const record = { kind: 'asset', id: held.id } as const;
    await ctx.guardrails.sheetChanged(ctx.port, { record, product_id: held.product_id });
  }
  const name = nameIn({ name: input.name ?? held.name, kind: held.kind });
  ctx.record({ kind: 'asset', id: held.id, name, product_id: held.product_id });
  ctx.audit({ details: { changed: Object.keys(known), demo_data_seen: seen !== null } });
  return held.id;
}
