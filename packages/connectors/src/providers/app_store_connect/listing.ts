/**
 * The listing as visitors see it and as it is prepared, and the change of its texts. Chapter 11 sections 4.2
 * and 5.2.
 *
 * Every text but the promotional one belongs to a version, and is seen when Apple has reviewed that version.
 * We write into the version that is open, or open the next one. We never add a build to it and never send it
 * to review: the customer publishes the app.
 */
import { z } from 'zod';
import { type GrantedResource, read, write } from '../../core/adapter.ts';
import { placementsOf } from './assets.ts';
import {
  type Api,
  apiOf,
  appId,
  bare,
  fileKey,
  isRefusedKey,
  linked,
  locale,
  maybeMoment,
  pick,
  platform,
  ref,
  resource,
  text,
  toMany,
  toOne,
  wrong,
} from './client.ts';

const appSchema = resource('apps', {
  name: z.string(),
  bundleId: z.string(),
  sku: text,
  primaryLocale: text,
});

export async function appsOf(api: Api) {
  const { items } = await api.list('/v1/apps', { sort: 'name' }, appSchema);
  return items.map(({ id, attributes }) => ({
    id,
    name: attributes.name,
    bundle_id: attributes.bundleId,
    sku: attributes.sku,
    primary_locale: attributes.primaryLocale,
  }));
}

export const toResources = (apps: Awaited<ReturnType<typeof appsOf>>): GrantedResource[] =>
  apps.map(({ id, name }) => ({ ref: id, name, kind: 'app' }));

const apps = read({
  capability: 'apps.read',
  args: z.strictObject({}),
  run: async (context) => ({ apps: await appsOf(apiOf(context, 'read')) }),
});

// ---------------------------------------------------------------------------------- versions and app infos

/** The words that go out with a version, in the two records that Apple keeps them in. */
const versionFields = {
  description: 'description',
  keywords: 'keywords',
  promotional_text: 'promotionalText',
  whats_new: 'whatsNew',
  marketing_url: 'marketingUrl',
  support_url: 'supportUrl',
} as const;
const infoFields = { name: 'name', subtitle: 'subtitle' } as const;

const versionSchema = resource('appStoreVersions', {
  versionString: z.string(),
  appVersionState: z.string(),
  createdDate: maybeMoment,
});
type Version = z.infer<typeof versionSchema>;

const versionTextSchema = resource('appStoreVersionLocalizations', {
  locale: z.string(),
  description: text,
  keywords: text,
  promotionalText: text,
  whatsNew: text,
  marketingUrl: text,
  supportUrl: text,
});

const infoTextSchema = resource('appInfoLocalizations', {
  locale: z.string(),
  name: text,
  subtitle: text,
  privacyPolicyUrl: text,
});

const infoSchema = linked(
  'appInfos',
  { state: z.string() },
  {
    appInfoLocalizations: toMany,
    primaryCategory: toOne,
    primarySubcategoryOne: toOne,
    primarySubcategoryTwo: toOne,
    secondaryCategory: toOne,
    secondarySubcategoryOne: toOne,
    secondarySubcategoryTwo: toOne,
  },
);

const live = 'READY_FOR_DISTRIBUTION';
/** The states in which Apple lets the words of a version be changed. */
const open = [
  'PREPARE_FOR_SUBMISSION',
  'DEVELOPER_REJECTED',
  'REJECTED',
  'METADATA_REJECTED',
  'INVALID_BINARY',
];
const replaced = ['REPLACED_WITH_NEW_VERSION', 'REPLACED_WITH_NEW_INFO'];

/** What visitors see, and what comes after it. An app has at most one version of each for a platform. */
async function versionsOf(api: Api, app: string, onPlatform: string) {
  const { items } = await api.list(
    `/v1/apps/${app}/appStoreVersions`,
    { 'filter[platform]': onPlatform },
    versionSchema,
  );
  const newestFirst = items
    .filter(({ attributes }) => !replaced.includes(attributes.appVersionState))
    .sort((a, b) => ((a.attributes.createdDate ?? '') < (b.attributes.createdDate ?? '') ? 1 : -1));
  const isLive = ({ attributes }: Version) => attributes.appVersionState === live;
  return {
    live: newestFirst.find(isLive) ?? null,
    next: newestFirst.find((version) => !isLive(version)) ?? null,
  };
}

async function infosOf(api: Api, app: string) {
  const { items, included } = await api.list(
    `/v1/apps/${app}/appInfos`,
    { include: 'appInfoLocalizations', 'limit[appInfoLocalizations]': 50 },
    infoSchema,
  );
  const texts = pick(included, 'appInfoLocalizations', infoTextSchema);
  const infos = items
    .filter(({ attributes }) => !replaced.includes(attributes.state))
    .map((info) => ({
      id: info.id,
      state: info.attributes.state,
      categories: [
        info.relationships.primaryCategory,
        info.relationships.primarySubcategoryOne,
        info.relationships.primarySubcategoryTwo,
        info.relationships.secondaryCategory,
        info.relationships.secondarySubcategoryOne,
        info.relationships.secondarySubcategoryTwo,
      ].filter((category) => category !== null),
      texts: info.relationships.appInfoLocalizations.flatMap((id) => texts.get(id) ?? []),
    }));
  return {
    live: infos.find(({ state }) => state === live) ?? null,
    next: infos.find(({ state }) => state !== live) ?? null,
  };
}
type Infos = Awaited<ReturnType<typeof infosOf>>;

const textsOf = async (api: Api, versionId: string) =>
  (await api.list(`/v1/appStoreVersions/${versionId}/appStoreVersionLocalizations`, {}, versionTextSchema))
    .items;

const listing = read({
  capability: 'listing.read',
  args: z.strictObject({
    app_id: appId,
    platform: platform.default('IOS'),
    /** False leaves the images and videos out, which is one call less for each language. */
    media: z.boolean().default(true),
  }),
  async run(context, { app_id, platform: on, media }) {
    const api = apiOf(context, 'read');
    const infos = await infosOf(api, app_id);
    const versions = await versionsOf(api, app_id, on);

    const files = apiOf(context, fileKey(context));
    let refusal = null as string | null;
    /** The texts are worth having without the pictures. */
    const mediaOf = async (localizationId: string) => {
      if (!media || refusal !== null) return null;
      try {
        return await placementsOf(files, 'version', localizationId);
      } catch (error) {
        if (!isRefusedKey(error)) throw error;
        refusal = error.message;
        return null;
      }
    };

    const describe = async (version: Version | null, info: Infos['live']) => {
      if (version === null) return null;
      const locales = [];
      for (const words of await textsOf(api, version.id)) {
        const { attributes } = words;
        const own = info?.texts.find((item) => item.attributes.locale === attributes.locale);
        locales.push({
          locale: attributes.locale,
          name: own?.attributes.name ?? null,
          subtitle: own?.attributes.subtitle ?? null,
          privacy_policy_url: own?.attributes.privacyPolicyUrl ?? null,
          description: attributes.description,
          keywords: attributes.keywords,
          promotional_text: attributes.promotionalText,
          whats_new: attributes.whatsNew,
          marketing_url: attributes.marketingUrl,
          support_url: attributes.supportUrl,
          /** What `place_assets` is told, with the kind `version`. */
          localization_id: words.id,
          media: await mediaOf(words.id),
        });
      }
      return {
        version_id: version.id,
        version: version.attributes.versionString,
        /** In Apple's words, such as `METADATA_REJECTED`. The API does not give the reviewer's reasons. */
        state: version.attributes.appVersionState,
        created_at: version.attributes.createdDate,
        categories: info?.categories ?? [],
        locales,
      };
    };

    const live = await describe(versions.live, infos.live ?? infos.next);
    // Without a change of its own, the next version goes out with the name and subtitle of now.
    const next = await describe(versions.next, infos.next ?? infos.live);
    /** Why `media` is null though it was asked for: the key may not read the asset library. */
    return { live, next, media_refused: refusal };
  },
});

// ------------------------------------------------------------------------------------------------ changing

type Texts = Readonly<Record<string, string | undefined>>;

/** The fields of `given` in Apple's names, without those that hold the same already. */
function changesOf(
  names: Readonly<Record<string, string>>,
  given: Texts,
  held: Readonly<Record<string, unknown>> | undefined,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(names).flatMap(([ours, theirs]) => {
      const value = given[ours];
      return value === undefined || value === (held?.[theirs] ?? null) ? [] : [[theirs, value]];
    }),
  );
}

/** One line for the store: a line break in a name or a list of keywords is a mistake of ours. */
const line = (most: number, least = 1) =>
  z
    .string()
    .trim()
    .min(least)
    .max(most)
    .regex(/^[^\r\n]*$/);

const updateArgs = z
  .strictObject({
    app_id: appId,
    platform: platform.default('IOS'),
    locale,
    /** The number that the next version gets when none is open. Nothing is opened without it. */
    new_version: z
      .string()
      .regex(/^\d+(?:\.\d+){0,2}$/)
      .optional(),
    // The limits of chapter 23 section 6. An empty text is refused: Apple needs most of them.
    name: line(30, 2).optional(),
    subtitle: line(30).optional(),
    description: z.string().trim().min(1).max(4000).optional(),
    keywords: line(100).optional(),
    whats_new: z.string().trim().min(1).max(4000).optional(),
    marketing_url: z.url().optional(),
    support_url: z.url().optional(),
  })
  .refine(
    (args) =>
      [...Object.keys(versionFields), ...Object.keys(infoFields)].some(
        (field) => args[field as keyof typeof args] !== undefined,
      ),
    { error: 'Give at least one field to change' },
  );
type UpdateArgs = z.infer<typeof updateArgs>;

const updateAnswer = z.object({ version_id: z.string(), version: z.string() });
const answerOf = ({ id, attributes }: Version) => ({ version_id: id, version: attributes.versionString });

/** What is still to be changed of the version that is open. */
async function openTexts(api: Api, args: UpdateArgs, version: Version) {
  const words = (await textsOf(api, version.id)).find((item) => item.attributes.locale === args.locale);
  const forVersion = changesOf(versionFields, args, words?.attributes);
  if (args.name === undefined && args.subtitle === undefined) {
    return { words, forVersion, info: null, own: undefined, forInfo: {} };
  }
  const { next } = await infosOf(api, args.app_id);
  const own = next?.texts.find((item) => item.attributes.locale === args.locale);
  return { words, forVersion, info: next, own, forInfo: changesOf(infoFields, args, own?.attributes) };
}

const updateListing = write({
  capability: 'listing.write',
  args: updateArgs,
  answer: updateAnswer,
  repeat: 'find',
  async find(context, args) {
    const api = apiOf(context, 'write');
    const { next } = await versionsOf(api, args.app_id, args.platform);
    if (next === null) return null;
    const { forVersion, forInfo } = await openTexts(api, args, next);
    const left = Object.keys(forVersion).length + Object.keys(forInfo).length;
    return left === 0 ? answerOf(next) : null;
  },
  // Each step looks at what is there, so a run that broke off goes on where it stopped.
  async run(context, args) {
    const api = apiOf(context, 'write');
    let { next: version } = await versionsOf(api, args.app_id, args.platform);
    if (version === null) {
      if (args.new_version === undefined) {
        throw wrong('invalid', 'The app has no version in preparation, and no number was given for one');
      }
      version = await api.send(
        'POST',
        '/v1/appStoreVersions',
        {
          data: {
            type: 'appStoreVersions',
            attributes: { platform: args.platform, versionString: args.new_version },
            relationships: { app: ref('apps', args.app_id) },
          },
        },
        versionSchema,
      );
    }
    const { appVersionState: state, versionString } = version.attributes;
    if (!open.includes(state)) {
      throw wrong('invalid', `Version ${versionString} is with Apple (${state}), and cannot be changed now`);
    }

    const { words, forVersion, info, own, forInfo } = await openTexts(api, args, version);
    if (Object.keys(forInfo).length > 0) {
      if (info === null || !open.includes(info.state)) {
        throw wrong('invalid', 'The name and the subtitle cannot be changed now: they are with Apple');
      }
      if (own === undefined && args.name === undefined) {
        throw wrong('invalid', `The listing has no ${args.locale} yet, and a new language needs a name`);
      }
      await api.send(
        own === undefined ? 'POST' : 'PATCH',
        `/v1/appInfoLocalizations${own === undefined ? '' : `/${own.id}`}`,
        own === undefined
          ? {
              data: {
                type: 'appInfoLocalizations',
                attributes: { locale: args.locale, ...forInfo },
                relationships: { appInfo: ref('appInfos', info.id) },
              },
            }
          : { data: { type: 'appInfoLocalizations', id: own.id, attributes: forInfo } },
        infoTextSchema,
      );
    }
    if (Object.keys(forVersion).length > 0) {
      await api.send(
        words === undefined ? 'POST' : 'PATCH',
        `/v1/appStoreVersionLocalizations${words === undefined ? '' : `/${words.id}`}`,
        words === undefined
          ? {
              data: {
                type: 'appStoreVersionLocalizations',
                attributes: { locale: args.locale, ...forVersion },
                relationships: { appStoreVersion: ref('appStoreVersions', version.id) },
              },
            }
          : { data: { type: 'appStoreVersionLocalizations', id: words.id, attributes: forVersion } },
        versionTextSchema,
      );
    }
    return answerOf(version);
  },
});

/** The live version, and the one that is open: it would otherwise bring the old text back. */
async function promotionalTexts(api: Api, app: string, on: string, language: string) {
  const { live: shown, next } = await versionsOf(api, app, on);
  const versions = [shown, next !== null && open.includes(next.attributes.appVersionState) ? next : null];
  const found = [];
  for (const version of versions) {
    if (version === null) continue;
    const words = (await textsOf(api, version.id)).find((item) => item.attributes.locale === language);
    if (words !== undefined) found.push(words);
    else if (version === shown) return [];
  }
  return shown === null ? [] : found;
}

const updatePromotionalText = write({
  capability: 'listing.write',
  args: z.strictObject({
    app_id: appId,
    platform: platform.default('IOS'),
    locale,
    /** Empty takes it away. */
    text: z.string().trim().max(170),
  }),
  answer: z.object({ localization_ids: z.array(z.string()) }),
  repeat: 'find',
  async find(context, { app_id, platform: on, locale: language, text: wanted }) {
    const held = await promotionalTexts(apiOf(context, 'write'), app_id, on, language);
    const isThere =
      held.length > 0 && held.every(({ attributes }) => (attributes.promotionalText ?? '') === wanted);
    return isThere ? { localization_ids: held.map(({ id }) => id) } : null;
  },
  async run(context, { app_id, platform: on, locale: language, text: wanted }) {
    const api = apiOf(context, 'write');
    const held = await promotionalTexts(api, app_id, on, language);
    if (held.length === 0) throw wrong('invalid', `The app has no live listing in ${language}`);
    for (const { id, attributes } of held) {
      if ((attributes.promotionalText ?? '') === wanted) continue;
      await api.send(
        'PATCH',
        `/v1/appStoreVersionLocalizations/${id}`,
        { data: { type: 'appStoreVersionLocalizations', id, attributes: { promotionalText: wanted } } },
        versionTextSchema,
      );
    }
    return { localization_ids: held.map(({ id }) => id) };
  },
});

export const reads = { apps, listing };
export const writes = { update_listing: updateListing, update_promotional_text: updatePromotionalText };

/** The cheapest questions: whether a key is good, and whether it may read a listing. */
export const tryKey = (api: Api) => api.get('/v1/apps', { limit: 1 }, z.array(bare('apps')));
export const tryListing = (api: Api, app: string) =>
  api.get(`/v1/apps/${app}/appInfos`, { limit: 1 }, z.array(bare('appInfos')));
