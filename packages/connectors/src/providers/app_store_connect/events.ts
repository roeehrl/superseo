/** In-app events and nominations for a place of Apple's editors. Chapter 11 section 2, rows 7 and 8. */
import { z } from 'zod';
import { read, write } from '../../core/adapter.ts';
import {
  type Api,
  apiOf,
  appId,
  bare,
  instant,
  isSince,
  linked,
  locale,
  maybeMoment,
  moment,
  pick,
  recordId,
  ref,
  refs,
  resource,
  sameMoment,
  text,
  toMany,
  wrong,
} from './client.ts';

const day = 24 * 3_600_000;

// ------------------------------------------------------------------------------------------------ events

const badges = [
  'LIVE_EVENT',
  'PREMIERE',
  'CHALLENGE',
  'COMPETITION',
  'NEW_SEASON',
  'MAJOR_UPDATE',
  'SPECIAL_EVENT',
] as const;
const purposes = [
  'APPROPRIATE_FOR_ALL_USERS',
  'ATTRACT_NEW_USERS',
  'KEEP_ACTIVE_USERS_INFORMED',
  'BRING_BACK_LAPSED_USERS',
] as const;

const eventSchema = linked(
  'appEvents',
  {
    referenceName: z.string(),
    eventState: z.string(),
    badge: text,
    deepLink: text,
    purchaseRequirement: text,
    primaryLocale: text,
    priority: text,
    purpose: text,
    territorySchedules: z
      .array(
        z.object({
          territories: z.array(z.string()).nullish(),
          publishStart: maybeMoment,
          eventStart: maybeMoment,
          eventEnd: maybeMoment,
        }),
      )
      .nullish(),
  },
  { localizations: toMany },
);
const eventTextSchema = resource('appEventLocalizations', {
  locale: z.string(),
  name: text,
  shortDescription: text,
  longDescription: text,
});

async function eventsOf(api: Api, app: string) {
  const { items, included } = await api.list(
    `/v1/apps/${app}/appEvents`,
    { include: 'localizations', 'limit[localizations]': 50 },
    eventSchema,
  );
  const texts = pick(included, 'appEventLocalizations', eventTextSchema);
  return items.map(({ id, attributes, relationships }) => ({
    id,
    name: attributes.referenceName,
    state: attributes.eventState,
    badge: attributes.badge,
    deep_link: attributes.deepLink,
    purchase_requirement: attributes.purchaseRequirement,
    primary_locale: attributes.primaryLocale,
    priority: attributes.priority,
    purpose: attributes.purpose,
    schedules: (attributes.territorySchedules ?? []).map((schedule) => ({
      territories: schedule.territories ?? [],
      shown_from: schedule.publishStart,
      starts_at: schedule.eventStart,
      ends_at: schedule.eventEnd,
    })),
    localizations: relationships.localizations.flatMap((one) => {
      const held = texts.get(one);
      if (held === undefined) return [];
      const { locale: language, name, shortDescription, longDescription } = held.attributes;
      return [{ id: held.id, locale: language, name, short: shortDescription, long: longDescription }];
    }),
  }));
}
type Event = Awaited<ReturnType<typeof eventsOf>>[number];

const events = read({
  capability: 'listing.read',
  args: z.strictObject({ app_id: appId }),
  run: async (context, { app_id }) => ({ events: await eventsOf(apiOf(context, 'read'), app_id) }),
});

const createEventArgs = z.strictObject({
  app_id: appId,
  /** Seen in the console only. Two events of an app may not share it. */
  name: z.string().trim().min(1).max(64),
  badge: z.enum(badges),
  deep_link: z.url(),
  /** What a person has to buy to take part. */
  purchase_requirement: z
    .enum([
      'NO_COST_ASSOCIATED',
      'IN_APP_PURCHASE',
      'SUBSCRIPTION',
      'IN_APP_PURCHASE_AND_SUBSCRIPTION',
      'IN_APP_PURCHASE_OR_SUBSCRIPTION',
    ])
    .default('NO_COST_ASSOCIATED'),
  primary_locale: locale,
  priority: z.enum(['HIGH', 'NORMAL']).default('NORMAL'),
  purpose: z.enum(purposes),
  schedules: z
    .array(
      z
        .strictObject({
          /** Three letters, such as `USA`. */
          territories: z.array(z.string().regex(/^[A-Z]{3}$/)).min(1),
          shown_from: instant,
          starts_at: instant,
          ends_at: instant,
        })
        .refine(({ starts_at, ends_at }) => {
          const length = Date.parse(ends_at) - Date.parse(starts_at);
          return length > 0 && length <= 31 * day;
        }, 'An event lasts 31 days at most')
        .refine(({ shown_from, starts_at }) => {
          const before = Date.parse(starts_at) - Date.parse(shown_from);
          return before >= 0 && before <= 14 * day;
        }, 'An event is shown 14 days before it starts at most'),
    )
    .min(1),
  localizations: z
    .array(
      z.strictObject({
        locale,
        name: z.string().trim().min(2).max(30),
        short: z.string().trim().min(1).max(50),
        long: z.string().trim().min(1).max(120),
      }),
    )
    .min(1),
});
type CreateEventArgs = z.infer<typeof createEventArgs>;

/** When an event is shown where, whatever the order of the schedules and of their territories. */
const planOf = (schedules: Event['schedules']) =>
  JSON.stringify(
    schedules
      .map(({ territories, shown_from, starts_at, ends_at }) =>
        JSON.stringify([
          [...new Set(territories)].sort(),
          ...[shown_from, starts_at, ends_at].map((at) => (at === null ? null : Date.parse(at))),
        ]),
      )
      .sort(),
  );

/** Everything but the words: what a person said yes to is what the store gets. */
const isSameEvent = (event: Event, args: CreateEventArgs) =>
  event.badge === args.badge &&
  event.deep_link === args.deep_link &&
  event.purchase_requirement === args.purchase_requirement &&
  event.primary_locale === args.primary_locale &&
  event.priority === args.priority &&
  event.purpose === args.purpose &&
  planOf(event.schedules) === planOf(args.schedules) &&
  // Words in a language that nobody was asked about. An empty one shows nothing.
  event.localizations.every(
    ({ locale: language, name, short, long }) =>
      args.localizations.some((item) => item.locale === language) || !(name || short || long),
  );

type Words = CreateEventArgs['localizations'][number];
const hasWords = (held: Event['localizations'][number], { name, short, long }: Words) =>
  held.name === name && held.short === short && held.long === long;

const createEvent = write({
  capability: 'events.write',
  args: createEventArgs,
  answer: z.object({
    /** What `submit_for_review` is told. */
    event_id: z.string(),
    /** What `place_assets` is told, with the place `event`. */
    localizations: z.array(z.object({ locale: z.string(), id: z.string() })),
  }),
  repeat: 'find',
  async find(context, args) {
    const event = (await eventsOf(apiOf(context, 'write'), args.app_id)).find(
      ({ name }) => name === args.name,
    );
    if (event === undefined || !isSameEvent(event, args)) return null;
    const localizations = args.localizations.flatMap((words) => {
      const held = event.localizations.find((item) => item.locale === words.locale);
      return held === undefined || !hasWords(held, words) ? [] : [{ locale: words.locale, id: held.id }];
    });
    return localizations.length === args.localizations.length ? { event_id: event.id, localizations } : null;
  },
  async run(context, args) {
    const api = apiOf(context, 'write');
    const held = (await eventsOf(api, args.app_id)).find(({ name }) => name === args.name);
    if (held !== undefined && (held.state !== 'DRAFT' || !isSameEvent(held, args))) {
      throw wrong('invalid', 'The app has another event with this name');
    }
    const event =
      held ??
      (await api.send(
        'POST',
        '/v1/appEvents',
        {
          data: {
            type: 'appEvents',
            attributes: {
              referenceName: args.name,
              badge: args.badge,
              deepLink: args.deep_link,
              purchaseRequirement: args.purchase_requirement,
              primaryLocale: args.primary_locale,
              priority: args.priority,
              purpose: args.purpose,
              territorySchedules: args.schedules.map((schedule) => ({
                territories: schedule.territories,
                publishStart: schedule.shown_from,
                eventStart: schedule.starts_at,
                eventEnd: schedule.ends_at,
              })),
            },
            relationships: { app: ref('apps', args.app_id) },
          },
        },
        bare('appEvents'),
      ));
    const localizations = [];
    for (const wanted of args.localizations) {
      const { locale: language, name, short, long } = wanted;
      const there = held?.localizations.find((item) => item.locale === language);
      const words = { name, shortDescription: short, longDescription: long };
      const type = 'appEventLocalizations';
      if (there === undefined) {
        const { id } = await api.send(
          'POST',
          `/v1/${type}`,
          {
            data: {
              type,
              attributes: { locale: language, ...words },
              relationships: { appEvent: ref('appEvents', event.id) },
            },
          },
          bare(type),
        );
        localizations.push({ locale: language, id });
        continue;
      }
      // It was begun by an earlier try, or by a person in the console.
      if (!hasWords(there, wanted)) {
        await api.send(
          'PATCH',
          `/v1/${type}/${there.id}`,
          { data: { type, id: there.id, attributes: words } },
          bare(type),
        );
      }
      localizations.push({ locale: language, id: there.id });
    }
    return { event_id: event.id, localizations };
  },
});

// ------------------------------------------------------------------------------------------- nominations

const nominationTypes = ['APP_LAUNCH', 'APP_ENHANCEMENTS', 'NEW_CONTENT'] as const;
const nominationSchema = resource('nominations', {
  name: z.string(),
  type: z.string(),
  description: text,
  state: z.string(),
  submittedDate: maybeMoment,
  publishStartDate: moment,
  publishEndDate: maybeMoment,
});

async function nominationsOf(api: Api, app: string, states: string) {
  const { items } = await api.list(
    '/v1/nominations',
    { 'filter[relatedApps]': app, 'filter[state]': states },
    nominationSchema,
  );
  return items.map(({ id, attributes }) => ({
    id,
    name: attributes.name,
    type: attributes.type,
    description: attributes.description,
    state: attributes.state,
    submitted_at: attributes.submittedDate,
    release_from: attributes.publishStartDate,
    release_to: attributes.publishEndDate,
  }));
}

/** Apple tells no outcome: whether an app was featured is seen in the store. */
const nominations = read({
  capability: 'listing.read',
  args: z.strictObject({ app_id: appId }),
  run: async (context, { app_id }) => ({
    nominations: await nominationsOf(apiOf(context, 'read'), app_id, 'DRAFT,SUBMITTED,ARCHIVED'),
  }),
});

const nominateArgs = z.strictObject({
  app_id: appId,
  name: z.string().trim().min(1).max(60),
  type: z.enum(nominationTypes),
  description: z.string().trim().min(1).max(1000),
  /** When the release or the content comes out. */
  release_from: instant,
  release_to: instant.optional(),
  device_families: z.array(z.enum(['IPHONE', 'IPAD', 'APPLE_TV', 'APPLE_WATCH', 'MAC', 'VISION'])).min(1),
  locales: z.array(locale).min(1),
  /** Three letters each. Left out: everywhere the app is offered. */
  territories: z.array(z.string().regex(/^[A-Z]{3}$/)).optional(),
  /** Addresses with more for the editors, such as a film or a build to try. */
  materials: z.array(z.url()).max(10).optional(),
  notes: z.string().trim().min(1).max(500).optional(),
  event_ids: z.array(recordId).optional(),
  is_first_in_some_markets: z.boolean().default(false),
  has_pre_order: z.boolean().default(false),
});
type NominateArgs = z.infer<typeof nominateArgs>;

async function nominated(api: Api, args: NominateArgs, since: Date) {
  const held = (await nominationsOf(api, args.app_id, 'SUBMITTED')).find(
    (item) =>
      item.name === args.name &&
      item.type === args.type &&
      item.description === args.description &&
      sameMoment(item.release_from, args.release_from) &&
      sameMoment(item.release_to, args.release_to) &&
      isSince(item.submitted_at, since),
  );
  return held === undefined ? null : { nomination_id: held.id };
}

const nominate = write({
  capability: 'nominations.write',
  args: nominateArgs,
  answer: z.object({ nomination_id: z.string() }),
  repeat: 'find',
  find: (context, args, { since }) => nominated(apiOf(context, 'write'), args, since),
  async run(context, args) {
    const api = apiOf(context, 'write');
    const { event_ids = [], territories = [] } = args;
    const { id } = await api.send(
      'POST',
      '/v1/nominations',
      {
        data: {
          type: 'nominations',
          attributes: {
            name: args.name,
            type: args.type,
            description: args.description,
            submitted: true,
            publishStartDate: args.release_from,
            ...(args.release_to === undefined ? {} : { publishEndDate: args.release_to }),
            deviceFamilies: args.device_families,
            locales: args.locales,
            ...(args.materials === undefined ? {} : { supplementalMaterialsUris: args.materials }),
            ...(args.notes === undefined ? {} : { notes: args.notes }),
            hasInAppEvents: event_ids.length > 0,
            launchInSelectMarketsFirst: args.is_first_in_some_markets,
            preOrderEnabled: args.has_pre_order,
          },
          relationships: {
            relatedApps: refs('apps', [args.app_id]),
            ...(event_ids.length === 0 ? {} : { inAppEvents: refs('appEvents', event_ids) }),
            ...(territories.length === 0 ? {} : { supportedTerritories: refs('territories', territories) }),
          },
        },
      },
      bare('nominations'),
    );
    return { nomination_id: id };
  },
});

export const reads = { events, nominations };
export const writes = { create_event: createEvent, nominate };
