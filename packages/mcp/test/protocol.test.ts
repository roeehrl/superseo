import { expect, test } from 'vitest';
import { connect, createPlatform } from './host.ts';

test.each(['new', 'old'] as const)('the official client completes a session: %s', async (age) => {
  const platform = createPlatform();
  platform.answers({ 'product.list': { items: [{ id: 'p' }], next_cursor: null } });
  const { client, use } = await connect(platform, age);
  expect(client.getServerVersion()).toMatchObject({ name: 'superseo', title: 'SuperSEO' });
  expect(client.getInstructions()).toContain('Start with superseo_overview');
  const { tools } = await client.listTools();
  expect(tools.map((tool) => tool.name)).toContain('superseo_wait');
  const told = await use('superseo_read', { operation: 'product.list', input: { limit: 5 } });
  expect(told.isError).toBe(false);
  expect(told.answer).toEqual({
    status: 'ok',
    data: { items: [{ id: 'p' }], next_cursor: null },
    showing: 'checkpoints',
  });
  expect(JSON.parse(told.texts[0] ?? '')).toEqual(told.answer);
  expect(platform.calls[0]).toMatchObject({
    operation: 'product.list',
    input: { limit: 5 },
    tool: 'superseo_read',
  });
  expect(platform.faults).toEqual([]);
  await client.close();
});
