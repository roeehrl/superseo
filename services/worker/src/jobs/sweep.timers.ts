/**
 * The heart of the worker, once a minute: it queues the recurring jobs that fell due, and acts on every
 * stored time that has passed. Chapter 21 sections 1 and 22. Its time is stored only after both, so a minute
 * that failed is taken up by the next, and a time at which the worker was down is late and never lost. One
 * timer that fails holds no other back: it is kept as `behind`, and the next minute reads it from there.
 */
import { z } from 'zod';
import { defineJob } from '../define.ts';
import { sweepOverdueMechanismChecks } from '../mechanism_checks.ts';
import { never } from '../retry.ts';
import { errorText } from '../runner.ts';
import { readState, writeState } from '../schedule/state.ts';
import { preparationTargets } from '../schedule/targets.ts';

export default defineJob({
  kind: 'sweep.timers',
  payload: z.object({}),
  // The next minute is the next try.
  retry: never,
  async run({ jobs, app, admin, clock, log, organizationIds, scheduler, shadows, sweep, now }) {
    const state = await readState(admin);
    const { runs, queued } = await scheduler.queueDue(state);
    // The schedule is kept at once: a sweep that fails must not queue the same runs twice.
    const sweptAt = state?.sweptAt ?? new Date(now.getTime() - 60_000);
    const held = state?.behind ?? [];
    await writeState(admin, { sweptAt, behind: held, runs }, now);
    const { due, failed, behind } = await sweep.run({ since: sweptAt, behind: held });
    for (const { timer, org_id, record_id, error } of failed) {
      log.error({ timer, org_id, record_id, error: errorText(error) }, 'A stored time could not be acted on');
    }
    for (const orgId of await organizationIds()) {
      if (now.getUTCMinutes() % 5 === 0) {
        await app
          .transaction({ kind: 'job', app: 'app', orgId }, async (trx) => {
            for (const { id } of await preparationTargets(trx, { orgId, now })) {
              await jobs.add(trx, {
                kind: 'run.supervisor_turn',
                payload: { org_id: orgId, product_id: id, prepare_only: true },
                key: `prepare:${id}`,
                queue: `supervisor:${id}`,
                run_at: null,
              });
            }
          })
          .catch((error: unknown) =>
            log.warn({ org_id: orgId, error: errorText(error) }, 'Could not queue task preparation'),
          );
      }
      await app
        .transaction({ kind: 'job', app: 'app', orgId }, (trx) =>
          sweepOverdueMechanismChecks(trx, orgId, now),
        )
        .catch((error: unknown) =>
          log.warn({ org_id: orgId, error: errorText(error) }, 'Overdue mechanism checks were not swept'),
        );
    }
    for (const id of await shadows.endDue())
      log.info({ shadow_run_id: id }, 'A shadow run ended on its date');
    await writeState(admin, { sweptAt: now, behind, runs }, now);
    log.info(
      { queued, due: due.length, failed: failed.length, ms: clock.now().getTime() - now.getTime() },
      'Swept',
    );
  },
});
