/**
 * superseo_release_request and superseo_wait over the real release step, whichever groups are built. Chapter
 * 26 section 8, case 32, and chapter 20 section 7.
 */
import { afterEach, beforeEach, expect, test } from 'vitest';
import { finishReading } from '../../domain/release/index.ts';
import { createReleaseWorld, type ReleaseWorld } from '../../domain/release/test/world.ts';
import plugin from '../plugin.ts';
import { type Agent, mcpOf } from './app.ts';

let world: ReleaseWorld;
let dana: Agent;
beforeEach(async () => {
  world = await createReleaseWorld({}, [plugin]);
  dana = mcpOf(world.app).agent();
});
afterEach(() => world.app.close());

const ask = (version: { id: string; text: string }) => {
  world.post(version);
  return dana.use('release_request', { what: 'draft', draft_version_id: version.id, confirm: true });
};

test("the platform's text inside a standing approval leaves under it, and can be stopped until then", async () => {
  const { id } = await world.standing({ hold_minutes: 60 });
  const version = await world.draft({ author: 'platform_agent' });
  // The second reader has not read it yet.
  expect((await ask(version)).answer.status).toBe('pending_approval');
  const [rowId = ''] = (
    await world.asWorker((desk) =>
      finishReading(desk, { draft_version_id: version.id, standing_approval_id: id }, { said: 'agreed' }),
    )
  ).released;
  const row = await world.row(rowId);

  const { isError, answer } = await ask(version);
  expect(isError).toBe(false);
  expect(answer.status).toBe('released');
  expect(answer.released_under).toEqual({
    standing_approval_id: id,
    approval_id: row.id,
    fingerprint: expect.stringMatching(/^[0-9a-f]{4}( [0-9a-f]{4}){2}$/),
    leaves_at: row.leaves_at?.toISOString(),
    link: expect.stringContaining('https://app.superseo.example/'),
  });
  // Its short form, as a person reads it on the approval.
  expect(row.payload_hash.startsWith(answer.released_under.fingerprint.replaceAll(' ', ''))).toBe(true);
  expect(row.leaves_at?.getTime()).toBeGreaterThan(world.clock.now().getTime());
  expect(world.did).toHaveLength(1);

  // It is approved as a row, and has not left: a wait goes on, and says what stops it.
  const wait = { kind: 'approval', id: row.id, seconds: 0 };
  const waits = (await dana.use('wait', wait)).answer.data;
  expect(waits).toMatchObject({ settled: false, state: 'approved' });
  expect(waits.text).toContain(`It leaves at ${row.leaves_at?.toISOString()}. approval.cancel stops it.`);
  await world.agent.ok('approval.cancel', { approval_id: row.id });
  expect((await dana.use('wait', wait)).answer.data).toMatchObject({ settled: true, state: 'cancelled' });
});

test("the platform's text outside every standing approval waits for a person", async () => {
  const { answer } = await ask(await world.draft({ author: 'platform_agent' }));
  expect(answer.status).toBe('pending_approval');
  expect(await world.row(answer.approval.id)).toMatchObject({ kind: 'item', state: 'pending' });
  expect(world.did).toEqual([]);
});

test("the agent's own text waits for a person, also inside a standing approval", async () => {
  await world.standing();
  const { answer } = await ask(await world.draft({ author: 'person_agent' }));
  expect(answer.status).toBe('pending_approval');
  expect(await world.row(answer.approval.id)).toMatchObject({ kind: 'item', waits_because: 'agent_text' });
  expect(world.did).toEqual([]);
});
