/**
 * Listing experiments: Apple shows a share of the visitors another icon, other screenshots or another preview.
 * Chapter 11 section 5.3, chapter 19 section 15.
 *
 * The order is `create_experiment`, `place_assets` for its languages, `submit_for_review`, and
 * `start_experiment` once Apple approved it. The API gives no result: that is read in the console.
 */
import { z } from 'zod';
import { read, write } from '../../core/adapter.ts';
import {
  type Api,
  apiOf,
  appId,
  bare,
  flag,
  locale,
  maybeMoment,
  ofApp,
  pick,
  platform,
  recordId,
  ref,
  resource,
  text,
  toMany,
  wrong,
} from './client.ts';

const type = 'appStoreVersionExperiments';
const treatmentType = 'appStoreVersionExperimentTreatments';
const localeType = 'appStoreVersionExperimentTreatmentLocalizations';

const experimentSchema = resource(type, {
  name: z.string(),
  platform: z.string(),
  trafficProportion: z.int(),
  state: z.string(),
  reviewRequired: flag,
  startDate: maybeMoment,
  endDate: maybeMoment,
});
type Experiment = z.infer<typeof experimentSchema>;
const treatmentSchema = resource(treatmentType, {
  name: z.string(),
  appIconName: text,
  promotedDate: maybeMoment,
});
const localeSchema = resource(localeType, { locale: z.string() });

const experiments = read({
  capability: 'listing.read',
  args: z.strictObject({ app_id: appId }),
  async run(context, { app_id }) {
    const { items, included } = await apiOf(context, 'read').list(
      `/v1/apps/${app_id}/appStoreVersionExperimentsV2`,
      { include: treatmentType, [`limit[${treatmentType}]`]: 50 },
      experimentSchema.extend({
        relationships: z.object({ appStoreVersionExperimentTreatments: toMany }),
      }),
    );
    const treatments = pick(included, treatmentType, treatmentSchema);
    return {
      experiments: items.map(({ id, attributes, relationships }) => ({
        id,
        name: attributes.name,
        platform: attributes.platform,
        share_percent: attributes.trafficProportion,
        state: attributes.state,
        needs_review: attributes.reviewRequired,
        started_at: attributes.startDate,
        ended_at: attributes.endDate,
        treatments: relationships.appStoreVersionExperimentTreatments.flatMap((treatment) => {
          const held = treatments.get(treatment);
          return held === undefined
            ? []
            : [
                {
                  id: held.id,
                  name: held.attributes.name,
                  icon_name: held.attributes.appIconName,
                  /** When the variant became the listing. */
                  applied_at: held.attributes.promotedDate,
                },
              ];
        }),
      })),
    };
  },
});

const createArgs = z.strictObject({
  app_id: appId,
  platform: platform.default('IOS'),
  /** Seen in the console only. Two experiments of an app may not share it. */
  name: z.string().trim().min(1).max(100),
  /** How many of a hundred visitors are part of it. */
  share_percent: z.int().min(1).max(100),
  variant: z.strictObject({
    name: z.string().trim().min(1).max(100),
    /** For a test of the icon: its name inside the build that is live. Apple takes no other icon. */
    icon_name: z.string().min(1).optional(),
  }),
  locales: z.array(locale).min(1),
});
type CreateArgs = z.infer<typeof createArgs>;

/**
 * Whether an experiment with the name of `args` is the one it describes, as `create_experiment` leaves it. One
 * element is tested against the listing of now, so another variant in it makes it another experiment.
 */
function isAsked({ experiment, treatments }: State, args: CreateArgs): boolean {
  if (experiment === null) return false;
  const { state, trafficProportion, platform: on } = experiment.attributes;
  const { name, icon_name = null } = args.variant;
  return (
    state === 'PREPARE_FOR_SUBMISSION' &&
    trafficProportion === args.share_percent &&
    on === args.platform &&
    treatments.every(({ attributes }) => attributes.name === name && attributes.appIconName === icon_name)
  );
}

/** What is there of the experiment that `args` describes. */
async function stateOf(api: Api, args: CreateArgs) {
  const { items } = await api.list(
    `/v1/apps/${args.app_id}/appStoreVersionExperimentsV2`,
    {},
    experimentSchema,
  );
  const experiment = items.find(({ attributes }) => attributes.name === args.name) ?? null;
  const nothing = { experiment, treatments: [], treatment: null, locales: new Map<string, string>() };
  if (experiment === null) return nothing;
  const { items: treatments } = await api.list(
    `/v2/${type}/${experiment.id}/${treatmentType}`,
    {},
    treatmentSchema,
  );
  const treatment = treatments.find(({ attributes }) => attributes.name === args.variant.name) ?? null;
  if (treatment === null) return { ...nothing, treatments };
  const { items: held } = await api.list(
    `/v1/${treatmentType}/${treatment.id}/${localeType}`,
    {},
    localeSchema,
  );
  return {
    experiment,
    treatments,
    treatment,
    locales: new Map(held.map(({ id, attributes }) => [attributes.locale, id])),
  };
}

type State = Awaited<ReturnType<typeof stateOf>>;

const createAnswer = z.object({
  experiment_id: z.string(),
  treatment_id: z.string(),
  /** What `place_assets` is told, with the place `experiment`. */
  localizations: z.array(z.object({ locale: z.string(), id: z.string() })),
});

const createExperiment = write({
  capability: 'experiments.write',
  args: createArgs,
  answer: createAnswer,
  repeat: 'find',
  async find(context, args) {
    const held = await stateOf(apiOf(context, 'write'), args);
    const { experiment, treatment, locales } = held;
    if (experiment === null || treatment === null || !isAsked(held, args)) return null;
    const localizations = args.locales.flatMap((name) => {
      const id = locales.get(name);
      return id === undefined ? [] : [{ locale: name, id }];
    });
    if (localizations.length < args.locales.length) return null;
    return { experiment_id: experiment.id, treatment_id: treatment.id, localizations };
  },
  async run(context, args) {
    const api = apiOf(context, 'write');
    const held = await stateOf(api, args);
    if (held.experiment !== null && !isAsked(held, args)) {
      throw wrong('invalid', 'The app has another experiment with this name');
    }
    const experiment =
      held.experiment ??
      (await api.send(
        'POST',
        `/v2/${type}`,
        {
          data: {
            type,
            attributes: {
              name: args.name,
              platform: args.platform,
              trafficProportion: args.share_percent,
            },
            relationships: { app: ref('apps', args.app_id) },
          },
        },
        bare(type),
      ));
    const { name, icon_name } = args.variant;
    const treatment =
      held.treatment ??
      (await api.send(
        'POST',
        `/v1/${treatmentType}`,
        {
          data: {
            type: treatmentType,
            attributes: { name, ...(icon_name === undefined ? {} : { appIconName: icon_name }) },
            relationships: { appStoreVersionExperimentV2: ref(type, experiment.id) },
          },
        },
        bare(treatmentType),
      ));
    const localizations = [];
    for (const language of args.locales) {
      const id =
        held.locales.get(language) ??
        (
          await api.send(
            'POST',
            `/v1/${localeType}`,
            {
              data: {
                type: localeType,
                attributes: { locale: language },
                relationships: { appStoreVersionExperimentTreatment: ref(treatmentType, treatment.id) },
              },
            },
            bare(localeType),
          )
        ).id;
      localizations.push({ locale: language, id });
    }
    return { experiment_id: experiment.id, treatment_id: treatment.id, localizations };
  },
});

const startedAnswer = z.object({
  experiment_id: z.string(),
  state: z.string(),
  started_at: z.string().nullable(),
  ended_at: z.string().nullable(),
});
const toStarted = ({ id, attributes }: Experiment) => ({
  experiment_id: id,
  state: attributes.state,
  started_at: attributes.startDate,
  ended_at: attributes.endDate,
});

/** Starting and stopping are one field at Apple. A stopped experiment does not start again. */
const turn = (started: boolean) => {
  const isDone = ({ attributes }: Experiment) =>
    started
      ? attributes.startDate !== null
      : attributes.endDate !== null || ['STOPPED', 'COMPLETED'].includes(attributes.state);
  const held = async (api: Api, id: string) =>
    (await api.get(`/v2/${type}/${id}`, {}, experimentSchema)).data;
  return write({
    capability: 'experiments.write',
    args: z.strictObject({ ...ofApp(), experiment_id: recordId }),
    answer: startedAnswer,
    repeat: 'find',
    async find(context, { experiment_id: id }) {
      const now = await held(apiOf(context, 'write'), id);
      return isDone(now) ? toStarted(now) : null;
    },
    async run(context, { experiment_id: id }) {
      const changed = await apiOf(context, 'write').send(
        'PATCH',
        `/v2/${type}/${id}`,
        { data: { type, id, attributes: { started } } },
        experimentSchema,
      );
      return toStarted(changed);
    },
  });
};

export const reads = { experiments };
export const writes = {
  create_experiment: createExperiment,
  start_experiment: turn(true),
  stop_experiment: turn(false),
};
