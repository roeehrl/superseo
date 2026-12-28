/**
 * `asset` of the main registry: Images, videos and captures.
 * Chapter 11 sections 3 and 5.5, chapter 18a section 9.5, chapter 21 section 25, chapter 27 section 9.
 */
import { z } from 'zod';
import { assetStateSchema } from '../../manifest/machines/asset.ts';
import { fileStateSchema } from '../../manifest/machines/file.ts';
import { runStateSchema } from '../../manifest/machines/run.ts';
import { idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema, pageFields, pageOf } from '../fields.ts';
import { storeKeySchema, storeLocaleSchema } from './store.ts';

export const assetKindSchema = z.enum([
  'screenshot',
  'preview_video',
  'icon',
  'feature_graphic',
  'promo_tile',
  'social_preview',
  'press_kit',
  'demo_recording',
]);
export type AssetKind = z.infer<typeof assetKindSchema>;

/** The size of a store that an asset fits, in the store's own word, such as `iPad 13-inch`. */
export const storeSizeSchema = z.string().trim().min(1).max(80);

/** `assets.where_used`: a place that shows it and that no draft and no experiment says. */
export const assetPlaceSchema = z.strictObject({
  kind: z.enum(['listing', 'page', 'readme', 'press_kit', 'other']),
  /** In words, such as "Pad's own site". */
  name: z.string().trim().min(1).max(200),
  url: z.httpUrl().max(2000).optional(),
});

const assetUseSchema = z.strictObject({
  kind: z.enum(['listing', 'page', 'readme', 'press_kit', 'other', 'draft', 'experiment']),
  name: z.string(),
  url: z.string().nullable(),
  /** The draft or the experiment. */
  record_id: idSchema.nullable(),
  /** The draft waits: the asset cannot be removed until it is decided. */
  waits: z.boolean(),
});

export const assetSchema = z.strictObject({
  id: idSchema,
  product_id: idSchema,
  kind: assetKindSchema,
  /** What it shows: its own name, else that of its scene, else that of its file. */
  name: z.string(),
  /** Null: it belongs to no store. */
  store: storeKeySchema.nullable(),
  store_size: z.string().nullable(),
  locale: z.string().nullable(),
  /** Its place in its set, from 1. */
  place: z.int().nullable(),
  width_px: z.int().nullable(),
  height_px: z.int().nullable(),
  duration_seconds: z.int().nullable(),
  /** Null: nothing was made yet, or it is a video at an address. `file.get` gives its address. */
  file: z
    .strictObject({
      id: idSchema,
      name: z.string(),
      content_type: z.string(),
      size_bytes: z.int().nullable(),
      state: fileStateSchema,
    })
    .nullable(),
  video_url: z.string().nullable(),
  state: assetStateSchema,
  /** Why it needs an update or is missing. */
  state_reason: z.string().nullable(),
  /** The version of the product that it shows. */
  shows_version: z.string().nullable(),
  /** The demo-data check. Null: there is nothing to check. */
  check: z
    .strictObject({
      result: z.enum(['pending', 'pass', 'warn', 'fail', 'not_run', 'stale']),
      checked_at: timestampSchema.nullable(),
      /** What it found, or why it could not run. */
      reasons: z.array(z.string()),
      /** The person who looked at what the check could not read, and stated that it shows demo data only. */
      seen: z.strictObject({ by: actorSchema.nullable(), at: timestampSchema }).nullable(),
    })
    .nullable(),
  /** A draft may use it: it is there and passed its demo-data check. One that needs an update still can. */
  can_be_used: z.boolean(),
  where_used: z.array(assetUseSchema),
  /** Null: it was never made. */
  made: z
    .strictObject({
      how: z.enum(['captured', 'uploaded']),
      /** Who uploaded it, or the agent that recorded it. */
      by: actorSchema.nullable(),
      at: timestampSchema,
      ai_made_or_edited: z.boolean(),
      /** The person who uploaded it stated that it shows demo data only. */
      demo_statement: z.boolean(),
      scene: z.strictObject({ id: idSchema, scene: z.int(), name: z.string() }).nullable(),
      run_id: idSchema.nullable(),
      /** The demo source that a capture ran against. */
      source_id: idSchema.nullable(),
    })
    .nullable(),
  /** The item of the plan behind it. */
  plan_item: z.strictObject({ id: idSchema, title: z.string() }).nullable(),
  created_at: timestampSchema,
  updated_at: timestampSchema,
});

/** One size that a scene is recorded in: an entry of `capture_scripts.sizes`. */
export const captureSizeSchema = z.strictObject({
  kind: assetKindSchema,
  store: storeKeySchema.optional(),
  store_size: storeSizeSchema.optional(),
  width_px: z.int().min(1).max(20_000),
  height_px: z.int().min(1).max(20_000),
});

/** One step of a scripted demo: an entry of `capture_scripts.steps`. */
export const captureStepSchema = z.strictObject({
  /** What is done, in words that the Operator follows. */
  text: z.string().trim().min(1).max(1000),
  /** A still is taken after it. */
  still: z.boolean().optional(),
});

export const captureSceneSchema = z.strictObject({
  id: idSchema,
  /** Its number in the plan. */
  scene: z.int(),
  name: z.string(),
  steps: z.array(captureStepSchema),
  sizes: z.array(captureSizeSchema),
  languages: z.array(storeLocaleSchema),
  duration_seconds: z.int().nullable(),
  /** Where the script is a file in the product's own repository. */
  repository_path: z.string().nullable(),
  /** The demo workspace it runs against. Null: none is chosen, or its source is gone. */
  demo_source: z.strictObject({ id: idSchema, name: z.string(), is_demo: z.boolean() }).nullable(),
  /** Its recording can start. */
  can_record: z.boolean(),
  /** Why not, and what to do first. Null: it can. */
  cannot_record: z.string().nullable(),
  last_run: z
    .strictObject({
      run_id: idSchema.nullable(),
      at: timestampSchema,
      /** That of the run: it still records while this is `queued`, `running` or `waiting`. Null: the run is gone. */
      state: runStateSchema.nullable(),
      /** What failed. Null: nothing did, so far. */
      error: z.string().nullable(),
    })
    .nullable(),
  /** The assets that were made of it, by store, and no gap. A null store is for those that belong to none. */
  used_in: z.array(
    z.strictObject({ store: storeKeySchema.nullable(), kind: assetKindSchema, assets: z.int() }),
  ),
  updated: z.strictObject({ by: actorSchema.nullable(), at: timestampSchema }),
});

/** A product's capture plan. No scene: the product has none yet. */
export const capturePlanSchema = z.strictObject({
  product_id: idSchema,
  scenes: z.array(captureSceneSchema),
  /** Of all scenes together. Null: a scene does not say how long it is. */
  duration_seconds: z.int().nullable(),
  /** The sources that are marked as demo data. Empty: nothing can be recorded until one is marked. */
  demo_sources: z.array(z.strictObject({ id: idSchema, name: z.string() })),
});

/** One scene of the plan, as it is to be. Its number is its place in the list. */
export const captureSceneInputSchema = z.strictObject({
  /** The scene that is there. Left out: a new one. */
  id: idSchema.optional(),
  name: z.string().trim().min(1).max(200),
  /** Empty for a scene whose script is written later, or is a file in the repository. */
  steps: z.array(captureStepSchema).max(100).default([]),
  sizes: z.array(captureSizeSchema).max(40).default([]),
  /** Empty: it is recorded in one language, which nobody named. */
  languages: z.array(storeLocaleSchema).max(80).default([]),
  duration_seconds: z.int().min(1).max(3600).nullable().default(null),
  /** For a native app: the script in the product's own repository, which its build or a person runs. */
  repository_path: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .regex(
      /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[^\\\r\n]+$/,
      'A path inside the repository, such as tests/scene_1.kt',
    )
    .nullable()
    .default(null),
  /** A source of the product that is marked as demo data. Nothing else is ever recorded. */
  demo_source_id: idSchema.nullable().default(null),
});

/** One file that a recording makes: a size and a language of its scene. An entry of `capture_scripts.last_run_files`. */
export const captureFileSchema = z.strictObject({
  file_id: idSchema,
  kind: assetKindSchema,
  store: storeKeySchema.nullable(),
  store_size: z.string().nullable(),
  locale: storeLocaleSchema.nullable(),
  width_px: z.int(),
  height_px: z.int(),
});

const pixels = z.int().min(1).max(20_000);

export default mainContracts('asset', {
  'asset.list': operation({
    input: z.strictObject({
      ...pageFields,
      product_id: idSchema,
      state: assetStateSchema.optional(),
      kind: assetKindSchema.optional(),
      /** `none`: those that belong to no store, such as a press kit. */
      store: z.union([storeKeySchema, z.literal('none')]).optional(),
      locale: storeLocaleSchema.optional(),
    }),
    output: pageOf(assetSchema).extend({
      /** Of all assets that the other filters leave, whatever their state. */
      counts: z.strictObject({ current: z.int(), needs_update: z.int(), missing: z.int() }),
    }),
  }),
  'asset.get': operation({
    input: z.strictObject({ asset_id: idSchema }),
    output: assetSchema,
  }),
  'asset.save': operation({
    input: z.strictObject({
      product_id: idSchema,
      /** An asset that is there, or that the plan asks for. Left out: a new one. */
      asset_id: idSchema.optional(),
      /** Needed for a new one that is uploaded. It never changes. */
      kind: assetKindSchema.optional(),
      name: z.string().trim().max(200).optional(),
      store: storeKeySchema.nullable().optional(),
      store_size: storeSizeSchema.nullable().optional(),
      locale: storeLocaleSchema.nullable().optional(),
      place: z.int().min(1).max(1000).nullable().optional(),
      width_px: pixels.nullable().optional(),
      height_px: pixels.nullable().optional(),
      duration_seconds: z.int().min(1).max(86_400).nullable().optional(),
      /** Left out with a new `content`: it is not known. */
      shows_version: z.string().trim().min(1).max(60).nullable().optional(),
      plan_item_id: idSchema.nullable().optional(),
      /** The places that show it, instead of those that it has. Drafts and experiments are found by themselves. */
      where_used: z.array(assetPlaceSchema).max(100).optional(),
      /**
       * For one whose check says `not_run`: a person looked at it, and states that it shows demo data only. It is
       * kept with their name. No agent can say it, and nothing clears a check that failed.
       */
      demo_data_seen: z.literal(true).optional(),
      /**
       * What it is. Left out: what is known about it changes, and its picture stays. A new one takes its sizes and
       * its version from this call alone.
       */
      content: z
        .strictObject({
          /** An upload, or a file of `asset.capture_start`. */
          file_id: idSchema.optional(),
          /**
           * A video that a store takes as an address. With its file as well, the check reads the frames of the file.
           * With the address alone a person has to look at it.
           */
          video_url: z.httpUrl().max(2000).optional(),
          /** `captured`: the last recording of a scene made the file. Everything else is `uploaded`. */
          made_how: z.enum(['uploaded', 'captured']),
          /** For an upload: the person states that it shows demo data only. It is kept with their name. */
          shows_demo_data_only: z.literal(true).optional(),
          /**
           * The scene of the plan that asks for it. The asset that is missing there becomes this one. A capture has
           * its scene, its size and its language from its recording, so for one it can be left out.
           */
          capture_script_id: idSchema.optional(),
          /** For a capture: the demo source of its scene. It can be left out. */
          source_id: idSchema.optional(),
          /** An image model made or edited it. */
          ai_made_or_edited: z.boolean().default(false),
        })
        .optional(),
    }),
    output: assetSchema,
  }),
  'asset.capture_plan_get': operation({
    input: z.strictObject({ product_id: idSchema }),
    output: capturePlanSchema,
  }),
  'asset.capture_plan_save': operation({
    input: z.strictObject({
      product_id: idSchema,
      /** The whole plan, in its order. A scene that is not named goes, and what was made of it stays. */
      scenes: z.array(captureSceneInputSchema).max(50),
    }),
    output: capturePlanSchema,
  }),
  'asset.capture_start': operation({
    input: z.strictObject({
      /** The scene. It is recorded in all of its sizes and languages. */
      capture_script_id: idSchema,
    }),
    /** `browser.session_get` shows the recording as it is made. */
    output: z.strictObject({
      capture_script_id: idSchema,
      run_id: idSchema,
      session_id: idSchema,
      task_id: idSchema,
      started_at: timestampSchema,
      /**
       * One for each size and language. Each is `preparing` until the recording has stored it. `asset.save` then
       * takes its id as `captured`.
       */
      files: z.array(captureFileSchema),
    }),
  }),
  'asset.remove': operation({
    input: z.strictObject({ asset_id: idSchema }),
    output: z.strictObject({
      asset_id: idSchema,
      /** Null: it is gone. Else the capture plan still asks for it, and it is `missing` now. */
      asset: assetSchema.nullable(),
      /** The file of a capture goes with its asset. An upload stays among the files, and `file.delete` removes it. */
      file_deleted: z.boolean(),
    }),
  }),
});
