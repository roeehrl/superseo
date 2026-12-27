import { observabilityLevel } from '@superseo/api-contract/manifest/guardrails';
import contracts from '@superseo/api-contract/ops/admin/level';
import { type JsonObject, json } from '@superseo/db';
import type { WriteContext } from '../../context.ts';
import { adminRoutes } from '../../declare.ts';
import { readCeiling } from '../../domain/controls/ceiling.ts';
import { setStartingLevel, startingBefore } from '../../domain/controls/starting-levels.ts';

const nameOf = (level: Parameters<typeof observabilityLevel>[0]): string => observabilityLevel(level).name;

/** The audit row of a call is written after it, so its own change is not in the log yet. */
const changedNow = ({ caller, now }: WriteContext, reason: string) => ({
  by: 'name' in caller ? caller.name : '',
  at: now,
  reason,
});

export default adminRoutes(contracts, {
  'level.get': {
    run: (ctx) => readCeiling(ctx),
  },

  'level.set': {
    async would(ctx, input) {
      const { org_name, level, subjects } = await readCeiling(ctx);
      if (level === input.level) return { what: `${org_name} has the ceiling ${nameOf(level)} already.` };
      const overrides = subjects.filter(({ comes_from }) => comes_from === 'override').length;
      const kept =
        overrides === 0
          ? ''
          : ` ${overrides === 1 ? 'The override of one subject stays' : `The overrides of ${overrides} subjects stay`} as set.`;
      return {
        what: `The ceiling of ${org_name} would go from ${nameOf(level)} to ${nameOf(input.level)}.${kept}`,
      };
    },
    async run(ctx, input) {
      const before = await ctx.trx
        .selectFrom('org_settings')
        .select('level_ceiling')
        .where('org_id', '=', ctx.orgId)
        .forUpdate()
        .executeTakeFirstOrThrow();
      if (before.level_ceiling === input.level) ctx.unchanged();
      else {
        await ctx.trx
          .updateTable('org_settings')
          .set({ level_ceiling: input.level })
          .where('org_id', '=', ctx.orgId)
          .execute();
      }
      ctx.audit({ reason: input.reason, details: { before: before.level_ceiling, after: input.level } });
      const { org_name, set, ...ceiling } = await readCeiling(ctx);
      ctx.record({ kind: 'organization', id: ctx.orgId, name: org_name });
      const changed = before.level_ceiling === input.level ? set : changedNow(ctx, input.reason);
      return { ...ceiling, org_name, set: changed };
    },
  },

  'level.override_set': {
    async would(ctx, { subject, level }) {
      const { org_name, level: ceiling, subjects } = await readCeiling(ctx);
      const now = subjects.find(({ key }) => key === subject);
      const own = now?.comes_from === 'override' ? now.level : null;
      if (own === level) {
        return {
          what:
            level === null
              ? `${org_name} has no override for ${subject}: it follows the ceiling ${nameOf(ceiling)}.`
              : `${org_name} has the override ${nameOf(level)} for ${subject} already.`,
        };
      }
      const after = level ?? ceiling;
      const why = level === null ? ', the ceiling' : `, whatever the ceiling is. It is ${nameOf(ceiling)}`;
      return {
        what: `For ${org_name}, ${subject} would go from ${nameOf(now?.level ?? ceiling)} to ${nameOf(after)}${why}.`,
      };
    },
    async run(ctx, { subject, level, reason }) {
      const { level_ceiling_overrides } = await ctx.trx
        .selectFrom('org_settings')
        .select('level_ceiling_overrides')
        .where('org_id', '=', ctx.orgId)
        .forUpdate()
        .executeTakeFirstOrThrow();
      const { [subject]: held = null, ...others } = level_ceiling_overrides as JsonObject;
      if (held === level) ctx.unchanged();
      else {
        await ctx.trx
          .updateTable('org_settings')
          .set({ level_ceiling_overrides: json(level === null ? others : { ...others, [subject]: level }) })
          .where('org_id', '=', ctx.orgId)
          .execute();
      }
      ctx.audit({ reason, details: { subject, before: held, after: level } });
      const ceiling = await readCeiling(ctx);
      ctx.record({ kind: 'organization', id: ctx.orgId, name: ceiling.org_name });
      if (held === level || level === null) return ceiling;
      return {
        ...ceiling,
        subjects: ceiling.subjects.map((one) =>
          one.key === subject ? { ...one, set: changedNow(ctx, reason) } : one,
        ),
      };
    },
  },

  // Nobody's ceiling changes: an organization keeps the one it has.
  'level.default_set': {
    async would(ctx, input) {
      const { plan, level } = input;
      const { before, name, levels } = await startingBefore(ctx, { plan: plan ?? null, level });
      const say = (one: typeof level): string =>
        one === null ? `that of all plans (${nameOf(levels.default)})` : nameOf(one);
      if (before === level)
        return { what: `A new organization on ${name} starts with ${say(level)} already.` };
      return {
        what: `A new organization on ${name} would start with ${say(level)} and no longer with ${say(before)}. Those that are there keep their ceiling.`,
      };
    },
    run: (ctx, { plan, level, reason }) => setStartingLevel(ctx, { plan: plan ?? null, level, reason }),
  },
});
