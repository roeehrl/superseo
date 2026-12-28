import type { MainRole } from '@superseo/api-contract/manifest/access';
import {
  type AutonomyRowKey,
  autonomyRows,
  type BreakpointKey,
  breakpoints,
  type ObservabilityLevel,
  observabilityLevel,
  observabilitySubjects,
} from '@superseo/api-contract/manifest/guardrails';
import {
  type AutonomySetting,
  autonomySettingSchema,
  type BreakpointSetting,
  breakpointSettingSchema,
  ceilingOf,
  type KeptKind,
  keptKinds,
  type LevelSettings,
  levelOf,
  refuse,
} from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/settings';
import { type DB, type JsonObject, json } from '@superseo/db';
import { sql, type UpdateObject } from 'kysely';
import { z } from 'zod';
import { actorsOf } from '../../actors.ts';
import type { ReadContext, WriteContext } from '../../context.ts';
import { mainRoutes } from '../../declare.ts';
import { checkTimeZone } from '../../domain/org_data/organization.ts';
import { deskOf, pauseWhereGiverGone, wouldPauseUnder } from '../../domain/release/index.ts';
import { runwayJob } from '../../domain/runway/consumer.ts';

const autonomySchema = z.partialRecord(z.string(), autonomySettingSchema);
const breakpointsSchema = z.partialRecord(z.string(), breakpointSettingSchema);

/** The settings as every part of this file reads them. A change locks the row first. */
async function readSettings(ctx: ReadContext, lock = false) {
  let query = ctx.trx
    .selectFrom('org_settings')
    .selectAll()
    .select(sql<string[]>`reminder_times::text[]`.as('reminder_texts'))
    .where('org_id', '=', ctx.orgId);
  if (lock) query = query.forUpdate();
  const row = await query.executeTakeFirstOrThrow();
  return {
    ...row,
    autonomy: autonomySchema.parse(row.autonomy),
    breakpoints: breakpointsSchema.parse(row.breakpoints),
  };
}
type Settings = Awaited<ReturnType<typeof readSettings>>;
type SettingsUpdate = UpdateObject<DB, 'org_settings'>;

async function save(ctx: WriteContext, change: SettingsUpdate): Promise<void> {
  await ctx.trx.updateTable('org_settings').set(change).where('org_id', '=', ctx.orgId).execute();
  ctx.record({ kind: 'org_settings', id: ctx.orgId, name: 'Settings' });
}

async function general(ctx: ReadContext, settings: Settings) {
  const organization = await ctx.trx
    .selectFrom('organizations')
    .select(['time_zone', 'default_language', 'other_languages'])
    .where('id', '=', ctx.orgId)
    .executeTakeFirstOrThrow();
  return {
    ...organization,
    reminder_times: settings.reminder_texts.map((time) => time.slice(0, 5)),
    lesson_review: settings.lesson_review as 'review' | 'auto',
    share_lessons: settings.share_lessons,
  };
}

const levels = (settings: Settings): LevelSettings => ({
  level_ceiling: settings.level_ceiling as ObservabilityLevel,
  level_ceiling_overrides: settings.level_ceiling_overrides as Record<string, unknown>,
  level_own: settings.level_own as ObservabilityLevel | null,
  level_own_overrides: settings.level_own_overrides as Record<string, unknown>,
});

function level(settings: Settings) {
  const own = levels(settings);
  return {
    ceiling: own.level_ceiling,
    own: own.level_own,
    subjects: observabilitySubjects.map(({ key }) => ({
      subject: key,
      ceiling: ceilingOf(own, key),
      own: (own.level_own_overrides[key] ?? null) as ObservabilityLevel | null,
      in_force: levelOf(own, key),
    })),
  };
}

type Named = Awaited<ReturnType<typeof actorsOf>>;

function autonomyRow(settings: Settings, key: AutonomyRowKey, named: Named) {
  const entry = autonomyRows.find((row) => row.key === key);
  if (entry === undefined) throw new Error(`Not a row: ${key}`);
  const set = settings.autonomy[key];
  // Applying a lesson by itself is one setting, which `settings.update` changes too.
  const auto = key === 'apply_lesson' && settings.lesson_review === 'auto';
  return {
    row: key,
    what: entry.row,
    by_default: entry.by_default,
    may_set: entry.admin_may_set,
    is_floor: entry.person_row,
    value: auto ? ('auto' as const) : (set?.value ?? ('default' as const)),
    over_micros: set?.over_micros ?? null,
    account_ids: set?.account_ids ?? null,
    set_by: named({ by: set?.set_by ?? null }),
    set_at: set?.set_at ?? null,
  };
}

function breakpointRow(settings: Settings, key: BreakpointKey, named: Named) {
  const entry = breakpoints.find((row) => row.key === key);
  if (entry === undefined) throw new Error(`Not a breakpoint: ${key}`);
  const set = settings.breakpoints[key];
  return {
    breakpoint: key,
    does: entry.does,
    takes_amount: entry.takes_amount,
    is_on: set !== undefined,
    amount_micros: set?.amount_micros ?? null,
    set_by: named({ by: set?.set_by ?? null }),
    set_at: set?.set_at ?? null,
  };
}

const setters = (settings: Settings) =>
  [...Object.values(settings.autonomy), ...Object.values(settings.breakpoints)].map((set) => ({
    by: set?.set_by ?? null,
  }));

const keptColumns = {
  raw_files: 'raw_files_kept_days',
  recordings: 'recordings_kept_days',
  run_content: 'run_content_kept_days',
} as const satisfies Record<KeptKind, keyof Settings>;

function keptRow(settings: Settings, kind: KeptKind) {
  const entry = keptKinds.find((row) => row.key === kind);
  if (entry === undefined) throw new Error(`Not a kind: ${kind}`);
  const own = settings[keptColumns[kind]];
  return { kind, name: entry.name, days: own ?? entry.platform_days, platform_days: entry.platform_days };
}

type ListenRoute = 'api' | 'browser' | 'by_hand' | 'none';
type WriteRoute = ListenRoute | 'pull_request';

async function overrides(ctx: ReadContext, venueId?: string) {
  let query = ctx.trx
    .selectFrom('org_venue_overrides as own')
    .innerJoin('venues', 'venues.id', 'own.venue_id')
    .select([
      'own.venue_id',
      'own.listen_route',
      'own.post_route',
      'own.reply_route',
      'own.route_set_by',
      'own.route_set_via_login_id',
      'own.route_set_at',
      'venues.name',
      'venues.listen_route as book_listen',
      'venues.post_route as book_post',
      'venues.reply_route as book_reply',
    ])
    .where('own.org_id', '=', ctx.orgId)
    .where('own.route_set_at', 'is not', null)
    .orderBy('venues.name')
    .orderBy('own.venue_id');
  if (venueId !== undefined) query = query.where('own.venue_id', '=', venueId);
  const rows = await query.execute();
  const named = await actorsOf(
    ctx,
    rows.map((row) => ({ by: row.route_set_by, via: row.route_set_via_login_id })),
  );
  return rows.flatMap((row) =>
    row.route_set_at === null
      ? []
      : [
          {
            venue_id: row.venue_id,
            venue: row.name,
            routes: {
              listen: (row.listen_route ?? row.book_listen) as ListenRoute,
              post: (row.post_route ?? row.book_post) as WriteRoute,
              reply: (row.reply_route ?? row.book_reply) as WriteRoute,
            },
            rulebook: {
              listen: row.book_listen as ListenRoute,
              post: row.book_post as WriteRoute,
              reply: row.book_reply as WriteRoute,
            },
            set_by: named({ by: row.route_set_by, via: row.route_set_via_login_id }),
            set_at: row.route_set_at,
          },
        ],
  );
}

async function backupPerson(ctx: ReadContext, membershipId: string | null) {
  if (membershipId === null) return null;
  const named = await actorsOf(ctx, [{ by: membershipId }]);
  return { membership_id: membershipId, name: named({ by: membershipId })?.name ?? '' };
}

/** Records that wait for a person and would be decided by default (21 section 26). */
async function decisionsWaiting(ctx: ReadContext): Promise<number> {
  const counted = await sql<{ waiting: number }>`
    select (
      (select count(*) from plan_items
        where org_id = ${ctx.orgId} and state = 'proposed' and default_action = 'accept')
      + (select count(*) from campaigns
        where org_id = ${ctx.orgId} and state = 'proposed' and default_action = 'accept')
      + (select count(*) from audiences
        where org_id = ${ctx.orgId} and state = 'proposed' and default_action = 'accept')
      + (select count(*) from revisions
        where org_id = ${ctx.orgId} and state = 'proposed' and default_action = 'accept')
      + (select count(*) from org_lessons
        where org_id = ${ctx.orgId} and state = 'proposed' and default_action = 'apply')
      + (select count(*) from prompt_sets
        where org_id = ${ctx.orgId} and state = 'waiting_release' and default_action = 'release')
    )::int as waiting`.execute(ctx.trx);
  return counted.rows[0]?.waiting ?? 0;
}

const approverWords = {
  any_member: 'any member',
  admins: 'admins only',
  account_owner: 'the owner of the account',
} as const;

const routeWords: Readonly<Record<WriteRoute, string>> = {
  api: 'through its API',
  browser: 'in the browser',
  by_hand: 'by hand',
  pull_request: 'with a pull request',
  none: 'not at all',
};

const days = (count: number): string => `${count} ${count === 1 ? 'day' : 'days'}`;
const hours = (count: number): string => `${count} ${count === 1 ? 'hour' : 'hours'}`;

interface AutonomyInput {
  row: AutonomyRowKey;
  value: 'default' | 'wait' | 'auto';
  over_micros?: number | undefined;
  account_ids?: string[] | undefined;
}

/** The table can be made tighter. The one row that a person decides has nothing to set here (23 section 15). */
async function checkAutonomy(ctx: ReadContext, input: AutonomyInput): Promise<void> {
  const entry = autonomyRows.find((row) => row.key === input.row);
  if (entry?.person_row === true) {
    if (input.value === 'default') return;
    throw refuse.invalid(
      'value',
      'Nothing here releases anything. settings.approver_rule_set sets who may approve, and a person gives a standing approval with standing.give.',
    );
  }
  if (input.row === 'apply_lesson' ? input.value === 'wait' : input.value === 'auto') {
    throw refuse.invalid(
      'value',
      `This row takes default or ${input.row === 'apply_lesson' ? 'auto' : 'wait'}.`,
    );
  }
  if (input.over_micros !== undefined && (input.row !== 'paid_collection' || input.value !== 'wait')) {
    throw refuse.invalid('over_micros', 'Only paid_collection with the value wait takes an amount.');
  }
  if (input.account_ids !== undefined) {
    if (input.row !== 'signed_in_read' || input.value !== 'wait') {
      throw refuse.invalid('account_ids', 'Only signed_in_read with the value wait takes accounts.');
    }
    const found = await ctx.trx
      .selectFrom('accounts')
      .select('id')
      .where('org_id', '=', ctx.orgId)
      .where('id', 'in', input.account_ids)
      .execute();
    if (found.length !== new Set(input.account_ids).size) throw refuse.notFound('account');
  }
}

async function findVenue(ctx: ReadContext, venueId: string) {
  const venue = await ctx.trx
    .selectFrom('venues')
    .select(['id', 'name', 'listen_route', 'post_route', 'reply_route', 'tier_reason', 'automation_rule'])
    .where('id', '=', venueId)
    .executeTakeFirst();
  if (venue === undefined) throw refuse.notFound('venue');
  return venue;
}

function checkKept(kind: KeptKind, wanted: number | null): void {
  const most = keptKinds.find((row) => row.key === kind)?.platform_days ?? 0;
  if (wanted !== null && wanted > most) {
    throw refuse.invalid('days', `The longest is the platform's own period, ${days(most)}.`);
  }
}

export default mainRoutes(contracts, {
  'settings.get': {
    async run(ctx) {
      const settings = await readSettings(ctx);
      const named = await actorsOf(ctx, setters(settings));
      return {
        general: await general(ctx, settings),
        approver_rule: settings.approver_rule as keyof typeof approverWords,
        approval_expiry_days: settings.approval_expiry_days,
        default_wait_hours: settings.default_wait_hours,
        backup_person: await backupPerson(ctx, settings.backup_person_id),
        signin_from_vault: settings.signin_from_vault,
        kept: keptKinds.map(({ key }) => keptRow(settings, key)),
        level: level(settings),
        autonomy: autonomyRows.map(({ key }) => autonomyRow(settings, key, named)),
        breakpoints: breakpoints.map(({ key }) => breakpointRow(settings, key, named)),
        route_overrides: await overrides(ctx),
      };
    },
  },

  'settings.update': {
    async run(ctx, input) {
      const before = await readSettings(ctx, true);
      const { default_language, other_languages, reminder_times, level_own_overrides } = input;
      const time_zone =
        input.time_zone === undefined ? undefined : await checkTimeZone(ctx.trx, input.time_zone);
      const rank = (value: ObservabilityLevel) => observabilityLevel(value).rank;
      const own = levels(before);
      if (input.level_own && rank(input.level_own) > rank(own.level_ceiling)) {
        throw refuse.invalid('level_own', `The most this organization can see is ${own.level_ceiling}.`);
      }
      const subjects: Record<string, unknown> = { ...own.level_own_overrides };
      for (const [subject, wanted] of Object.entries(level_own_overrides ?? {})) {
        const key = subject as (typeof observabilitySubjects)[number]['key'];
        if (wanted === null) delete subjects[key];
        else if (wanted !== undefined) {
          const ceiling = ceilingOf(own, key);
          if (rank(wanted) > rank(ceiling)) {
            throw refuse.invalid(
              `level_own_overrides.${key}`,
              `The most this organization can see is ${ceiling}.`,
            );
          }
          subjects[key] = wanted;
        }
      }

      const now = await general(ctx, before);
      const main = default_language ?? now.default_language;
      const others = [...new Set(other_languages ?? now.other_languages)].filter((tag) => tag !== main);
      await ctx.trx
        .updateTable('organizations')
        .set({ time_zone: time_zone ?? now.time_zone, default_language: main, other_languages: others })
        .where('id', '=', ctx.orgId)
        .execute();
      await save(ctx, {
        ...(reminder_times === undefined
          ? {}
          : { reminder_times: sql`${[...new Set(reminder_times)].sort()}::time[]` }),
        ...(input.lesson_review === undefined ? {} : { lesson_review: input.lesson_review }),
        ...(input.share_lessons === undefined ? {} : { share_lessons: input.share_lessons }),
        ...(input.level_own === undefined ? {} : { level_own: input.level_own }),
        level_own_overrides: json(subjects as JsonObject),
      });
      ctx.audit({ details: { changed: Object.keys(input) } });
      const after = await readSettings(ctx);
      return { general: await general(ctx, after), level: level(after) };
    },
  },

  'settings.approver_rule_set': {
    async would(ctx, input) {
      const { approver_rule } = await readSettings(ctx);
      const was = approverWords[approver_rule as keyof typeof approverWords];
      const change = `Who may approve a release, and give a standing approval, would change from ${was} to ${approverWords[input.approver_rule]}.`;
      const pauses = await wouldPauseUnder(ctx, input.approver_rule);
      if (pauses === 0) return { what: change };
      const rest = pauses === 1 ? 'One standing approval rests' : `${pauses} standing approvals rest`;
      return {
        what: `${change} ${rest} on the yes of somebody who may not approve then, and would pause until somebody who may resumes it.`,
      };
    },
    async run(ctx, input) {
      const before = await readSettings(ctx, true);
      if (before.approver_rule === input.approver_rule) ctx.unchanged();
      await save(ctx, { approver_rule: input.approver_rule });
      const paused = await pauseWhereGiverGone(deskOf(ctx));
      const standing_approvals_paused = paused.length;
      ctx.audit({
        details: { before: before.approver_rule, after: input.approver_rule, standing_approvals_paused },
      });
      if (paused.length > 0) await ctx.enqueue(runwayJob(ctx.orgId));
      return { approver_rule: input.approver_rule, standing_approvals_paused };
    },
  },

  'settings.approval_expiry_set': {
    async run(ctx, input) {
      const before = await readSettings(ctx, true);
      if (before.approval_expiry_days === input.approval_expiry_days) ctx.unchanged();
      await save(ctx, { approval_expiry_days: input.approval_expiry_days });
      ctx.audit({ details: { before: before.approval_expiry_days, after: input.approval_expiry_days } });
      return { approval_expiry_days: input.approval_expiry_days };
    },
  },

  'settings.autonomy_set': {
    async would(ctx, input) {
      await checkAutonomy(ctx, input);
      const entry = autonomyRows.find((row) => row.key === input.row);
      return {
        what:
          input.value === 'default'
            ? `${entry?.row}: back to the default. ${entry?.by_default}.`
            : `${entry?.row}: from the default (${entry?.by_default}) to: ${entry?.admin_may_set}.`,
      };
    },
    async run(ctx, input) {
      await checkAutonomy(ctx, input);
      const before = await readSettings(ctx, true);
      const { [input.row]: old, ...autonomy } = before.autonomy;
      if (input.value === 'wait') {
        const set: AutonomySetting = {
          value: 'wait',
          ...(input.over_micros === undefined ? {} : { over_micros: input.over_micros }),
          ...(input.account_ids === undefined ? {} : { account_ids: [...new Set(input.account_ids)] }),
          set_by: ctx.who.membership_id,
          set_at: ctx.now.toISOString(),
        };
        autonomy[input.row] = set;
      }
      await save(ctx, {
        autonomy: json(autonomy as JsonObject),
        ...(input.row === 'apply_lesson'
          ? { lesson_review: input.value === 'auto' ? ('auto' as const) : ('review' as const) }
          : {}),
      });
      ctx.audit({ details: { row: input.row, before: old?.value ?? 'default', after: input.value } });
      const after = await readSettings(ctx);
      return autonomyRow(after, input.row, await actorsOf(ctx, setters(after)));
    },
  },

  'settings.breakpoint_set': {
    async run(ctx, input) {
      const entry = breakpoints.find((row) => row.key === input.breakpoint);
      if (entry?.takes_amount === true && input.amount_micros === undefined) {
        throw refuse.invalid('amount_micros', `${input.breakpoint} needs an amount.`);
      }
      if (entry?.takes_amount === false && input.amount_micros !== undefined) {
        throw refuse.invalid('amount_micros', `${input.breakpoint} takes no amount.`);
      }
      const before = await readSettings(ctx, true);
      const set: BreakpointSetting = {
        ...(input.amount_micros === undefined ? {} : { amount_micros: input.amount_micros }),
        set_by: ctx.who.membership_id,
        set_at: ctx.now.toISOString(),
      };
      await save(ctx, {
        breakpoints: json({ ...before.breakpoints, [input.breakpoint]: set } as JsonObject),
      });
      ctx.audit({ details: { breakpoint: input.breakpoint, amount_micros: input.amount_micros ?? null } });
      const after = await readSettings(ctx);
      return breakpointRow(after, input.breakpoint, await actorsOf(ctx, setters(after)));
    },
  },

  'settings.breakpoint_remove': {
    async would(ctx, input) {
      const settings = await readSettings(ctx);
      if (settings.breakpoints[input.breakpoint] === undefined) {
        throw refuse.state('off', 'This breakpoint is not set.', 'settings.breakpoint_set');
      }
      const entry = breakpoints.find((row) => row.key === input.breakpoint);
      return { what: `The agents would no longer stop here: ${entry?.does}.` };
    },
    async run(ctx, input) {
      const before = await readSettings(ctx, true);
      const { [input.breakpoint]: old, ...rest } = before.breakpoints;
      if (old === undefined)
        throw refuse.state('off', 'This breakpoint is not set.', 'settings.breakpoint_set');
      await save(ctx, { breakpoints: json(rest as JsonObject) });
      ctx.audit({ details: { breakpoint: input.breakpoint } });
      const after = await readSettings(ctx);
      return breakpointRow(after, input.breakpoint, await actorsOf(ctx, []));
    },
  },

  'settings.route_override_set': {
    async would(ctx, input) {
      const venue = await findVenue(ctx, input.venue_id);
      const changes = [
        input.listen === undefined ? null : `read it ${routeWords[input.listen]}`,
        input.post === undefined ? null : `post ${routeWords[input.post]}`,
        input.reply === undefined ? null : `reply ${routeWords[input.reply]}`,
      ].filter((change) => change !== null);
      const rule = venue.automation_rule ?? venue.tier_reason;
      return {
        what:
          `On ${venue.name} the platform would ${changes.join(', and ')}, for this organization only. ` +
          `The rulebook says: post ${routeWords[venue.post_route as WriteRoute]}, reply ${routeWords[venue.reply_route as WriteRoute]}. ` +
          (rule === '' ? 'The rules of this place were not read yet.' : `The place's own rule: "${rule}"`) +
          ' Going against it can cost the account.',
      };
    },
    async run(ctx, input) {
      const venue = await findVenue(ctx, input.venue_id);
      const routes = {
        ...(input.listen === undefined ? {} : { listen_route: input.listen }),
        ...(input.post === undefined ? {} : { post_route: input.post }),
        ...(input.reply === undefined ? {} : { reply_route: input.reply }),
        route_set_by: ctx.who.membership_id,
        route_set_via_login_id: ctx.who.login_id,
        route_set_at: ctx.now,
      };
      const { id } = await ctx.trx
        .insertInto('org_venue_overrides')
        .values({ org_id: ctx.orgId, venue_id: venue.id, ...routes })
        .onConflict((conflict) => conflict.columns(['org_id', 'venue_id']).doUpdateSet(routes))
        .returning('id')
        .executeTakeFirstOrThrow();
      ctx.record({ kind: 'org_venue_override', id, name: venue.name });
      ctx.audit({
        details: { venue_id: venue.id, listen: input.listen, post: input.post, reply: input.reply },
      });
      await routesChanged(ctx, venue.id);
      const [set] = await overrides(ctx, venue.id);
      if (set === undefined) throw new Error('The override was not kept');
      return set;
    },
  },

  'settings.route_override_clear': {
    async run(ctx, input) {
      const venue = await findVenue(ctx, input.venue_id);
      const cleared = await ctx.trx
        .updateTable('org_venue_overrides')
        .set({
          listen_route: null,
          post_route: null,
          reply_route: null,
          route_set_by: null,
          route_set_via_login_id: null,
          route_set_at: null,
        })
        .where('venue_id', '=', venue.id)
        .where('org_id', '=', ctx.orgId)
        .where('route_set_at', 'is not', null)
        .returning('id')
        .executeTakeFirst();
      if (cleared === undefined) ctx.unchanged();
      else {
        ctx.record({ kind: 'org_venue_override', id: cleared.id, name: venue.name });
        await routesChanged(ctx, venue.id);
      }
      return {
        venue_id: venue.id,
        routes: {
          listen: venue.listen_route as ListenRoute,
          post: venue.post_route as WriteRoute,
          reply: venue.reply_route as WriteRoute,
        },
      };
    },
  },

  'settings.signin_switch_set': {
    would(_ctx, input) {
      return {
        what: input.signin_from_vault
          ? 'The platform would sign in from the vault again, and enter a sign-in code where an admin set where to take it.'
          : 'The platform would no longer sign in from the vault or enter a sign-in code. Each sign-in would wait for a person.',
      };
    },
    async run(ctx, input) {
      const before = await readSettings(ctx, true);
      if (before.signin_from_vault === input.signin_from_vault) ctx.unchanged();
      // It says whether an account signs in by itself, and so whether its streams stop (21 section 28).
      else await ctx.enqueue(runwayJob(ctx.orgId));
      await save(ctx, { signin_from_vault: input.signin_from_vault });
      ctx.audit({ details: { before: before.signin_from_vault, after: input.signin_from_vault } });
      return { signin_from_vault: input.signin_from_vault };
    },
  },

  'settings.retention_set': {
    async would(ctx, input) {
      checkKept(input.kind, input.days);
      const was = keptRow(await readSettings(ctx), input.kind);
      const next = input.days ?? was.platform_days;
      return {
        what:
          `${was.name}: kept for ${days(next)} instead of ${days(was.days)}. ` +
          (next < was.days
            ? 'What is older is deleted, and cannot be brought back.'
            : 'What was deleted does not come back.'),
      };
    },
    async run(ctx, input) {
      checkKept(input.kind, input.days);
      const before = keptRow(await readSettings(ctx, true), input.kind);
      await save(ctx, { [keptColumns[input.kind]]: input.days });
      const after = keptRow(await readSettings(ctx), input.kind);
      ctx.audit({ details: { kind: input.kind, before_days: before.days, after_days: after.days } });
      return after;
    },
  },

  'settings.default_wait_set': {
    async would(ctx, input) {
      const { default_wait_hours } = await readSettings(ctx);
      const waiting = await decisionsWaiting(ctx);
      const wait =
        input.default_wait_hours === 0
          ? 'would be taken at once'
          : `would wait ${hours(input.default_wait_hours)}`;
      return {
        what:
          `A decision that can be undone ${wait} before the platform takes its own recommended option, instead of ${hours(default_wait_hours)}. ` +
          `It holds for decisions asked from now on. ${waiting} that ${waiting === 1 ? 'waits keeps its' : 'wait keep their'} time.`,
      };
    },
    async run(ctx, input) {
      const before = await readSettings(ctx, true);
      if (before.default_wait_hours === input.default_wait_hours) ctx.unchanged();
      await save(ctx, { default_wait_hours: input.default_wait_hours });
      ctx.audit({ details: { before: before.default_wait_hours, after: input.default_wait_hours } });
      return { default_wait_hours: input.default_wait_hours, already_waiting: await decisionsWaiting(ctx) };
    },
  },

  'settings.backup_person_set': {
    async run(ctx, input) {
      if (input.membership_id !== null) {
        const member = await ctx.trx
          .selectFrom('memberships')
          .select(['id', 'role'])
          .where('id', '=', input.membership_id)
          .where('org_id', '=', ctx.orgId)
          .where('state', '=', 'active')
          .executeTakeFirst();
        if (member === undefined) throw refuse.notFound('member');
        // The person has to be able to act on the notice.
        if ((member.role as MainRole) === 'viewer') {
          throw refuse.invalid(
            'membership_id',
            'A viewer cannot act on a notice. Name a member, an admin or an owner.',
          );
        }
      }
      const before = await readSettings(ctx, true);
      if (before.backup_person_id === input.membership_id) ctx.unchanged();
      await save(ctx, { backup_person_id: input.membership_id });
      ctx.audit({ details: { before: before.backup_person_id, after: input.membership_id } });
      return { backup_person: await backupPerson(ctx, input.membership_id) };
    },
  },
});

/** The route is on the fact sheet, so the open drafts of the place are checked again. */
const routesChanged = (ctx: WriteContext, venueId: string) =>
  ctx.guardrails.sheetChanged(ctx.port, {
    record: { kind: 'org_venue_override', id: venueId },
    product_id: null,
  });
