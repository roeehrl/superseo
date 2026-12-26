/** The request of a sampled call with a candidate version of one layer in it, and nothing else changed. */
import type { KeptRequest, Message } from '@superseo/llm';
import { beforeAll, describe, expect, it } from 'vitest';
import { createCandidateInstructions } from '../src/prompt/candidate.ts';
import { createWorld, type World } from './world.ts';

let world: World;
let runId: string;
let request: KeptRequest;
/** By name: the ids of the instructions of the platform. */
const live: Record<string, string> = {};
/** The end of the first message and of what a tool brought in. */
let closing: string;

let made = 50;
const nextNumber = () => {
  made += 1;
  return made;
};
const version = async (instructionId: string, items: string[], more: Record<string, unknown> = {}) => {
  const { id } = await world.build.row('instruction_versions', {
    org_id: null,
    instruction_id: instructionId,
    version: nextNumber(),
    author_kind: 'platform_admin',
    items: JSON.stringify(items.map((text, at) => ({ id: `c${at}`, version: 1, text }))),
    summary: 'A candidate',
    ...more,
  } as never);
  return id;
};
const makeCurrent = (instructionId: string, versionId: string) =>
  world.query((trx) =>
    trx
      .updateTable('instructions')
      .set({ current_version_id: versionId })
      .where('id', '=', instructionId)
      .execute(),
  );
const playbook = (product_type: string, instruction_version_id: string | null) =>
  world.build
    .row('playbook_versions', { product_type, version: nextNumber(), instruction_version_id } as never)
    .then(({ id }) => id);

const ask = (candidate: { instruction?: string; playbook?: string }, of = request) =>
  createCandidateInstructions({ database: world.test.api })({
    orgId: world.orgId,
    runId,
    request: of,
    candidate: {
      instructionVersionId: candidate.instruction ?? null,
      playbookVersionId: candidate.playbook ?? null,
    },
  });
const texts = (system: readonly { text: string }[]) => system.map(({ text }) => text);
const opening = (messages: readonly Message[]) => {
  const part = messages[0]?.role === 'user' ? messages[0].parts[0] : undefined;
  return part?.type === 'text' ? part.text : '';
};

beforeAll(async () => {
  world = await createWorld();
  const instruction = async (values: Record<string, unknown>, items: string[]) => {
    const { id } = await world.build.row('instructions', { org_id: null, ...values } as never);
    await makeCurrent(id, await version(id, items, { state: 'current' }));
    return id;
  };
  live.playbook = await instruction({ layer: 'playbook', product_type: 'open_source' }, [
    'The live playbook',
  ]);
  live.other = await instruction({ layer: 'playbook', product_type: 'store_app' }, ['For a store']);
  const rows = await world.query((trx) =>
    trx
      .selectFrom('instructions')
      .select(['id', 'layer', 'locked', 'agent_type'])
      .where('org_id', 'is', null)
      .execute(),
  );
  const find = (locked: boolean, type: string | null) =>
    rows.find((row) => row.layer === 'platform' && row.locked === locked && row.agent_type === type)?.id ??
    '';
  live.drafter = find(false, 'drafter');
  live.sorter = find(false, 'sorter');
  live.safety = find(true, null);

  world.script('drafter.write', { output: { text: 'Try Swap' } });
  runId = await world.draft({ thread: 'Which tool swaps panes?' });
  await world.work(runId);
  const [sent] = world.asked('drafter.write');
  if (sent === undefined) throw new Error('The model was not asked');
  const { pieces } = await world.run(runId);
  const blocks = pieces.find(({ content }) => content.once === 'prompt')?.content.value as {
    layer: number;
    title: string;
    text: string;
  }[];
  closing = blocks
    .filter(({ layer }) => layer === 11)
    .map(({ title, text }) => `# ${title}\n\n${text}`)
    .join('\n\n');
  const more: Message[] = [
    { role: 'assistant', parts: [{ type: 'tool_call', id: 't', name: 'fact_list', input: {} }] },
    { role: 'tool', parts: [{ type: 'tool_result', id: 't', output: `A page\n\n${closing}` }] },
  ];
  request = {
    task: 'drafter.write',
    system: sent.system,
    messages: [...sent.messages, ...more],
    tools: [],
    output: null,
    effort: null,
    max_output_tokens: null,
    language: null,
    not_providers: null,
  };
});

describe('a candidate', () => {
  it('playbook version replaces the layer of its product type and nothing else', async () => {
    const id = await playbook('open_source', await version(live.playbook ?? '', ['The new playbook']));
    // The live version moves on while the shadow run is on. The run had the one before.
    await makeCurrent(live.playbook ?? '', await version(live.playbook ?? '', ['Moved on']));
    const candidate = await ask({ playbook: id });
    const [before, after] = [texts(request.system), texts(candidate?.system ?? [])];
    expect(after).toHaveLength(before.length);
    const changed = before.flatMap((text, at) => (text === after[at] ? [] : [[text, after[at]]]));
    expect(changed).toHaveLength(1);
    expect(changed[0]?.[0]).toContain('The live playbook');
    expect(changed[0]?.[1]).toContain('The new playbook');
    expect(candidate?.system.map(({ cache }) => cache)).toEqual(request.system.map(({ cache }) => cache));
    expect(candidate?.messages).toEqual(request.messages);
    // The grader reads neither of the two.
    expect(texts(candidate?.shared.system ?? [])).toEqual(before.filter((text) => after.includes(text)));
  });

  it('playbook version without an instruction layer leaves the layer out', async () => {
    const candidate = await ask({ playbook: await playbook('open_source', null) });
    expect(texts(candidate?.system ?? [])).toEqual(
      texts(request.system).filter((text) => !text.includes('The live playbook')),
    );
  });

  it('base of the agent type replaces that base, in its place', async () => {
    const id = await version(live.drafter ?? '', ['Write long sentences']);
    const all = texts((await ask({ instruction: id }))?.system ?? []).join('\n');
    expect(all).toContain('- Write long sentences');
    expect(all).not.toContain('Write short sentences');
  });

  it('layer that did not exist before gets the place that a run would give it', async () => {
    const { id } = await world.build.row('instructions', { org_id: null, layer: 'platform' } as never);
    const candidate = await ask({ instruction: await version(id, ['For every agent']) });
    const all = texts(candidate?.system ?? []).join('\n');
    expect(all.indexOf('For every agent')).toBeGreaterThan(0);
    expect(all.indexOf('For every agent')).toBeLessThan(all.indexOf('Write short sentences'));
  });

  it('safety layer changes the closing rules too, wherever they stand', async () => {
    const id = await version(live.safety ?? '', ['The new first rule'], {
      summary: 'The new rules in short',
    });
    const candidate = await ask({ instruction: id });
    expect(candidate?.system[0]?.text).toContain('The new first rule');
    const said = candidate?.messages ?? [];
    expect(opening(said)).toContain('The new rules in short');
    expect(opening(said)).not.toContain(closing);
    expect(opening(said)).toContain('Which tool swaps panes?');
    const tool = said.at(-1);
    const output = tool?.role === 'tool' ? tool.parts[0]?.output : '';
    expect(output).toMatch(/^A page\n\n# .*\n\nThe new rules in short/);
    expect(output).not.toContain(closing);
    expect(JSON.stringify(candidate?.shared)).not.toContain('The new rules in short');
    expect(opening(candidate?.shared.messages ?? [])).not.toContain(closing);
  });

  it('that this run would not have been given changes nothing, so there is nothing to compare', async () => {
    expect(await ask({ playbook: await playbook('store_app', await version(live.other ?? '', ['x'])) })).toBe(
      null,
    );
    expect(await ask({ instruction: await version(live.sorter ?? '', ['x']) })).toBeNull();
    expect(await ask({ instruction: await version(live.playbook ?? '', ['The live playbook']) })).toBeNull();
  });

  it('that cannot be tried is an error and not a sample', async () => {
    const own = await world.build.row('instructions', {
      org_id: world.orgId,
      layer: 'organization',
    } as never);
    const id = await version(own.id, ['Ours'], { org_id: world.orgId, author_kind: 'person' });
    await expect(ask({ instruction: id })).rejects.toThrow('no version of a platform layer');
    const other = { ...request, system: [{ text: 'Another prompt' }] };
    const fine = await version(live.drafter ?? '', ['x']);
    await expect(ask({ instruction: fine }, other)).rejects.toThrow('not made with the prompt of its run');
  });
});
