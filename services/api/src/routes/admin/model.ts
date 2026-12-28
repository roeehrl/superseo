import { isDeepStrictEqual } from 'node:util';
import { modelTask } from '@superseo/api-contract/manifest/model-tasks';
import { type AdminInput, refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/admin/model';
import { json } from '@superseo/db';
import { loadModels } from '@superseo/llm';
import type { ReadContext } from '../../context.ts';
import { adminRoutes } from '../../declare.ts';
import { readPlans } from '../../domain/controls/plans.ts';
import { candidateLayer } from '../../domain/instructions/platform-gate.ts';
import {
  activeRoute,
  checkFit,
  limitsInForce,
  problemsOf,
  putInService,
  resolvePairs,
  routeVersion,
  wordsOfPairs,
} from '../../domain/models/change.ts';
import { readModels } from '../../domain/models/entries.ts';
import { readPromotion, showPromotion } from '../../domain/models/promotion.ts';
import { readModelSetting } from '../../domain/models/providers.ts';
import {
  changesBetween,
  describeRoute,
  describeRoutes,
  factsOf,
  readBeside,
  readRoutingCost,
  readTasks,
  readWatched,
  watchMs,
} from '../../domain/models/routes.ts';
import { lockRoute, nextVersion, type RouteRow, readRow, routeRows } from '../../domain/models/rows.ts';
import { describeShadow, runningShadow, startShadow, stopShadow } from '../../domain/models/shadows.ts';
import { isAfter, readCursor, toPage } from '../../page.ts';

/** How many `most_used` shows, as the cards of AdminRoutes. */
const mostUsed = 9;
const noRoute = 'route of its own';

const refOf = ({ id, task, org_id, version }: RouteRow) => ({ id, task, org_id, version });
const nameOf = ({ task, version }: RouteRow) => `${task}, version ${version}`;

/** What `model.route_set` asks before a version serves, for its question and for itself. */
async function readChange(ctx: ReadContext, input: AdminInput<'model.route_set'>) {
  const orgId = input.org_id ?? null;
  if (input.override_reason !== undefined) ctx.needRole('owner');
  const next = await routeVersion(ctx, { task: input.task, orgId, version: input.version });
  const from = await activeRoute(ctx, input.task, orgId);
  if (next.active) return { next, from, runs: [], isOverridden: false };
  await checkFit(ctx, next);
  const { runs, missing } = await readPromotion(ctx, next);
  if (input.eval_run_id !== undefined && !runs.includes(input.eval_run_id)) {
    throw refuse.invalid(
      'eval_run_id',
      'It is not the last whole run of the suite for a pair of this version.',
    );
  }
  const stands = missing.filter((one) => input.override_reason === undefined || !one.can_be_overridden);
  if (stands.length > 0) {
    const why = stands
      .map((one) => `Pair ${one.place}, ${one.provider} / ${one.model}: ${one.why}.`)
      .join(' ');
    throw refuse.state(
      'not through its evaluation gate',
      why,
      stands.some(({ needs }) => needs === 'evaluation') ? 'evaluation.run' : 'model.shadow_start',
    );
  }
  return { next, from, runs, isOverridden: missing.length > 0 };
}

/** The version that `model.route_rollback` goes back from, and the one it goes back to. */
async function readRollback(ctx: ReadContext, input: AdminInput<'model.route_rollback'>) {
  const orgId = input.org_id ?? null;
  const from = await activeRoute(ctx, input.task, orgId);
  if (from === null) throw refuse.notFound(orgId === null ? 'active route' : noRoute);
  if (from.previous_id === null) {
    // Before its first own route the organization was served by the platform's.
    if (orgId !== null) return { from, next: null };
    throw refuse.state('on its first version', 'No version served before it.', 'model.route_draft_save');
  }
  const next = readRow(
    await routeRows(ctx, orgId).where('r.id', '=', from.previous_id).executeTakeFirstOrThrow(),
  );
  await checkFit(ctx, next);
  return { from, next };
}

export default adminRoutes(contracts, {
  'model.list': {
    async run(ctx, input) {
      return { models: await readModels(ctx, input) };
    },
  },

  'model.save': {
    async run(ctx, input) {
      const { tier, capabilities } = input;
      if (capabilities.embeddings !== (tier === 'embedding')) {
        throw refuse.invalid(
          'tier',
          'A model that makes vectors has the tier embedding, and no other has it.',
        );
      }
      if (!capabilities.embeddings && capabilities.max_output_tokens === 0) {
        throw refuse.invalid('capabilities', 'Say how many tokens an answer of the model may have.');
      }
      const provider = await ctx.trx
        .selectFrom('ai_providers')
        .select('id')
        .where('key', '=', input.provider)
        .forUpdate()
        .executeTakeFirst();
      if (provider === undefined) throw refuse.invalid('provider', `Add ${input.provider} first.`);
      const read = async () => (await readModels(ctx, { provider: input.provider, model: input.model }))[0];
      const before = await read();
      if (before?.tier === tier && isDeepStrictEqual(before.capabilities, capabilities)) {
        ctx.unchanged();
        return before;
      }
      const values = { tier, capabilities: json(capabilities) };
      if (before === undefined) {
        await ctx.trx
          .insertInto('models')
          .values({
            id: ctx.ids.next(),
            provider_id: provider.id,
            key: input.model,
            ...values,
            created_at: ctx.now,
          })
          .execute();
      } else {
        await ctx.trx.updateTable('models').set(values).where('id', '=', before.id).execute();
      }
      const model = await read();
      if (model === undefined) throw new Error(`${input.model} was not kept`);
      ctx.record({ kind: 'model', id: model.id, name: `${input.provider} / ${input.model}` });
      ctx.audit({ details: { before_tier: before?.tier ?? null, after_tier: tier } });
      return model;
    },
  },

  'model.task_list': {
    async run(ctx, input) {
      const all = await readTasks(ctx);
      const shown = {
        all,
        most_used: all,
        starting_guess: all.filter(({ route }) => route?.is_starting_guess === true),
        tuned: all.filter(({ route }) => route?.is_starting_guess === false),
        in_shadow: all.filter(({ shadow }) => shadow !== null),
      };
      const limit = input.limit ?? (input.show === 'most_used' ? mostUsed : all.length);
      return {
        tasks: shown[input.show].slice(0, limit),
        counts: {
          all: all.length,
          starting_guess: shown.starting_guess.length,
          tuned: shown.tuned.length,
          in_shadow: shown.in_shadow.length,
        },
      };
    },
  },

  'model.task_update': {
    async run(ctx, input) {
      const { task, note, deadline_ms, retries } = input;
      const orgId = input.org_id ?? null;
      if (deadline_ms === undefined && retries === undefined) {
        throw refuse.invalid('deadline_ms', 'Give a deadline, a number of tries, or both.');
      }
      await lockRoute(ctx, task, orgId);
      const stored = await routeRows(ctx, orgId)
        .where('r.task', '=', task)
        .where('r.active', '=', true)
        .executeTakeFirst();
      if (stored === undefined) {
        throw orgId === null
          ? refuse.state('without a route', 'Make one active first.', 'model.route_set')
          : refuse.notFound(noRoute);
      }
      const old = readRow(stored);
      const next = { deadline_ms: deadline_ms ?? old.deadline_ms, retries: retries ?? old.retries };
      if (next.deadline_ms === old.deadline_ms && next.retries === old.retries) {
        ctx.unchanged();
        return describeRoute(ctx, old.id, orgId);
      }
      // Every change of a route is a new version, so that the history and a rollback have all of them.
      await ctx.trx.updateTable('model_routes').set({ active: false }).where('id', '=', old.id).execute();
      const id = ctx.ids.next();
      const version = await nextVersion(ctx, task, orgId);
      await ctx.trx
        .insertInto('model_routes')
        .values({
          id,
          org_id: orgId,
          task,
          version,
          kind: old.kind,
          pairs: json(old.pairs),
          rules: json(old.rules),
          ...next,
          active: true,
          // The pairs are the same, so what is known of them is too.
          is_starting_guess: old.is_starting_guess,
          eval_run_id: old.eval_run_id,
          gate_override_reason: old.gate_override_reason,
          gate_overridden_by: old.gate_overridden_by,
          gate_overridden_at: old.gate_overridden_at,
          promoted_at: old.promoted_at,
          changed_by: ctx.who.identity_id,
          note,
          activated_at: ctx.now,
          previous_id: old.id,
          created_at: ctx.now,
        })
        .execute();
      // A shadow run samples the calls of the version it was started beside.
      await ctx.trx
        .updateTable('shadow_runs')
        .set({ live_route_id: id })
        .where('live_route_id', '=', old.id)
        .where('ended_at', 'is', null)
        .execute();
      ctx.record({ kind: 'model_route', id, name: `${task}, version ${version}` });
      ctx.audit({
        reason: note,
        details: {
          before_version: old.version,
          before_deadline_ms: old.deadline_ms,
          after_deadline_ms: next.deadline_ms,
          before_retries: old.retries,
          after_retries: next.retries,
        },
      });
      return describeRoute(ctx, id, orgId);
    },
  },

  'model.route_get': {
    async run(ctx, input) {
      const { task, version } = input;
      const orgId = input.org_id ?? null;
      const stored = await routeRows(ctx, orgId)
        .where('r.task', '=', task)
        .$if(version === undefined, (query) => query.where('r.active', '=', true))
        .$if(version !== undefined, (query) => query.where('r.version', '=', version ?? 0))
        .executeTakeFirst();
      if (stored === undefined) {
        throw refuse.notFound(
          version !== undefined ? 'version of this route' : orgId === null ? 'active route' : noRoute,
        );
      }
      const row = readRow(stored);
      const setting = await readModelSetting(ctx);
      const [route] = await describeRoutes(ctx, setting, [row]);
      if (route === undefined) throw new Error(`The route ${row.id} was not read`);
      return {
        task: factsOf(task),
        route,
        ...(await readBeside(ctx, task, orgId)),
        problems: [
          ...(await problemsOf(ctx, row, setting.known)),
          ...(row.active && row.kind === 'decision' ? await readRoutingCost(ctx, task) : []),
        ],
        ...(await readWatched(ctx, setting, task, row.pairs)),
        promotion: row.active ? null : showPromotion(await readPromotion(ctx, row)),
      };
    },
  },

  'model.route_history': {
    async run(ctx, input) {
      const { task, versions } = input;
      const orgId = input.org_id ?? null;
      if (versions !== undefined && (task === undefined || versions[0] === versions[1])) {
        throw refuse.invalid('versions', 'Name a task and two different versions of its route.');
      }
      const rows = await routeRows(ctx, orgId)
        .where(isAfter('r.created_at', 'r.id', readCursor(input.cursor)))
        .$if(task !== undefined, (query) => query.where('r.task', '=', task ?? ''))
        .$if(versions !== undefined, (query) => query.where('r.version', 'in', [...(versions ?? [])]))
        .$if(input.on_watch, (query) =>
          query
            .where('r.active', '=', true)
            .where('r.promoted_at', '>', new Date(ctx.now.getTime() - watchMs)),
        )
        .orderBy('r.created_at', 'desc')
        .orderBy('r.id', 'desc')
        .limit(input.limit + 1)
        .execute();
      if (versions !== undefined && input.cursor === undefined && rows.length < 2) {
        throw refuse.notFound('version of this route');
      }
      const page = toPage(
        rows,
        input.limit,
        (row) => [row.created_at, row.id],
        (row) => readRow(row),
      );
      const before = async (row: RouteRow): Promise<RouteRow | null> => {
        if (versions !== undefined) {
          return row.version === Math.min(...versions)
            ? null
            : routeVersion(ctx, { task: row.task, orgId, version: Math.min(...versions) });
        }
        // A draft would take the place of what serves now. A rollback may have put an older version there.
        if (row.draft) return activeRoute(ctx, row.task, orgId);
        if (row.previous_id === null) return null;
        const found = await routeRows(ctx, orgId).where('r.id', '=', row.previous_id).executeTakeFirst();
        return found === undefined ? null : readRow(found);
      };
      const described = await describeRoutes(ctx, await readModelSetting(ctx), page.items);
      const items = [];
      for (const [index, route] of described.entries()) {
        const row = page.items[index] as RouteRow;
        const other = await before(row);
        items.push({
          ...route,
          compared_with: other?.version ?? null,
          changes: other === null ? [] : changesBetween(other, row),
        });
      }
      return { items, next_cursor: page.next_cursor };
    },
  },

  'model.route_draft_save': {
    async run(ctx, input) {
      const { task, kind, rules, note } = input;
      const orgId = input.org_id ?? null;
      if (task === 'embed.text' && orgId !== null) {
        throw refuse.invalid(
          'org_id',
          'Every organization reads the shared knowledge by the same vectors, so this task has one route.',
        );
      }
      if (kind === 'rule' && rules.length === 0) {
        throw refuse.invalid('rules', 'A route of the kind rule has at least one rule.');
      }
      if (kind === 'decision' && input.pairs.length < 2) {
        throw refuse.invalid('pairs', 'A decision model needs two pairs or more to pick from.');
      }
      const plans = new Set((await readPlans(ctx)).map(({ key }) => key));
      const unknown = rules.flatMap(({ when }) => when.plans ?? []).find((plan) => !plans.has(plan));
      if (unknown !== undefined) {
        throw refuse.invalid('rules', `There is no plan ${unknown}. The plans are ${[...plans].join(', ')}.`);
      }
      await lockRoute(ctx, task, orgId);
      const known = await loadModels(ctx.trx);
      const pairs = await resolvePairs(ctx, known, task, input.pairs);
      const problems = await problemsOf(ctx, { task, kind, pairs, rules }, known);
      const against = problems.filter(({ refuses }) => refuses);
      if (against.length > 0) {
        const isAsFixed = await problemsOf(ctx, { task, kind: 'fixed', pairs, rules: [] }, known);
        const field = isAsFixed.some(({ refuses }) => refuses)
          ? 'pairs'
          : rules.length > 0
            ? 'rules'
            : 'kind';
        throw refuse.invalid(field, `${against.map(({ why }) => why).join('. ')}.`);
      }
      const old =
        input.version === undefined ? null : await routeVersion(ctx, { task, orgId, version: input.version });
      if (old !== null && !old.draft) {
        throw refuse.state(
          old.active ? 'active' : 'an earlier version',
          'Only a draft is changed. Leave the version out to keep a new draft.',
          'model.route_draft_save',
        );
      }
      const tried =
        old === null
          ? undefined
          : await ctx.trx
              .selectFrom('shadow_runs')
              .select('id')
              .where('candidate_route_id', '=', old.id)
              .executeTakeFirst();
      if (tried !== undefined) {
        // What the run found is about these pairs. A changed candidate starts its count anew, as another version.
        throw refuse.state(
          'the candidate of a shadow run',
          'Leave the version out to keep the change as a new draft, which starts a count of its own.',
          'model.route_draft_save',
        );
      }
      const from = old ?? (await limitsInForce(ctx, task, orgId));
      const facts = modelTask(task);
      const values = {
        kind,
        pairs: json(pairs),
        rules: json(rules),
        deadline_ms: input.deadline_ms ?? from?.deadline_ms ?? facts.deadline_ms,
        retries: input.retries ?? from?.retries ?? 2,
        changed_by: ctx.who.identity_id,
        note,
      };
      const id = old?.id ?? ctx.ids.next();
      const isSame =
        old !== null && old.note === note && changesBetween(old, { ...values, pairs, rules }).length === 0;
      if (isSame) ctx.unchanged();
      else if (old !== null) {
        await ctx.trx.updateTable('model_routes').set(values).where('id', '=', id).execute();
      } else {
        const version = await nextVersion(ctx, task, orgId);
        await ctx.trx
          .insertInto('model_routes')
          .values({ id, org_id: orgId, task, version, ...values, draft: true, created_at: ctx.now })
          .execute();
      }
      const route = await describeRoute(ctx, id, orgId);
      ctx.record({ kind: 'model_route', id, name: `${task}, version ${route.version}` });
      ctx.audit({ reason: note, details: { version: route.version, is_new: old === null } });
      return {
        ...route,
        problems,
        promotion: showPromotion(await readPromotion(ctx, { task, org_id: orgId, kind, pairs, rules })),
      };
    },
  },

  'model.route_set': {
    async would(ctx, input) {
      const { next, from, isOverridden } = await readChange(ctx, input);
      if (next.active) return { what: `Version ${next.version} of ${next.task} is active already.` };
      const running = next.org_id === null ? await runningShadow(ctx, next.task) : undefined;
      return {
        what: [
          `Version ${next.version} would serve ${next.task} for ${next.org_id === null ? 'every organization' : 'this organization'}: ${wordsOfPairs(next)}.`,
          from === null
            ? 'No version serves it now.'
            : `It takes the place of version ${from.version}: ${wordsOfPairs(from)}.`,
          ...(isOverridden ? ['It would be shown as not evaluated.'] : []),
          ...(running?.candidate_route_id ? ['The shadow run of the task ends.'] : []),
          ...(next.task === 'embed.text' && from?.pairs[0]?.model !== next.pairs[0]?.model
            ? ['All of the shared knowledge is embedded again.']
            : []),
        ].join(' '),
      };
    },
    async run(ctx, input) {
      const orgId = input.org_id ?? null;
      await lockRoute(ctx, input.task, orgId);
      const { next, from, runs, isOverridden } = await readChange(ctx, input);
      ctx.record({ kind: 'model_route', id: next.id, name: nameOf(next) });
      if (next.active) {
        ctx.unchanged();
        return { route: await describeRoute(ctx, next.id, orgId), replaced: null, ended_shadow_run_id: null };
      }
      const reason = isOverridden ? (input.override_reason ?? null) : null;
      const evalRunId = input.eval_run_id ?? runs[0] ?? null;
      // Without the evidence it is as much of a guess as what it replaces (22 section 16.4).
      const isGuess =
        reason !== null && (from === null || (await describeRoute(ctx, from.id, orgId)).is_starting_guess);
      const ended = await putInService(
        ctx,
        { from, next },
        {
          draft: false,
          is_starting_guess: isGuess,
          eval_run_id: evalRunId,
          gate_override_reason: reason,
          gate_overridden_by: reason === null ? null : ctx.who.identity_id,
          gate_overridden_at: reason === null ? null : ctx.now,
          promoted_at: ctx.now,
          previous_id: from?.id ?? null,
          changed_by: ctx.who.identity_id,
        },
      );
      ctx.audit({
        ...(reason === null ? {} : { reason }),
        details: {
          before_version: from?.version ?? null,
          after_version: next.version,
          drafted_by: next.changed_by,
          eval_run_id: evalRunId,
          is_overridden: isOverridden,
          ended_shadow_run_id: ended,
        },
      });
      return {
        route: await describeRoute(ctx, next.id, orgId),
        replaced: from === null ? null : refOf(from),
        ended_shadow_run_id: ended,
      };
    },
  },

  'model.route_rollback': {
    async would(ctx, input) {
      const { from, next } = await readRollback(ctx, input);
      if (next === null) {
        return {
          what: `Version ${from.version} of the organization's own route of ${from.task} would go, and the platform's route serves it again.`,
        };
      }
      const running = next.org_id === null ? await runningShadow(ctx, next.task) : undefined;
      return {
        what: [
          `Version ${next.version} would serve ${next.task} again: ${wordsOfPairs(next)}. It takes the place of version ${from.version}: ${wordsOfPairs(from)}.`,
          ...(running?.candidate_route_id ? ['The shadow run of the task ends.'] : []),
        ].join(' '),
      };
    },
    async run(ctx, input) {
      const orgId = input.org_id ?? null;
      await lockRoute(ctx, input.task, orgId);
      const { from, next } = await readRollback(ctx, input);
      // The version comes back as it was: with its evidence, and as a guess where it was one.
      const ended = await putInService(ctx, { from, next }, {}, { reason: input.reason });
      ctx.record({ kind: 'model_route', id: (next ?? from).id, name: nameOf(next ?? from) });
      ctx.audit({
        reason: input.reason,
        details: {
          before_version: from.version,
          after_version: next?.version ?? null,
          ended_shadow_run_id: ended,
        },
      });
      return {
        route: next === null ? null : await describeRoute(ctx, next.id, orgId),
        replaced: refOf(from),
        ended_shadow_run_id: ended,
      };
    },
  },

  'model.shadow_start': {
    async run(ctx, input) {
      const { task, version, instruction_version_id: instruction } = input;
      if ((version === undefined) === (instruction === undefined)) {
        throw refuse.invalid(
          'version',
          'Name a draft of the route or a version of a layer, and one of them.',
        );
      }
      await lockRoute(ctx, task, null);
      const terms = {
        task,
        liveShare: input.live_share,
        costCeilingMicros: input.cost_ceiling_micros,
        days: input.days,
      };
      const details = {
        live_share: input.live_share,
        cost_ceiling_micros: input.cost_ceiling_micros,
        days: input.days,
      };
      if (version === undefined) {
        const { id: instructionVersionId, name } = await candidateLayer(ctx, instruction ?? '', task);
        const id = await startShadow(ctx, { ...terms, candidate: { instructionVersionId } });
        ctx.record({ kind: 'shadow_run', id, name });
        ctx.audit({ details: { instruction_version_id: instructionVersionId, ...details } });
        return describeShadow(ctx, id);
      }
      const candidate = await routeVersion(ctx, { task, orgId: null, version });
      if (!candidate.draft) {
        throw refuse.state(
          candidate.active ? 'active' : 'an earlier version',
          'A candidate is a draft of the route. Keep one first.',
          'model.route_draft_save',
        );
      }
      await checkFit(ctx, candidate);
      const id = await startShadow(ctx, { ...terms, candidate: { routeId: candidate.id } });
      ctx.record({ kind: 'shadow_run', id, name: nameOf(candidate) });
      ctx.audit({ details: { version, ...details } });
      return describeShadow(ctx, id);
    },
  },

  'model.shadow_stop': {
    async run(ctx, { shadow_run_id: id }) {
      const run = await ctx.trx
        .selectFrom('shadow_runs')
        .select(['task', 'ended_at', 'candidate_playbook_version_id'])
        .where('id', '=', id)
        .forUpdate()
        .executeTakeFirst();
      if (run === undefined) throw refuse.notFound('shadow run');
      if (run.candidate_playbook_version_id !== null) {
        throw refuse.state(
          'the shadow run of a playbook',
          'It ends with the state of that version.',
          'playbook.shadow_stop',
        );
      }
      ctx.record({ kind: 'shadow_run', id, name: run.task });
      if (run.ended_at !== null) ctx.unchanged();
      else await stopShadow(ctx, id);
      return describeShadow(ctx, id);
    },
  },

  'model.shadow_get': {
    async run(ctx, { shadow_run_id, task, requests }) {
      if ((shadow_run_id === undefined) === (task === undefined)) {
        throw refuse.invalid('shadow_run_id', 'Name a shadow run, or a task for its last one.');
      }
      const id =
        shadow_run_id ??
        (
          await ctx.trx
            .selectFrom('shadow_runs')
            .select('id')
            .where('task', '=', task ?? '')
            .orderBy('started_at', 'desc')
            .limit(1)
            .executeTakeFirst()
        )?.id;
      if (id === undefined) throw refuse.notFound('shadow run');
      return describeShadow(ctx, id, requests);
    },
  },
});
