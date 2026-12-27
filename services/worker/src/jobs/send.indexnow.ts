/**
 * Tells the IndexNow engines which addresses a change touched. Chapter 09 sections 4, 5.3 and 7. A person or an
 * agent asked for it by `source.indexnow_submit`, which holds back an address that was told in the last ten minutes.
 * Each site is one notice with an answer of its own on the placement. "Received" means that and nothing more. A notice
 * that was held looks again at what was told since, and waits its ten minutes (src/site_jobs/told.ts).
 *
 * The key file is looked at first: the engines take a notice for the proof that this file gives, and answer a site
 * without it long after with nothing.
 */
import { indexNowToSubmit, type NoticeToSubmit, recordIndexNow } from '@superseo/api/sources';
import { z } from 'zod';
import type { JobContext } from '../context.ts';
import { defineJob, type Later, later } from '../define.ts';
import { isLater, readPage } from '../reading/index.ts';
import { type OrgCall, type OwnWrite, type ProviderWrite, refuseWrite, writeOnce } from '../sending/index.ts';
import { tellAgainAt } from '../site_jobs/told.ts';

interface Payload {
  readonly org_id: string;
  readonly placement_id: string;
}
type Notice = NoticeToSubmit['notices'][number];
const argsSchema = z.object({ key: z.string(), key_location: z.url(), urls: z.array(z.string()) });

const waiting = (call: OrgCall, placementId: string): Promise<readonly Notice[]> =>
  indexNowToSubmit(call, placementId).then((found) => found?.notices ?? []);

/** Null: the engines find the key where the notice says. Otherwise what is wrong with it, for the placement. */
async function keyFault(ctx: JobContext, org_id: string, notice: Notice): Promise<string | null | Later> {
  const { key, key_location } = argsSchema.parse(notice.write.args);
  const page = await readPage(ctx, { org_id, url: key_location });
  if (isLater(page)) return page;
  if (page.ok) {
    return page.text.text.trim() === key
      ? null
      : `The file ${key_location} does not hold the key. It has to hold the key and nothing else.`;
  }
  if (page.reason === 'not_found') {
    return `The file ${key_location} is not on the site. The engines take a notice for the key in it.`;
  }
  // A site that is closed to this platform can be open to the engines, and they say what they find.
  if (['robots', 'blocked', 'login_wall', 'needs_browser', 'not_allowed'].includes(page.reason)) return null;
  throw new Error(`The key file could not be read: ${page.detail}`);
}

function telling(
  { org_id, placement_id }: Payload,
  notice: Notice,
): OwnWrite<{ readonly outcome: 'received' | 'key_pending' }> {
  const { source_id, asked_at } = notice;
  return {
    org_id,
    async read(call) {
      const found = await indexNowToSubmit(call, placement_id);
      const one = found?.notices.find((each) => each.source_id === source_id && each.asked_at === asked_at);
      if (found === null || one === undefined) return null;
      return {
        // Nobody connects IndexNow. The host takes such a write by its provider.
        write: { ...one.write, connection_id: null } as unknown as ProviderWrite & { readonly key: string },
        from: { product_id: found.product_id },
      };
    },
    record: (call, { outcome }) => recordIndexNow(call, placement_id, { source_id, asked_at }, { outcome }),
    refuse: (call, reason) => recordIndexNow(call, placement_id, { source_id, asked_at }, { error: reason }),
    unknown: (call, reason) => recordIndexNow(call, placement_id, { source_id, asked_at }, { error: reason }),
  };
}

export default defineJob<Payload>({
  kind: 'send.indexnow',
  payload: z.object({ org_id: z.uuid(), placement_id: z.uuid() }),
  async run(ctx, payload) {
    const { org_id, placement_id } = payload;
    const notices = await ctx.inOrg(org_id, (call) => waiting({ ...call, orgId: org_id }, placement_id));
    let next: Later | undefined;
    let failed: unknown;
    const comeBack = (until: Later) => {
      if (next === undefined || until.later < next.later) next = until;
    };
    // One site that has to wait, or that is refused, keeps no other from being told.
    for (const notice of notices) {
      const { source_id, asked_at } = notice;
      try {
        const { urls } = argsSchema.parse(notice.write.args);
        const { key } = notice.write;
        const again = await ctx.inOrg(org_id, (call) =>
          tellAgainAt({ ...call, orgId: org_id }, { placement_id, source_id, asked_at, urls, key }),
        );
        if (again !== null) {
          comeBack(later(again, 'The engines were told of an address less than ten minutes ago'));
          continue;
        }
        const fault = await keyFault(ctx, org_id, notice);
        if (isLater(fault)) comeBack(fault);
        else if (fault !== null) {
          await ctx.inOrg(org_id, (call) =>
            recordIndexNow(
              { ...call, orgId: org_id },
              placement_id,
              { source_id, asked_at },
              { error: fault },
            ),
          );
        } else {
          const told = await writeOnce(ctx, telling(payload, notice));
          if (isLater(told)) comeBack(told);
        }
      } catch (error) {
        failed ??= error;
      }
    }
    if (failed !== undefined) throw failed;
    return next === undefined ? undefined : later(next.later, next.because);
  },
  gaveUp: (ctx, payload, error) =>
    refuseWrite(
      ctx,
      {
        org_id: payload.org_id,
        async refuse(call, reason) {
          for (const { source_id, asked_at } of await waiting(call, payload.placement_id)) {
            await recordIndexNow(call, payload.placement_id, { source_id, asked_at }, { error: reason });
          }
        },
      },
      error,
    ),
});
