import {
  type FeatureSwitchKey,
  featureSwitch,
  featureSwitchSchema,
  refuse,
} from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/admin/switch';
import { sql } from 'kysely';
import { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { adminRoutes } from '../../declare.ts';
import { readSwitchStates, sayChange, setSwitch, switchKeys } from '../../domain/switches.ts';
import { isAfter, readCursor, toPage } from '../../page.ts';

/** Some switches have an operation of their own, and two are the owner's (25 section 12). */
function check(ctx: ReadContext, key: FeatureSwitchKey): void {
  const entry = featureSwitch(key);
  if (entry.set_with !== 'switch.set') {
    throw refuse.invalid('key', `${key} is set with ${entry.set_with}.`);
  }
  ctx.needRole(entry.role);
}

/** What `setSwitch` writes into the audit row. */
const changeSchema = z.object({ key: featureSwitchSchema, before: z.boolean(), after: z.boolean() });

export default adminRoutes(contracts, {
  'switch.list': {
    async run(ctx, input) {
      return { switches: await readSwitchStates(ctx, switchKeys, input.org_id) };
    },
  },

  'switch.history': {
    async run(ctx, input) {
      const { scopeOrgIds } = ctx;
      const rows = await ctx.trx
        .selectFrom('audit_log as log')
        .leftJoin('organizations', 'organizations.id', 'log.org_id')
        .select([
          'log.id',
          'log.at',
          'log.org_id',
          'log.details',
          'log.reason',
          'log.person_name',
          'log.client_name',
          'organizations.name as org_name',
        ])
        .where('log.record_kind', '=', 'feature_switch')
        .where('log.outcome', '=', 'ok')
        .where(isAfter('log.at', 'log.id', readCursor(input.cursor)))
        .$if(input.org_id !== undefined, (query) => query.where('log.org_id', '=', input.org_id ?? null))
        .$if(input.key !== undefined, (query) =>
          query.where(sql<boolean>`log.details ->> 'key' = ${input.key ?? ''}`),
        )
        .$if(scopeOrgIds !== null, (query) =>
          query.where((eb) =>
            eb.or([eb('log.org_id', 'is', null), eb('log.org_id', 'in', [...(scopeOrgIds ?? [])])]),
          ),
        )
        .orderBy('log.at', 'desc')
        .orderBy('log.id', 'desc')
        .limit(input.limit + 1)
        .execute();
      return toPage(
        rows,
        input.limit,
        (row) => [row.at, row.id],
        (row) => ({
          id: row.id,
          at: row.at,
          org_id: row.org_id,
          org_name: row.org_name,
          ...changeSchema.parse(row.details),
          reason: row.reason ?? '',
          by: row.person_name,
          via: row.client_name === '' ? null : row.client_name,
        }),
      );
    },
  },

  'switch.set': {
    would(ctx, input) {
      check(ctx, input.key);
      return sayChange(ctx, input.key, { orgId: input.org_id }, input.is_on);
    },
    run(ctx, input) {
      check(ctx, input.key);
      return setSwitch(ctx, {
        key: input.key,
        orgId: input.org_id,
        isOn: input.is_on,
        reason: input.reason,
      });
    },
  },
});
