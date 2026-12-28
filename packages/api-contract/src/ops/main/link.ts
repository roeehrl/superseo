/** `link` of the main registry: Tagged links */
import { z } from 'zod';
import { placementStateSchema } from '../../manifest/machines/placement.ts';
import { linkForms, storeTokens, utmMediumSchema } from '../../manifest/metrics.ts';
import { dateSchema, idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema, pageFields, pageOf } from '../fields.ts';
import { daysSchema, windowSchema } from './metric.ts';
import { placeRefSchema } from './task.ts';

export const linkFormSchema = z.enum(linkForms.map(({ key }) => key));
/** The stores that count by a token of their own. */
export const tokenStoreSchema = z.enum(storeTokens.map(({ store }) => store));

/** One tagged link of one placement, or one token of a channel of a store listing. Chapter 15 section 9. */
export const linkSchema = z.strictObject({
  id: idSchema,
  /** Null only after the product was deleted. */
  product: z.strictObject({ id: idSchema, name: z.string() }).nullable(),
  campaign: z.strictObject({ id: idSchema, name: z.string() }).nullable(),
  task: z.strictObject({ id: idSchema, title: z.string() }).nullable(),
  /** Null: nothing carries it yet. Always null for a store token, which many posts share. */
  placement: z
    .strictObject({ id: idSchema, url: z.string(), state: placementStateSchema, place: placeRefSchema })
    .nullable(),
  form: linkFormSchema,
  /** `pad-7k2qf`, which no other link ever had. For a store token: the token itself. */
  tag: z.string(),
  /** Where it leads. That of a short link holds the parameters too, because a visitor is sent there. */
  destination: z.string(),
  /** What the platform added to the address. */
  parameters: z.record(z.string(), z.string()),
  /** The link as it is written in a text. */
  url: z.string(),
  short_host: z.string().nullable(),
  store: tokenStoreSchema.nullable(),
  channel: z.string().nullable(),
  minted: z.strictObject({ by: actorSchema.nullable(), at: timestampSchema }),
  /** A short link that is retired no longer redirects. */
  retired: z.strictObject({ by: actorSchema.nullable(), at: timestampSchema }).nullable(),
});

/** One number of a link in a window, with where it was read and when. Chapter 15 sections 6 and 9. */
export const linkCountSchema = z.strictObject({
  /** Null: it cannot be said, and `why_none` says why. Never a zero in its place. */
  value: z.int().nonnegative().nullable(),
  why_none: z.enum(['not_connected', 'not_read', 'withheld']).nullable(),
  /** Days are missing in it, because the store shows nothing under its floor. */
  is_least: z.boolean(),
  /** The store shows nothing under this number. Null: it names none. */
  floor: z.int().positive().nullable(),
  /** Who counted it: `platform`, `google_analytics`. */
  sources: z.array(z.string()),
  /** The last day in it that something was counted on. */
  last_day: dateSchema.nullable(),
  /** When it was last read. */
  read_at: timestampSchema.nullable(),
});

export const linkStatsSchema = z.strictObject({
  link: linkSchema,
  /** A short link: the visitors it sent on, as the platform counts them. Null: this form is not counted so. */
  clicks: linkCountSchema.nullable(),
  /** A short link: previews and bots, which are not in `clicks`. */
  automatic_clicks: z.int().nonnegative().nullable(),
  /**
   * The sessions of the site's analytics that carry its tag. Many places strip a tag, so it is a floor. Null: a
   * store token, whose visitors never come to the site.
   */
  visits: linkCountSchema.nullable(),
  /** A store token: the installs that the store counts under it. */
  installs: linkCountSchema.nullable(),
});

export default mainContracts('link', {
  'link.mint': operation({
    input: z.strictObject({
      /** `tagged` is the only form in email, and where a place bans shortened links. */
      form: linkFormSchema.default('tagged'),
      /** Left out: that of the task or of the placement. */
      product_id: idSchema.optional(),
      /** The task whose text carries it. It has one link, and asking again answers the same one. */
      task_id: idSchema.optional(),
      /** What is out already and has no link yet. */
      placement_id: idSchema.optional(),
      /** Left out: that of the task or of the placement. */
      campaign_id: idSchema.optional(),
      /** The place it is written in, which names the source. Left out: that of the task or of the placement. */
      venue_id: idSchema.optional(),
      /** Where it leads. A store token may leave it out: it leads to the listing of the product. */
      destination: z
        .url({ protocol: /^https?$/ })
        .max(2000)
        .optional(),
      /** Left out: what the kind of place says. */
      medium: utmMediumSchema.optional(),
      /** For a short link: the subdomain that points at the platform. Left out: the one used last. */
      short_host: z.string().trim().toLowerCase().max(253).optional(),
      store: tokenStoreSchema.optional(),
      /** For a store token: `reddit`, `creators`, `email`, `site`. One token for each. */
      channel: z
        .string()
        .trim()
        .toLowerCase()
        .regex(/^[a-z0-9][a-z0-9_-]{0,29}$/, 'Up to 30 letters, digits, - and _')
        .optional(),
      /** The App Store: the provider number (`pt`) of the links in App Store Connect. Needed once. */
      provider_token: z
        .string()
        .regex(/^\d{1,20}$/, 'The number after pt=')
        .optional(),
    }),
    output: linkSchema,
  }),

  'link.list': operation({
    input: z.strictObject({
      ...pageFields,
      product_id: idSchema.optional(),
      campaign_id: idSchema.optional(),
      task_id: idSchema.optional(),
      placement_id: idSchema.optional(),
      form: linkFormSchema.optional(),
      /** Left out: both. */
      is_retired: z.boolean().optional(),
    }),
    /** The newest first. */
    output: pageOf(linkSchema),
  }),

  'link.get': operation({
    input: z.strictObject({ link_id: idSchema }),
    output: linkSchema,
  }),

  /** By link, for each link of the filter. */
  'link.stats': operation({
    input: z.strictObject({
      ...pageFields,
      link_id: idSchema.optional(),
      product_id: idSchema.optional(),
      campaign_id: idSchema.optional(),
      task_id: idSchema.optional(),
      placement_id: idSchema.optional(),
      form: linkFormSchema.optional(),
      window: windowSchema.default('28d'),
    }),
    /** The link that was made last is first. */
    output: pageOf(linkStatsSchema).extend({ window: daysSchema }),
  }),

  'link.retire': operation({
    input: z.strictObject({ link_id: idSchema }),
    output: linkSchema,
  }),
});
