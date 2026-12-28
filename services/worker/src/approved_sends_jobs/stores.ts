/** A reply to a review and a change of a listing, through a store's API. Chapter 11 sections 5.1, 5.4 and 5.7. */
import { actOf, follow } from '@superseo/api/domain/release/desk';
import { variantOf } from '@superseo/api/domain/stores/experiment-row';
import { resultShape } from '@superseo/api/domain/stores/experiment-show';
import type { ApprovalRow } from '@superseo/api/release';
import { listingAddress } from '@superseo/api/sources';
import { mustNotBeFrozen } from '@superseo/api/stores';
import { RefusedError } from '@superseo/api-contract/ops';
import { ConnectorError } from '@superseo/connectors';
import { z } from 'zod';
import type { WriteContext } from '../api.ts';
import type { JobContext } from '../context.ts';
import type { Later } from '../define.ts';
import type { Carrier, ProviderWrite, Sending } from '../sending/index.ts';
import { setPictures } from './apple-pictures.ts';
import {
  bytesOf,
  cannot,
  networkName,
  type Picture,
  picturesOf,
  recordPost,
  type TextPayload,
} from './shared.ts';

const providers = { app_store: 'app_store_connect', google_play: 'google_play' } as const;
type Store = keyof typeof providers;
const hasApi = (store: string): store is Store => Object.hasOwn(providers, store);
export const isStore = (network: string): boolean => hasApi(network) || network === 'chrome_web_store';

export interface StoreItem {
  readonly payload: TextPayload;
  readonly task_kind: string | null;
  readonly store: string;
  readonly connection_id: string | null;
  /** The number of the app, or the name of its package. */
  readonly item_id: string | null;
  readonly address: string | null;
  readonly locale: string | null;
  readonly review_id: string | null;
  /** Existing reply text on Google Play when editing a prior reply. */
  readonly replaces: string | null;
  readonly pictures: readonly Picture[];
  /** Why the listing may not change now: an experiment holds it. */
  readonly refused: string | null;
}

async function sourceOf(ctx: WriteContext, row: ApprovalRow, store: string) {
  const { trx, orgId } = ctx;
  const { record } = row.payload as unknown as TextPayload;
  const task =
    row.task_id === null
      ? undefined
      : await trx
          .selectFrom('tasks')
          .select('kind')
          .where('org_id', '=', orgId)
          .where('id', '=', row.task_id)
          .executeTakeFirst();
  const review =
    record?.kind === 'store_review'
      ? await trx
          .selectFrom('store_reviews')
          .select(['external_review_id', 'product_source_id', 'store_reply_text'])
          .where('org_id', '=', orgId)
          .where('id', '=', record.id)
          .executeTakeFirst()
      : undefined;
  const listing =
    record?.kind === 'store_listing'
      ? await trx
          .selectFrom('store_listings')
          .select(['locale', 'product_source_id'])
          .where('org_id', '=', orgId)
          .where('id', '=', record.id)
          .executeTakeFirst()
      : undefined;
  const id = review?.product_source_id ?? listing?.product_source_id ?? null;
  const sources = await trx
    .selectFrom('product_sources')
    .select(['id', 'connection_id', 'store_item_id', 'storefront'])
    .where('org_id', '=', orgId)
    .where('product_id', '=', row.product_id)
    .where('kind', '=', 'store_listing')
    .where('store', '=', store)
    .where('removed_at', 'is', null)
    .$if(id !== null, (query) => query.where('id', '=', id ?? ''))
    .orderBy('created_at')
    .execute();
  // Where nothing says which of several apps it is about, none is changed.
  return { task, review, listing, source: sources.length === 1 ? sources[0] : undefined };
}

export async function readStoreItem(ctx: WriteContext, row: ApprovalRow): Promise<StoreItem> {
  const payload = row.payload as unknown as TextPayload;
  const store = payload.venue.network;
  const { task, review, listing, source } = await sourceOf(ctx, row, store);
  const locale = listing?.locale ?? payload.language;
  let refused: string | null = null;
  if (payload.action === 'listing_change' && row.product_id !== null) {
    try {
      await mustNotBeFrozen(ctx, {
        product_id: row.product_id,
        store,
        source_id: source?.id ?? null,
        locale,
      });
    } catch (error) {
      if (!(error instanceof RefusedError)) throw error;
      refused = error.message;
    }
  }
  const item_id = source?.store_item_id ?? null;
  const payloadReplaces = payload.store_reply_text ?? payload.fields?.replaces;
  const replaces =
    typeof payloadReplaces === 'string' && payloadReplaces !== ''
      ? payloadReplaces
      : (review?.store_reply_text ?? null);
  return {
    payload,
    task_kind: task?.kind ?? null,
    store,
    connection_id: source?.connection_id ?? null,
    item_id,
    address: item_id === null ? null : listingAddress(store, item_id, source?.storefront ?? null),
    locale,
    review_id: review?.external_review_id ?? null,
    replaces,
    pictures: await picturesOf(
      ctx,
      payload.images.map(({ asset_id }) => asset_id),
    ),
    refused,
  };
}

interface Ready {
  readonly store: Store;
  readonly connection_id: string;
  readonly item_id: string;
}
function readyOf({ store, connection_id, item_id }: StoreItem): Ready {
  if (!hasApi(store)) {
    throw cannot(
      store,
      `${networkName(store)} takes this from no application. Type it into the console and record it`,
    );
  }
  if (item_id === null) throw cannot(store, 'It does not say which listing of the product it is about');
  if (connection_id === null) {
    throw new ConnectorError('not_connected', `${networkName(store)} is not connected for this listing`, {
      provider: providers[store],
    });
  }
  return { store, connection_id, item_id };
}

const replyWrite = ({ store, connection_id, item_id }: Ready, item: StoreItem): ProviderWrite => {
  const { review_id, payload, replaces } = item;
  if (review_id === null) throw cannot(store, 'The review that it answers is not there any more');
  const text = payload.text ?? '';
  return {
    connection_id,
    method: 'reply_to_review',
    args:
      store === 'app_store'
        ? { review_id, body: text }
        : {
            package_name: item_id,
            review_id,
            text,
            ...(replaces !== null && replaces !== '' ? { replaces } : {}),
          },
  };
};

type StoreAction = 'store_event' | 'featuring_nomination' | 'custom_page';
const storeActionOf = (item: StoreItem): StoreAction | null => {
  const action = item.payload.action;
  if (action === 'store_event' || action === 'featuring_nomination' || action === 'custom_page') {
    return action;
  }
  if (item.task_kind === 'stores.store_event') return 'store_event';
  if (item.task_kind === 'stores.featuring_nomination') return 'featuring_nomination';
  if (item.task_kind === 'stores.custom_page') return 'custom_page';
  return null;
};

const storeEventFieldsSchema = z.strictObject({
  name: z.string().trim().min(1).max(64),
  badge: z.enum([
    'LIVE_EVENT',
    'PREMIERE',
    'CHALLENGE',
    'COMPETITION',
    'NEW_SEASON',
    'MAJOR_UPDATE',
    'SPECIAL_EVENT',
  ]),
  deep_link: z.url(),
  purchase_requirement: z
    .enum([
      'NO_COST_ASSOCIATED',
      'IN_APP_PURCHASE',
      'SUBSCRIPTION',
      'IN_APP_PURCHASE_AND_SUBSCRIPTION',
      'IN_APP_PURCHASE_OR_SUBSCRIPTION',
    ])
    .optional(),
  primary_locale: z.string().min(2),
  priority: z.enum(['HIGH', 'NORMAL']).optional(),
  purpose: z.enum([
    'APPROPRIATE_FOR_ALL_USERS',
    'ATTRACT_NEW_USERS',
    'KEEP_ACTIVE_USERS_INFORMED',
    'BRING_BACK_LAPSED_USERS',
  ]),
  schedules: z
    .array(
      z.strictObject({
        territories: z.array(z.string().regex(/^[A-Z]{3}$/)).min(1),
        shown_from: z.string().min(1),
        starts_at: z.string().min(1),
        ends_at: z.string().min(1),
      }),
    )
    .min(1),
  localizations: z
    .array(
      z.strictObject({
        locale: z.string().min(2),
        name: z.string().trim().min(2).max(30),
        short: z.string().trim().min(1).max(50),
        long: z.string().trim().min(1).max(120),
      }),
    )
    .min(1),
});

const nominationFieldsSchema = z.strictObject({
  name: z.string().trim().min(1).max(60),
  type: z.enum(['APP_LAUNCH', 'APP_ENHANCEMENTS', 'NEW_CONTENT']),
  description: z.string().trim().min(1).max(1000),
  release_from: z.string().min(1),
  release_to: z.string().min(1).optional(),
  device_families: z.array(z.enum(['IPHONE', 'IPAD', 'APPLE_TV', 'APPLE_WATCH', 'MAC', 'VISION'])).min(1),
  locales: z.array(z.string().min(2)).min(1),
  territories: z.array(z.string().regex(/^[A-Z]{3}$/)).optional(),
  materials: z.array(z.url()).max(5).optional(),
  notes: z.string().trim().min(1).max(500).optional(),
  event_ids: z.array(z.string().min(1)).optional(),
  is_first_in_some_markets: z.boolean().optional(),
  has_pre_order: z.boolean().optional(),
});

const customPageFieldsSchema = z.strictObject({
  name: z.string().trim().min(1).max(64),
  deep_link: z.url().optional(),
  localizations: z
    .array(
      z.strictObject({
        locale: z.string().min(2),
        promotional_text: z.string().trim().min(1).max(170).optional(),
        keyword_ids: z.array(z.string().min(1)).max(100).optional(),
      }),
    )
    .min(1),
});

const eventAnswerSchema = z.object({
  event_id: z.string(),
  localizations: z.array(z.object({ locale: z.string(), id: z.string() })),
});
const nominationAnswerSchema = z.object({ nomination_id: z.string() });
const customPageAnswerSchema = z.object({
  page_id: z.string(),
  version_id: z.string(),
  localizations: z.array(z.object({ locale: z.string(), id: z.string() })),
});

function parseActionFields<T>(store: string, action: StoreAction, schema: z.ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw ?? {});
  if (parsed.success) return parsed.data;
  const issues = parsed.error.issues.map((issue) => `${issue.path.join('.') || 'fields'}: ${issue.message}`);
  throw cannot(store, `The ${action.replaceAll('_', ' ')} fields are incomplete: ${issues.join('; ')}`);
}

async function sendStoreEvent(sending: Sending, item: StoreItem, ready: Ready): Promise<StoreAnswer | Later> {
  const mapped = parseActionFields(ready.store, 'store_event', storeEventFieldsSchema, item.payload.fields);
  const created = eventAnswerSchema.parse(
    await sending.write(
      {
        connection_id: ready.connection_id,
        method: 'create_event',
        args: { app_id: ready.item_id, ...mapped },
      },
      'create',
    ),
  );
  if (item.pictures.length > 0) {
    const page =
      created.localizations.find((one) => one.locale === (item.locale ?? mapped.primary_locale)) ??
      created.localizations[0];
    if (page === undefined) {
      throw cannot(ready.store, 'The App Store returned no event localization for attaching images');
    }
    const waits = await setPictures(sending.ctx, sending, {
      connection_id: ready.connection_id,
      app_id: ready.item_id,
      place: 'event',
      localization_id: page.id,
      pictures: item.pictures,
    });
    if (waits !== null) return waits;
  }
  await sending.write(
    {
      connection_id: ready.connection_id,
      method: 'submit_for_review',
      args: { app_id: ready.item_id, items: [{ kind: 'event', id: created.event_id }] },
    },
    'submit',
  );
  return { provider_ref: created.event_id };
}

async function sendNomination(sending: Sending, item: StoreItem, ready: Ready): Promise<StoreAnswer> {
  const mapped = parseActionFields(
    ready.store,
    'featuring_nomination',
    nominationFieldsSchema,
    item.payload.fields,
  );
  const created = nominationAnswerSchema.parse(
    await sending.write(
      {
        connection_id: ready.connection_id,
        method: 'nominate',
        args: { app_id: ready.item_id, ...mapped },
      },
      'nominate',
    ),
  );
  return { provider_ref: created.nomination_id };
}

async function sendCustomPage(sending: Sending, item: StoreItem, ready: Ready): Promise<StoreAnswer | Later> {
  const mapped = parseActionFields(ready.store, 'custom_page', customPageFieldsSchema, item.payload.fields);
  const created = customPageAnswerSchema.parse(
    await sending.write(
      {
        connection_id: ready.connection_id,
        method: 'create_custom_page',
        args: { app_id: ready.item_id, ...mapped },
      },
      'create',
    ),
  );
  if (item.pictures.length > 0) {
    const page = created.localizations.find((one) => one.locale === item.locale) ?? created.localizations[0];
    if (page === undefined) {
      throw cannot(ready.store, 'The App Store returned no custom page localization for attaching images');
    }
    const waits = await setPictures(sending.ctx, sending, {
      connection_id: ready.connection_id,
      app_id: ready.item_id,
      place: 'custom_page',
      localization_id: page.id,
      pictures: item.pictures,
    });
    if (waits !== null) return waits;
  }
  await sending.write(
    {
      connection_id: ready.connection_id,
      method: 'submit_for_review',
      args: { app_id: ready.item_id, items: [{ kind: 'custom_page', id: created.version_id }] },
    },
    'submit',
  );
  return { provider_ref: created.page_id };
}

async function sendStoreAction(
  sending: Sending,
  item: StoreItem,
  ready: Ready,
  action: StoreAction,
): Promise<StoreAnswer | Later> {
  if (ready.store !== 'app_store') {
    throw cannot(
      ready.store,
      `${networkName(ready.store)} takes no ${action.replaceAll('_', ' ')} from an application`,
    );
  }
  if (action === 'store_event') return sendStoreEvent(sending, item, ready);
  if (action === 'featuring_nomination') return sendNomination(sending, item, ready);
  return sendCustomPage(sending, item, ready);
}

const versionFields = [
  'name',
  'subtitle',
  'description',
  'keywords',
  'whats_new',
  'marketing_url',
  'support_url',
  'new_version',
];
const playFields: Readonly<Record<string, string>> = {
  name: 'name',
  short_description: 'short_description',
  full_description: 'full_description',
  description: 'full_description',
  video_url: 'video_url',
};

/** The text of each field that changes. A field that the store's API does not take stops the whole change. */
function fieldsOf({ payload, store }: StoreItem, known: readonly string[]): Record<string, string> {
  const given = Object.entries(payload.fields ?? {}).filter(([, value]) => value != null && value !== '');
  const read: Record<string, string> = {};
  for (const [field, value] of given) {
    const text = Array.isArray(value) ? value.join(',') : value;
    // The pictures of a listing are the assets of the version, and the fields may name them too.
    if (field === 'screenshots' || field === 'previews') continue;
    if (!known.includes(field) || typeof text !== 'string') {
      throw cannot(store, `${networkName(store)} takes no change of the field ${field} from an application`);
    }
    read[field] = text;
  }
  return read;
}

const localeOf = ({ locale, store }: StoreItem): string => {
  if (locale === null) throw cannot(store, 'It does not say which language of the listing changes');
  return locale;
};

/** All but the promotional text go out with the next version, which the person sends to Apple (11 section 4.2). */
async function changeOnApple(ctx: JobContext, sending: Sending, item: StoreItem, ready: Ready) {
  const { connection_id, item_id: app_id } = ready;
  const locale = localeOf(item);
  const { promotional_text, ...version } = fieldsOf(item, [...versionFields, 'promotional_text']);
  const writes: ProviderWrite[] = [];
  if (Object.keys(version).some((field) => field !== 'new_version')) {
    writes.push({ connection_id, method: 'update_listing', args: { app_id, locale, ...version } });
  }
  if (promotional_text !== undefined) {
    const args = { app_id, locale, text: promotional_text };
    writes.push({ connection_id, method: 'update_promotional_text', args });
  }
  if (writes.length === 0 && item.pictures.length === 0)
    throw cannot(ready.store, 'It changes no field of the listing');
  for (const write of writes) await sending.write(write, write.method);
  if (item.pictures.length === 0) return null;
  const { answer } = await ctx.ports.connectors.host.read(sending.row.org_id, {
    provider: providers.app_store,
    connection_id,
    method: 'listing',
    args: { app_id, media: false },
    keep_raw: false,
  });
  const { next } = z
    .object({
      next: z
        .object({ locales: z.array(z.object({ locale: z.string(), localization_id: z.string() })) })
        .nullable(),
    })
    .parse(answer);
  const page = next?.locales.find((one) => one.locale === locale);
  if (page === undefined) {
    throw cannot(
      ready.store,
      `The app has no version in preparation in ${locale}, and pictures change with a version alone`,
    );
  }
  const { pictures } = item;
  const { localization_id } = page;
  return setPictures(ctx, sending, { connection_id, app_id, place: 'version', localization_id, pictures });
}

const playKind = ({ kind, store_size }: Picture): string | null => {
  if (kind === 'icon' || kind === 'feature_graphic') return kind;
  if (kind !== 'screenshot') return null;
  const size = (store_size ?? '').toLowerCase();
  if (/\btv\b/.test(size)) return 'tv_screenshots';
  if (/\bwear\b|\bwatch\b/.test(size)) return 'wear_screenshots';
  if (/\b10\b|\bten\b/.test(size)) return 'ten_inch_screenshots';
  if (/\b7\b|\bseven\b/.test(size)) return 'seven_inch_screenshots';
  return 'phone_screenshots';
};

async function changeOnPlay(ctx: JobContext, sending: Sending, item: StoreItem, ready: Ready) {
  const { connection_id, item_id: package_name, store } = ready;
  const given = fieldsOf(item, Object.keys(playFields));
  const fields = Object.fromEntries(
    Object.entries(given).map(([field, text]) => [playFields[field] ?? field, text]),
  );
  const images = new Map<string, object[]>();
  for (const picture of item.pictures) {
    const kind = playKind(picture);
    if (kind === null)
      throw cannot(store, `${picture.name || 'A picture'} is of no kind that a listing on Google Play has`);
    const base64 = (await bytesOf(ctx.ports.files, picture, store)).toString('base64');
    const file = { media_type: picture.file?.content_type, base64, is_ai_made: picture.is_ai_made };
    images.set(kind, [...(images.get(kind) ?? []), file]);
  }
  const { outcome } = z.object({ outcome: z.string() }).parse(
    await sending.write({
      connection_id,
      method: 'change_listing',
      args: {
        package_name,
        locale: localeOf(item),
        fields,
        images: [...images].map(([kind, files]) => ({ kind, files })),
      },
    }),
  );
  if (outcome === 'unknown') {
    throw new ConnectorError('unknown_outcome', 'Google did not say whether it took the change.', {
      provider: providers.google_play,
      happened: 'unknown',
    });
  }
  return null;
}

/** The winner of an experiment that is read went out when a change of its listing says what the variant said. */
async function applyWinner(ctx: WriteContext, row: ApprovalRow, { payload, store, locale }: StoreItem) {
  if (row.product_id === null || locale === null) return;
  const experiments = await ctx.trx
    .selectFrom('store_experiments')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', row.product_id)
    .where('store', '=', store)
    .where('locale', '=', locale)
    .where('state', '=', 'read')
    .execute();
  const sent = payload.images.map(({ asset_id }) => asset_id);
  for (const experiment of experiments) {
    const variant = variantOf(experiment);
    const result = resultShape.safeParse(experiment.result);
    if (variant === null || !result.success || result.data.verdict !== 'better') continue;
    const text =
      variant.draft_id === null || variant.field === null
        ? undefined
        : await ctx.trx
            .selectFrom('draft_versions')
            .select(['fields', 'body'])
            .where('org_id', '=', ctx.orgId)
            .where('draft_id', '=', variant.draft_id)
            .orderBy('version', 'desc')
            .limit(1)
            .executeTakeFirst();
    const wanted =
      text === undefined || variant.field === null
        ? null
        : ((text.fields as Record<string, unknown> | null)?.[variant.field] ?? text.body);
    const isText = wanted !== null && variant.field !== null && payload.fields?.[variant.field] === wanted;
    const isPictures = variant.asset_ids.length > 0 && variant.asset_ids.every((id) => sent.includes(id));
    if (!isText && !isPictures) continue;
    await follow(actOf(ctx.port), 'store_experiments', experiment.id, {
      from: ['read'],
      to: 'applied',
      event: 'experiment.applied',
    });
  }
}

export interface StoreAnswer {
  readonly provider_ref: string | null;
  /** When the store took it, where it is found there afterwards and the store says it. */
  readonly posted_at?: Date | null;
}

export async function recordStoreItem(
  ctx: WriteContext,
  row: ApprovalRow,
  answer: StoreAnswer,
  item: StoreItem,
) {
  const { payload, address } = item;
  if (address === null) return;
  const placement_id = await recordPost(ctx, row, { url: address, is_shared_url: true, ...answer });
  if (payload.action === 'review_reply' && payload.record !== null) {
    await ctx.trx
      .updateTable('store_reviews')
      .set({ placement_id })
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', payload.record.id)
      .execute();
    return;
  }
  if (storeActionOf(item) !== null) return;
  await applyWinner(ctx, row, item);
}

export const storeCarrier: Carrier<StoreItem, StoreAnswer> = {
  prepare: readStoreItem,
  async send(sending, item) {
    const { ctx, write } = sending;
    if (item.refused !== null) throw cannot(item.store, item.refused);
    const ready = readyOf(item);
    if (item.payload.action === 'review_reply') {
      const answer = z
        .object({ reply_id: z.string().optional(), review_id: z.string().optional() })
        .parse(await write(replyWrite(ready, item)));
      return { provider_ref: answer.reply_id ?? answer.review_id ?? null };
    }
    const storeAction = storeActionOf(item);
    if (storeAction !== null) return sendStoreAction(sending, item, ready, storeAction);
    const change = ready.store === 'app_store' ? changeOnApple : changeOnPlay;
    return (await change(ctx, sending, item, ready)) ?? { provider_ref: null };
  },
  record: recordStoreItem,
};

const sameText = (one: string | null | undefined, other: string): boolean =>
  (one ?? '').replaceAll(/\s+/g, ' ').trim() === other.replaceAll(/\s+/g, ' ').trim();

/** Whether a store shows a reply, for an item that a restored database knows nothing of. */
export async function findReply(
  ctx: JobContext,
  orgId: string,
  item: StoreItem,
): Promise<StoreAnswer | null | 'cannot_say'> {
  const { payload, review_id, connection_id, item_id, store } = item;
  if (payload.action !== 'review_reply' || review_id === null || connection_id === null || item_id === null) {
    return 'cannot_say';
  }
  if (!hasApi(store)) return 'cannot_say';
  const isApple = store === 'app_store';
  const { answer } = await ctx.ports.connectors.host.read(orgId, {
    provider: providers[store],
    connection_id,
    method: 'review',
    args: isApple ? { app_id: item_id, review_id } : { package_name: item_id, review_id },
    keep_raw: false,
  });
  const { reply } = z
    .object({
      reply: z

        .object({
          id: z.string().optional(),
          body: z.string().optional(),
          text: z.string().optional(),
          changed_at: z.coerce.date().nullish(),
          replied_at: z.coerce.date().nullish(),
        })
        .nullable(),
    })
    .parse(answer);
  if (reply === null || !sameText(reply.body ?? reply.text, payload.text ?? '')) return null;
  return { provider_ref: reply.id ?? review_id, posted_at: reply.changed_at ?? reply.replied_at ?? null };
}

/** Whether a listing says already what the change would say. */
export async function findChange(
  ctx: JobContext,
  orgId: string,
  item: StoreItem,
): Promise<StoreAnswer | null | 'cannot_say'> {
  const { payload, connection_id, item_id, store, locale } = item;
  // Pictures have no words by which they are known again.
  if (payload.images.length > 0 || connection_id === null || item_id === null || locale === null)
    return 'cannot_say';
  if (store !== 'app_store') return 'cannot_say';
  const { answer } = await ctx.ports.connectors.host.read(orgId, {
    provider: providers.app_store,
    connection_id,
    method: 'listing',
    args: { app_id: item_id, media: false },
    keep_raw: false,
  });
  const page = z.object({ locales: z.array(z.looseObject({ locale: z.string() })) }).nullable();
  const { live, next } = z.object({ live: page, next: page }).parse(answer);
  const wanted = Object.entries(payload.fields ?? {}).filter(
    ([field, value]) => typeof value === 'string' && value !== '' && field !== 'new_version',
  );
  const says = [live, next].some((version) => {
    const held = version?.locales.find((one) => one.locale === locale);
    return (
      held !== undefined && wanted.every(([field, value]) => sameText(held[field] as string, value as string))
    );
  });
  return wanted.length > 0 && says ? { provider_ref: null } : null;
}
