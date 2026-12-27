/**
 * The payload of an approved item, built again from the records by the code that asked for its approval. The
 * sender holds it against what was approved, and nothing leaves when the two differ. Chapter 19 section 7,
 * chapter 24 section 7. An operation whose item the browser alone submits (`browser.act`) builds its own.
 */

import { askAnswer } from '@superseo/api/leads';
import { askNote } from '@superseo/api/outreach';
import { buildTextPayload, wantedOf } from '@superseo/api/releases';
import { findExperiment, mustBeReady, startPayloadOf, stopPayloadOf } from '@superseo/api/stores';
import type { ReleasePayload } from '@superseo/api-contract/ports';
import type { WriteContext } from '../api.ts';

type Builder = (ctx: WriteContext, stored: never) => Promise<ReleasePayload>;
const builder = <Stored>(build: (ctx: WriteContext, stored: Stored) => Promise<object>): Builder =>
  build as unknown as Builder;

export const payloadBuilders = {
  'approval.request': builder((ctx, stored: Parameters<typeof wantedOf>[0]) =>
    buildTextPayload(ctx, wantedOf(stored)),
  ),
  // Asked again, the same version gives the same request: its opt-out link is the one of the request before.
  'outreach.note_send': builder(
    async (ctx, { draft_version_id }: { draft_version_id: string }) =>
      (await askNote(ctx, { draft_version_id })).payload,
  ),
  'thread.reply_send': builder(
    async (ctx, { thread_id, draft_version_id }: { thread_id: string; draft_version_id: string }) =>
      (await askAnswer(ctx, { thread_id, draft_version_id })).payload,
  ),
  'store.experiment_start': builder(
    async (ctx, stored: Parameters<typeof startPayloadOf>[2] & { experiment_id: string }) => {
      const row = await findExperiment(ctx, stored.experiment_id, true);
      await mustBeReady(ctx, row);
      return startPayloadOf(ctx, row, stored);
    },
  ),
  'store.experiment_stop': builder(
    async (ctx, stored: Parameters<typeof stopPayloadOf>[2] & { experiment_id: string }) =>
      stopPayloadOf(ctx, await findExperiment(ctx, stored.experiment_id, true), stored),
  ),
} as const satisfies Readonly<Record<string, Builder>>;
export type SentOperation = keyof typeof payloadBuilders;

const isSent = (operation: string): operation is SentOperation => Object.hasOwn(payloadBuilders, operation);

export async function buildAgain(
  ctx: WriteContext,
  { operation, payload }: { readonly operation: string; readonly payload: unknown },
): Promise<ReleasePayload> {
  if (!isSent(operation)) throw new Error(`No payload of ${operation} is built again`);
  return payloadBuilders[operation](ctx, payload as never);
}
