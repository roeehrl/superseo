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
import { agentOperations } from '@superseo/api-contract/manifest/agents';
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
import { beforeAll, describe, expect, test } from 'vitest';
import type { LoadedRoute } from '../src/pipeline/routes.ts';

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

const uuid = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/;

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

      test('does what it says, once for one key', async () => {
        const app = getApp();
        const { entry, contract } = route();
        const caller = lowest(app, entry);
        const input = await make(app);
        const before = await written(app);
        const key = `conforms-${name}`;

        if (entry.effect === 'READ') {
          expect((await caller.call(name, input)).status).toBe('ok');
          expect(await written(app), 'a READ changes nothing').toEqual(before);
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
        const may: readonly string[] = agentOperations('supervisor');
        if (server === 'admin' || entry.effect !== 'READ' || !may.includes(name)) return;
        const org_id = codonic.id;
        const own = await buildProduct(app.build, { org_id });
        // Of another product, and named by no input: a list that shows them did not filter.
        const other = await buildProduct(app.build, { org_id });
        await buildFact(app.build, { org_id, product_id: other.id });
        await buildNeverSay(app.build, { org_id, product_id: other.id });
        const { product_id: _, ...input } = (await make(app)) as Record<string, unknown>;
        const agent = app.platformAgent('supervisor', { productId: own.id }) as unknown as AnyCalls;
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
