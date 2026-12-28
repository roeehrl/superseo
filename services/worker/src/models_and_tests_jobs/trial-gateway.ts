/**
 * The only way out of the container of a trial. Chapter 10 section 5.6: it reaches the product's own sites, its
 * repository host, the package registries and the model of the agent, "and nothing else. The agent's model key stays
 * in the proxy".
 *
 * Under `/model` it is the agent's provider: the word of this trial goes in and the key goes out, each call is
 * counted from what the provider says it used, and the next is refused at the ceiling. For everything else it is an
 * ordinary proxy with a list of names. A name on that list that leads into our own network is refused as well.
 */
import { timingSafeEqual } from 'node:crypto';
import type { LookupAddress } from 'node:dns';
import { lookup } from 'node:dns/promises';
import {
  createServer,
  request as httpRequest,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import { connect, isIP, type Socket } from 'node:net';
import { gunzipSync, zstdDecompressSync } from 'node:zlib';
import type { Clock } from '@superseo/api-contract/primitives';
import { isPublicIp } from '@superseo/connectors';
import type { TrialCall, TrialRequest, TrialStep, TrialWork, Usage } from './trial-machine.ts';
import { cut } from './trial-text.ts';

export type Protocol = 'anthropic' | 'openai';

/** How the gateway stands in for the provider of an agent, by whose key it is. */
export interface ModelSide {
  readonly protocol: Protocol;
  /** Without a slash at its end. */
  readonly origin: string;
  readonly key: string;
}

export interface GatewayWork {
  /** The word that the container shows, at the proxy and in place of the key. */
  readonly word: string;
  readonly hosts: readonly string[];
  readonly model: ModelSide;
  readonly most_micros: number;
  readonly costOf: (model: string, usage: Usage) => number;
  readonly spending: TrialWork['spending'];
  /** Called once, when the ceiling is reached. */
  readonly tooDear: () => void;
}

export interface GatewayDeps {
  readonly clock: Clock;
  /** Reaches the public internet alone. */
  readonly outside: typeof fetch;
  /** Which addresses a name may lead to. Only a test, whose server is on its own machine, changes these two. */
  readonly mayCall?: (address: string) => boolean;
  readonly dial?: (to: { readonly host: string; readonly port: number }) => Socket;
}

export interface Gateway {
  readonly port: number;
  /** Lets more names through, such as those the agent is installed from, or takes them back. */
  setHosts(hosts: readonly string[]): void;
  readonly spent: () => number;
  /** The model that most of it went to. Null: none was asked. */
  readonly model: () => string | null;
  readonly steps: () => readonly TrialStep[];
  readonly requests: () => readonly TrialRequest[];
  /** Breaks off what is still going on, counts it, and throws where that could not be kept. */
  close(): Promise<void>;
}

const largestBody = 32 * 1024 * 1024;
const mostRequests = 5_000;
/** The only calls that are made with the key. */
const modelPaths: Readonly<Record<Protocol, RegExp>> = {
  anthropic: /^(?:POST \/v1\/messages(?:\/count_tokens)?|GET \/v1\/models(?:\/[\w.:-]+)?)$/,
  openai: /^(?:POST \/v1\/responses(?:\/compact)?|GET \/v1\/models(?:\/[\w.:-]+)?)$/,
};
const isCounted: Readonly<Record<Protocol, RegExp>> = {
  anthropic: /^POST \/v1\/messages$/,
  openai: /^POST \/v1\/responses/,
};

/**
 * What a provider would do on its own machines: search the web, read a page, run code. That is a way out past the list
 * of names, so an agent is not given it.
 */
const doneOutside =
  /^(?:web_search|web_fetch|code_execution|code_interpreter|file_search|image_generation|mcp)/;

/** The request without those tools. Null: it has none, and goes on as it came. */
export function withinTheTrial(asked: Json): Json | null {
  const isOut = ({ type }: Json) => typeof type === 'string' && doneOutside.test(type);
  const isOpen = (value: unknown) => Array.isArray(value) && value.length > 0;
  if (!list(asked.tools).some(isOut) && !isOpen(asked.mcp_servers)) return null;
  const { tools, mcp_servers: _, tool_choice, ...rest } = asked;
  const kept = list(tools).filter((tool) => !isOut(tool));
  if (kept.length === 0) return rest;
  const names = new Set(kept.map(({ name }) => name));
  const isKept =
    !isObject(tool_choice) || typeof tool_choice.name !== 'string' || names.has(tool_choice.name);
  return { ...rest, tools: kept, ...(isKept && tool_choice !== undefined ? { tool_choice } : {}) };
}

const isUnder = (host: string, names: readonly string[]): boolean =>
  names.some((name) => host === name || host.endsWith(`.${name}`));

const same = (one: string, other: string): boolean => {
  const [a, b] = [Buffer.from(one), Buffer.from(other)];
  return a.length === b.length && timingSafeEqual(a, b);
};

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const list = (value: unknown): Json[] => (Array.isArray(value) ? value.filter(isObject) : []);
const count = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
const parse = (text: string): Json | null => {
  try {
    const value: unknown = JSON.parse(text);
    return isObject(value) ? value : null;
  } catch {
    return null;
  }
};

const words = (value: unknown): string => {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    return value
      .map((one) => (isObject(one) && typeof one.text === 'string' ? one.text : words(one)))
      .join('\n');
  }
  return value === undefined || value === null ? '' : JSON.stringify(value);
};

/** What a tool was asked to do: its command or its address, in whichever field the agent has it. */
function didOf(given: unknown): string {
  const input = typeof given === 'string' ? (parse(given) ?? given) : given;
  if (!isObject(input)) return cut(words(input), 2_000);
  for (const field of ['command', 'cmd', 'url', 'query', 'file_path', 'path']) {
    const value = input[field];
    if (typeof value === 'string' && value !== '') return cut(value, 2_000);
    if (Array.isArray(value) && value.length > 0) return cut(value.map(String).join(' '), 2_000);
  }
  return cut(JSON.stringify(input), 2_000);
}

const exitCode = /(?:exit(?:ed)?(?: with)? code|"exit_code")\s*[:=]?\s*(\d+)/i;

/**
 * What the agent did, read from the conversation that it sends to its model each time. That is the same for every
 * agent of a provider, whatever it prints itself.
 */
export function stepsIn(protocol: Protocol, body: Json): Map<string, TrialStep> {
  const steps = new Map<string, TrialStep>();
  const begin = (id: unknown, tool: unknown, input: unknown) => {
    if (typeof id === 'string') {
      steps.set(id, { tool: words(tool), did: didOf(input), failed: null, answer: '' });
    }
  };
  const end = (id: unknown, answer: string, failed: boolean | null) => {
    const step = typeof id === 'string' ? steps.get(id) : undefined;
    if (step !== undefined) steps.set(id as string, { ...step, failed, answer: cut(answer, 2_000, 'end') });
  };
  if (protocol === 'anthropic') {
    for (const part of list(body.messages).flatMap(({ content }) => list(content))) {
      if (part.type === 'tool_use') begin(part.id, part.name, part.input);
      if (part.type === 'tool_result') end(part.tool_use_id, words(part.content), part.is_error === true);
    }
    return steps;
  }
  for (const item of list(body.input)) {
    const { type } = item;
    if (type === 'function_call') begin(item.call_id, item.name, item.arguments);
    if (type === 'custom_tool_call') begin(item.call_id, item.name, item.input);
    if (type === 'local_shell_call') begin(item.call_id, 'shell', item.action);
    if (typeof type === 'string' && type.endsWith('_call_output')) {
      const answer = words(item.output);
      const code = exitCode.exec(answer)?.[1];
      end(item.call_id, answer, code === undefined ? null : code !== '0');
    }
  }
  return steps;
}

/** Adds up what a provider says it used, over the events of a stream or in one answer. */
export function usageReader(protocol: Protocol) {
  let model = '';
  let usage: Usage | null = null;
  const take = (event: Json) => {
    if (protocol === 'anthropic') {
      const message = isObject(event.message) ? event.message : event;
      if (typeof message.model === 'string') model = message.model;
      const said = isObject(message.usage) ? message.usage : null;
      if (said === null) return;
      // The later event has the whole count of what it names, and leaves out what did not change.
      const latest = (name: string, before: number) => (name in said ? count(said[name]) : before);
      usage = {
        input: latest('input_tokens', usage?.input ?? 0),
        output: latest('output_tokens', usage?.output ?? 0),
        cacheRead: latest('cache_read_input_tokens', usage?.cacheRead ?? 0),
        cacheWrite: latest('cache_creation_input_tokens', usage?.cacheWrite ?? 0),
        reasoning: 0,
      };
      return;
    }
    const response = isObject(event.response) ? event.response : event;
    if (typeof response.model === 'string') model = response.model;
    if (!isObject(response.usage)) return;
    const { input_tokens, output_tokens, input_tokens_details, output_tokens_details } = response.usage;
    const cacheRead = isObject(input_tokens_details) ? count(input_tokens_details.cached_tokens) : 0;
    const reasoning = isObject(output_tokens_details) ? count(output_tokens_details.reasoning_tokens) : 0;
    usage = {
      input: Math.max(0, count(input_tokens) - cacheRead),
      output: Math.max(0, count(output_tokens) - reasoning),
      cacheRead,
      cacheWrite: 0,
      reasoning,
    };
  };
  let rest = '';
  return {
    line(text: string) {
      rest += text;
      const lines = rest.split('\n');
      rest = lines.pop() ?? '';
      for (const line of lines) {
        const event = line.startsWith('data:') ? parse(line.slice(5).trim()) : null;
        if (event !== null) take(event);
      }
    },
    whole(text: string) {
      const answer = parse(text);
      if (answer !== null) take(answer);
    },
    read: () => ({ model, usage }),
  };
}

function plain(body: Buffer, encoding: string | undefined): string {
  if (encoding === 'gzip') return gunzipSync(body, { maxOutputLength: largestBody * 4 }).toString('utf8');
  if (encoding === 'zstd') {
    return zstdDecompressSync(body, { maxOutputLength: largestBody * 4 }).toString('utf8');
  }
  return body.toString('utf8');
}

async function bodyOf(message: IncomingMessage): Promise<Buffer | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of message) {
    size += (chunk as Buffer).length;
    if (size > largestBody) return null;
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

/** Listens on one address: the one that only the container of the trial can reach. */
export async function openGateway(deps: GatewayDeps, address: string, work: GatewayWork): Promise<Gateway> {
  const { clock, outside, mayCall = isPublicIp, dial = connect } = deps;
  const { word, model } = work;
  let hosts = work.hosts.map((host) => host.toLowerCase());
  let spent = 0;
  /** The least that the calls which are out now cost. */
  let held = 0;
  let untold: TrialCall[] = [];
  let told: Promise<void> = Promise.resolve();
  const byModel = new Map<string, number>();
  const answering = new Set<Promise<void>>();
  let isTooDear = false;
  const steps = new Map<string, TrialStep>();
  const requests: TrialRequest[] = [];
  const sockets = new Set<Socket>();
  const closing = new AbortController();

  /** One at a time, so that an earlier sum is never written over a later one. */
  const tell = (): Promise<void> => {
    const next = told
      .catch(() => undefined)
      .then(async () => {
        const calls = untold;
        await work.spending(spent + held, calls);
        untold = untold.slice(calls.length);
      });
    told = next;
    return next;
  };
  const charge = (call: TrialCall) => {
    spent += call.cost_micros;
    untold = [...untold, call];
    byModel.set(call.model, (byModel.get(call.model) ?? 0) + call.cost_micros);
    if (spent < work.most_micros || isTooDear) return;
    isTooDear = true;
    work.tooDear();
  };
  const note = (what: string, was_allowed: boolean) => {
    if (requests.length < mostRequests) {
      requests.push({ at: clock.now(), address: cut(what, 500), was_allowed });
    }
  };
  const isProxyUser = (message: IncomingMessage): boolean => {
    const [, given = ''] = /^Basic (\S+)$/i.exec(message.headers['proxy-authorization'] ?? '') ?? [];
    return same(Buffer.from(given, 'base64').toString('utf8'), `trial:${word}`);
  };

  /** One address of an allowed name, checked where it is used, so that a name cannot change in between. */
  async function addressOf(host: string): Promise<LookupAddress | null> {
    if (isIP(host) !== 0 || !isUnder(host, hosts)) return null;
    const found = await lookup(host, { all: true }).catch(() => []);
    return found.find((one) => mayCall(one.address)) ?? null;
  }

  async function answerModel(message: IncomingMessage, response: ServerResponse, path: string) {
    const refuse = (status: number, text: string) => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(
        JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: text } }),
      );
    };
    const { headers, method = 'GET' } = message;
    const shown = headers['x-api-key'] ?? headers.authorization?.replace(/^Bearer /i, '') ?? '';
    if (!same(String(shown), word)) return refuse(401, 'This is not the word of the trial');
    // An agent that would keep one connection open asks for each call by itself after this answer.
    if (headers.upgrade !== undefined) return refuse(426, 'Only plain requests are answered here');
    const [bare = ''] = path.split('?');
    if (!modelPaths[model.protocol].test(`${method} ${bare}`))
      return refuse(403, 'A trial does not use this');
    if (isTooDear) return refuse(400, 'The trial has spent its money');
    let body = await bodyOf(message);
    if (body === null) return refuse(413, 'The request is too large');
    let asked: Json | null = null;
    try {
      asked = parse(plain(body, headers['content-encoding']));
    } catch {
      // It goes to the provider as it came, which says what is wrong with it.
    }
    if (asked !== null) for (const [id, step] of stepsIn(model.protocol, asked)) steps.set(id, step);

    const inside = asked === null ? null : withinTheTrial(asked);
    if (inside !== null) {
      body = Buffer.from(JSON.stringify(inside), 'utf8');
      delete headers['content-encoding'];
    }

    const passed = ['content-type', 'content-encoding', 'accept', 'anthropic-version', 'anthropic-beta'];
    const sent: Record<string, string> = {
      ...Object.fromEntries(
        passed.flatMap((name) => (headers[name] === undefined ? [] : [[name, String(headers[name])]])),
      ),
      'accept-encoding': 'identity',
      ...(model.protocol === 'anthropic'
        ? { 'x-api-key': model.key }
        : { authorization: `Bearer ${model.key}` }),
    };
    const gone = new AbortController();
    response.on('close', () => gone.abort());
    const isPaid = isCounted[model.protocol].test(`${method} ${bare}`);
    const askedFor = typeof asked?.model === 'string' ? asked.model : model.protocol;
    // The size of the request, which no answer costs less than: until the provider says what it used, or if never.
    const least: Usage = {
      input: Math.ceil(body.length / 3.5),
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      reasoning: 0,
    };
    const holding = isPaid ? work.costOf(askedFor, least) : 0;
    held += holding;
    const at = clock.now();
    const reader = usageReader(model.protocol);
    let isTaken = false;
    let isWhole = false;
    try {
      // Where this cannot be kept, no money is spent.
      if (isPaid) await tell();
      const stop = AbortSignal.any([gone.signal, closing.signal]);
      stop.throwIfAborted();
      isTaken = true;
      const answer = await outside(`${model.origin}${path}`, {
        method,
        headers: sent,
        ...(body.length === 0 ? {} : { body: new Uint8Array(body) }),
        signal: stop,
      }).catch((error: unknown) => {
        // One that was broken off here was with the provider already. One that did not get there costs nothing.
        isTaken = stop.aborted;
        throw error;
      });
      isTaken = answer.ok;
      const type = answer.headers.get('content-type') ?? 'application/json';
      const back: Record<string, string> = { 'content-type': type };
      for (const name of ['retry-after', 'request-id', 'x-request-id']) {
        const value = answer.headers.get(name);
        if (value !== null) back[name] = value;
      }
      response.writeHead(answer.status, back);
      const isStream = type.includes('event-stream');
      const decoder = new TextDecoder();
      let whole = '';
      if (answer.body !== null) {
        // The signal ends the reading here too, whatever the body itself does with it.
        const body = answer.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>(), { signal: stop });
        for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) {
          const text = decoder.decode(chunk, { stream: true });
          if (isStream) reader.line(text);
          else whole += text;
          response.write(chunk);
        }
      }
      if (!isStream) reader.whole(whole);
      isWhole = true;
    } finally {
      held -= holding;
      if (isPaid) {
        // Also where the agent went away in the middle: what was made until then is charged for.
        if (isTaken) {
          const { model: name, usage } = reader.read();
          const used = usage ?? least;
          charge({
            at,
            model: name || askedFor,
            usage: used,
            cost_micros: work.costOf(name || askedFor, used),
            ms: clock.now().getTime() - at.getTime(),
            is_whole: isWhole,
          });
        }
        // What could not be kept now is told again with the next call, and at the end.
        await tell().catch(() => undefined);
      }
      if (response.headersSent) response.end();
    }
  }

  /** A page or a package over plain HTTP. */
  async function answerPage(message: IncomingMessage, response: ServerResponse, url: URL) {
    const host = url.hostname.toLowerCase();
    const found = url.protocol === 'http:' && url.port === '' ? await addressOf(host) : null;
    note(url.href, found !== null);
    if (found === null) {
      response.writeHead(403, { 'content-type': 'text/plain' });
      response.end(`${host} is not open to this trial\n`);
      return;
    }
    const headers: IncomingHttpHeaders = { ...message.headers, host: url.host };
    delete headers['proxy-authorization'];
    delete headers['proxy-connection'];
    const onward = httpRequest(
      {
        // With this it uses no connection that is kept open, which would have been checked for another name.
        createConnection: () => dial({ host: found.address, port: 80 }),
        method: message.method,
        path: `${url.pathname}${url.search}`,
        headers,
      },
      (answer) => {
        response.writeHead(answer.statusCode ?? 502, answer.headers);
        answer.pipe(response);
      },
    );
    onward.on('error', () => {
      if (!response.headersSent) response.writeHead(502);
      response.end();
    });
    response.on('close', () => onward.destroy());
    message.pipe(onward);
  }

  const server = createServer((message, response) => {
    const given = message.url ?? '/';
    // An agent that sends everything through the proxy names this address in full.
    const own = `http://${message.headers.host}`;
    const target = given.startsWith(`${own}/model/`) ? given.slice(own.length) : given;
    const answer = async () => {
      if (target.startsWith('/model/')) return answerModel(message, response, target.slice('/model'.length));
      if (!isProxyUser(message) || !URL.canParse(target)) {
        response.writeHead(407, { 'proxy-authenticate': 'Basic realm="trial"' });
        response.end();
        return;
      }
      await answerPage(message, response, new URL(target));
    };
    const answered = answer().catch(() => {
      if (!response.headersSent) response.writeHead(502);
      response.end();
    });
    answering.add(answered);
    answered.finally(() => answering.delete(answered));
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  server.on('connect', (message: IncomingMessage, socket: Socket, head: Buffer) => {
    socket.on('error', () => socket.destroy());
    const [, host = '', port = ''] = /^([^:\s]+):(\d+)$/.exec(message.url ?? '') ?? [];
    const answer = async () => {
      if (!isProxyUser(message)) {
        socket.end(
          'HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="trial"\r\n\r\n',
        );
        return;
      }
      const found = port === '443' ? await addressOf(host.toLowerCase()) : null;
      note(`https://${host}${port === '443' ? '' : `:${port}`}`, found !== null);
      if (found === null) {
        socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
        return;
      }
      const onward = dial({ host: found.address, port: 443 });
      onward.once('connect', () => {
        socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        onward.write(head);
        onward.pipe(socket);
        socket.pipe(onward);
      });
      sockets.add(onward);
      onward.on('error', () => socket.destroy());
      onward.on('close', () => {
        sockets.delete(onward);
        socket.destroy();
      });
      socket.on('close', () => onward.destroy());
    };
    answer().catch(() => socket.destroy());
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, address, resolve);
  });
  const own = server.address();
  return {
    port: typeof own === 'object' && own !== null ? own.port : 0,
    setHosts(next) {
      hosts = next.map((host) => host.toLowerCase());
    },
    spent: () => spent,
    model: () => [...byModel].sort(([, a], [, b]) => b - a)[0]?.[0] ?? null,
    steps: () => [...steps.values()],
    requests: () => requests,
    async close() {
      closing.abort(new Error('The trial is over'));
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => server.close(resolve));
      await Promise.all(answering);
      if (untold.length > 0) await tell();
    },
  };
}
