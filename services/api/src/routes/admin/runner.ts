import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/admin/runner';
import { json } from '@superseo/db';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';
import { adminRoutes } from '../../declare.ts';
import { mustName, staffNames } from '../../domain/fleet/names.ts';
import {
  allRunners,
  countSessions,
  isTooOld,
  isUsable,
  type RunnerGroup,
  runnerGroups,
  type SessionSeen,
  sessionsOn,
  showPlatform,
} from '../../domain/fleet/platform.ts';
import {
  type PolicyChange,
  readRunnerPolicy,
  runnerPolicyKey,
  withChange,
} from '../../domain/fleet/policy.ts';
import { heartbeats, type RunnerRead, runnerColumns } from '../../domain/fleet/runners.ts';
import { holdSetting, writeSetting } from '../../domain/fleet/settings.ts';
import { compareVersions, newestFor, readRunnerReleases } from '../../domain/fleet/versions.ts';
import { isAfter, readCursor, toPage } from '../../page.ts';

const day = 24 * 60 * 60_000;
const ranges = { '24h': day, '7d': 7 * day, '28d': 28 * day } as const;
const mostSessions = 200;

/** How the runners stand, over everything the caller may see. */
async function countRunners(ctx: ReadContext) {
  const { policy } = await readRunnerPolicy(ctx.trx);
  const releases = await readRunnerReleases(ctx.trx);
  const groups = await runnerGroups(ctx);
  const sum = (holds: (group: RunnerGroup) => boolean) =>
    groups.reduce((total, group) => total + (holds(group) ? group.count : 0), 0);
  const isEnrolled = (group: RunnerGroup) => group.state === 'enrolled';
  const works = (group: RunnerGroup) => isEnrolled(group) && !group.is_refused;
  return {
    enrolled: sum(isEnrolled),
    online: sum((group) => works(group) && group.is_online),
    off: sum((group) => works(group) && !group.is_online),
    refused: sum((group) => isEnrolled(group) && group.is_refused),
    revoked: sum((group) => group.state === 'revoked'),
    current: sum((group) => {
      const newest = newestFor(group.update_channel, releases);
      return (
        isEnrolled(group) &&
        group.version !== null &&
        newest !== undefined &&
        compareVersions(group.version, newest.version) >= 0
      );
    }),
    refused_for_age: sum((group) => isTooOld(group, policy, releases, ctx.now)),
  };
}

const showSession = (now: Date) => (session: SessionSeen & { readonly starting_at: Date }) => ({
  session_id: session.session_id,
  kind: session.kind as 'open_web' | 'signed_in' | 'sign_in' | 'keep_alive',
  state: session.state as 'running',
  started_at: session.starting_at,
  ended_at: session.ended_at,
  length_seconds: Math.round(((session.ended_at ?? now).getTime() - session.starting_at.getTime()) / 1000),
  bot_checks: session.challenge_count,
});

async function show(ctx: ReadContext, row: RunnerRead) {
  const [runner] = await showPlatform(ctx, [row]);
  if (runner === undefined) throw refuse.notFound('runner');
  return runner;
}

async function showPolicy(ctx: ReadContext) {
  const { policy, changed } = await readRunnerPolicy(ctx.trx);
  const staff = await staffNames(ctx, [changed?.by ?? null]);
  return {
    ...policy,
    changed: changed === null ? null : { by: staff.get(changed.by ?? '') ?? null, at: changed.at },
  };
}

const counted = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;

/** What a change of the rules does to the runners that get work now. */
async function policyEffect(ctx: ReadContext, change: PolicyChange) {
  const { policy: before } = await readRunnerPolicy(ctx.trx);
  const releases = await readRunnerReleases(ctx.trx);
  const after = withChange(before, change, releases);
  const groups = await runnerGroups(ctx);
  const count = (loses: boolean) =>
    groups.reduce((sum, group) => {
      const old = [before, after].map((policy) => isTooOld(group, policy, releases, ctx.now));
      return old[0] === !loses && old[1] === loses ? sum + group.count : sum;
    }, 0);
  const keys = Object.keys(before) as (keyof typeof before)[];
  return {
    after,
    changed: keys
      .filter((key) => before[key] !== after[key])
      .map((key) => ({ key, from: before[key], to: after[key] })),
    lose_work: count(true),
    get_work_again: count(false),
  };
}

/** The runner of one organization that a change is about. A machine that waits for its code has nothing to set. */
async function findRunner(
  ctx: ReadContext,
  input: { readonly org_id: string; readonly runner_id: string },
  lock: boolean,
): Promise<RunnerRead> {
  const row = await allRunners(ctx)
    .where('org_id', '=', input.org_id)
    .where('id', '=', input.runner_id)
    .$if(lock, (query) => query.forUpdate())
    .executeTakeFirst();
  if (row === undefined) throw refuse.notFound('runner');
  if (row.state !== 'enrolled') {
    throw refuse.state(row.state, 'Only an enrolled runner gets work.', 'runner.get');
  }
  return row;
}

async function change(ctx: WriteContext, runner: RunnerRead, set: Partial<RunnerRead>) {
  const row = await ctx.trx
    .updateTable('runners')
    .set({
      ...('update_channel' in set ? { update_channel: set.update_channel ?? '' } : {}),
      ...('refused_at' in set
        ? {
            refused_at: set.refused_at ?? null,
            refused_by: set.refused_by ?? null,
            refused_reason: set.refused_reason ?? null,
          }
        : {}),
    })
    .where('org_id', '=', runner.org_id)
    .where('id', '=', runner.id)
    .returning(runnerColumns)
    .executeTakeFirstOrThrow();
  ctx.record({ kind: 'runner', id: row.id, name: row.label });
  return show(ctx, row);
}

export default adminRoutes(contracts, {
  'runner.list': {
    async run(ctx, input) {
      const { org_id, health, q } = input;
      const rows = await allRunners(ctx)
        .where(isUsable(ctx.now))
        .$if(org_id !== undefined, (query) => query.where('org_id', '=', org_id ?? ''))
        .$if(health !== undefined, (query) =>
          query.where(
            sql<boolean>`${health ?? ''} = case when state <> 'enrolled' then state
              when refused_at is not null then 'refused' when online_since is null then 'off' else 'online' end`,
          ),
        )
        .$if(q !== undefined, (query) =>
          query.where(
            sql<boolean>`(strpos(lower(label), lower(${q ?? ''})) > 0 or exists (select from organizations o
              where o.id = runners.org_id and strpos(lower(o.name), lower(${q ?? ''})) > 0))`,
          ),
        )
        .where(isAfter('created_at', 'id', readCursor(input.cursor)))
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(input.limit + 1)
        .execute();
      const shown = await showPlatform(ctx, rows);
      const byId = new Map(shown.map((runner) => [runner.id, runner]));
      const page = toPage(
        rows,
        input.limit,
        (row) => [row.created_at, row.id],
        (row) => byId.get(row.id),
      );
      return {
        ...page,
        items: page.items.filter((runner) => runner !== undefined),
        counts: await countRunners(ctx),
      };
    },
  },

  'runner.get': {
    async run(ctx, input) {
      const row = await allRunners(ctx).where('id', '=', input.runner_id).executeTakeFirst();
      if (row === undefined) throw refuse.notFound('runner');
      mustName(input.org_id, row.org_id, 'runner');
      const runner = await show(ctx, row);
      const from = new Date(ctx.now.getTime() - ranges[input.range]);
      const started = (await sessionsOn(ctx, [row.id], from)).filter(
        (session): session is SessionSeen & { starting_at: Date } => session.starting_at !== null,
      );
      return {
        ...runner,
        range: input.range,
        heartbeats: { from, until: ctx.now, ...heartbeats(row, from, ctx.now) },
        sessions: started.slice(0, mostSessions).map(showSession(ctx.now)),
        sessions_in_range: {
          ...countSessions(started),
          challenged: started.filter(({ challenge_count }) => challenge_count > 0).length,
        },
      };
    },
  },

  'runner.policy_get': {
    run: showPolicy,
  },

  'runner.policy_set': {
    async would(ctx, { reason: _, ...rules }) {
      const { changed, lose_work, get_work_again } = await policyEffect(ctx, rules);
      if (changed.length === 0) return { what: 'Changes nothing: the rules stand like this already.' };
      const said = changed.map(({ key, from, to }) => `${key} from ${from ?? 'none'} to ${to ?? 'none'}`);
      const effect =
        lose_work + get_work_again === 0
          ? 'Every runner gets work, or none, as before.'
          : `${counted(lose_work, 'runner')} would get no work until updated, and ${counted(get_work_again, 'runner')} would get work again.`;
      return { what: `Changes ${said.join(', ')}, for every runner. ${effect}` };
    },
    async run(ctx, { reason, ...rules }) {
      await holdSetting(ctx, runnerPolicyKey);
      const { after, changed, lose_work, get_work_again } = await policyEffect(ctx, rules);
      if (changed.length === 0) {
        ctx.unchanged();
        return showPolicy(ctx);
      }
      const id = await writeSetting(ctx, runnerPolicyKey, json(after));
      ctx.record({ kind: 'platform_setting', id, name: runnerPolicyKey });
      ctx.audit({
        ...(reason === undefined ? {} : { reason }),
        details: { changed, lose_work, get_work_again },
      });
      return showPolicy(ctx);
    },
  },

  'runner.channel_set': {
    async run(ctx, input) {
      const runner = await findRunner(ctx, input, true);
      if (runner.update_channel === input.update_channel) {
        ctx.unchanged();
        return show(ctx, runner);
      }
      ctx.audit({ details: { channel_before: runner.update_channel, channel: input.update_channel } });
      return change(ctx, runner, { update_channel: input.update_channel });
    },
  },

  'runner.refuse': {
    async would(ctx, input) {
      const runner = await findRunner(ctx, input, false);
      const isRefused = runner.refused_at !== null;
      if (isRefused === input.refused && (!isRefused || runner.refused_reason === input.reason)) {
        return {
          what: `Changes nothing: ${runner.label} ${isRefused ? 'is refused' : 'gets'} work already.`,
        };
      }
      const { org_name, sessions_today, sessions_waiting } = await show(ctx, runner);
      if (!input.refused) {
        return {
          what: `Gives ${runner.label} of ${org_name} work again. ${counted(sessions_waiting, 'session')} waiting for it can start there.`,
        };
      }
      const open = sessions_today.running + sessions_today.held;
      return {
        what: `Starts nothing more on ${runner.label} of ${org_name}, which reads why. ${counted(open, 'session')} there may finish. ${counted(sessions_waiting, 'session')} waiting for it, and every later one, goes to the cloud where the account has a sign-in there, and waits where it has none.`,
      };
    },
    async run(ctx, input) {
      const runner = await findRunner(ctx, input, true);
      const isRefused = runner.refused_at !== null;
      if (isRefused === input.refused && (!isRefused || runner.refused_reason === input.reason)) {
        ctx.unchanged();
        return show(ctx, runner);
      }
      ctx.audit({ reason: input.reason, details: { refused: input.refused, was_refused: isRefused } });
      return change(ctx, runner, {
        refused_at: input.refused ? (runner.refused_at ?? ctx.now) : null,
        refused_by: input.refused ? ctx.who.identity_id : null,
        refused_reason: input.refused ? input.reason : null,
      });
    },
  },
});
