/**
 * Starting and stopping a listing experiment on the App Store. Chapter 11 section 5.3. Apple reviews the variant
 * first, so a start ends as `in_review`, and `store.experiment_follow` reads what becomes of it.
 */
import { actOf, follow } from '@superseo/api/domain/release/desk';
import type { ApprovalRow } from '@superseo/api/release';
import { experimentName } from '@superseo/api/stores';
import type { ExperimentStartPayload, ExperimentStopPayload } from '@superseo/api-contract/ops/main/store';
import { ConnectorError } from '@superseo/connectors';
import { z } from 'zod';
import type { WriteContext } from '../api.ts';
import type { JobContext } from '../context.ts';
import type { Carrier } from '../sending/index.ts';
import { setPictures } from './apple-pictures.ts';
import { cannot, type Picture, picturesOf } from './shared.ts';

const provider = 'app_store_connect';

/**
 * The name of an experiment at Apple, where no two of an app have the same. The stop and the job that follows it
 * find it by this name, since a store experiment keeps no id of the store.
 */
export const nameAtStore = (
  of: Pick<ExperimentStartPayload, 'experiment_id' | 'element' | 'store' | 'locale'>,
) => `${experimentName(of).slice(0, 80)} ${of.experiment_id.slice(0, 8)}`;

const listSchema = z.object({
  experiments: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      state: z.string().nullable(),
      started_at: z.string().nullish(),
    }),
  ),
});

export async function findAtStore(
  ctx: JobContext,
  orgId: string,
  payload: ExperimentStartPayload | ExperimentStopPayload,
) {
  const { connection_id, store_item_id: app_id } = payload;
  if (connection_id === null || app_id === null) return undefined;
  const asked = {
    provider,
    connection_id,
    method: 'experiments',
    args: { app_id },
    keep_raw: false,
  } as const;
  const { answer } = await ctx.ports.connectors.host.read(orgId, asked);
  const name = nameAtStore(payload);
  return listSchema.parse(answer).experiments.find((one) => one.name === name);
}

type AtStore = { readonly state: string | null };
const over: ReadonlySet<string> = new Set(['STOPPED', 'COMPLETED', 'REJECTED']);
export const isOver = ({ state }: AtStore): boolean => state !== null && over.has(state);
/** Apple has it for its review, or did. Until then it is being put together. */
export const hasStarted = ({ state }: AtStore): boolean =>
  state !== null && state !== 'PREPARE_FOR_SUBMISSION' && state !== 'READY_FOR_REVIEW';

const connected = ({ connection_id, store_item_id }: ExperimentStartPayload | ExperimentStopPayload) => {
  if (connection_id === null || store_item_id === null) {
    throw new ConnectorError('not_connected', 'App Store Connect is not connected for this listing', {
      provider,
    });
  }
  return { connection_id, app_id: store_item_id };
};

interface Start {
  readonly payload: ExperimentStartPayload;
  readonly pictures: readonly Picture[];
}

export const recordStart = async (ctx: WriteContext, row: ApprovalRow): Promise<void> => {
  const { experiment_id } = row.payload as unknown as ExperimentStartPayload;
  // `approval.used` tells it. The store's own start is the event of the experiment.
  await follow(actOf(ctx.port), 'store_experiments', experiment_id, {
    from: ['waiting_release'],
    to: 'in_review',
    set: { start_approval_id: row.id },
  });
};

/** A start that the Operator made in the console of Google Play, where no review comes first (21 section 25.1). */
export const recordRunning = async (ctx: WriteContext, row: ApprovalRow): Promise<void> => {
  const { experiment_id } = row.payload as unknown as ExperimentStartPayload;
  await follow(actOf(ctx.port), 'store_experiments', experiment_id, {
    from: ['waiting_release'],
    to: 'running',
    set: { start_approval_id: row.id, started_at: row.leaves_at ?? row.used_at ?? ctx.now },
    event: 'experiment.started',
  });
};

export const startCarrier: Carrier<Start, unknown> = {
  async prepare(ctx, row) {
    const payload = row.payload as unknown as ExperimentStartPayload;
    const ids = payload.variant.assets.map(({ id }) => id);
    return { payload, pictures: await picturesOf(ctx, ids) };
  },
  async send(sending, { payload, pictures }) {
    const { ctx, write } = sending;
    const { connection_id, app_id } = connected(payload);
    const { variant, share_percent, locale } = payload;
    if (variant.text !== null)
      throw cannot(provider, 'The App Store tests icons, screenshots and previews, and no text');
    if (pictures.length < variant.assets.length)
      throw cannot(provider, 'A picture of the variant is not there any more');
    const { experiment_id, localizations } = z
      .object({
        experiment_id: z.string(),
        localizations: z.array(z.object({ locale: z.string(), id: z.string() })),
      })
      .parse(
        await write(
          {
            connection_id,
            method: 'create_experiment',
            args: {
              app_id,
              name: nameAtStore(payload),
              share_percent,
              variant: {
                name: variant.name.slice(0, 100),
                ...(variant.app_icon_name === null ? {} : { icon_name: variant.app_icon_name }),
              },
              locales: [locale],
            },
          },
          'create',
        ),
      );
    const page = localizations.find((one) => one.locale === locale);
    // An icon is a part of the build, which its name points to. Everything else is a file.
    if (payload.element !== 'icon') {
      if (page === undefined || pictures.length === 0)
        throw cannot(provider, `The variant shows nothing in ${locale}`);
      const localization_id = page.id;
      const waits = await setPictures(ctx, sending, {
        connection_id,
        app_id,
        place: 'experiment',
        localization_id,
        pictures,
      });
      if (waits !== null) return waits;
    }
    return write({
      connection_id,
      method: 'submit_for_review',
      args: { app_id, items: [{ kind: 'experiment', id: experiment_id }] },
    });
  },
  record: recordStart,
};

const stillShows = 'The store goes on showing the variant until the experiment is stopped there.';

export const stopCarrier: Carrier<ExperimentStopPayload, unknown> = {
  prepare: async (_ctx, row) => row.payload as unknown as ExperimentStopPayload,
  async send({ ctx, row, write, before }, payload) {
    try {
      const { connection_id } = connected(payload);
      if (before.state === 'done') return before.answer;
      const found = await findAtStore(ctx, row.org_id, payload);
      if (found === undefined) throw cannot(provider, 'App Store Connect has no experiment of this name');
      if (isOver(found)) return null;
      return await write({ connection_id, method: 'stop_experiment', args: { experiment_id: found.id } });
    } catch (error) {
      if (!(error instanceof ConnectorError) || error.may_pass) throw error;
      const { kind, message, status, retry_at, happened, code } = error;
      const facts = {
        provider,
        happened,
        ...(status === null ? {} : { status }),
        ...(code === null ? {} : { code }),
      };
      throw new ConnectorError(
        kind,
        `${message}. ${stillShows}`,
        retry_at === null ? facts : { ...facts, retry_at },
      );
    }
  },
  // Its state was set with the yes. What ends here is that it holds its listing.
  record: async () => undefined,
};
