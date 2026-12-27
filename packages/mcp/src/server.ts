/**
 * The two servers over streamable HTTP, on the official SDK. Chapter 01 section 7: revision 2026-07-28 with
 * no protocol session. An older client is served at the same address, also without a session. Each request
 * makes its own server for its own caller, so that a handle such as a run id is authorized on every call and
 * any process can answer the next one.
 */
import {
  type AuthInfo,
  createMcpHandler,
  McpServer,
  type ServerContext,
  type StandardSchemaWithJSON,
} from '@modelcontextprotocol/server';
import { RefusedError, refuse, type Server } from '@superseo/api-contract/ops';
import type { Answer } from '@superseo/api-contract/primitives';
import { z } from 'zod';
import { levelTooLow, noSuchTool, refusedWith, type ToolResult, toMcpResult } from './answers.ts';
import { levelReaches } from './catalog.ts';
import type { AnswerSize, McpHost } from './host.ts';
import { instructionsFor } from './instructions.ts';
import {
  annotationsOf,
  type CallOptions,
  levelOf,
  namedOperations,
  type Tool,
  type ToolRun,
  type ToolSet,
} from './tool.ts';
import { prefixes, toolsFor, toolsOf } from './tools/index.ts';

const about = {
  main: {
    name: 'superseo',
    title: 'SuperSEO',
    description: "Plans and does an organization's search, store, community and outreach work.",
  },
  admin: {
    name: 'superseoadmin',
    title: 'SuperSEO administration',
    description: 'Runs the SuperSEO platform. For its own team.',
  },
} as const;

/** The schema as a client reads it. The tool checks the input itself, so that a wrong field is a refusal. */
function described(schema: z.ZodObject): StandardSchemaWithJSON {
  const standard = schema['~standard'] as StandardSchemaWithJSON['~standard'];
  return {
    '~standard': { ...standard, validate: (value: unknown) => ({ value }) },
  } as StandardSchemaWithJSON;
}

function wrongInput(error: z.ZodError): Answer<never> {
  const issue = error.issues[0];
  const unknown = issue?.code === 'unrecognized_keys' ? issue.keys[0] : undefined;
  const field = unknown ?? issue?.path.join('.') ?? 'input';
  return refusedWith({
    reason: 'invalid',
    field: field === '' ? 'input' : field,
    next: {
      text:
        unknown === undefined
          ? (issue?.message ?? 'The input is wrong.')
          : `This tool has no field ${unknown}. Its input schema names them all.`,
    },
  });
}

/** `key` is that of a change, which may have been made before the fault. */
const failedText = (key: string | undefined): string =>
  `Something failed inside SuperSEO, and it is logged. Try the same call once more${
    key === undefined ? '' : `, with "idempotency_key": "${key}"`
  }. If it fails again, tell the person.`;

type Input = AnswerSize & { readonly idempotency_key?: string };

const traceparentPattern = /^[\da-f]{2}-([\da-f]{32})-([\da-f]{16})-[\da-f]{2}$/i;
const zeroTraceId = '00000000000000000000000000000000';
const zeroParentId = '0000000000000000';

function validTraceparent(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  const match = traceparentPattern.exec(trimmed);
  if (match === null) return null;
  const [, traceId, parentId] = match;
  if (traceId === zeroTraceId || parentId === zeroParentId) return null;
  return trimmed.toLowerCase();
}

/** One caller and what it is shown. */
interface Served {
  readonly host: McpHost;
  readonly prefix: string;
  readonly set: ToolSet;
  readonly listed: readonly Tool[];
  readonly traceContext: string | null;
}

function runOf(
  { host, prefix, set, listed, traceContext: requestTrace }: Served,
  used: Tool,
  input: Input,
  key: string,
  context: ServerContext,
): ToolRun {
  const tool = `${prefix}${used.name}`;
  const { signal, _meta: meta } = context.mcpReq;
  const token = meta?.progressToken;
  const traceContext = validTraceparent(meta?.traceparent) ?? requestTrace ?? undefined;
  let told = 0;
  const call = (name: string, given: Readonly<Record<string, unknown>>, options: CallOptions = {}) => {
    signal.throwIfAborted();
    // What a tool says of itself is held to what it does.
    if (namedOperations(used)?.includes(name) === false) {
      throw new Error(`${tool} does not say that it uses ${name}`);
    }
    const { step, confirm, characters, part } = options;
    return host.call({
      operation: name,
      input: given,
      tool,
      confirm,
      characters,
      part,
      idempotencyKey: step === undefined ? key : `${key}:${step}`,
      ...(traceContext === undefined ? {} : { traceContext }),
    });
  };
  return {
    host,
    tool,
    named: (other) => `${prefix}${other}`,
    set,
    listed,
    signal,
    size: { characters: input.characters, part: input.part },
    async progress(message) {
      if (token === undefined) return;
      told += 1;
      await context.mcpReq.notify({
        method: 'notifications/progress',
        params: { progressToken: token, progress: told, message },
      });
    },
    call,
    main: (name, given, options) => call(name, given as Readonly<Record<string, unknown>>, options),
    admin: (name, given, options) => call(name, given as Readonly<Record<string, unknown>>, options),
  };
}

async function runTool(
  served: Served,
  tool: Tool,
  given: unknown,
  context: ServerContext,
): Promise<ReturnType<typeof toMcpResult>> {
  const { host } = served;
  const name = `${served.prefix}${tool.name}`;
  const startedAt = host.clock.now().getTime();
  let called = false;
  const watched: McpHost = {
    ...host,
    call(request) {
      called = true;
      return host.call(request);
    },
  };
  const log = async (row: { outcome: Answer<unknown>['status'] | 'failed'; refusal?: ToolRefusal }) => {
    // The pipeline logs every operation. What ends before one is logged here, so that no call is unseen.
    if (called) return;
    await host.logTool({ tool: name, ...row, durationMs: host.clock.now().getTime() - startedAt });
  };
  const parsed = tool.input.safeParse(given ?? {});
  const input = parsed.success ? (parsed.data as Input) : {};
  const key = input.idempotency_key ?? host.ids.next();
  /** The agent is told a key that it did not choose: a repeat without it would act again. */
  const toTell = () =>
    called && tool.effect !== 'read' && input.idempotency_key === undefined ? key : undefined;
  try {
    await host.takeCall();
    let result: ToolResult;
    if (!parsed.success) result = { answer: wrongInput(parsed.error), cut: true };
    else if (tool.effect !== 'read' && (input.part ?? 1) > 1 && input.idempotency_key === undefined) {
      result = { answer: partWithoutKey, cut: true };
    } else {
      const run = runOf({ ...served, host: watched }, tool, input, key, context);
      result = await tool.run(run, parsed.data as never);
    }
    const answer = result.cut === true ? result.answer : host.cut(result.answer, input);
    await log({
      outcome: answer.status,
      ...(answer.status === 'refused' ? { refusal: answer.refusal } : {}),
    });
    return toMcpResult({ ...result, answer }, await host.showing(), toTell());
  } catch (error) {
    if (error instanceof RefusedError) {
      await log({ outcome: 'refused', refusal: error.refusal });
      return toMcpResult(
        tool.notRun?.(host, given, error.refusal) ?? { answer: refusedWith(error) },
        undefined,
        toTell(),
      );
    }
    // The client went away. Nobody reads the answer.
    context.mcpReq.signal.throwIfAborted();
    host.fault(error, name);
    await log({ outcome: 'failed' });
    const instead = tool.notRun?.(host, given, null);
    if (instead !== undefined) return toMcpResult(instead, undefined, toTell());
    return { content: [{ type: 'text', text: failedText(toTell()) }], isError: true };
  }
}

const partWithoutKey = refusedWith(
  refuse.invalid(
    'idempotency_key',
    'A further part of a change is asked for with the "idempotency_key" of its first call, which its answer holds. Without it the change would be made again.',
  ),
);

/** A call of a tool that this login is not shown. It is answered and logged like any other refusal. */
function unlisted({ host, prefix, set, listed }: Served, called: string): Tool {
  const known = toolsOf[host.server].find((tool) => `${prefix}${tool.name}` === called);
  const shown = listed.map((tool) => `${prefix}${tool.name}`);
  const needed = known === undefined ? undefined : levelOf(known, host.server);
  const answer =
    needed === undefined
      ? noSuchTool(called, shown)
      : levelReaches(set.level, needed)
        ? refusedWith(
            refuse.never({
              text: `${called} is not part of this connector. The person does it in the app.`,
              link: host.origin,
            }),
          )
        : levelTooLow(needed);
  return {
    name: called.slice(0, 100),
    title: '',
    description: '',
    effect: 'read',
    outward: false,
    operations: [],
    input: z.looseObject({}),
    run: async () => ({ answer }),
  };
}

type ToolRefusal = Extract<Answer<unknown>, { status: 'refused' }>['refusal'];

export interface McpOptions {
  readonly version: string;
  /** The set that is submitted to a public directory. */
  readonly directory?: boolean;
}

/** One server for one caller: its instructions, and the tools of its level. */
export function createToolServer(
  host: McpHost,
  options: McpOptions,
  traceContext: string | null = null,
): McpServer {
  const prefix = prefixes[host.server];
  const set: ToolSet = { level: host.level, directory: options.directory ?? false };
  const listed = toolsFor(host.server, set);
  const served: Served = { host, prefix, set, listed, traceContext };
  const server = new McpServer(
    { ...about[host.server], version: options.version },
    { instructions: instructionsFor(host.server, set), capabilities: { tools: {} } },
  );
  for (const tool of listed) {
    server.registerTool(
      `${prefix}${tool.name}`,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: described(tool.input),
        annotations: annotationsOf(tool),
      },
      (input: unknown, context: ServerContext) => runTool(served, tool, input, context),
    );
  }
  // The library answers a tool that is not in the list with an error of the protocol, which says neither the
  // level that is missing nor that the call was seen.
  server.server.use('tools/call', async (request, context, next) => {
    const name = (request.params as { name?: unknown } | undefined)?.name;
    if (typeof name !== 'string' || listed.some((tool) => `${prefix}${tool.name}` === name)) {
      return next(request, context);
    }
    return runTool({ ...served, prefix: '' }, unlisted(served, name), {}, context);
  });
  return server;
}

export interface McpEndpoint {
  /** Answers one request of a caller who is known. `body` is the parsed JSON of a POST. */
  answer(request: Request, host: McpHost, body?: unknown): Promise<Response>;
  close(): Promise<void>;
}

/** The endpoint of one server, for both ages of the protocol. */
export function createMcpEndpoint(
  options: McpOptions & { readonly server: Server; onError(error: unknown): void },
): McpEndpoint {
  const handler = createMcpHandler(
    ({ authInfo }) => {
      const host = authInfo?.extra?.host as McpHost | undefined;
      if (host === undefined) throw new Error('A request came without its caller');
      if (host.server !== options.server) throw new Error('A caller of the other server');
      const traceContext = validTraceparent(authInfo?.extra?.traceContext);
      return createToolServer(host, options, traceContext);
    },
    { onerror: options.onError, legacy: 'stateless' },
  );
  return {
    answer(request, host, body) {
      // The token was checked before, and nothing after this needs it.
      const traceContext = validTraceparent(request.headers.get('traceparent'));
      const authInfo: AuthInfo = {
        token: '',
        clientId: '',
        scopes: [],
        extra: { host, ...(traceContext === null ? {} : { traceContext }) },
      };
      return handler.fetch(request, { authInfo, ...(body === undefined ? {} : { parsedBody: body }) });
    },
    close: () => handler.close(),
  };
}
