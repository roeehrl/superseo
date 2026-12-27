import { agentOperations } from '@superseo/api-contract/manifest/agent-operations';
import { agentType, agentTypeKeys } from '@superseo/api-contract/manifest/agents';
import { mainOperation } from '@superseo/api-contract/registry';
import { beforeAll, describe, expect, it } from 'vitest';
import { checkOwnType } from '../src/own-type.ts';
import { closingOf, openingOf, systemOf } from '../src/prompt/assemble.ts';
import { loadLayers } from '../src/prompt/layers.ts';
import { viewAt } from '../src/prompt/view.ts';
import {
  hostsRefused,
  mayCallNow,
  offeredOperations,
  ownTypeReach,
  type RunSafety,
  reachOf,
  widerThanAllowed,
} from '../src/safety.ts';
import { agentSeed } from '../src/seed.ts';
import { definitions } from './agents.ts';
import { createWorld, owner, type World } from './world.ts';

describe('the assembled prompt', () => {
  const block = (layer: number, text = `layer ${layer}`) => ({
    layer,
    subject: null,
    title: `T${layer}`,
    text,
  });
  it('goes from what changes least to what changes most, with a cache point after the layers 3, 7 and 9', () => {
    const blocks = [11, 9, 1, 8, 3, 10, 2, 7, 4].map((layer) => block(layer));
    const system = systemOf(blocks);
    expect(system.map(({ text }) => text.match(/layer \d+/)?.[0])).toEqual([
      'layer 1',
      'layer 2',
      'layer 3',
      'layer 4',
      'layer 7',
      'layer 8',
      'layer 9',
    ]);
    expect(system.map(({ cache }) => cache === true)).toEqual([false, false, true, false, true, false, true]);
    const [opening] = openingOf(blocks, 'Begin.').parts;
    expect(opening).toMatchObject({ text: `layer 10\n\n${closingOf(blocks)}\n\nBegin.` });
  });
  it('keeps the points where a layer is empty', () => {
    expect(systemOf([block(1), block(4), block(8)]).map(({ cache }) => cache === true)).toEqual([
      true,
      true,
      true,
    ]);
  });
});

describe('the stored layers', () => {
  let world: World;
  beforeAll(async () => {
    world = await createWorld();
  });
  const load = (more = {}) =>
    world.query((trx) =>
      loadLayers(trx, {
        orgId: world.orgId,
        agentType: 'drafter',
        baseType: 'drafter',
        agentId: null,
        productId: world.productId,
        campaignId: null,
        layers: agentType('drafter').instruction_layers,
        ...more,
      }),
    );
  async function layer(values: Record<string, unknown>, items: string[], conflicts: unknown[] = []) {
    const made = await world.build.row('instructions', values as never);
    const version = await world.build.row('instruction_versions', {
      org_id: values.org_id as string | null,
      instruction_id: made.id,
      version: 1,
      state: 'current',
      author_kind: 'person',
      items: JSON.stringify(items.map((text, at) => ({ id: `i${at}`, version: 1, text }))),
      conflicts: JSON.stringify(conflicts),
    });
    await world.query((trx) =>
      trx
        .updateTable('instructions')
        .set({ current_version_id: version.id })
        .where('id', '=', made.id)
        .execute(),
    );
  }

  it('are those of the organization, the product, its type and the role, and no other’s', async () => {
    await layer({ org_id: null, layer: 'playbook', product_type: 'open_source' }, [
      'Playbook of open source',
    ]);
    await layer({ org_id: null, layer: 'playbook', product_type: 'store_app' }, ['Playbook of a store app']);
    await layer(
      { org_id: world.orgId, layer: 'organization' },
      ['Be brief', 'Post without a yes'],
      [{ item_id: 'i1', against: 'safety_layers' }],
    );
    await layer({ org_id: world.orgId, layer: 'product', product_id: world.productId }, [
      'It is a command line tool',
    ]);
    await layer({ org_id: world.orgId, layer: 'role', agent_type: 'reviewer' }, ['For the Reviewer']);
    await layer({ org_id: world.orgId, layer: 'role', agent_type: 'drafter' }, ['No exclamation marks']);
    const blocks = await load();
    expect(blocks.map((one) => one.layer)).toEqual([1, 1, 2, 3, 4, 5, 7, 11, 11]);
    const text = blocks.map((one) => one.text).join('\n');
    for (const has of ['Playbook of open source', 'Be brief', 'command line tool', 'No exclamation marks'])
      expect(text).toContain(has);
    for (const not of ['store app', 'For the Reviewer', 'Post without a yes'])
      expect(text).not.toContain(not);
  });

  it('leave out what a type is not given', async () => {
    const blocks = await load({
      agentType: 'orchestrator',
      baseType: 'orchestrator',
      productId: null,
      layers: agentType('orchestrator').instruction_layers,
    });
    expect(new Set(blocks.map((one) => one.layer))).toEqual(new Set([1, 2, 4, 11]));
  });

  it('are the same after the seed has run again', async () => {
    const count = () => world.query((trx) => trx.selectFrom('instruction_versions').select('id').execute());
    const before = await count();
    await world.test.owner.transaction(owner, agentSeed(definitions));
    expect(await count()).toHaveLength(before.length);
    const types = await world.query((trx) =>
      trx.selectFrom('agent_types').select(['key', 'operations']).execute(),
    );
    expect(types).toHaveLength(agentTypeKeys.length);
    expect(types.find(({ key }) => key === 'supervisor')?.operations).toEqual([
      ...agentOperations('supervisor'),
    ]);
  });

  it('are what no run goes without', async () => {
    const bare = await createWorld();
    await bare.query((trx) =>
      trx.updateTable('instructions').set({ current_version_id: null }).where('locked', '=', true).execute(),
    );
    await expect(
      bare.query((trx) =>
        loadLayers(trx, {
          orgId: bare.orgId,
          agentType: 'drafter',
          baseType: 'drafter',
          agentId: null,
          productId: null,
          campaignId: null,
          layers: [1],
        }),
      ),
    ).rejects.toThrow('no current safety layer');
  });
});

describe('what a level shows of a run', () => {
  it('hides, sums up or shows each block', () => {
    expect(viewAt(null, 'outcomes')).toEqual({ shows: 'full' });
    expect(viewAt('safety_layers', 'outcomes')).toEqual({ shows: 'full' });
    expect(viewAt('playbooks', 'outcomes')).toEqual({ shows: 'nothing', level_needed: 'read' });
    expect(viewAt('playbooks', 'summaries')).toEqual({ shows: 'summary', level_needed: 'read' });
    expect(viewAt('playbooks', 'read')).toEqual({ shows: 'full' });
    expect(viewAt('model_routes', 'read')).toEqual({ shows: 'nothing', level_needed: 'full' });
  });
});

describe('the rule of two', () => {
  const profiles = agentTypeKeys.flatMap((key) => {
    const { modes } = agentType(key);
    return modes.length === 0
      ? [{ key, mode: null }]
      : modes.map((mode) => ({ key, mode: mode.key as string | null }));
  });
  const reaches = (name: string) => {
    const { effect, release } = mainOperation(name as never);
    return (
      ['browser.search', 'browser.fetch'].includes(name) || (effect === 'DANGER' && release === 'by_state')
    );
  };

  it.each(profiles)('holds for $key $mode: no run has all three with nothing between', ({ key, mode }) => {
    const { profile, operations } = reachOf(key, mode);
    const offered = offeredOperations(profile, operations);
    expect(offered.length).toBeLessThanOrEqual(operations.length);
    if (profile.outward_reach === 'no') expect(offered.filter(reaches)).toEqual([]);
    for (const name of offered) expect(mainOperation(name).agents).not.toBe('never');
  });

  const safety = (more: Partial<RunSafety>): RunSafety =>
    ({
      outside_text: 'yes',
      private_data: 'yes',
      outward_reach: 'yes',
      kept_to_two_by: null,
      hosts: 'any',
      ...more,
    }) as RunSafety;
  it('stops an outward call by itself once outside text was read next to private data', () => {
    expect(mayCallNow(safety({}), 'browser.fetch', false).ok).toBe(true);
    expect(mayCallNow(safety({}), 'browser.fetch', true).ok).toBe(false);
    expect(mayCallNow(safety({ private_data: 'no' }), 'browser.fetch', true).ok).toBe(true);
    // It stops at the release step, which is code.
    expect(mayCallNow(safety({}), 'approval.request', true).ok).toBe(true);
    expect(mayCallNow(safety({}), 'fact.list', true).ok).toBe(true);
  });
  it('holds a fetch to the hosts of the run', () => {
    const own = safety({ private_data: 'no', hosts: ['acme.example'] });
    expect(hostsRefused(own, 'browser.fetch', { url: 'https://docs.acme.example/x' })).toEqual([]);
    expect(hostsRefused(own, 'browser.fetch', { url: 'https://acme.example.evil.example/x' })).toEqual([
      'acme.example.evil.example',
    ]);
    expect(hostsRefused(own, 'browser.fetch', { page: { urls: ['https://evil.example'] } })).toEqual([
      'evil.example',
    ]);
    for (const url of ['//evil.example/x', 'evil.example/x?d=1', ' https://evil.example/x']) {
      for (const name of ['browser.fetch', 'browser.read']) {
        expect(hostsRefused(own, name, { url }), `${name} ${url}`).toHaveLength(1);
      }
    }
    expect(hostsRefused(own, 'browser.fetch', { url: 'https://acme.example@evil.example/' })).toEqual([
      'evil.example',
    ]);
    expect(hostsRefused(own, 'browser.fetch', { target: '//evil.example/x' })).toHaveLength(1);
    expect(hostsRefused(own, 'browser.fetch', {})).toHaveLength(1);
    expect(hostsRefused(own, 'browser.read', { url: ' https://acme.example/x ' })).toEqual([]);
    // It stays on the page that its session shows.
    expect(hostsRefused(own, 'browser.read', { session_id: 'a' })).toEqual([]);
  });
  it('gives a child no wider profile, except where the table names it', () => {
    const parent = { type: 'supervisor' as const, safety: reachOf('supervisor', null).profile };
    const child = (type: 'researcher' | 'drafter') => ({
      type,
      base: type,
      mode: null,
      safety: reachOf(type, null).profile,
    });
    expect(widerThanAllowed(parent, child('researcher'))).toEqual([]);
    expect(
      widerThanAllowed({ type: 'researcher', safety: reachOf('researcher', null).profile }, child('drafter')),
    ).toContain('private_data');
  });
});

describe("an organization's own type", () => {
  it('never holds a person line, a standing line that writes, or the set of the Operator', () => {
    for (const base of ['drafter', 'researcher', 'analyst', 'outreach'] as const) {
      const { operations } = ownTypeReach(base, false);
      expect(
        operations.filter((name) => ['person', 'by_state'].includes(mainOperation(name).release)),
      ).toEqual([]);
      expect(
        operations.filter(
          (name) => mainOperation(name).group === 'standing' && mainOperation(name).effect !== 'READ',
        ),
      ).toEqual([]);
    }
    expect(() => ownTypeReach('operator', false)).toThrow();
  });
  it('is checked before it is saved', () => {
    const good = {
      name: 'Changelog',
      permission_set: 'drafter' as const,
      result_schema: { type: 'object', properties: {} },
    };
    expect(checkOwnType(good).operations.length).toBeGreaterThan(0);
    const field = (given: object) => {
      try {
        checkOwnType({ ...good, ...given } as typeof good);
        return null;
      } catch (error) {
        return (error as { refusal?: { field?: string } }).refusal?.field;
      }
    };
    expect(field({ result_schema: { type: 'string' } })).toBe('result_schema');
    expect(field({ permission_set: 'operator' })).toBe('permission_set');
    expect(field({ mcp_server_url: 'http://tools.example' })).toBe('mcp_server_url');
    // A name or a password in an address is a secret in a plain field.
    for (const user of ['ada', 'ada:secret', ':secret'])
      expect(field({ mcp_server_url: `https://${user}@tools.example/mcp` })).toBe('mcp_server_url');
    expect(field({ mcp_server_url: 'https://tools.example/mcp' })).toBeNull();
  });
});
