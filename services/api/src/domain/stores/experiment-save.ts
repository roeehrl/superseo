/** Planning a listing experiment, and changing one that is planned. Chapter 11 section 5.3, 21 section 25.1. */
import { type MainInput, refuse } from '@superseo/api-contract/ops';
import { json } from '@superseo/db';
import type { ReadContext, WriteContext } from '../../context.ts';
import { deskOf, follow } from '../release/desk.ts';
import { zoneOf } from '../release/slots.ts';
import { localTime } from '../release/zone.ts';
import { dataOf } from '../sources/index.ts';
import {
  type Element,
  type ExperimentRow,
  findExperiment,
  isAbandoned,
  readText,
  storeVenue,
  type Variant,
  variantOf,
  variantShape,
} from './experiment-row.ts';
import { lastReadings, limitsOf, listingSources, pickReading, pickSource } from './listings.ts';
import { storeName } from './names.ts';
import { checkPlanItem } from './save-asset.ts';
import { charactersOf } from './values.ts';

type Input = MainInput<'store.experiment_save'>;
type GivenVariant = NonNullable<Input['variant']>;

/** The stores with a test of their own in the console. Chapter 11 section 5.3. */
const withTests = ['app_store', 'google_play'];

const assetKinds: Readonly<Record<Exclude<Element, 'description'>, string>> = {
  icon: 'icon',
  screenshots: 'screenshot',
  video: 'preview_video',
};
/** How many a store shows of each. Chapter 11 section 5.5. */
const mostAssets: Readonly<Record<string, Readonly<Record<Exclude<Element, 'description'>, number>>>> = {
  app_store: { icon: 1, screenshots: 10, video: 3 },
  google_play: { icon: 1, screenshots: 8, video: 1 },
};

/** What a variant belongs to. */
interface Of {
  readonly product_id: string;
  readonly store: string;
  readonly locale: string;
  readonly element: Element;
}

async function listingFor(ctx: ReadContext, input: Input) {
  const { product_id = ctx.productId ?? undefined, store } = input;
  if (product_id === undefined) throw refuse.invalid('product_id', 'Say which product it is for.');
  if (store === undefined) throw refuse.invalid('store', 'Say in which store, such as google_play.');
  if (!withTests.includes(store)) {
    throw refuse.invalid('store', 'Only the App Store and Google Play test a listing.');
  }
  const source = pickSource(await listingSources(ctx, { product_id, store }), input.source_id);
  const readings = await lastReadings(ctx, [source.id]);
  const locale = input.locale ?? pickReading(readings)?.locale;
  if (locale === undefined) {
    throw refuse.invalid('locale', 'The listing was not read yet. Say which of its languages is tested.');
  }
  return { product_id, store, product_source_id: source.id, locale };
}

/** Another listing is another experiment. */
function sameListing(input: Input, held: ExperimentRow): void {
  const { product_id, store, source_id, locale } = input;
  for (const [field, given, has] of [
    ['product_id', product_id, held.product_id],
    ['store', store, held.store],
    ['source_id', source_id, held.product_source_id],
    ['locale', locale, held.locale],
  ] as const) {
    if (given !== undefined && given !== has) {
      throw refuse.invalid(field, 'A test of another listing is another experiment. Save a new one.');
    }
  }
}

const languageTag = (locale: string): string =>
  locale.replace(/^[A-Za-z]+/, (language) => language.toLowerCase());

/** The text becomes a draft, or the next version of the draft that is there, so that the checks read it. */
async function draftOfText(
  ctx: WriteContext,
  of: Of,
  field: string,
  text: string,
  held: Variant | null,
): Promise<string> {
  const { characters_most: most = null } = (await limitsOf(ctx, of.store)).get(field) ?? {};
  const count = charactersOf(text);
  if (most !== null && count > most) {
    throw refuse.invalid(
      'variant.text',
      `It has ${count} characters, and ${storeName(of.store)} takes ${most}.`,
    );
  }
  const before = held?.draft_id == null ? null : await readText(ctx, held.draft_id, field);
  const goesOn = before !== null && held?.field === field && !['sent', 'discarded'].includes(before.state);
  if (goesOn && before.text === text && before.state !== 'sent_back') return before.draft_id;
  const venue_id = await storeVenue(ctx, of.store);
  if (venue_id === null) {
    throw refuse.state(
      'no rulebook entry',
      `The rulebook has no entry for ${storeName(of.store)}, so nothing can check the text.`,
      'venue.list',
    );
  }
  const draft = dataOf(
    await ctx.call('draft.save', {
      ...(goesOn ? { draft_id: before.draft_id } : { product_id: of.product_id, venue_id }),
      title: `Listing experiment: the ${field.replaceAll('_', ' ')}`,
      text_kind: 'listing_experiment',
      fields: { [field]: text },
      language: languageTag(of.locale),
    }),
  );
  return draft.id;
}

/** A text that the Drafter or a person wrote before: a draft for this store, with the field in it. */
async function writtenDraft(ctx: ReadContext, of: Of, field: string, id: string): Promise<string> {
  const draft = await readText(ctx, id, field);
  if (draft === null || draft.product_id !== of.product_id) throw refuse.notFound('draft');
  if (draft.venue_id !== (await storeVenue(ctx, of.store))) {
    throw refuse.invalid('variant.draft_id', `It was written for another place than ${storeName(of.store)}.`);
  }
  if (draft.text === null) {
    throw refuse.invalid('variant.draft_id', `Its newest version has no ${field.replaceAll('_', ' ')}.`);
  }
  return draft.draft_id;
}

async function textVariant(
  ctx: WriteContext,
  of: Of,
  given: GivenVariant,
  field: string,
  held: Variant | null,
): Promise<Pick<Variant, 'field' | 'draft_id'>> {
  if (of.store !== 'google_play') {
    throw refuse.invalid('element', 'Only Google Play tests a description.');
  }
  if (given.asset_ids !== undefined || given.app_icon_name !== undefined) {
    throw refuse.invalid('variant', 'One element is tested at a time: a description has a text alone.');
  }
  if (given.text !== undefined && given.draft_id !== undefined) {
    throw refuse.invalid('variant.text', 'Give the text or its draft, and not both.');
  }
  if (given.draft_id !== undefined) {
    return { field, draft_id: await writtenDraft(ctx, of, field, given.draft_id) };
  }
  if (given.text !== undefined) {
    return { field, draft_id: await draftOfText(ctx, of, field, given.text, held) };
  }
  if (held?.draft_id == null || held.field !== field) {
    throw refuse.invalid('variant.text', 'Give the new text of the field.');
  }
  return { field, draft_id: held.draft_id };
}

/** The pictures may still be missing or unchecked. The start waits for that, and the plan does not. */
async function checkAssets(ctx: ReadContext, of: Of, ids: readonly string[]): Promise<void> {
  const element = of.element as Exclude<Element, 'description'>;
  if (new Set(ids).size < ids.length) throw refuse.invalid('variant.asset_ids', 'Name each asset once.');
  const most = mostAssets[of.store]?.[element] ?? 0;
  if (ids.length > most) {
    throw refuse.invalid('variant.asset_ids', `${storeName(of.store)} shows ${most} of them at most.`);
  }
  const assets = await ctx.trx
    .selectFrom('assets')
    .select(['id', 'kind', 'store', 'locale', 'video_url'])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', of.product_id)
    .where('id', 'in', [...ids])
    .execute();
  if (assets.length < ids.length) throw refuse.notFound('asset');
  for (const { kind, store, locale } of assets) {
    if (kind !== assetKinds[element]) {
      throw refuse.invalid(
        'variant.asset_ids',
        `A test of the ${element} takes no ${kind.replaceAll('_', ' ')}.`,
      );
    }
    if ((store !== null && store !== of.store) || (locale !== null && locale !== of.locale)) {
      throw refuse.invalid('variant.asset_ids', 'An asset was made for another store or language.');
    }
  }
}

async function assetVariant(
  ctx: ReadContext,
  of: Of,
  given: GivenVariant,
  held: Variant | null,
): Promise<Pick<Variant, 'app_icon_name' | 'asset_ids'>> {
  if (given.text !== undefined || given.draft_id !== undefined) {
    throw refuse.invalid('variant.text', `A test of the ${of.element} has no text.`);
  }
  const isBuiltIn = of.element === 'icon' && of.store === 'app_store';
  if (!isBuiltIn && given.app_icon_name !== undefined) {
    throw refuse.invalid('variant.app_icon_name', "Only the App Store takes an icon from the app's build.");
  }
  const app_icon_name = given.app_icon_name ?? held?.app_icon_name ?? null;
  if (isBuiltIn && app_icon_name === null) {
    throw refuse.invalid(
      'variant.app_icon_name',
      "Apple tests an icon that is already inside the app's build. Give its name there.",
    );
  }
  const asset_ids = given.asset_ids ?? held?.asset_ids ?? [];
  if (!isBuiltIn && asset_ids.length === 0) {
    throw refuse.invalid('variant.asset_ids', `Name the assets of the new ${of.element}.`);
  }
  if (asset_ids.length > 0) await checkAssets(ctx, of, asset_ids);
  return { app_icon_name, asset_ids };
}

async function variantFor(ctx: WriteContext, of: Of, input: Input, held: Variant | null): Promise<Variant> {
  const given = input.variant ?? {};
  if (of.element !== 'description' && input.field !== undefined) {
    throw refuse.invalid('field', 'Only a description has a field.');
  }
  const content =
    of.element === 'description'
      ? await textVariant(ctx, of, given, input.field ?? held?.field ?? 'short_description', held)
      : await assetVariant(ctx, of, given, held);
  const known = { name: given.name ?? held?.name, note: given.note === undefined ? held?.note : given.note };
  return variantShape.parse({ ...known, ...content });
}

async function checkDay(ctx: ReadContext, day: string): Promise<void> {
  const today = localTime(ctx.now, await zoneOf(ctx.trx, ctx.orgId)).date;
  if (day < today) throw refuse.invalid('planned_start_on', 'The day has passed. Give a later one.');
}

/** What a start waits for cannot change under it, and what has started never does. */
async function mayChange(ctx: WriteContext, held: ExperimentRow): Promise<void> {
  if (held.state === 'planned') return;
  if (held.state !== 'waiting_release') {
    throw refuse.state(held.state.replaceAll('_', ' '), 'Only a planned experiment changes. Save a new one.');
  }
  if (!(await isAbandoned(ctx, held))) {
    throw refuse.state(
      'waiting release',
      'Its start was asked for as it is. Have that sent back or withdrawn first.',
      'approval.list',
    );
  }
  await backToPlan(ctx, held.id);
}

/** Its by-hand task was closed and it was never started, so it is a plan again (21 section 25). */
export async function backToPlan(ctx: WriteContext, id: string): Promise<void> {
  await follow(deskOf(ctx), 'store_experiments', id, { from: ['waiting_release'], to: 'planned' });
}

export const experimentName = (row: Pick<ExperimentRow, 'element' | 'store' | 'locale'>): string =>
  `The ${row.element} in ${storeName(row.store)}, ${row.locale}`;

const versionOf = async (ctx: ReadContext, variant: Variant | null): Promise<string | null> =>
  variant?.draft_id == null || variant.field === null
    ? null
    : ((await readText(ctx, variant.draft_id, variant.field))?.version_id ?? null);

/** Answers the id. */
export async function saveExperiment(ctx: WriteContext, input: Input): Promise<string> {
  const held =
    input.experiment_id === undefined ? null : await findExperiment(ctx, input.experiment_id, true);
  if (held !== null) sameListing(input, held);
  const listing = held ?? (await listingFor(ctx, input));
  const { product_id, store, locale } = listing;
  const element = input.element ?? (held?.element as Element | undefined);
  if (element === undefined) throw refuse.invalid('element', 'Say which one element is tested.');
  if (held === null && input.size_that_matters === undefined) {
    throw refuse.invalid('size_that_matters', 'Write down now what size of difference would matter.');
  }
  if (input.plan_item_id != null) await checkPlanItem(ctx, input.plan_item_id, product_id);
  if (input.planned_start_on != null && input.planned_start_on !== held?.planned_start_on) {
    await checkDay(ctx, input.planned_start_on);
  }
  if (held !== null) await mayChange(ctx, held);

  const before = held === null || held.element !== element ? null : variantOf(held);
  // A new text is a new version of the same draft, which the row does not show.
  const version = await versionOf(ctx, before);
  const variant = await variantFor(ctx, { product_id, store, locale, element }, input, before);
  const confidence =
    input.confidence_level === undefined ? (held?.confidence_level ?? null) : input.confidence_level;
  const set = {
    element,
    share_percent: input.share_percent ?? held?.share_percent ?? 50,
    size_that_matters: input.size_that_matters ?? held?.size_that_matters ?? null,
    confidence_level: confidence === null ? null : Number(confidence),
    planned_start_on:
      input.planned_start_on === undefined ? (held?.planned_start_on ?? null) : input.planned_start_on,
    plan_item_id: input.plan_item_id === undefined ? (held?.plan_item_id ?? null) : input.plan_item_id,
  };
  const variants = json([variant]);
  const name = experimentName({ element, store, locale });
  if (held === null) {
    const id = ctx.ids.next();
    await ctx.trx
      .insertInto('store_experiments')
      .values({
        id,
        org_id: ctx.orgId,
        product_id,
        product_source_id: 'product_source_id' in listing ? listing.product_source_id : null,
        store,
        locale,
        ...set,
        variants,
        created_by: ctx.who.membership_id,
        created_by_via_login_id: ctx.who.login_id,
      })
      .execute();
    await ctx.created({ table: 'store_experiments', id, state: 'planned', product_id });
    ctx.record({ kind: 'store_experiment', id, name, product_id });
    return id;
  }
  const has = {
    ...held,
    confidence_level: held.confidence_level === null ? null : Number(held.confidence_level),
  };
  const isSame =
    Object.entries(set).every(([key, value]) => has[key as keyof typeof set] === value) &&
    JSON.stringify(variantOf(held)) === JSON.stringify(variant) &&
    held.state === 'planned' &&
    (await versionOf(ctx, variant)) === version;
  if (isSame) {
    ctx.unchanged();
    return held.id;
  }
  await ctx.transition({
    table: 'store_experiments',
    id: held.id,
    from: ['planned'],
    to: 'planned',
    set: { ...set, variants },
  });
  ctx.record({ kind: 'store_experiment', id: held.id, name, product_id });
  return held.id;
}
