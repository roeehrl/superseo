/**
 * Saves the release notes of a draft as a draft release on the organization's own repository. Chapter 12 section 5.5.
 * Nobody outside sees it: publishing it is the maintainer's, and the task waits for that.
 *
 * The connector host looks for the tag at GitHub before it writes a second time. What the maintainer wrote there since,
 * and a release that is published already, are left alone: GitHub's refusal then stands on the draft.
 */
import { waitForCustomer } from '@superseo/api/domain/sources/pull-requests';
import { recordReleaseDraft, refuseRepository, releaseDraftToSave } from '@superseo/api/sources';
import { z } from 'zod';
import type { JobContext } from '../context.ts';
import { defineJob } from '../define.ts';
import { type OwnWrite, refuseWrite, writeOnce } from '../sending/index.ts';

interface Payload {
  readonly org_id: string;
  readonly draft_id: string;
}

const saving = (ctx: JobContext, { org_id, draft_id }: Payload): OwnWrite<{ readonly url: string }> => ({
  org_id,
  async read(call) {
    const found = await releaseDraftToSave(call, draft_id);
    return found === null ? null : { write: found.write, from: { product_id: found.product_id } };
  },
  record: (call, saved) => recordReleaseDraft(call, ctx.ports.machines, draft_id, saved),
  /** The person asks for it again, so the task is theirs now as it is after a good save. */
  async refuse(call, reason) {
    await refuseRepository(call, draft_id, reason);
    const draft = await call.trx
      .selectFrom('drafts')
      .select('task_id')
      .where('org_id', '=', org_id)
      .where('id', '=', draft_id)
      .executeTakeFirst();
    await waitForCustomer(call, ctx.ports.machines, draft?.task_id ?? null);
  },
});

export default defineJob<Payload>({
  kind: 'send.release_draft',
  payload: z.object({ org_id: z.uuid(), draft_id: z.uuid() }),
  async run(ctx, payload) {
    const saved = await writeOnce(ctx, saving(ctx, payload));
    return typeof saved === 'string' ? undefined : saved;
  },
  gaveUp: (ctx, payload, error) => refuseWrite(ctx, saving(ctx, payload), error),
});
