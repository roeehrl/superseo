/**
 * Screenshots, previews and the images of events: Apple's asset library, and where its files are shown.
 * Chapter 11 section 5.2.
 *
 * A file goes into the library once, and a placement puts it on a listing, a custom page, an event or the
 * variant of an experiment. A placement is never changed: another picture is another placement.
 */
import { z } from 'zod';
import { type ConnectorContext, read, write } from '../../core/adapter.ts';
import {
  type Api,
  apiOf,
  appId,
  bare,
  fileKey,
  isRefusedAddress,
  linked,
  ofApp,
  pick,
  recordId,
  ref,
  refs,
  resource,
  text,
  toOne,
  wrong,
} from './client.ts';

const problems = z
  .array(z.object({ code: text, description: text }))
  .nullish()
  .transform((details) => (details ?? []).map(({ code, description }) => description ?? code ?? ''));

const places = {
  version: 'appStoreVersionLocalization',
  custom_page: 'appCustomProductPageLocalization',
  experiment: 'appStoreVersionExperimentTreatmentLocalization',
  event: 'appEventLocalization',
} as const;
type Place = keyof typeof places;
const placeKeys = ['version', 'custom_page', 'experiment', 'event'] as const;

const kinds = {
  image: { type: 'appAssetLibraryImages', of: 'image', list: 'images' },
  video: { type: 'appAssetLibraryVideos', of: 'video', list: 'videos' },
} as const;
type Kind = keyof typeof kinds;
const kindKeys = ['image', 'video'] as const;

// -------------------------------------------------------------------------------------------- placements

const placementTypes = [
  'APP_SCREENSHOT',
  'APP_PREVIEW',
  'EVENT_CARD_ASSET',
  'EVENT_DETAILS_PAGE_ASSET',
] as const;

const placementSchema = linked(
  'appAssetLibraryPlacements',
  { placementType: z.string(), placementGroup: text, state: text, stateDetails: problems },
  { image: toOne, video: toOne },
);
const imageSchema = resource('appAssetLibraryImages', {
  fileName: text,
  imageAsset: z
    .object({ templateUrl: z.string(), width: z.int(), height: z.int() })
    .nullish()
    .transform((value) => value ?? null),
});
const videoSchema = resource('appAssetLibraryVideos', { fileName: text, videoAsset: text });

/** Apple gives the address of an image with places for its size and its form. */
const imageAddress = ({
  templateUrl,
  width,
  height,
}: {
  templateUrl: string;
  width: number;
  height: number;
}) => templateUrl.replace('{w}', String(width)).replace('{h}', String(height)).replace('{f}', 'png');

/** What is shown in one place, in its order. */
export async function placementsOf(api: Api, place: Place, localizationId: string, query = {}) {
  const { items, included } = await api.list(
    `/v1/${places[place]}s/${localizationId}/placements`,
    { sort: 'placementGroupPosition', include: 'image,video', ...query },
    placementSchema,
  );
  const images = pick(included, 'appAssetLibraryImages', imageSchema);
  const videos = pick(included, 'appAssetLibraryVideos', videoSchema);
  return items.map(({ id, attributes, relationships }) => {
    const image = images.get(relationships.image ?? '');
    const video = videos.get(relationships.video ?? '');
    const asset = image?.attributes.imageAsset ?? null;
    return {
      placement_id: id,
      type: attributes.placementType,
      /** The kind of screen, such as `IPHONE_DYNAMIC_ISLAND_LARGE_PROFILE`. */
      group: attributes.placementGroup,
      asset_id: relationships.image ?? relationships.video,
      file_name: image?.attributes.fileName ?? video?.attributes.fileName ?? null,
      url: asset === null ? (video?.attributes.videoAsset ?? null) : imageAddress(asset),
      width: asset?.width ?? null,
      height: asset?.height ?? null,
      state: attributes.state,
      problems: attributes.stateDetails,
    };
  });
}

const placeArgs = z
  .strictObject({
    /** What the pictures belong to, and the id of its language there. */
    place: z.enum(placeKeys),
    localization_id: recordId,
    ...ofApp(),
    kind: z.enum(kindKeys).default('image'),
    type: z.enum(placementTypes),
    /**
     * From `asset_specs`, for this type. Only for an event may it be null: Apple's articles describe a group
     * for every placement, and its specification lets it be left out.
     */
    group: z
      .string()
      .regex(/^[A-Z0-9_]+$/)
      .nullable(),
    /** The whole row, in its order: what is not in it is taken away. Empty clears it. */
    asset_ids: z.array(recordId).max(10),
  })
  .refine(({ type, asset_ids }) => type === 'APP_SCREENSHOT' || asset_ids.length <= 3, {
    error: 'The App Store shows at most three previews',
  })
  .refine(({ type, kind }) => type.startsWith('EVENT_') || (type === 'APP_PREVIEW') === (kind === 'video'), {
    error: 'A preview is a video, and a screenshot is an image',
  })
  .refine(({ asset_ids }) => new Set(asset_ids).size === asset_ids.length, {
    error: 'The same picture is there twice',
  })
  .refine(({ place, type }) => (place === 'event') === type.startsWith('EVENT_'), {
    error: 'Pictures of an event belong to an event, and screenshots to a page',
  })
  .refine(({ place, group }) => place === 'event' || group !== null, {
    error: 'A page needs the kind of screen',
  })
  .refine(({ place, asset_ids }) => place !== 'event' || asset_ids.length <= 1, {
    error: 'An event has one picture in each place',
  });

const rowOf = (api: Api, { place, localization_id, type, group }: z.infer<typeof placeArgs>) =>
  placementsOf(api, place, localization_id, {
    'filter[placementType]': type,
    'filter[placementGroup]': group,
  });
const isRow = (row: readonly { asset_id: string | null }[], wanted: readonly string[]) =>
  row.length === wanted.length && row.every(({ asset_id }, index) => asset_id === wanted[index]);
const idsOf = (row: readonly { placement_id: string }[]) => ({
  placement_ids: row.map(({ placement_id }) => placement_id),
});

const placeAssets = write({
  capability: 'listing.write',
  args: placeArgs,
  answer: z.object({ placement_ids: z.array(z.string()) }),
  repeat: 'find',
  async find(context, args) {
    const row = await rowOf(apiOf(context, 'write'), args);
    return isRow(row, args.asset_ids) ? idsOf(row) : null;
  },
  async run(context, args) {
    const api = apiOf(context, 'write');
    const { place, localization_id, type, group, kind, asset_ids } = args;
    const row = await rowOf(api, args);
    if (isRow(row, asset_ids)) return idsOf(row);
    // First away, then in: a full row takes no more.
    const kept: { asset_id: string | null; placement_id: string }[] = [];
    for (const held of row) {
      if (held.asset_id !== null && asset_ids.includes(held.asset_id)) kept.push(held);
      else await api.remove(`/v1/appAssetLibraryPlacements/${held.placement_id}`);
    }
    const added = [];
    for (const asset_id of asset_ids.filter((id) => !kept.some((held) => held.asset_id === id))) {
      const { id } = await api.send(
        'POST',
        '/v1/appAssetLibraryPlacements',
        {
          data: {
            type: 'appAssetLibraryPlacements',
            attributes: { placementType: type, ...(group === null ? {} : { placementGroup: group }) },
            relationships: {
              [kinds[kind].of]: ref(kinds[kind].type, asset_id),
              [places[place]]: ref(`${places[place]}s`, localization_id),
            },
          },
        },
        bare('appAssetLibraryPlacements'),
      );
      added.push({ asset_id, placement_id: id });
    }
    // Apple puts a new one last, and orders none of an event.
    const now = [...kept, ...added];
    const wanted = asset_ids.flatMap((id) => now.find(({ asset_id }) => asset_id === id) ?? []);
    if (place !== 'event' && !isRow(now, asset_ids)) {
      await api.post('/v1/appAssetLibraryPlacementOrderingRequests', {
        data: {
          type: 'appAssetLibraryPlacementOrderingRequests',
          attributes: { placementGroup: group },
          relationships: {
            orderedPlacements: refs('appAssetLibraryPlacements', idsOf(wanted).placement_ids),
            [places[place]]: ref(`${places[place]}s`, localization_id),
          },
        },
      });
    }
    return idsOf(wanted);
  },
});

// ------------------------------------------------------------------------------------------------- upload

const uploadSchema = z.object({
  method: z.literal('PUT'),
  url: z.url(),
  offset: z.int().min(0),
  length: z.int().min(1),
  requestHeaders: z.array(z.object({ name: z.string(), value: z.string() })).nullish(),
});
const assetSchema = (kind: Kind) =>
  resource(kinds[kind].type, {
    referenceName: text,
    state: z.string(),
    stateDetails: problems,
    uploadOperations: z.array(uploadSchema).nullish(),
  });
type Asset = z.infer<ReturnType<typeof assetSchema>>;

const waiting = 'AWAITING_UPLOAD';

async function libraryOf(api: Api, app: string): Promise<string> {
  const { data } = await api.get(`/v1/apps/${app}/assetLibrary`, {}, bare('appAssetLibraries'));
  return data.id;
}

export const tryLibrary = (api: Api, app: string) =>
  api.getIfThere(`/v1/apps/${app}/assetLibrary`, bare('appAssetLibraries'));

/**
 * Our name for the file in the library holds the key of the write, which is how it is found again. Apple reads
 * a comma in a filter as the end of one value, so there is none in it.
 */
const referenceOf = (fileName: string, key: string) =>
  `${fileName.replaceAll(',', '_')} (${encodeURIComponent(key)})`;

async function uploaded(api: Api, library: string, kind: Kind, reference: string): Promise<Asset | null> {
  const { items } = await api.list(
    `/v1/appAssetLibraries/${library}/${kinds[kind].list}`,
    { 'filter[referenceName]': reference },
    assetSchema(kind),
  );
  const ours = items.find(
    ({ attributes }) => attributes.referenceName === reference && attributes.state !== 'FAILED',
  );
  return ours ?? null;
}

const assetOf = async (api: Api, kind: Kind, id: string): Promise<Asset> =>
  (await api.get(`/v1/${kinds[kind].type}/${id}`, {}, assetSchema(kind))).data;

const fileArgs = {
  app_id: appId,
  kind: z.enum(kindKeys),
  /** `listing` for screenshots and previews, `creative` for the pictures of an event. */
  use: z.enum(['listing', 'creative']),
  file_name: z.string().regex(/^[^/\\\r\n]{1,100}\.[A-Za-z0-9]{2,4}$/),
  /** For a video: the moment of its still, as `00:00:05:00`. */
  still_at: z
    .string()
    .regex(/^\d{2}:\d{2}:\d{2}:\d{2}$/)
    .optional(),
};

interface NewFile {
  readonly kind: Kind;
  readonly use: 'listing' | 'creative';
  readonly file_name: string;
  readonly still_at?: string | undefined;
  readonly bytes: number;
}

/** Makes the record of a file, which says in which parts Apple wants it. */
const reserve = (api: Api, library: string, reference: string, file: NewFile): Promise<Asset> =>
  api.send(
    'POST',
    `/v1/${kinds[file.kind].type}`,
    {
      data: {
        type: kinds[file.kind].type,
        attributes: {
          category: file.use === 'listing' ? 'APP_SCREENSHOTS_AND_PREVIEWS' : 'CREATIVE_ASSETS',
          fileName: file.file_name,
          fileSize: file.bytes,
          referenceName: reference,
          ...(file.kind === 'video' && file.still_at !== undefined
            ? { previewFrameTimeCode: file.still_at }
            : {}),
        },
        relationships: { assetLibrary: ref('appAssetLibraries', library) },
      },
    },
    assetSchema(file.kind),
  );

/** The parts that Apple asks for, which make up the whole file. */
function partsOf({ attributes }: Asset, bytes: number) {
  const parts = attributes.uploadOperations ?? [];
  if (parts.reduce((sum, { length }) => sum + length, 0) !== bytes) {
    throw wrong('unexpected_answer', 'Apple asks for a file of another size', { happened: 'unknown' });
  }
  return parts;
}

async function sendPart(
  context: ConnectorContext,
  part: z.infer<typeof uploadSchema>,
  bytes: Uint8Array,
  repeat: 'safe' | 'once' = 'safe',
) {
  const headers = Object.fromEntries(
    (part.requestHeaders ?? []).map(({ name, value }) => [name.toLowerCase(), value]),
  );
  const { 'content-type': mime = 'application/octet-stream', ...others } = headers;
  try {
    // Without the token: the address is signed for this one file. The same bytes twice are the same file.
    await context.http.send({
      method: part.method,
      url: part.url,
      headers: others,
      body: { type: mime, bytes },
      answer: 'nothing',
      repeat,
      timeout_ms: 60_000,
    });
  } catch (error) {
    if (!isRefusedAddress(error)) throw error;
    throw wrong('unavailable', 'Apple did not take a part of the file', { happened: 'unknown' });
  }
}

/** Says that every part was sent. */
const commit = (api: Api, kind: Kind, id: string) => {
  const { type } = kinds[kind];
  return api.send(
    'PATCH',
    `/v1/${type}/${id}`,
    { data: { type, id, attributes: { uploaded: true } } },
    bare(type),
  );
};

/** Runs `work` for all of them, `most` at a time. After a failure nothing new is begun. */
async function together<Item>(items: readonly Item[], most: number, work: (item: Item) => Promise<void>) {
  const waitingItems = [...items];
  const failures: unknown[] = [];
  const one = async () => {
    while (failures.length === 0) {
      const item = waitingItems.shift();
      if (item === undefined) return;
      try {
        await work(item);
      } catch (error) {
        failures.push(error);
      }
    }
  };
  await Promise.all(Array.from({ length: most }, one));
  if (failures.length > 0) throw failures[0];
}

/** Apple takes the parts at once and in any order. */
const partsAtOnce = 4;
/** What one write has the time for. A larger file goes up in several: `reserve_asset` and the two after it. */
const largestWhole = 100 * 1024 * 1024;
const base64Length = (bytes: number) => Math.ceil(bytes / 3) * 4;

const uploadAsset = write({
  capability: 'listing.write',
  args: z.strictObject({
    ...fileArgs,
    /** The file, as base64. Its form and size have to be those of `asset_specs`. */
    content: z
      .string()
      .min(4)
      .max(base64Length(largestWhole), 'Too large for one write: bring it in parts, with reserve_asset')
      .pipe(z.base64()),
  }),
  answer: z.object({ asset_id: z.string() }),
  repeat: 'find',
  async find(context, { app_id, kind, file_name }, { key }) {
    const api = apiOf(context, 'write');
    const held = await uploaded(api, await libraryOf(api, app_id), kind, referenceOf(file_name, key));
    return held === null || held.attributes.state === waiting ? null : { asset_id: held.id };
  },
  async run(context, { app_id, content, ...file }, { key }) {
    const api = apiOf(context, 'write');
    const { kind } = file;
    const bytes = Buffer.from(content, 'base64');
    const library = await libraryOf(api, app_id);
    const reference = referenceOf(file.file_name, key);
    const held = await uploaded(api, library, kind, reference);
    if (held !== null && held.attributes.state !== waiting) return { asset_id: held.id };
    // One that was begun and not finished keeps its addresses.
    const made = held ?? (await reserve(api, library, reference, { ...file, bytes: bytes.length }));
    await together(partsOf(made, bytes.length), partsAtOnce, (part) =>
      sendPart(context, part, bytes.subarray(part.offset, part.offset + part.length)),
    );
    await commit(api, kind, made.id);
    return { asset_id: made.id };
  },
});

/** A large file is brought in several writes: the record, each part by itself, and the end. */
const reserveAsset = write({
  capability: 'listing.write',
  args: z.strictObject({ ...fileArgs, file_bytes: z.int().min(1) }),
  answer: z.object({
    asset_id: z.string(),
    /** Each is one `upload_asset_part`. Empty when the file is there already. */
    parts: z.array(z.object({ offset: z.int(), length: z.int() })),
  }),
  repeat: 'find',
  async find(context, { app_id, kind, file_name, file_bytes }, { key }) {
    const api = apiOf(context, 'write');
    const held = await uploaded(api, await libraryOf(api, app_id), kind, referenceOf(file_name, key));
    return held === null ? null : toReserved(held, file_bytes);
  },
  async run(context, { app_id, file_bytes, ...file }, { key }) {
    const api = apiOf(context, 'write');
    const library = await libraryOf(api, app_id);
    const reference = referenceOf(file.file_name, key);
    return toReserved(await reserve(api, library, reference, { ...file, bytes: file_bytes }), file_bytes);
  },
});
const toReserved = (made: Asset, bytes: number) => ({
  asset_id: made.id,
  parts:
    made.attributes.state === waiting
      ? partsOf(made, bytes).map(({ offset, length }) => ({ offset, length }))
      : [],
});

const uploadAssetPart = write({
  capability: 'listing.write',
  args: z.strictObject({
    asset_id: recordId,
    ...ofApp(),
    kind: z.enum(kindKeys),
    /** Of `parts`, and the bytes of just that part, as base64. */
    offset: z.int().min(0),
    content: z.base64().min(4),
  }),
  answer: z.object({ asset_id: z.string(), offset: z.int() }),
  repeat: 'find',
  /** Apple does not tell which parts it has. Until the end is said a part may be sent again, and so it is. */
  async find(context, { asset_id, kind, offset }) {
    const { attributes } = await assetOf(apiOf(context, 'write'), kind, asset_id);
    return attributes.state === waiting ? null : { asset_id, offset };
  },
  async run(context, { asset_id, kind, offset, content }) {
    const held = await assetOf(apiOf(context, 'write'), kind, asset_id);
    const { state, uploadOperations } = held.attributes;
    if (state !== waiting) throw wrong('invalid', `Apple takes no more parts of this file (${state})`);
    const bytes = Buffer.from(content, 'base64');
    const part = uploadOperations?.find((one) => one.offset === offset && one.length === bytes.length);
    if (part === undefined) throw wrong('invalid', 'Apple asked for no part with this place and size');
    await sendPart(context, part, bytes, 'once');
    return { asset_id, offset };
  },
});

const finishAsset = write({
  capability: 'listing.write',
  args: z.strictObject({ ...ofApp(), asset_id: recordId, kind: z.enum(kindKeys) }),
  answer: z.object({ asset_id: z.string() }),
  repeat: 'find',
  async find(context, { asset_id, kind }) {
    const { attributes } = await assetOf(apiOf(context, 'write'), kind, asset_id);
    return attributes.state === waiting ? null : { asset_id };
  },
  async run(context, { asset_id, kind }) {
    await commit(apiOf(context, 'write'), kind, asset_id);
    return { asset_id };
  },
});

const asset = read({
  capability: 'assets.read',
  args: z.strictObject({ ...ofApp(), asset_id: recordId, kind: z.enum(kindKeys) }),
  async run(context, { asset_id, kind }) {
    const data = await assetOf(apiOf(context, fileKey(context)), kind, asset_id);
    const { state, stateDetails } = data.attributes;
    return {
      asset_id: data.id,
      state,
      /** It can be placed: Apple has read the file and found nothing wrong. */
      is_ready: ![waiting, 'UPLOAD_COMPLETE', 'FAILED', 'REJECTED', 'ARCHIVED'].includes(state),
      problems: stateDetails,
    };
  },
});

// -------------------------------------------------------------------------------------------------- specs

const dimensions = z.object({
  minWidth: z.int(),
  maxWidth: z.int(),
  minHeight: z.int(),
  maxHeight: z.int(),
});
const spec = z.object({
  specId: z.string(),
  dimensions,
  compatiblePlacementTypes: z.array(z.string()),
  fileExtensions: z.array(z.string()).nullish(),
  maxFileSize: z.int().nullish(),
});
const refDataSchema = resource('appAssetLibraryRefData', {
  imageSpecs: z.array(spec.extend({ alphaAllowed: z.boolean().nullish() })),
  videoSpecs: z.array(
    spec.extend({
      duration: z.object({ min: text, max: text }).nullish(),
      audioRequired: z.boolean().nullish(),
    }),
  ),
  placementTypes: z.array(
    z.object({
      placementTypeId: z.string(),
      specMappings: z.array(z.object({ placementGroupId: text, specs: z.array(z.string()) })).nullish(),
    }),
  ),
  placementProfileGroups: z.array(
    z.object({ placementProfileGroupId: z.string(), platform: text, displayClassId: text }),
  ),
});

const toSpec = ({ specId, dimensions: size, compatiblePlacementTypes, ...more }: z.infer<typeof spec>) => ({
  id: specId,
  width: [size.minWidth, size.maxWidth],
  height: [size.minHeight, size.maxHeight],
  types: compatiblePlacementTypes,
  extensions: more.fileExtensions ?? [],
  most_bytes: more.maxFileSize ?? null,
});

/** Which sizes the App Store takes for which screen, as it is today: a new device brings a new one. */
const assetSpecs = read({
  capability: 'assets.read',
  args: z.strictObject({}),
  async run(context) {
    const api = apiOf(context, fileKey(context));
    const { items } = await api.list('/v1/appAssetLibraryRefData', {}, refDataSchema, { limit: null });
    const all = items.map(({ attributes }) => attributes);
    const groups = new Map(
      all
        .flatMap(({ placementProfileGroups }) => placementProfileGroups)
        .map((group) => [group.placementProfileGroupId, group]),
    );
    return {
      images: all.flatMap(({ imageSpecs }) =>
        imageSpecs.map((item) => ({ ...toSpec(item), may_be_transparent: item.alphaAllowed ?? null })),
      ),
      videos: all.flatMap(({ videoSpecs }) =>
        videoSpecs.map((item) => ({
          ...toSpec(item),
          /** As ISO 8601, such as `PT15S`. */
          shortest: item.duration?.min ?? null,
          longest: item.duration?.max ?? null,
          needs_sound: item.audioRequired ?? null,
        })),
      ),
      groups: all.flatMap(({ placementTypes: types }) =>
        types.flatMap(({ placementTypeId: type, specMappings }) =>
          (specMappings ?? []).map(({ placementGroupId: group, specs }) => ({
            type,
            group,
            platform: groups.get(group ?? '')?.platform ?? null,
            display_class: groups.get(group ?? '')?.displayClassId ?? null,
            specs,
          })),
        ),
      ),
    };
  },
});

export const reads = { asset, asset_specs: assetSpecs };
export const writes = {
  upload_asset: uploadAsset,
  reserve_asset: reserveAsset,
  upload_asset_part: uploadAssetPart,
  finish_asset: finishAsset,
  place_assets: placeAssets,
};
