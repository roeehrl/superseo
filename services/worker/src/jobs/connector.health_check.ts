/**
 * Whether a provider takes the platform's own app, and how much of its quota is used. Chapter 18b section 5.7,
 * chapter 24 section 8. The admin screen waits for the moment of the check, so each end of this job writes one,
 * except where a newer check is on its way or the connector went off.
 */
import { adapters } from '@superseo/api/connections';
import { SecretDoesNotOpen } from '@superseo/api/domain/secrets/index';
import { announceProgress } from '@superseo/api/hub';
import { isOwnInstance } from '@superseo/api-contract/manifest/providers';
import { type CheckDay, checkDaySchema } from '@superseo/api-contract/ops/admin/connector';
import type { CheckedApp } from '@superseo/connectors';
import { sql } from 'kysely';
import { z } from 'zod';
import { defineJob } from '../define.ts';
import { type AppFacts, asMain, readApps } from '../platform_upkeep_jobs/connectors.ts';
import { errorText } from '../runner.ts';

const minute = 60_000;
const day = 86_400_000;
/** What AdminConnectors shows. */
const daysKept = 7;

const cannotOpen = 'Its stored credential cannot be opened any more. Set it anew.';
const nobodyCalls = 'No part of this release calls it, so there is nothing to check.';

type Found = Omit<CheckedApp, 'health'> & { readonly health: CheckedApp['health'] | 'unknown' };

/** With this check in the entry of its day, in UTC as the screen reads them, and without what is too old. */
function withCheck(recent: unknown, found: Found, now: Date): CheckDay[] {
  const at = now.toISOString();
  const today = at.slice(0, 10);
  const oldest = new Date(now.getTime() - (daysKept - 1) * day).toISOString().slice(0, 10);
  const days = z
    .array(checkDaySchema)
    .parse(recent)
    .filter((one) => one.day >= oldest);
  if (found.health === 'unknown') return days;
  const before = days.find((one) => one.day === today) ?? { day: today, checks: 0, failures: [] };
  const failures =
    found.health === 'failing'
      ? [...before.failures, { at, what: found.detail ?? 'It does not answer.' }]
      : before.failures;
  return [
    ...days.filter((one) => one.day !== today),
    { day: today, checks: before.checks + 1, failures },
  ].sort((a, b) => a.day.localeCompare(b.day));
}

export default defineJob({
  kind: 'connector.health_check',
  payload: z.object({ connector_id: z.uuid() }),
  // The schedule asks again in 10 minutes, and leaves a job alone that waits for its next try.
  retry: { waits: [minute, 5 * minute] },
  async run(ctx, { connector_id }) {
    const { host } = ctx.ports.connectors;
    const read = async (): Promise<AppFacts | null> => {
      const app = (await readApps(ctx)).find(({ id }) => id === connector_id);
      if (app === undefined || !app.is_enabled) return null;
      return app.has_credential || isOwnInstance(app.provider) ? app : null;
    };
    const app = await read();
    if (app === null) return;

    async function look(of: AppFacts): Promise<Found | null> {
      const known = [...(await adapters()).values()];
      if (!known.some(({ platform_app }) => platform_app?.key === of.provider)) {
        return { health: 'unknown', detail: nobodyCalls, took_ms: 0, quotas: [] };
      }
      try {
        const opened = await asMain(ctx, (call) =>
          host.openApp(call, { provider: of.provider, host: of.host }),
        );
        if (opened === null) return null;
        // No transaction is open while the provider answers.
        return await host.checkApp(opened, {
          organizations: await ctx.organizationIds(),
          signal: ctx.signal,
        });
      } catch (error) {
        if (!(error instanceof SecretDoesNotOpen)) throw error;
        return { health: 'failing', detail: cannotOpen, took_ms: 0, quotas: [] };
      }
    }
    const found = await look(app);
    if (found === null) return;

    const after = await read();
    // A credential that was set meanwhile has a check of its own, and this one was not about it.
    if (after === null || after.set_at?.getTime() !== app.set_at?.getTime()) return;
    const checks = withCheck(after.recent_checks, found, ctx.clock.now());
    await asMain(ctx, async ({ trx }) => {
      await sql`select app.record_provider_app_check(${app.id}, ${found.health}, ${found.detail},
        ${Math.round(found.took_ms)}::integer, ${JSON.stringify(checks)}::jsonb)`.execute(trx);
      if (found.quotas.length > 0) {
        await sql`select app.record_provider_app_quota(${app.id}, ${JSON.stringify(found.quotas)}::jsonb)`.execute(
          trx,
        );
      }
    });
    // The page that asked for the check reads again now. It is not a record, so a page that misses it reads later.
    await announceProgress(ctx.redis, null, { kind: 'connector', id: app.id }).catch((error: unknown) =>
      ctx.log.warn({ error: errorText(error) }, 'The end of a check was not announced'),
    );
    if (found.health === 'failing' && isOwnInstance(app.provider)) {
      // Nobody else is told: no connection is lost by it, and what waits for a search only waits (25 section 9).
      ctx.log.warn(
        { alert: 'own_instance_failing', level_of_alert: 'warn', provider: app.provider, why: found.detail },
        'A service that the platform runs itself does not do its work',
      );
    }
    ctx.log.info({ provider: app.provider, host: app.host, health: found.health }, 'A connector');
  },
});
