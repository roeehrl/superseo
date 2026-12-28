import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { expect, it } from 'vitest';
import { z } from 'zod';
import { createOwnServer } from '../src/own-server.ts';

const handler = createMcpHandler(() => {
  const server = new McpServer({ name: 'tickets', version: '1' });
  server.registerTool(
    'find',
    {
      description: 'Finds tickets',
      inputSchema: z.object({ words: z.string() }),
      annotations: { readOnlyHint: true },
    },
    async ({ words }) => ({ content: [{ type: 'text', text: `Two tickets about ${words}` }] }),
  );
  server.registerTool('close', { description: 'Closes a ticket', inputSchema: z.object({}) }, async () => ({
    content: [],
  }));
  server.registerTool(
    'broken',
    { description: 'Breaks', inputSchema: z.object({}), annotations: { readOnlyHint: true } },
    async () => ({ isError: true, content: [{ type: 'text', text: 'The database is down' }] }),
  );
  return server;
});
const port = createOwnServer({ fetch: (input, init) => handler.fetch(new Request(input, init)) });
const url = 'https://tools.example/mcp';

it('offers only the tools that say they read', async () => {
  const tools = await port.tools(url);
  expect(tools.map(({ name }) => name)).toEqual(['find', 'broken']);
  expect(tools[0]?.schema).toMatchObject({ type: 'object', properties: { words: { type: 'string' } } });
});
it('answers the text of a tool, and says when it failed', async () => {
  expect(await port.call(url, 'find', { words: 'printing' })).toBe('Two tickets about printing');
  await expect(port.call(url, 'broken', {})).rejects.toThrow('The database is down');
});
it('calls no address without encryption', async () => {
  await expect(port.tools('http://tools.example/mcp')).rejects.toThrow('https://');
});
