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
  readonly store: string;
  readonly connection_id: string | null;
  /** The number of the app, or the name of its package. */
  readonly item_id: string | null;
  readonly address: string | null;
  readonly locale: string | null;
  readonly review_id: string | null;
  readonly pictures: readonly Picture[];
  /** Why the listing may not change now: an experiment holds it. */
  readonly refused: string | null;
}

async function sourceOf(ctx: WriteContext, row: ApprovalRow, store: string) {
  const { trx, orgId } = ctx;
  const { record } = row.payload as unknown as TextPayload;
  const review =
    record?.kind === 'store_review'
      ? await trx
          .selectFrom('store_reviews')
          .select(['external_review_id', 'product_source_id'])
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
  return { review, listing, source: sources.length === 1 ? sources[0] : undefined };
}

export async function readStoreItem(ctx: WriteContext, row: ApprovalRow): Promise<StoreItem> {
  const payload = row.payload as unknown as TextPayload;
  const store = payload.venue.network;
  const { review, listing, source } = await sourceOf(ctx, row, store);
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
  return {
    payload,
    store,
    connection_id: source?.connection_id ?? null,
    item_id,
    address: item_id === null ? null : listingAddress(store, item_id, source?.storefront ?? null),
    locale,
    review_id: review?.external_review_id ?? null,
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
  const { review_id, payload } = item;
  if (review_id === null) throw cannot(store, 'The review that it answers is not there any more');
  const text = payload.text ?? '';
  return {
    connection_id,
    method: 'reply_to_review',
    args: store === 'app_store' ? { review_id, body: text } : { package_name: item_id, review_id, text },
  };
};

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
    args: isApple ? { review_id } : { package_name: item_id, review_id },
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
