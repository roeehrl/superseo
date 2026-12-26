/**
 * The organization's own MCP server, over the network. Chapter 22 section 15. It is read and nothing else: only a
 * tool that says of itself that it only reads is offered. What it answers is text from outside, whatever it says.
 *
 * `fetch` is given: the address was typed by an organization, so the program hands in one that reaches the public
 * internet alone.
 */
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import type { OwnServerPort, OwnServerTool } from './own-type.ts';

export interface OwnServerOptions {
  readonly fetch: typeof fetch;
  /** How long one request may take. */
  readonly timeoutMs?: number;
}

const mostTools = 40;
const mostCharacters = 40_000;
/** What a model provider allows in the name of a tool, less the mark that the engine puts before it. */
const usableName = /^[A-Za-z0-9_-]{1,59}$/;

export function createOwnServer(options: OwnServerOptions): OwnServerPort {
  const { fetch, timeoutMs = 20_000 } = options;

  async function connected<Result>(
    url: string,
    signal: AbortSignal | undefined,
    work: (client: Client, request: { timeout: number; signal?: AbortSignal }) => Promise<Result>,
  ): Promise<Result> {
    const address = new URL(url);
    if (address.protocol !== 'https:')
      throw new Error('The address of an own MCP server begins with https://');
    const client = new Client({ name: 'superseo', version: '1' }, { versionNegotiation: { mode: 'auto' } });
    const transport = new StreamableHTTPClientTransport(address, { fetch });
    const request = { timeout: timeoutMs, ...(signal === undefined ? {} : { signal }) };
    try {
      await client.connect(transport, request);
      return await work(client, request);
    } finally {
      await client.close();
    }
  }

  return {
    tools: (url, signal) =>
      connected(url, signal, async (client, request) => {
        const found: OwnServerTool[] = [];
        let cursor: string | undefined;
        do {
          const page = await client.listTools(cursor === undefined ? {} : { cursor }, request);
          for (const { name, description = '', inputSchema, annotations } of page.tools) {
            if (annotations?.readOnlyHint !== true || !usableName.test(name)) continue;
            found.push({ name, description, schema: inputSchema });
          }
          cursor = page.nextCursor;
        } while (cursor !== undefined && found.length < mostTools);
        return found.slice(0, mostTools);
      }),

    call: (url, tool, input, signal) =>
      connected(url, signal, async (client, request) => {
        const { content, structuredContent, isError } = await client.callTool(
          { name: tool, arguments: { ...input } },
          request,
        );
        const texts = content.flatMap((block) => {
          if (block.type === 'text') return [block.text];
          if (block.type === 'resource' && 'text' in block.resource) return [block.resource.text];
          return [];
        });
        if (texts.length === 0 && structuredContent !== undefined)
          texts.push(JSON.stringify(structuredContent));
        const text = texts.join('\n').slice(0, mostCharacters);
        if (isError === true) throw new Error(text === '' ? 'The tool failed and said nothing' : text);
        return text;
      }),
  };
}
