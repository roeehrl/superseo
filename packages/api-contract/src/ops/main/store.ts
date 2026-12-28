/**
 * `store` of the main registry: Store listings, tracked terms, reviews and listing experiments.
 * Chapter 11 sections 3 to 5, chapter 18a section 10.6, chapter 27 section 9.
 */
import { z } from 'zod';
import { draftStateSchema } from '../../manifest/machines/draft.ts';
import { placementStateSchema } from '../../manifest/machines/placement.ts';
import { storeExperimentStateSchema } from '../../manifest/machines/store_experiment.ts';
import { taskStateSchema } from '../../manifest/machines/task.ts';
import { dateSchema, idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema, pageFields, pageOf } from '../fields.ts';
import { draftRequestSchema, versionCheckStateSchema } from './draft.ts';
import { sourceReadStateSchema } from './source.ts';

/** A store by its key, such as `app_store`. Chapter 11 does not close the list, so the form alone is checked. */
export const storeKeySchema = z
  .string()
  .max(40)
  .regex(/^[a-z][a-z0-9_]*$/, 'The key of a store, such as app_store or google_play');

/** The language of a listing as its store writes it, such as `en-US` or `zh-Hans`. */
export const storeLocaleSchema = z
  .string()
  .max(35)
  .regex(/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8})*$/, 'A language as the store writes it, such as en-US');

/** The link of the product that a listing is: a source of the kind `store_listing`. */
export const listingSourceSchema = z.strictObject({
  source_id: idSchema,
  store: storeKeySchema,
  store_item_id: z.string().nullable(),
  /** The country of its page, where the store has one for each. */
  storefront: z.string().nullable(),
  url: z.string().nullable(),
  /** Null: its console is not connected, and only the public page is read. */
  connection_id: idSchema.nullable(),
  read_state: sourceReadStateSchema,
  read_error: z.string().nullable(),
  last_read_at: timestampSchema.nullable(),
});

const mediaSchema = z.strictObject({
  name: z.string().nullable(),
  url: z.string().nullable(),
  width_px: z.int().nullable(),
  height_px: z.int().nullable(),
  duration_seconds: z.number().nullable(),
});

/** What a field held in one reading. A text has `text`, and pictures and videos have `media`. */
const listingValueSchema = z.strictObject({
  text: z.string().nullable(),
  media: z.array(mediaSchema).nullable(),
});

export const listingFieldSchema = z.strictObject({
  /** The name the store's rules use, such as `subtitle`. */
  field: z.string(),
  /** The rulebook's own word for it. Null: the name says it. */
  label: z.string().nullable(),
  /** Null: the field was empty, or the reading could not see it, as a public page hides the keywords. */
  value: listingValueSchema.nullable(),
  /** As the store counts: a letter with its marks is one. Null for pictures and videos. */
  characters: z.int().nullable(),
  /** How many pictures or videos. Null for a text. */
  count: z.int().nullable(),
  /** Null: the rulebook gives none. */
  characters_least: z.int().nullable(),
  characters_most: z.int().nullable(),
  count_most: z.int().nullable(),
  rules: z.array(z.string()),
});

/** The one thing that an experiment tests. */
export const experimentElementSchema = z.enum(['icon', 'screenshots', 'video', 'description']);

/** The experiment that holds a listing: nothing on it changes until it ends (11 section 5.3). */
export const listingFrozenSchema = z.strictObject({
  experiment_id: idSchema,
  element: experimentElementSchema,
  state: storeExperimentStateSchema,
  /** The first day its result may be read, and the last day it may run. */
  read_after: dateSchema.nullable(),
  last_day: dateSchema.nullable(),
});

const readViaSchema = z.enum(['api', 'public_page']);

/** A listing in one language, as it was read last. */
export const storeListingSchema = z.strictObject({
  product_id: idSchema,
  source: listingSourceSchema,
  /** Null: it was never read. */
  locale: z.string().nullable(),
  languages: z.array(z.strictObject({ locale: z.string(), last_checked_at: timestampSchema })),
  /** Every listing of the product in this store. More than one only for more than one item or storefront. */
  source_ids: z.array(idSchema),
  reading: z
    .strictObject({
      id: idSchema,
      read_via: readViaSchema,
      /** When it was first seen as it is now, and when it was last read. */
      read_at: timestampSchema,
      last_checked_at: timestampSchema,
    })
    .nullable(),
  /** The fields that the store's rules name, then what else was read. */
  fields: z.array(listingFieldSchema),
  frozen: listingFrozenSchema.nullable(),
});

const listingReadingSchema = z.strictObject({
  id: idSchema,
  store: storeKeySchema,
  source_id: idSchema.nullable(),
  locale: z.string(),
  read_via: readViaSchema,
  read_at: timestampSchema,
  last_checked_at: timestampSchema,
  /** The first reading of the listing in this language. It differs from none. */
  is_first: z.boolean(),
  /** What differs from the reading before it. */
  changed: z.array(
    z.strictObject({
      field: z.string(),
      before: listingValueSchema.nullable(),
      after: listingValueSchema.nullable(),
    }),
  ),
});

export const storeTermDeviceSchema = z.enum(['phone', 'tablet', 'desktop']);

/** The readings of one term on one day. A place is a sample from outside, and never a fact (11 section 5.2). */
const termDaySchema = z.strictObject({
  on: dateSchema,
  last_read_at: timestampSchema,
  readings: z.int(),
  /** In how many of them the product was found. */
  found: z.int(),
  /** The middle one of the places. Null: not among the results that were read, in most of the readings. */
  place: z.int().nullable(),
  /** The best and the worst place at which it was found. */
  best: z.int().nullable(),
  worst: z.int().nullable(),
  /** How many results were read. Null: the reading does not say. */
  depth: z.int().nullable(),
  /** Below the first ten a place says little. */
  low_confidence: z.boolean(),
  /** The source only comes near the store's own order. */
  approximate: z.boolean(),
});

export const storeTermSchema = z.strictObject({
  id: idSchema,
  product_id: idSchema,
  source_id: idSchema.nullable(),
  store: storeKeySchema,
  text: z.string(),
  setting: z.strictObject({
    country: z.string().nullable(),
    language: z.string().nullable(),
    device: z.string().nullable(),
  }),
  state: z.enum(['active', 'removed']),
  added: z.strictObject({ by: actorSchema.nullable(), at: timestampSchema }),
  removed: z.strictObject({ by: actorSchema.nullable(), at: timestampSchema }).nullable(),
  /** The newest day first. */
  days: z.array(termDaySchema),
  /**
   * A change is told only when the readings of two separate days agree on it (15 section 8.2). `seen_once`: the
   * last day differs, and the next one has to say it too. Null: there are not two days to compare.
   */
  change: z
    .strictObject({
      state: z.enum(['same', 'better', 'worse', 'seen_once']),
      /** Better is above zero. Null where one of the days did not find it, and while it was seen once. */
      places: z.int().nullable(),
      since: dateSchema,
    })
    .nullable(),
  /** The last try, when it brought no reading. */
  failed: z.strictObject({ at: timestampSchema, reason: z.string() }).nullable(),
  /** Which of its words stand in which field of the listing, as last read. Null: the listing was not read. */
  words: z
    .strictObject({
      fields: z.array(z.strictObject({ field: z.string(), words: z.array(z.string()) })),
      nowhere: z.array(z.string()),
    })
    .nullable(),
});

/**
 * How far the newest reply is. One that is written after the store showed another, because the review or the reply
 * was corrected, comes before it.
 *
 *   none               nobody was asked to reply
 *   queued             a task waits to be prepared
 *   drafted            there is a draft, and nobody asked for its release
 *   waiting_approval   it waits for a person's yes
 *   approved           it has its yes and leaves
 *   sent               it went out, and the store has not shown it yet
 *   gone               it went out, and is not there any more
 *   answered           the store shows a reply, whoever wrote it
 */
export const reviewReplyStateSchema = z.enum([
  'none',
  'queued',
  'drafted',
  'waiting_approval',
  'approved',
  'sent',
  'gone',
  'answered',
]);
export type ReviewReplyState = z.infer<typeof reviewReplyStateSchema>;

export const reviewKindSchema = z.enum([
  'fault',
  'request',
  'question',
  'praise',
  'price_complaint',
  'not_about_product',
]);

/**
 * A review without its words. They are from outside and stand in the `outside` of the answer: the title and
 * the text under the source `store_review:<id>`, and the reply that the store shows under `store_reply:<id>`.
 */
export const storeReviewSchema = z.strictObject({
  id: idSchema,
  product_id: idSchema,
  source_id: idSchema.nullable(),
  store: storeKeySchema,
  stars: z.int(),
  /** False: a rating with no words. */
  has_text: z.boolean(),
  territory: z.string().nullable(),
  language: z.string().nullable(),
  app_version: z.string().nullable(),
  written_at: timestampSchema,
  changed_at: timestampSchema.nullable(),
  /** Null: the Sorter has not read it yet. */
  kind: reviewKindSchema.nullable(),
  hostile: z.boolean().nullable(),
  /** Until then the store's API takes a reply. Null: the store sets no end. */
  reply_until: timestampSchema.nullable(),
  reply: z.strictObject({
    state: reviewReplyStateSchema,
    task: z.strictObject({ id: idSchema, state: taskStateSchema }).nullable(),
    /** Ours, in its newest version. */
    draft: z
      .strictObject({
        id: idSchema,
        version_id: idSchema.nullable(),
        state: draftStateSchema,
        text: z.string().nullable(),
        characters: z.int(),
        characters_most: z.int().nullable(),
        check_state: versionCheckStateSchema.nullable(),
        checks_passed: z.int(),
        checks: z.int(),
      })
      .nullable(),
    /** The last request for a yes, or the release under a standing approval, and why it waits. */
    request: draftRequestSchema
      .pick({ id: true, state: true, waits_because: true, waits_check: true, second_reader: true })
      .extend({
        /** Set: it left, or leaves, by itself under this one. */
        standing_approval_id: idSchema.nullable(),
        expires_at: timestampSchema.nullable(),
      })
      .nullable(),
    placement: z
      .strictObject({ id: idSchema, state: placementStateSchema, posted_at: timestampSchema })
      .nullable(),
    /** When the store says that its reply was written. */
    shown_at: timestampSchema.nullable(),
  }),
});

/* ---------------------------------------------------------------------------------------- experiments */

/** How a start or a stop reaches the store. Chapter 11 section 5.3. */
export const experimentRouteSchema = z.enum(['api', 'browser', 'by_hand']);

const experimentAssetSchema = z.strictObject({
  id: idSchema,
  kind: z.string(),
  name: z.string(),
  place: z.int().nullable(),
  file_id: idSchema.nullable(),
  video_url: z.string().nullable(),
});

/** An open request for a person's yes, or the last one. */
const experimentRequestSchema = z.strictObject({
  approval_id: idSchema,
  state: draftRequestSchema.shape.state,
  expires_at: timestampSchema.nullable(),
});

/** The console's own verdict. `none`: it shows no difference. */
export const experimentVerdictSchema = z.enum(['better', 'worse', 'none']);

const armFiguresSchema = z.strictObject({
  visitors: z.int().nonnegative().nullable(),
  installs: z.int().nonnegative().nullable(),
});

const experimentResultSchema = z.strictObject({
  verdict: experimentVerdictSchema,
  /** The last day that the console's figures cover. Null: it ended after 42 days with nothing recorded. */
  figures_until: dateSchema.nullable(),
  current: armFiguresSchema.nullable(),
  variant: armFiguresSchema.nullable(),
  /** The range of the difference, in percent, as the console gives it. */
  difference_percent: z.strictObject({ low: z.number(), high: z.number() }).nullable(),
  /** The screenshot of the console. */
  file_id: idSchema.nullable(),
  recorded: z.strictObject({ by: actorSchema.nullable(), at: timestampSchema }).nullable(),
});

/** A listing test: one element, one variant against the listing as it is, one listing. Chapter 11 section 5.3. */
export const storeExperimentSchema = z.strictObject({
  id: idSchema,
  product_id: idSchema,
  store: storeKeySchema,
  /** Null: its listing was removed from the product. */
  source_id: idSchema.nullable(),
  locale: z.string(),
  element: experimentElementSchema,
  /** The field of the listing that a text takes, such as `short_description`. Null for pictures and videos. */
  field: z.string().nullable(),
  /** What the listing has there now, as it was read last. Null: it was not read, or the element is no text. */
  current: z.strictObject({ text: z.string(), characters: z.int(), read_at: timestampSchema }).nullable(),
  variant: z.strictObject({
    name: z.string(),
    /** What is different, for the person who decides. */
    note: z.string().nullable(),
    text: z.string().nullable(),
    characters: z.int().nullable(),
    characters_most: z.int().nullable(),
    /** The name of an icon that is inside the app's build. Apple tests no other. */
    app_icon_name: z.string().nullable(),
    assets: z.array(
      experimentAssetSchema.extend({
        /**
         * It is there and passed its demo-data check. An experiment starts with no other, and with none that
         * needs an update: `lacks` says which.
         */
        can_be_used: z.boolean(),
      }),
    ),
    /** The draft of the text, which the checks read. */
    draft: z
      .strictObject({
        id: idSchema,
        version_id: idSchema,
        state: draftStateSchema,
        check_state: versionCheckStateSchema.nullable(),
        checks_passed: z.int(),
        checks: z.int(),
      })
      .nullable(),
  }),
  /** Of a hundred visitors, how many see one of the two. Half of them see the variant. */
  share_percent: z.int(),
  /** The size of difference that would matter, in the words that were written before the start. */
  size_that_matters: z.string().nullable(),
  /** On Google Play: the confidence level set at the start. */
  confidence_level: z.number().nullable(),
  planned_start_on: dateSchema.nullable(),
  state: storeExperimentStateSchema,
  started_at: timestampSchema.nullable(),
  /** The first day its result may be read, and the last day it may run for now. */
  read_after: dateSchema.nullable(),
  last_day: dateSchema.nullable(),
  /** Null: it did not start. */
  progress: z
    .strictObject({
      /** The days since its start. */
      day: z.int(),
      of_days: z.int(),
      can_be_read: z.boolean(),
    })
    .nullable(),
  /** How its start would reach the store today. Null once it started. */
  route: experimentRouteSchema.nullable(),
  /** While it is planned: what has to be given or to pass before its start can be asked. Empty: nothing. */
  lacks: z.array(z.string()),
  /** While it is planned: what is on the listing before it, in a sentence. Null: nothing. */
  waits_for: z.string().nullable(),
  start_request: experimentRequestSchema.nullable(),
  stop_request: experimentRequestSchema.nullable(),
  /** The task that starts, stops or reads it by hand. */
  task: z.strictObject({ id: idSchema, state: taskStateSchema }).nullable(),
  /**
   * Null until it is recorded, and never there before the read date. The words of the console are in the
   * answer's `outside`, under the source `store_experiment:<id>`.
   */
  result: experimentResultSchema.nullable(),
  ended_at: timestampSchema.nullable(),
  applied_at: timestampSchema.nullable(),
  stopped_at: timestampSchema.nullable(),
  plan_item: z.strictObject({ id: idSchema, title: z.string() }).nullable(),
  created: z.strictObject({ by: actorSchema.nullable(), at: timestampSchema }),
  updated_at: timestampSchema,
});

/** What both releases say of the experiment and of the way to the store. */
const experimentTargetFields = {
  experiment_id: idSchema,
  product_id: idSchema,
  store: storeKeySchema,
  /** The app's id in the store. */
  store_item_id: z.string().nullable(),
  source_id: idSchema.nullable(),
  locale: z.string(),
  element: experimentElementSchema,
  route: experimentRouteSchema,
  /** For the route `api`. */
  connection_id: idSchema.nullable(),
  /** For the route `browser`: the account that is signed in to the console. */
  account: z.strictObject({ id: idSchema, handle: z.string() }).nullable(),
};

/** Every setting of a start, as a person says yes to it and as it is made in the store. */
export const experimentStartPayloadSchema = z.strictObject({
  ...experimentTargetFields,
  field: z.string().nullable(),
  current_text: z.string().nullable(),
  variant: z.strictObject({
    name: z.string(),
    text: z.string().nullable(),
    app_icon_name: z.string().nullable(),
    assets: z.array(experimentAssetSchema),
  }),
  share_percent: z.int(),
  size_that_matters: z.string(),
  confidence_level: z.number().nullable(),
  /** The planned day, where it is still to come. With `send_at` nothing leaves before it. */
  start_on: dateSchema.nullable(),
  send_at: timestampSchema.optional(),
  /** Its result is not read before the first, and it does not run longer than the second. */
  days: z.strictObject({ read_after: z.int(), most: z.int() }),
});
export type ExperimentStartPayload = z.infer<typeof experimentStartPayloadSchema>;

/** The stop of one experiment. A stopped one has no result, and does not start again. */
export const experimentStopPayloadSchema = z.strictObject({
  ...experimentTargetFields,
  variant_name: z.string(),
  /** Null: the store still reviews the variant. */
  started_on: dateSchema.nullable(),
});
export type ExperimentStopPayload = z.infer<typeof experimentStopPayloadSchema>;

/** The caller's own words on why. The approval page shows them beside the request. */
const askNote = z.string().trim().min(1).max(4000).optional();

const releasedExperimentSchema = z.strictObject({
  approval_id: idSchema,
  experiment: storeExperimentSchema,
  /** For the routes `api` and `browser`: when the platform does it in the store. Null: a person does. */
  leaves_at: timestampSchema.nullable(),
  /** For the route `by_hand`: the task that lists every setting. */
  task_id: idSchema.nullable(),
});

const variantInputSchema = z.strictObject({
  name: z.string().trim().min(1).max(100).optional(),
  note: z.string().trim().min(1).max(2000).nullable().optional(),
  /** For a text: the new text of the field. It is saved as a draft, so that every check reads it. */
  text: z.string().trim().min(1).max(20_000).optional(),
  /** For a text that is written already: its draft, whose newest version has the field. */
  draft_id: idSchema.optional(),
  /** For the icon on the App Store: its name inside the app's build. */
  app_icon_name: z.string().trim().min(1).max(200).optional(),
  /** For pictures and videos: the assets, in the order in which they are shown. */
  asset_ids: z.array(idSchema).min(1).max(10).optional(),
});

/** Which listing: its store, and its source where the product has more than one there. */
const ofListing = { product_id: idSchema, store: storeKeySchema, source_id: idSchema.optional() };

const termTextSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((text) => !/\p{Cc}/u.test(text), { error: 'Words on one line' });

export default mainContracts('store', {
  'store.listing_get': operation({
    input: z.strictObject({
      ...ofListing,
      /** Left out: English where the listing has it, else the language that was read first. */
      locale: storeLocaleSchema.optional(),
    }),
    output: storeListingSchema,
  }),
  'store.listing_history': operation({
    input: z.strictObject({
      ...pageFields,
      ...ofListing,
      /** Left out: every language. */
      locale: storeLocaleSchema.optional(),
    }),
    output: pageOf(listingReadingSchema),
  }),
  'store.listing_refresh': operation({
    input: z.strictObject(ofListing),
    /** The store is read by a job. `store.listing_get` then has a later `last_checked_at`. */
    output: z.strictObject({
      source: listingSourceSchema,
      asked_at: timestampSchema,
      /** The last reading before this one. Null: there is none. */
      last_checked_at: timestampSchema.nullable(),
    }),
  }),
  'store.keyword_list': operation({
    input: z.strictObject({
      ...pageFields,
      product_id: idSchema,
      store: storeKeySchema.optional(),
      source_id: idSchema.optional(),
      state: z.enum(['active', 'removed']).default('active'),
      /** How many days back the readings go. */
      days: z.int().min(1).max(400).default(90),
    }),
    output: pageOf(storeTermSchema),
  }),
  'store.keyword_save': operation({
    input: z.strictObject({
      product_id: idSchema,
      action: z.enum(['add', 'remove']),
      /** To remove: the term. Its readings are kept. */
      term_id: idSchema.optional(),
      /** To add: the listing, as in `store.listing_get`, and the words that a person types in the store. */
      store: storeKeySchema.optional(),
      source_id: idSchema.optional(),
      text: termTextSchema.optional(),
      /** Two letters. Left out: the storefront of the listing, else the United States. */
      country: z
        .string()
        .regex(/^[A-Za-z]{2}$/, 'Two letters, such as us')
        .optional(),
      language: storeLocaleSchema.optional(),
      device: storeTermDeviceSchema.optional(),
    }),
    output: storeTermSchema,
  }),
  'store.review_list': operation({
    input: z.strictObject({
      ...pageFields,
      product_id: idSchema,
      store: storeKeySchema.optional(),
      stars: z.array(z.int().min(1).max(5)).min(1).optional(),
      kind: reviewKindSchema.optional(),
      hostile: z.boolean().optional(),
      reply: z.array(reviewReplyStateSchema).min(1).optional(),
      /** Written on this day or later, and on this day or earlier, in the organization's own zone. */
      from: dateSchema.optional(),
      to: dateSchema.optional(),
    }),
    output: pageOf(storeReviewSchema),
  }),
  'store.experiment_list': operation({
    input: z.strictObject({
      ...pageFields,
      product_id: idSchema,
      store: storeKeySchema.optional(),
      source_id: idSchema.optional(),
      locale: storeLocaleSchema.optional(),
      state: z.array(storeExperimentStateSchema).min(1).optional(),
    }),
    /** The newest first. */
    output: pageOf(storeExperimentSchema),
  }),
  'store.experiment_get': operation({
    input: z.strictObject({ experiment_id: idSchema }),
    output: storeExperimentSchema,
  }),
  'store.experiment_save': operation({
    input: z.strictObject({
      /** The planned one that changes. Left out: a new one, with a listing, an element and a variant. */
      experiment_id: idSchema.optional(),
      product_id: idSchema.optional(),
      store: storeKeySchema.optional(),
      source_id: idSchema.optional(),
      /** Left out for a new one: the language that `store.listing_get` shows. */
      locale: storeLocaleSchema.optional(),
      element: experimentElementSchema.optional(),
      /** For a description on Google Play. Left out: `short_description`. */
      field: z.enum(['short_description', 'full_description']).optional(),
      variant: variantInputSchema.optional(),
      /** Left out for a new one: 50. */
      share_percent: z.int().min(1).max(100).optional(),
      /** Needed for a new one: the size of difference that would matter, such as "5 more installs of 100". */
      size_that_matters: z.string().trim().min(1).max(1000).optional(),
      /** On Google Play, in percent, such as 90. Its start needs one. */
      confidence_level: z.number().gt(0).lt(100).multipleOf(0.01).nullable().optional(),
      planned_start_on: dateSchema.nullable().optional(),
      plan_item_id: idSchema.nullable().optional(),
    }),
    output: storeExperimentSchema,
  }),
  'store.experiment_start': operation({
    input: z.strictObject({ experiment_id: idSchema, note: askNote }),
    output: releasedExperimentSchema,
  }),
  'store.experiment_stop': operation({
    input: z.strictObject({ experiment_id: idSchema, note: askNote }),
    output: releasedExperimentSchema,
  }),
  'store.experiment_record': operation({
    input: z.strictObject({
      experiment_id: idSchema,
      /** What the store itself says. Nothing is worked out from the figures. */
      verdict: experimentVerdictSchema,
      /** What the console shows, word for word. */
      words: z.string().trim().min(1).max(4000),
      /** The last day that the console's figures cover. They have to reach the day before the read date. */
      figures_until: dateSchema,
      current: armFiguresSchema.optional(),
      variant: armFiguresSchema.optional(),
      difference_percent: z
        .strictObject({ low: z.number(), high: z.number() })
        .refine(({ low, high }) => low <= high, { error: 'The lower end first' })
        .optional(),
      /**
       * The screenshot of the console: an uploaded image, or one that a session kept. A result is stored with it
       * alone. It can be left out while the experiment runs on.
       */
      file_id: idSchema.optional(),
    }),
    /**
     * With no verdict before day 42 nothing is stored: the experiment runs on, and `read_after` is the day of
     * the next look.
     */
    output: z.strictObject({
      outcome: z.enum(['recorded', 'runs_on']),
      experiment: storeExperimentSchema,
    }),
  }),
});
