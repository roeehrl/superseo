/**
 * Custom product pages: one page for the audience of a campaign, with its own address, and shown in the search
 * for its keywords. Chapter 11 section 2, row 9.
 *
 * A page is made with its languages. Its pictures are placed with `place_assets`, and it goes to review with
 * `submit_for_review`.
 */
import { z } from 'zod';
import { read, write } from '../../core/adapter.ts';
import {
  type Api,
  apiOf,
  appId,
  bare,
  flag,
  linked,
  locale,
  ofApp,
  pick,
  platform,
  recordId,
  ref,
  refs,
  resource,
  text,
  toMany,
  wrong,
} from './client.ts';

const pageType = 'appCustomProductPages';
const versionType = 'appCustomProductPageVersions';
const localeType = 'appCustomProductPageLocalizations';

const pageSchema = linked(
  pageType,
  { name: z.string(), url: text, visible: flag },
  { appCustomProductPageVersions: toMany },
);
const versionSchema = resource(versionType, { version: text, state: z.string(), deepLink: text });
const localeSchema = resource(localeType, { locale: z.string(), promotionalText: text });

async function pagesOf(api: Api, app: string) {
  const { items, included } = await api.list(
    `/v1/apps/${app}/appCustomProductPages`,
    { include: versionType, [`limit[${versionType}]`]: 50 },
    pageSchema,
  );
  const versions = pick(included, versionType, versionSchema);
  return items.map(({ id, attributes, relationships }) => ({
    id,
    name: attributes.name,
    /** The address that a campaign links to. */
    url: attributes.url,
    is_visible: attributes.visible === true,
    versions: relationships.appCustomProductPageVersions.flatMap((version) => {
      const held = versions.get(version);
      if (held === undefined) return [];
      const { version: number, state, deepLink } = held.attributes;
      return [{ id: held.id, version: number, state, deep_link: deepLink }];
    }),
  }));
}

const customPages = read({
  capability: 'listing.read',
  args: z.strictObject({ app_id: appId }),
  run: async (context, { app_id }) => ({ pages: await pagesOf(apiOf(context, 'read'), app_id) }),
});

const searchKeywords = read({
  capability: 'listing.read',
  args: z.strictObject({ app_id: appId, platform: platform.default('IOS'), locale }),
  async run(context, { app_id, platform: on, locale: language }) {
    const { items } = await apiOf(context, 'read').list(
      `/v1/apps/${app_id}/searchKeywords`,
      { 'filter[platform]': on, 'filter[locale]': language },
      bare('appKeywords'),
    );
    return { keyword_ids: items.map(({ id }) => id) };
  },
});

const createArgs = z.strictObject({
  app_id: appId,
  /** It is in the reports of its traffic. Two pages of an app may not share it. */
  name: z.string().trim().min(1).max(64),
  /** Where the app opens for a person who came through this page. */
  deep_link: z.url().optional(),
  localizations: z
    .array(
      z.strictObject({
        locale,
        promotional_text: z.string().trim().min(1).max(170).optional(),
        /** Of `search_keywords`: a page can only be tied to keywords that the app has. */
        keyword_ids: z.array(z.string().min(1)).max(100).default([]),
      }),
    )
    .min(1),
});
type CreateArgs = z.infer<typeof createArgs>;

const keywordsPath = (localizationId: string) =>
  `/v1/${localeType}/${localizationId}/relationships/searchKeywords`;

const localesOf = async (api: Api, versionId: string) =>
  (await api.list(`/v1/${versionType}/${versionId}/${localeType}`, {}, localeSchema)).items;

async function stateOf(api: Api, args: CreateArgs) {
  const page = (await pagesOf(api, args.app_id)).find(({ name }) => name === args.name);
  if (page === undefined) return null;
  const version = page.versions.find(({ state }) => state !== 'REPLACED_WITH_NEW_VERSION');
  if (version === undefined) return { page, version: null, locales: [] };
  return { page, version, locales: await localesOf(api, version.id) };
}
type State = NonNullable<Awaited<ReturnType<typeof stateOf>>>;

/** What of the page's languages has a keyword to come. Null when it is not the page of `args`. */
async function keywordsLeft(api: Api, { version, locales }: State, args: CreateArgs) {
  if (version === null || version.deep_link !== (args.deep_link ?? null)) return null;
  const left = [];
  for (const wanted of args.localizations) {
    const held = locales.find(({ attributes }) => attributes.locale === wanted.locale);
    if (held === undefined) return null;
    if (held.attributes.promotionalText !== (wanted.promotional_text ?? null)) return null;
    if (wanted.keyword_ids.length === 0) continue;
    // From their own address: Apple includes no more than 50 of them with a language.
    const { items } = await api.list(keywordsPath(held.id), {}, bare('appKeywords'));
    const ids = wanted.keyword_ids.filter((id) => !items.some((keyword) => keyword.id === id));
    if (ids.length > 0) left.push({ id: held.id, ids });
  }
  return left;
}

const createAnswer = z.object({
  page_id: z.string(),
  /** What `submit_for_review` is told. */
  version_id: z.string(),
  url: z.string().nullable(),
  /** What `place_assets` is told, with the place `custom_page`. */
  localizations: z.array(z.object({ locale: z.string(), id: z.string() })),
});
const answerOf = ({ page, version, locales }: State) => ({
  page_id: page.id,
  version_id: version?.id ?? '',
  url: page.url,
  localizations: locales.map(({ id, attributes }) => ({ locale: attributes.locale, id })),
});

/** How a request names a record that it makes itself. */
const inline = (name: string) => `\${${name}}`;

const createCustomPage = write({
  capability: 'pages.write',
  args: createArgs,
  answer: createAnswer,
  repeat: 'find',
  async find(context, args) {
    const api = apiOf(context, 'write');
    const state = await stateOf(api, args);
    if (state === null) return null;
    return (await keywordsLeft(api, state, args))?.length === 0 ? answerOf(state) : null;
  },
  async run(context, args) {
    const api = apiOf(context, 'write');
    let state = await stateOf(api, args);
    if (state === null) {
      // The page, its version and its languages are made in one request, or none of them.
      const version = inline('version');
      const languages = args.localizations.map((item, index) => ({
        ...item,
        id: inline(`language-${index}`),
      }));
      await api.send(
        'POST',
        `/v1/${pageType}`,
        {
          data: {
            type: pageType,
            attributes: { name: args.name },
            relationships: {
              app: ref('apps', args.app_id),
              appCustomProductPageVersions: refs(versionType, [version]),
            },
          },
          included: [
            {
              type: versionType,
              id: version,
              ...(args.deep_link === undefined ? {} : { attributes: { deepLink: args.deep_link } }),
              relationships: {
                appCustomProductPageLocalizations: refs(
                  localeType,
                  languages.map(({ id }) => id),
                ),
              },
            },
            ...languages.map(({ id, locale: language, promotional_text }) => ({
              type: localeType,
              id,
              attributes: {
                locale: language,
                ...(promotional_text === undefined ? {} : { promotionalText: promotional_text }),
              },
            })),
          ],
        },
        bare(pageType),
      );
      state = await stateOf(api, args);
      if (state === null) {
        throw wrong('unavailable', 'Apple took the page and does not show it yet', { happened: 'unknown' });
      }
    }
    const left = await keywordsLeft(api, state, args);
    if (left === null) throw wrong('invalid', 'The app has another custom page with this name');
    for (const { id, ids } of left) {
      await api.post(keywordsPath(id), refs('appKeywords', ids));
    }
    return answerOf(state);
  },
});

const showCustomPage = write({
  capability: 'pages.write',
  args: z.strictObject({ ...ofApp(), page_id: recordId, is_visible: z.boolean() }),
  answer: z.object({ page_id: z.string(), is_visible: z.boolean() }),
  repeat: 'find',
  async find(context, { page_id, is_visible }) {
    const { data } = await apiOf(context, 'write').get(
      `/v1/${pageType}/${page_id}`,
      {},
      resource(pageType, { visible: flag }),
    );
    return data.attributes.visible === is_visible ? { page_id, is_visible } : null;
  },
  async run(context, { page_id, is_visible }) {
    await apiOf(context, 'write').send(
      'PATCH',
      `/v1/${pageType}/${page_id}`,
      { data: { type: pageType, id: page_id, attributes: { visible: is_visible } } },
      bare(pageType),
    );
    return { page_id, is_visible };
  },
});

export const reads = { custom_pages: customPages, search_keywords: searchKeywords };
export const writes = { create_custom_page: createCustomPage, show_custom_page: showCustomPage };
