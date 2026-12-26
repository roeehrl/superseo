/**
 * The manifests of @superseo/api-contract against the migrated database: a list that both hold is the same
 * list. The states come from chapter 21, and the names of the tables and the fields from chapter 27.
 */
import * as contract from '@superseo/api-contract';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../src/testing/index.ts';

let db: TestDatabase;
/** The values a check allows for each column that has a closed list, by `table.column`. */
const lists = new Map<string, string[]>();
const columns = new Set<string>();
const tables = new Set<string>();

beforeAll(async () => {
  db = await createTestDatabase();
  const client = new pg.Client({ connectionString: db.url });
  await client.connect();
  try {
    const { rows } = await client.query<{ table: string; column: string }>(`
      select c.relname::text as table, a.attname::text as column
      from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relispartition`);
    for (const { table, column } of rows) {
      tables.add(table);
      columns.add(`${table}.${column}`);
    }
    const { rows: checks } = await client.query<{ name: string; def: string }>(`
      select format('%s.%s', c.relname, a.attname) as name, pg_get_constraintdef(k.oid) as def
      from pg_constraint k
      join pg_class c on c.oid = k.conrelid and not c.relispartition
      join pg_attribute a on a.attrelid = c.oid and a.attnum = k.conkey[1]
      where c.relnamespace = 'public'::regnamespace and k.contype = 'c' and cardinality(k.conkey) = 1`);
    for (const { name, def } of checks) {
      // `x in (...)` of a text column, an array column that is a part of the list, or the states in jsonb.
      const list =
        /^CHECK \(\(+"?[a-z_]+"? (?:= ANY|<@) \(?\(?ARRAY\[(.*)\]\)*$/.exec(def)?.[1] ??
        /@\."state" == .*/
          .exec(def)?.[0]
          .replaceAll(/== "(\w+)"/g, "'$1'")
          .replace(/'::jsonpath.*/, '');
      if (list === undefined) continue;
      expect(lists.has(name), `${name} has two closed lists`).toBe(false);
      lists.set(name, [...list.matchAll(/'([^']*)'/g)].map(([, value = '']) => value).sort());
    }
  } finally {
    await client.end();
  }
});
afterAll(() => db?.drop());

interface AnyMachine {
  table: string;
  state_column: string | null;
  initial: string;
  states: readonly { key: string }[];
  timers?: readonly { field?: string | null }[];
}
const machines: readonly AnyMachine[] = [
  ...Object.values(contract.machinesOfWork),
  ...contract.machinesB,
  ...Object.values(contract.recordMachines),
];

describe('the states of a machine', () => {
  it.each(machines.map((machine) => [`${machine.table}.${machine.state_column}`, machine] as const))(
    '%s are those of the column',
    (name, { states }) => {
      expect(lists.get(name)).toEqual(states.map(({ key }) => key).sort());
    },
  );
});

/** The columns that hold a list of a manifest. */
const listed: Record<string, readonly (string | { key: string })[]> = {
  'accounts.runs_on': contract.sessionPlaces,
  'agent_types.key': contract.agentTypes,
  'ai_providers.budget_period': contract.budgetPeriods,
  'api_tokens.level': contract.loginLevels,
  'approvals.kind': contract.approvalKinds,
  'approvals.second_reader': contract.approvalSecondReader,
  'approvals.standing_kind': contract.standingKinds,
  'approvals.waits_because': contract.approvalWaitsBecause,
  'approvals.waits_check': contract.guardrailChecks,
  // Nobody can accept a failed demo-data check (23 section 6).
  'assets.demo_check_result': contract.checkResultStates.filter(({ key }) => key !== 'overridden'),
  'audit_log.effect': contract.effects,
  'audit_log.refusal_reason': contract.refusalReasons,
  'budgets.period': contract.budgetPeriods,
  'budgets.subject': contract.budgetSubjects,
  'draft_versions.check_state': contract.draftVersionCheckStates,
  'drafts.route': contract.taskRoutes,
  'insights.confidence': contract.confidenceLevels,
  'instructions.agent_type': contract.agentTypes,
  'invitations.role': contract.mainRoles,
  'knowledge_items.surface': contract.engines,
  'links.form': contract.linkForms,
  'mcp_calls.effect': contract.effects,
  'mcp_calls.level': contract.loginLevels,
  'mcp_calls.refusal_reason': contract.refusalReasons,
  'mcp_logins.level': contract.loginLevels,
  'memberships.role': contract.mainRoles,
  'model_calls.route_kind': contract.routeKinds,
  'model_routes.kind': contract.routeKinds,
  'models.tier': contract.modelTiers,
  'name_rules.kind': contract.nameRuleKinds,
  'never_say.kind': contract.neverSayKinds,
  'notification_deliveries.channel': contract.noticeChannels,
  'notification_prefs.channel': contract.switchableChannels,
  'notification_rules.urgency': contract.urgencies,
  'notifications.urgency': contract.urgencies,
  'opportunities.route': contract.postingRoutes,
  'org_settings.level_ceiling': contract.observabilityLevels,
  'org_settings.level_own': contract.observabilityLevels,
  'org_venue_overrides.text_tier': contract.textTiers,
  'plan_items.gate_state': contract.planItemGateStates,
  'plan_items.standing_kind': contract.standingKinds,
  'plan_items.surface': contract.engines,
  'platform_staff.role': contract.adminRoles,
  'run_content.subject': contract.observabilitySubjects,
  'samples.failed_reason': contract.sampleFailureReasons,
  'samples.kind': contract.sampleKinds,
  'standing_approvals.kind': contract.standingKinds,
  'standing_approvals.trip': contract.standingTrips,
  'tasks.engine': contract.engines,
  'tasks.kind': contract.taskKinds,
  'tasks.queue_group': contract.queueGroups,
  'tasks.route': contract.taskRoutes,
  'tasks.text_tier': contract.textTiers,
  'venues.post_route': contract.postingRoutes,
  'venues.reply_route': contract.postingRoutes,
  'venues.self_promotion': contract.selfPromotionValues,
  'venues.text_tier': contract.textTiers,
};

describe('a list of a manifest', () => {
  it.each(Object.entries(listed))('is that of %s', (name, entries) => {
    const keys = entries.map((entry) => (typeof entry === 'string' ? entry : entry.key));
    expect(lists.get(name)).toEqual(keys.sort());
  });

  it.each([
    ['standing_approvals.route', contract.standingKinds.flatMap(({ routes }) => [...routes])],
    ['approvals.standing_kind', contract.taskKinds.flatMap(({ standing_kinds }) => [...standing_kinds])],
    ['agents.agent_type', contract.agentTypes.map(({ key }) => key).filter((key) => key !== 'operator')],
  ] as const)('is held by %s', (name, used) => {
    expect(new Set(used)).toEqual(new Set(lists.get(name)));
  });
});

/** Every string kept under one of the fields, at any depth of any exported list, with where it stands. */
function namesUnder(...fields: string[]): [where: string, name: string][] {
  const found: [string, string][] = [];
  const walk = (value: unknown, where: string, field: string): void => {
    if (typeof value === 'string') {
      if (fields.includes(field)) found.push([where, value]);
    } else if (Array.isArray(value)) {
      value.forEach((item, index) => {
        walk(item, `${where}[${index}]`, field);
      });
    } else if (typeof value === 'object' && value !== null && !('_zod' in value) && !(value instanceof Map)) {
      for (const [key, item] of Object.entries(value)) walk(item, `${where}.${key}`, key);
    }
  };
  for (const [name, value] of Object.entries(contract)) {
    if (typeof value !== 'function') walk(value, name, name);
  }
  return found;
}

describe('a name in a manifest', () => {
  it('of a table is a table', () => {
    const names = namesUnder('table', 'tables', 'records');
    expect(names.length).toBeGreaterThan(300);
    expect(names.filter(([, name]) => !tables.has(name))).toEqual([]);
  });

  it('of a field is a column', () => {
    // `table.column`, or the table alone where a list of its rows holds the thing.
    const names = namesUnder('field', 'stored_in', 'held_in').filter(([, name]) => /^\w+\.\w+$/.test(name));
    expect(names.length).toBeGreaterThan(20);
    expect(names.filter(([, name]) => !columns.has(name))).toEqual([]);
  });

  it('of a field of a timer is a column of the table of its machine', () => {
    const strange = machines.flatMap(({ table, timers = [] }) =>
      timers.flatMap(({ field = null }) =>
        field === null || field.includes('.') || columns.has(`${table}.${field}`)
          ? []
          : [`${table}.${field}`],
      ),
    );
    expect(strange).toEqual([]);
  });
});
