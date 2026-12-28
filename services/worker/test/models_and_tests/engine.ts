/** A container engine that answers over HTTP as docs.docker.com/reference/api/engine says, and runs nothing. */
import { createServer, type IncomingMessage } from 'node:http';

export interface Exec {
  readonly argv: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}
/** What a command prints and how it ends. Null: it does not end by itself. */
export type Answer = (exec: Exec) => Promise<{ code: number; out?: string; err?: string } | null>;

const frame = (stream: number, text: string): Buffer => {
  const body = Buffer.from(text, 'utf8');
  const head = Buffer.alloc(8);
  head.writeUInt8(stream, 0);
  head.writeUInt32BE(body.length, 4);
  return Buffer.concat([head, body]);
};

export async function startEngine() {
  const calls: { method: string; path: string; body: unknown }[] = [];
  const containers = new Map<string, unknown>();
  const networks = new Map<string, unknown>();
  const execs = new Map<string, Exec & { code: number | null }>();
  const failing = new Map<string, { status: number; body: string }>();
  let answer: Answer = async () => ({ code: 0 });
  let count = 0;
  const bodyOf = async (message: IncomingMessage): Promise<Record<string, unknown>> => {
    const chunks: Buffer[] = [];
    for await (const chunk of message) chunks.push(chunk as Buffer);
    return chunks.length === 0 ? {} : JSON.parse(Buffer.concat(chunks).toString('utf8'));
  };
  const server = createServer(async (message, response) => {
    const { method = 'GET' } = message;
    const path = (message.url ?? '').replace(/^\/v1\.\d+/, '');
    const body = await bodyOf(message);
    calls.push({ method, path, body });
    const reply = (status: number, value?: unknown) => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(value === undefined ? '' : JSON.stringify(value));
    };
    const missing = () => reply(404, { message: `No such thing: ${path}` });
    for (const [start, fault] of failing) {
      if (!`${method} ${path}`.startsWith(start)) continue;
      response.writeHead(fault.status);
      return response.end(fault.body);
    }
    const [bare = '', query = ''] = path.split('?');
    const [, kind = '', name = '', act = ''] = bare.split('/');
    if (kind === 'images') return reply(200, { status: 'Status: Image is up to date' });
    if (kind === 'networks' && name === 'create') {
      networks.set(String(body.Name), body);
      return reply(201, { Id: 'net' });
    }
    if (kind === 'networks') {
      if (!networks.has(name)) return missing();
      if (method === 'DELETE') networks.delete(name);
      return reply(200, {
        IPAM: { Config: [{ Subnet: '127.0.0.0/8', Gateway: '127.0.0.1' }] },
        Containers: { 'id-of-worker': { IPv4Address: '127.0.0.1/8' } },
      });
    }
    if (kind === 'containers' && name === 'create') {
      containers.set(new URLSearchParams(query).get('name') ?? '', body);
      return reply(201, { Id: 'made' });
    }
    if (kind === 'containers' && name === 'worker') return reply(200, { Id: 'id-of-worker' });
    if (kind === 'containers') {
      if (!containers.has(name)) return missing();
      if (method === 'DELETE') containers.delete(name);
      if (act !== 'exec') return reply(204);
      count += 1;
      const pairs = (body.Env as string[]).map((one) => {
        const cut = one.indexOf('=');
        return [one.slice(0, cut), one.slice(cut + 1)] as const;
      });
      execs.set(`e${count}`, { argv: body.Cmd as string[], env: Object.fromEntries(pairs), code: null });
      return reply(201, { Id: `e${count}` });
    }
    const exec = execs.get(name);
    if (exec === undefined) return missing();
    if (act === 'json') return reply(200, { ExitCode: exec.code });
    response.writeHead(200, { 'content-type': 'application/vnd.docker.raw-stream' });
    response.flushHeaders();
    const end = await answer(exec);
    if (end === null) return undefined;
    exec.code = end.code;
    // In pieces that do not keep to the frames.
    const all = Buffer.concat([frame(1, end.out ?? ''), frame(2, end.err ?? '')]);
    response.write(all.subarray(0, 11));
    await new Promise((resolve) => setImmediate(resolve));
    return response.end(all.subarray(11));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const at = server.address();
  const port = typeof at === 'object' && at !== null ? at.port : 0;
  return {
    host: `tcp://127.0.0.1:${port}`,
    calls,
    containers,
    networks,
    answers: (next: Answer) => {
      answer = next;
    },
    /** Every call that begins so is answered with this, until it is taken back. */
    fails: (start: string, status = 500, body = '{"message":"it does not work"}') => {
      failing.set(start, { status, body });
    },
    works: () => failing.clear(),
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
