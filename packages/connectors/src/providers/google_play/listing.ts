/**
 * The store listing: read, and changed by an edit that goes live as a whole after Google's review. Chapter
 * 11 sections 4.2 and 5.1. Experiments and custom pages have no method in this API, and no build is ever
 * touched.
 *
 * An edit begins as a copy of what is live, and an account has one at a time: opening a second ends the
 * first. So does any change in Play Console. What an open edit holds is seen by nobody until it is committed.
 *
 * https://developers.google.com/android-publisher/edits
 * https://developers.google.com/android-publisher/api-ref/rest/v3/edits.listings
 * https://developers.google.com/android-publisher/api-ref/rest/v3/edits.images
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { ConnectorContext } from '../../core/adapter.ts';
import { ConnectorError } from '../../core/errors.ts';
import {
  applications,
  beforeItCounts,
  packageName,
  provider,
  publisherHost,
  readSignedIn,
  writeSignedIn,
} from './account.ts';

const locale = z.string().regex(/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/, 'A language is written en-US');

/** The kinds of image, by our name and Google's, with how many of each a listing has at most. */
const imageKinds = {
  icon: { type: 'icon', most: 1 },
  feature_graphic: { type: 'featureGraphic', most: 1 },
  phone_screenshots: { type: 'phoneScreenshots', most: 8 },
  seven_inch_screenshots: { type: 'sevenInchScreenshots', most: 8 },
  ten_inch_screenshots: { type: 'tenInchScreenshots', most: 8 },
  tv_screenshots: { type: 'tvScreenshots', most: 8 },
  wear_screenshots: { type: 'wearScreenshots', most: 8 },
  tv_banner: { type: 'tvBanner', most: 1 },
} as const;
type ImageKind = keyof typeof imageKinds;
const allKinds = Object.keys(imageKinds) as [ImageKind, ...ImageKind[]];

const listingSchema = z.object({
  language: z.string().min(1),
  title: z.string(),
  shortDescription: z.string().default(''),
  fullDescription: z.string().default(''),
  video: z.string().default(''),
});
type GivenListing = z.infer<typeof listingSchema>;
const listingsSchema = z.object({ listings: z.array(listingSchema).default([]) });

const imageSchema = z.object({ sha256: z.string().default(''), url: z.string().default('') });
const imagesSchema = z.object({ images: z.array(imageSchema).default([]) });

const fieldsOf = (listing: GivenListing) => ({
  name: listing.title,
  short_description: listing.shortDescription,
  full_description: listing.fullDescription,
  video_url: listing.video,
});
type Field = keyof ReturnType<typeof fieldsOf>;
const theirNames: Readonly<Record<Field, string>> = {
  name: 'title',
  short_description: 'shortDescription',
  full_description: 'fullDescription',
  video_url: 'video',
};

interface Edit {
  readonly id: string;
  readonly url: string;
}

async function open(context: ConnectorContext, app: string): Promise<Edit> {
  const { body } = await context.http.send({
    method: 'POST',
    url: `${applications}/${app}/edits`,
    json: {},
    // A second one takes the place of the first, which holds nothing.
    repeat: 'safe',
    answer: z.object({ id: z.string().min(1) }),
  });
  return { id: body.id, url: `${applications}/${app}/edits/${encodeURIComponent(body.id)}` };
}

/** Gives an edit up. One that stays ends by itself, so a failure of this is none of the work. */
async function giveUp(context: ConnectorContext, { url }: Edit): Promise<void> {
  try {
    await context.http.send({ method: 'DELETE', url, repeat: 'safe', answer: 'nothing' });
  } catch (error) {
    if (!(error instanceof ConnectorError)) throw error;
  }
}

const readListings = async (context: ConnectorContext, { url }: Edit) =>
  (await context.http.send({ url: `${url}/listings`, answer: listingsSchema })).body.listings;

const imagesUrl = ({ url }: Edit, language: string, kind: ImageKind) =>
  `${url}/listings/${language}/${imageKinds[kind].type}`;

const readImages = async (context: ConnectorContext, edit: Edit, language: string, kind: ImageKind) =>
  (await context.http.send({ url: imagesUrl(edit, language, kind), answer: imagesSchema })).body.images;

// -------------------------------------------------------------------------------------------------- reading

type Images = Partial<Record<ImageKind, { sha256: string; url: string }[]>>;

export const listing = readSignedIn({
  args: z.strictObject({
    package_name: packageName,
    /** Left out: every language that the listing has. */
    locales: z.array(locale).min(1).optional(),
    /** Each kind is one more call for each language. */
    image_kinds: z.array(z.enum(allKinds)).default(allKinds),
  }),
  capability: 'listing.read',
  async run(context, { package_name, locales, image_kinds }) {
    const edit = await open(context, package_name);
    try {
      const { body: details } = await context.http.send({
        url: `${edit.url}/details`,
        answer: z.object({ defaultLanguage: z.string().min(1) }),
      });
      const found = (await readListings(context, edit)).filter(
        ({ language }) => locales === undefined || locales.includes(language),
      );
      const listings: { locale: string; fields: ReturnType<typeof fieldsOf>; images: Images }[] = [];
      for (const given of found) {
        const images: Images = {};
        for (const kind of new Set(image_kinds)) {
          images[kind] = await readImages(context, edit, given.language, kind);
        }
        listings.push({ locale: given.language, fields: fieldsOf(given), images });
      }
      return { package_name, default_locale: details.defaultLanguage, listings };
    } finally {
      await giveUp(context, edit);
    }
  },
});

// ------------------------------------------------------------------------------------------------- changing

const upTo = (most: number) =>
  z
    .string()
    .trim()
    .min(1)
    .refine((text) => [...text].length <= most, `It has at most ${most} characters`);

const youtube = z.url({ protocol: /^https$/, hostname: /^(?:(?:www|m)\.)?(?:youtube\.com|youtu\.be)$/ });

/** 15 MB is what Google takes, and base64 is a third longer. */
const mostBase64 = Math.ceil((15 * 1024 * 1024) / 3) * 4;
const imageFile = z.strictObject({
  media_type: z.enum(['image/png', 'image/jpeg']),
  base64: z.base64().min(1).max(mostBase64),
  /** What `assets` says of how it was made. Left out: Google is told nothing. */
  is_ai_made: z.boolean().optional(),
});
type ImageFile = z.infer<typeof imageFile>;

/**
 * What fits into the 100 seconds that the host gives a write. The images go up one after another, because
 * that is their order in the listing, and a change that is cut off begins again with the first one.
 */
const mostImages = 24;
const mostMegabytes = 60;

const changeSchema = z
  .strictObject({
    package_name: packageName,
    locale,
    /** Only what changes. */
    fields: z
      .strictObject({
        name: upTo(30).optional(),
        short_description: upTo(80).optional(),
        full_description: upTo(4000).optional(),
        /** An empty text takes the video away. */
        video_url: z.union([z.literal(''), youtube]).optional(),
      })
      .default({}),
    /** Each set takes the place of the one that is there, in this order. */
    images: z
      .array(
        z
          .strictObject({ kind: z.enum(allKinds), files: z.array(imageFile).min(1) })
          .refine(({ kind, files }) => files.length <= imageKinds[kind].most, 'These are too many images'),
      )
      .refine((sets) => new Set(sets.map(({ kind }) => kind)).size === sets.length, 'A kind is there twice')
      .default([]),
  })
  .refine(
    ({ fields, images }) => images.length > 0 || Object.values(fields).some((value) => value !== undefined),
    'Nothing is to be changed',
  )
  .refine(({ images }) => images.flatMap(({ files }) => files).length <= mostImages, {
    error: `One change has at most ${mostImages} images`,
    path: ['images'],
  })
  .refine(
    ({ images }) =>
      images.flatMap(({ files }) => files).reduce((sum, { base64 }) => sum + base64.length * 0.75, 0) <=
      mostMegabytes * 1024 * 1024,
    { error: `The images of one change have at most ${mostMegabytes} MB together`, path: ['images'] },
  );
type Change = z.infer<typeof changeSchema>;

const bytesOf = ({ base64 }: ImageFile) => new Uint8Array(Buffer.from(base64, 'base64'));
const sha256 = (file: ImageFile) => createHash('sha256').update(bytesOf(file)).digest('hex');

async function upload(context: ConnectorContext, at: string, file: ImageFile): Promise<void> {
  const { is_ai_made } = file;
  await context.http.send({
    method: 'POST',
    url: at.replace(`https://${publisherHost}/`, `https://${publisherHost}/upload/`),
    query: {
      uploadType: 'media',
      aiGeneratedState:
        is_ai_made === undefined
          ? null
          : is_ai_made
            ? 'aiGeneratedStateAiGeneratedDeveloperAttested'
            : 'aiGeneratedStateNotAiGenerated',
    },
    body: { type: file.media_type, bytes: bytesOf(file) },
    // Google advises to send it again after a failure. Should the first one have arrived after all, the
    // image is there twice, and `apply` counts them.
    repeat: 'safe',
    timeout_ms: 60_000,
    answer: z.object({ image: imageSchema }),
  });
}

interface Difference {
  readonly fields: readonly [Field, string][];
  readonly images: readonly { kind: ImageKind; files: readonly ImageFile[]; there: number }[];
  /** The listing does not have this language yet. */
  readonly is_new: boolean;
}

/** What of the change is not live. It only reads. */
async function differenceOf(
  context: ConnectorContext,
  edit: Edit,
  { locale: language, fields, images }: Change,
): Promise<Difference> {
  const live = (await readListings(context, edit)).find((given) => given.language === language);
  const now = live === undefined ? null : fieldsOf(live);
  const wanted = Object.entries(fields).filter(
    (entry): entry is [Field, string] => entry[1] !== undefined && entry[1] !== now?.[entry[0] as Field],
  );
  if (now === null) {
    const needed = ['name', 'short_description', 'full_description'] as const;
    const missing = needed.filter((field) => fields[field] === undefined);
    if (missing.length > 0) {
      throw new ConnectorError('invalid', `A first listing in ${language} needs ${missing.join(', ')}`, {
        provider,
      });
    }
  }
  const sets: Difference['images'][number][] = [];
  for (const { kind, files } of images) {
    const there = now === null ? [] : await readImages(context, edit, language, kind);
    const isSame =
      there.length === files.length && files.every((file, index) => sha256(file) === there[index]?.sha256);
    if (!isSame) sets.push({ kind, files, there: there.length });
  }
  return { fields: wanted, images: sets, is_new: now === null };
}

async function apply(
  context: ConnectorContext,
  edit: Edit,
  language: string,
  { fields, images, is_new }: Difference,
): Promise<void> {
  if (fields.length > 0) {
    await context.http.send({
      // PATCH leaves the other fields as they are, and PUT makes a language that is not there.
      method: is_new ? 'PUT' : 'PATCH',
      url: `${edit.url}/listings/${language}`,
      json: Object.fromEntries(fields.map(([field, value]) => [theirNames[field], value])),
      repeat: 'safe',
      answer: listingSchema,
    });
  }
  for (const { kind, files, there } of images) {
    const at = imagesUrl(edit, language, kind);
    if (there > 0) {
      await context.http.send({ method: 'DELETE', url: at, repeat: 'safe', answer: 'nothing' });
    }
    for (const file of files) await upload(context, at, file);
    const { length } = await readImages(context, edit, language, kind);
    if (length !== files.length) {
      throw new ConnectorError(
        'in_progress',
        `Google has ${length} images of ${files.length} that were sent`,
        {
          provider,
          code: 'images_differ',
        },
      );
    }
  }
}

/**
 * Sends a change of one language for Google's review. When it is live already, nothing is sent. While Google
 * reviews other changes of the app, it is refused as `in_progress`: without that, Google would stop their
 * review, which may be that of the customer's own release.
 *
 * What waits for a review is not in a new edit, and neither is what a review rejected. So after a commit
 * whose answer was lost nothing can tell whether it was taken, and sending it once more could submit again
 * what Google has just rejected. The outcome is then `unknown`. It is kept with the key as every answer is,
 * so the same key never sends it again: the listing shows it once it is live, or a person looks.
 */
export const change_listing = writeSignedIn({
  args: changeSchema,
  answer: z.strictObject({
    package_name: z.string(),
    locale: z.string(),
    /**
     * `already_there`: the listing said this before, and nothing was sent. `unknown`: it was sent, and Google
     * did not say whether it took it.
     */
    outcome: z.enum(['sent_for_review', 'already_there', 'unknown']),
    changed: z.array(z.string()),
    edit_id: z.string().nullable(),
  }),
  capability: 'listing.write',
  repeat: 'safe',
  /** `open_since`: a try with this key was begun then, and the program stopped before it knew the end. */
  async run(context, args, { open_since }: { key: string; open_since?: Date }) {
    const { package_name, locale: language } = args;
    const edit = await beforeItCounts(() => open(context, package_name));
    let difference: Difference;
    try {
      difference = await beforeItCounts(() => differenceOf(context, edit, args));
      if (open_since === undefined) await beforeItCounts(() => apply(context, edit, language, difference));
    } catch (error) {
      await giveUp(context, edit);
      throw error;
    }
    const changed = [
      ...difference.fields.map(([field]) => field),
      ...difference.images.map(({ kind }) => kind),
    ];
    const about = { package_name, locale: language, changed };
    if (changed.length === 0) {
      await giveUp(context, edit);
      return { ...about, outcome: 'already_there' as const, edit_id: null };
    }
    if (open_since !== undefined) {
      await giveUp(context, edit);
      throw new ConnectorError(
        'unknown_outcome',
        'An earlier try may have sent this for review. Look in Play Console first',
        { provider, happened: 'unknown' },
      );
    }
    try {
      await context.http.send({
        method: 'POST',
        url: `${edit.url}:commit`,
        query: { changesInReviewBehavior: 'ERROR_IF_IN_REVIEW' },
        repeat: 'once',
        answer: z.object({ id: z.string().min(1) }),
      });
    } catch (error) {
      if (!(error instanceof ConnectorError)) throw error;
      if (error.happened === 'unknown') return { ...about, outcome: 'unknown' as const, edit_id: edit.id };
      await giveUp(context, edit);
      throw error;
    }
    return { ...about, outcome: 'sent_for_review' as const, edit_id: edit.id };
  },
});
