/**
 * The tests that every operation has to pass, driven by the registry: chapter 26 sections 3 and 4. A test
 * file of a group calls it with one good input for each operation, and then tests what is its own.
 *
 *   conforms('main', 'fact', () => app, {
 *     'fact.list': () => ({}),
 *     'fact.confirm': async (app) => ({ fact_id: (await buildFact(app.build, { org_id: codonic.id })).id }),
 *   });
 *
 * An input is made anew for each call, and makes the records that the call needs. It must be one that
 * succeeds for the lowest role of the line, and that changes something.
 */

import { codonic, type MainCalls, type TestApp } from '@superseo/api/testing';
import {
  type AdminRole,
  adminRoleReaches,
  adminRoles,
  type LoginLevel,
  levelNeeded,
  loginLevel,
  loginLevels,
  type MainRole,
  mainRoleReaches,
  mainRoles,
} from '@superseo/api-contract/manifest/access';
import { agentOperations } from '@superseo/api-contract/manifest/agent-operations';
import { type AgentTypeKey, agentTypes } from '@superseo/api-contract/manifest/agents';
import {
  type AdminContractOf,
  type AdminInput,
  isBuiltContract,
  type MainContractOf,
  type MainInput,
  type Server,
  type UnbuiltContract,
  walkSchema,
} from '@superseo/api-contract/ops';
import {
  type AdminOperationName,
  canBeReleased,
  type MainOperationName,
  type OperationEntry,
} from '@superseo/api-contract/registry';
import { buildFact, buildNeverSay, buildProduct } from '@superseo/testing/builders/product';
import { sql } from 'kysely';
import { beforeAll, describe, expect, test } from 'vitest';
import type { LoadedRoute } from '../src/pipeline/routes.ts';
import { idPlaces, productOf, recordOf, withId } from './records.ts';

type InGroup<Name extends string, Group extends string> = Name extends `${Group}.${string}` ? Name : never;
type Example<Input> = (app: TestApp) => Input | Promise<Input>;
type Built<Name extends string, Contract> = Contract extends UnbuiltContract ? never : Name;

export type MainExamples<Group extends string> = {
  readonly [Name in InGroup<MainOperationName, Group> as Built<Name, MainContractOf<Name>>]: Example<
    MainInput<Name>
  >;
};
export type AdminExamples<Group extends string> = {
  readonly [Name in InGroup<AdminOperationName, Group> as Built<Name, AdminContractOf<Name>>]: Example<
    AdminInput<Name>
  >;
};

export interface ConformOptions {
  /**
   * Operations that another organization can call with the same input, because the ids in it are the
   * platform's own: a place of the rulebook, a playbook.
   */
  readonly shared?: readonly string[];
  /** The role that calls an operation whose handler needs more than its line does (`ctx.needRole`). */
  readonly as?: Readonly<Record<string, string>>;
  /**
   * The input for the agent, which is the owner's, where the input for the lowest role names a record of that
   * person: at its lowest level an agent acts on what its own person holds, and on nobody else's.
   */
  readonly agentInput?: Readonly<Record<string, Example<unknown>>>;
  /**
   * The ids of an operation that are kept or looked for without a record behind them, and why: a filter of a
   * log, whose record can be gone.
   */
  readonly unread?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  /** The ids whose record may be one of another product, and the sentence of the design that says so. */
  readonly anyProduct?: Readonly<Record<string, Readonly<Record<string, string>>>>;
}

/** Every caller has the same three methods, whatever its server. */
type AnyCalls = {
  call(
    name: string,
    input: unknown,
    options?: { confirm?: boolean; key?: string },
  ): ReturnType<MainCalls['call']>;
  refused(name: string, input: unknown): ReturnType<MainCalls['refused']>;
};

/** The types of agents that work for one product, the supervisor first. */
const ofOneProduct: readonly AgentTypeKey[] = agentTypes
  .filter((type) => type.one_product)
  .map(({ key }) => key)
  .sort((a, b) => Number(b === 'supervisor') - Number(a === 'supervisor'));
/** The one of them that may call it. Undefined: none. */
const boundAgent = (name: string): AgentTypeKey | undefined =>
  ofOneProduct.find((type) => (agentOperations(type) as readonly string[]).includes(name));

const nowhere = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const uuid = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/;

/** The organization that one record is of. What stands in a list is no single record. */
function organizationOf(data: unknown): string | null {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return null;
  const { org_id, ...rest } = data as Record<string, unknown>;
  if (typeof org_id === 'string') return org_id;
  for (const value of Object.values(rest)) {
    const found = organizationOf(value);
    if (found !== null) return found;
  }
  return null;
}

export function conforms<Of extends Server, Group extends string>(
  server: Of,
  group: Group,
  getApp: () => TestApp,
  given: Of extends 'main' ? MainExamples<Group> : AdminExamples<Group>,
  options: ConformOptions = {},
): void {
  const examples = given as Readonly<Record<string, Example<unknown>>>;
  const callers = (app: TestApp) =>
    (server === 'main' ? app.as : app.staff) as unknown as Readonly<Record<string, AnyCalls>>;
  const agents = (app: TestApp) =>
    (server === 'main' ? app.agent : app.staffAgent) as unknown as Readonly<Record<string, AnyCalls>>;
  const roles: readonly string[] = (server === 'main' ? mainRoles : adminRoles).map((role) => role.key);
  const reaches = (role: string, needed: string): boolean =>
    needed === 'signed_in' ||
    (server === 'main'
      ? mainRoleReaches(role as MainRole, needed as MainRole)
      : adminRoleReaches(role as AdminRole, needed as AdminRole));

  /** The person with the lowest role that the line takes. */
  function lowest(app: TestApp, entry: OperationEntry): AnyCalls {
    const role =
      options.as?.[entry.name] ??
      roles.filter((key) => reaches(key, entry.role)).sort((a, b) => (reaches(a, b) ? 1 : -1))[0];
    const caller = callers(app)[role ?? ''];
    if (caller === undefined) throw new Error(`Nobody has the role ${entry.role}`);
    return caller;
  }

  describe(`${server} ${group}: what every operation has to do`, () => {
    let routes: LoadedRoute[];
    beforeAll(async () => {
      const table = getApp()[server].api.routes;
      routes = await Promise.all(
        table.routes.filter(({ entry }) => entry.group === group).map(({ entry }) => table.load(entry)),
      );
    });

    test('every operation that is built has an example here, and no other', () => {
      const built = routes.filter(({ handler }) => !('unbuilt' in handler)).map(({ entry }) => entry.name);
      expect(Object.keys(examples).sort()).toEqual([...built].sort());
      const halves = routes.filter(
        ({ contract, handler }) => isBuiltContract(contract) === 'unbuilt' in handler,
      );
      expect(
        halves.map(({ entry }) => entry.name),
        'a contract and no handler, or the other way',
      ).toEqual([]);
    });

    describe.each(Object.keys(examples))('%s', (name) => {
      const make = async (app: TestApp) => examples[name]?.(app);
      const route = () => {
        const found = routes.find(({ entry }) => entry.name === name);
        if (found === undefined) throw new Error(`${name} is not in the group ${group}`);
        return found;
      };
      /**
       * How much was written: events of every organization, and audit rows of this operation that did it. The
       * request for a person's yes has events of its own, which are not what the operation does.
       */
      const written = async (app: TestApp) => {
        const events = [...(await app.events()), ...(await app.events(null))].filter(
          ({ record_kind }) => record_kind !== 'approval',
        ).length;
        const audit = (await app.audit(name)).filter((row) =>
          ['ok', 'released'].includes(row.outcome),
        ).length;
        return { events, audit };
      };
      const dbCounts = async (app: TestApp) =>
        app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
          const skip =
            name === 'weekly.get' ? ['weekly_reviews'] : name === 'org.query_run' ? ['query_runs'] : [];
          const { rows } = await sql<{ table_name: string }>`
            select table_name from information_schema.tables
            where table_schema = 'public' and table_type = 'BASE TABLE'
              and table_name <> all(${skip}::text[])
              and table_name !~ '^access_log($|_y)'
              and (not ${name === 'knowledge.search'}::boolean or table_name !~ '^model_calls($|_y)')
            order by table_name`.execute(trx);
          const counts: Record<string, number> = {};
          for (const { table_name } of rows) {
            const one = await sql<{ n: number }>`
              select count(*)::int as n from ${sql.table(table_name)}`.execute(trx);
            counts[table_name] = one.rows[0]?.n ?? 0;
          }
          return counts;
        });

      test('does what it says, once for one key', async () => {
        const app = getApp();
        const { entry, contract } = route();
        const caller = lowest(app, entry);
        const input = await make(app);
        const before = await written(app);
        const key = `conforms-${name}`;

        if (entry.effect === 'READ') {
          const beforeRows = await dbCounts(app);
          expect((await caller.call(name, input)).status).toBe('ok');
          expect(await written(app), 'a READ changes nothing').toEqual(before);
          expect(await dbCounts(app), 'a READ changes no database table').toEqual(beforeRows);
          return;
        }
        let waitsForPerson = false;
        let approvalId = '';
        if (entry.effect === 'DANGER') {
          const first = await caller.call(name, input, { key });
          // The state of the record decides for a line whose release is `by_state`.
          waitsForPerson =
            entry.release === 'by_state' ? first.status === 'pending_approval' : entry.release === 'person';
          expect(first.status).toBe(waitsForPerson ? 'pending_approval' : 'needs_confirm');
          expect(await written(app), 'nothing happens without a yes').toEqual(before);
          if (first.status === 'pending_approval') {
            const again = await caller.call(name, input, { key, confirm: true });
            expect(again, '`confirm` is no yes for a person line').toEqual({
              ...first,
              replayed: true,
            });
            expect(await written(app)).toEqual(before);
            approvalId = first.approval.id;
            await app.approve(approvalId, server);
          }
        }
        const act = () =>
          waitsForPerson
            ? app.runApproved(approvalId, server)
            : caller.call(name, input, { key, confirm: true });
        const done = await act();
        if (done.status !== 'ok') throw new Error(`${name} answered ${JSON.stringify(done)}`);
        const after = await written(app);
        expect(after.audit, 'one audit row').toBe(before.audit + 1);
        expect(after.events, 'an event in the same transaction').toBeGreaterThan(before.events);
        expect(done.event).toBeTypeOf('number');

        const repeated = await act();
        if (waitsForPerson) {
          expect(repeated, 'one yes is one act').toMatchObject({ status: 'refused' });
          expect(await written(app)).toEqual(after);
          return;
        }
        let once = false;
        if (isBuiltContract(contract)) {
          walkSchema(contract.output, ({ tag }) => {
            once ||= tag?.kind === 'shown_once';
          });
        }
        expect(repeated).toMatchObject({ status: 'ok', replayed: true });
        if (!once) expect(repeated).toEqual({ ...done, replayed: true });
        expect(await written(app), 'the same key is one act').toEqual(after);
      });

      test('says whether a standing approval can cover it', async () => {
        const app = getApp();
        const { entry } = route();
        if (entry.release !== 'person') return;
        await lowest(app, entry).call(name, await make(app));
        const item = app.fakes.release.asked.at(-1)?.item;
        if (!canBeReleased(entry))
          expect(item?.standing_kind, `${name} always waits for a person`).toBeNull();
      });

      test('is refused to a lower role', async () => {
        const app = getApp();
        const { entry } = route();
        const input = await make(app);
        for (const role of roles.filter((key) => !reaches(key, entry.role))) {
          expect(await callers(app)[role]?.refused(name, input), role).toMatchObject({
            reason: 'role',
            needs: entry.role,
          });
        }
      });

      test('is open to agents as its line says', async () => {
        const app = getApp();
        const { entry } = route();
        const needed = levelNeeded(entry, server);
        for (const { key } of loginLevels) {
          const agent = agents(app)[key];
          if (agent === undefined) continue;
          const answer = await agent.call(name, await (options.agentInput?.[name] ?? make)(app));
          if (needed === null) {
            expect(answer, key).toMatchObject({ status: 'refused', refusal: { reason: 'never' } });
          } else if (loginLevel(key as LoginLevel).rank < loginLevel(needed).rank) {
            expect(answer, key).toMatchObject({
              status: 'refused',
              refusal: { reason: 'level', needs: needed },
            });
          } else expect(answer.status, key).not.toBe('refused');
        }
      });

      test('shows an agent of one product nothing of another', async () => {
        const app = getApp();
        const { entry } = route();
        const type = boundAgent(name);
        if (server === 'admin' || entry.effect !== 'READ' || type === undefined) return;
        const org_id = codonic.id;
        const own = await buildProduct(app.build, { org_id });
        // Of another product, and named by no input: a list that shows them did not filter.
        const other = await buildProduct(app.build, { org_id });
        await buildFact(app.build, { org_id, product_id: other.id });
        await buildNeverSay(app.build, { org_id, product_id: other.id });
        const { product_id: _, ...input } = (await make(app)) as Record<string, unknown>;
        const agent = app.platformAgent(type, { productId: own.id }) as unknown as AnyCalls;
        const seen = JSON.stringify(await agent.call(name, input));
        const products = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
          trx
            .selectFrom('products')
            .select('id')
            .where('org_id', '=', org_id)
            .where('id', '!=', own.id)
            .execute(),
        );
        for (const { id } of products) expect(seen, 'the id of another product').not.toContain(id);
      });

      test('takes no record of another product from an agent of one', async () => {
        const app = getApp();
        const { entry, contract } = route();
        const type = boundAgent(name);
        if (server === 'admin' || type === undefined || !isBuiltContract(contract)) return;
        const org_id = codonic.id;
        const input = (await make(app)) as Record<string, unknown>;
        const places = idPlaces(contract, input);
        const held = await productOf(app, JSON.stringify(input).match(new RegExp(uuid, 'g')) ?? []);
        const foreign = await buildProduct(app.build, { org_id });
        const agentOf = (productId: string) => app.platformAgent(type, { productId }) as unknown as AnyCalls;
        const wrong: string[] = [];
        const check = async (what: string, calls: AnyCalls, given: unknown): Promise<void> => {
          const answer = await calls.call(name, given);
          const reason = answer.status === 'refused' ? answer.refusal.reason : answer.status;
          if (!['scope', 'not_found', 'invalid', 'never', 'role'].includes(reason))
            wrong.push(`${what}: ${reason}`);
        };
        // What the example names is of another product than this agent's.
        if (held !== null) await check('the whole input', agentOf(foreign.id), input);
        const own = agentOf(held ?? (await buildProduct(app.build, { org_id })).id);
        for (const place of places) {
          const path = place.path.join('.');
          if (options.anyProduct?.[name]?.[place.word] !== undefined) continue;
          const id = await recordOf(app, group, place, foreign.id);
          if (id !== null) await check(path, own, withId(input, place, id));
        }
        // Null is every product, and no agent of one speaks for the others.
        if (entry.effect !== 'READ' && contract.input.shape.product_id?.safeParse(null).success === true)
          await check('no product', own, { ...input, product_id: null });
        expect(wrong).toEqual([]);
      });

      test('says of an id that names nothing that it is not there', async () => {
        const app = getApp();
        const { entry, contract } = route();
        if (server === 'admin' || !isBuiltContract(contract)) return;
        const input = (await make(app)) as Record<string, unknown>;
        const caller = lowest(app, entry);
        const wrong: string[] = [];
        for (const place of idPlaces(contract, input)) {
          if (options.unread?.[name]?.[place.word] !== undefined) continue;
          const answer = await caller.call(name, withId(input, place, nowhere));
          if (answer.status !== 'refused') wrong.push(`${place.path.join('.')}: ${answer.status}`);
        }
        expect(wrong).toEqual([]);
      });

      test('leaves a row in the access log of the organization that it touches', async () => {
        const app = getApp();
        const { entry } = route();
        if (server === 'main') return;
        const rowsOf = () =>
          app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
            trx.selectFrom('access_log').select('org_id').where('operation', '=', name).execute(),
          );
        const input = (await make(app)) as Record<string, unknown>;
        const before = await rowsOf();
        const answer = await lowest(app, entry).call(name, input, { confirm: true });
        expect(['ok', 'pending_approval']).toContain(answer.status);
        const left = (await rowsOf()).slice(before.length);
        const named = typeof input.org_id === 'string' ? input.org_id : null;
        if (named !== null) expect(left).toEqual([{ org_id: named }]);
        // A record that is read by its id says whose it is, and the log of that organization has the reading.
        else if (answer.status === 'ok' && entry.effect === 'READ') {
          const of = organizationOf(answer.data);
          if (of !== null) expect(left).toEqual([{ org_id: of }]);
        }
      });

      test('shows another organization nothing', async () => {
        const app = getApp();
        if (server === 'admin') return;
        const { entry } = route();
        const input = await make(app);
        const named = uuid.test(JSON.stringify(input) ?? '');
        for (const caller of [app.other, app.otherAgent] as unknown as AnyCalls[]) {
          if (entry.agents === 'never' && caller === (app.otherAgent as unknown)) continue;
          const answer = await caller.call(name, input);
          if (named && !options.shared?.includes(name)) {
            expect(answer).toMatchObject({ status: 'refused', refusal: { reason: 'not_found' } });
          } else expect(JSON.stringify(answer)).not.toContain('Codonic');
        }
      });
    });
  });
}
