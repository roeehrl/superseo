/**
 * What one organization keeps for a limited time and is past it. Chapter 02 section 5, chapter 27 section
 * 20. The files are the API's part (src/files/retention.ts there), and the content of runs is this one's.
 */
import { type Purged, purgeOrganizationFiles } from '@superseo/api/files';
import { type KeptKind, keptKinds } from '@superseo/api-contract/ops/org-settings';
import type { JobContext } from '../context.ts';

const day = 86_400_000;

/** The organization's own days where it set fewer. It can shorten a period and not lengthen it. */
export function keptDays(own: Readonly<Partial<Record<KeptKind, number | null>>>): Record<KeptKind, number> {
  return Object.fromEntries(
    keptKinds.map(({ key, platform_days }) => [key, Math.min(platform_days, own[key] ?? platform_days)]),
  ) as Record<KeptKind, number>;
}

export async function purgeOrganization(
  ctx: JobContext,
  orgId: string,
): Promise<Purged & { readonly run_content: number }> {
  const { app: database, ports, clock, ids, signal, now, inOrg } = ctx;
  const { files, machines } = ports;
  const purged = await purgeOrganizationFiles({ database, files, machines, clock, ids, signal }, orgId);
  const { numDeletedRows } = await inOrg(orgId, async ({ trx }) => {
    const settings = await trx
      .selectFrom('org_settings')
      .select('run_content_kept_days')
      .where('org_id', '=', orgId)
      .executeTakeFirst();
    const kept = keptDays({ run_content: settings?.run_content_kept_days ?? null }).run_content;
    return trx
      .deleteFrom('run_content')
      .where('org_id', '=', orgId)
      .where((eb) =>
        eb.or([
          eb('created_at', '<=', new Date(now.getTime() - kept * day)),
          eb('shadow_expires_at', '<=', now),
        ]),
      )
      .executeTakeFirst();
  });
  return { ...purged, run_content: Number(numDeletedRows) };
}
