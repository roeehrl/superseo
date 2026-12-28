/** The few calls of the Docker Engine API that a trial needs (docs.docker.com/reference/api/engine). */
import { type IncomingMessage, request } from 'node:http';
import { StringDecoder } from 'node:string_decoder';

export class DockerError extends Error {
  override name = 'DockerError';
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface Docker {
  /** The parsed answer. An error of the engine is thrown with what it says. */
  call(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    body?: unknown,
    signal?: AbortSignal,
  ): Promise<unknown>;
  /** Brings an image up to date. */
  pull(image: string, signal: AbortSignal): Promise<void>;
  /** Runs a command in a container that runs, and gives each piece it prints to `print`. Its exit code. */
  exec(
    container: string,
    command: { readonly argv: readonly string[]; readonly env: Readonly<Record<string, string>> },
    print: (text: string) => void,
    signal: AbortSignal,
  ): Promise<number>;
}

/** The oldest version of the API that has all of it. The engine serves every one from its own minimum on. */
const version = '/v1.44';

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;
export const at = (value: unknown, ...path: string[]): unknown =>
  path.reduce<unknown>((inner, key) => (isObject(inner) ? inner[key] : undefined), value);

/** `host` is `unix:///var/run/docker.sock` or `tcp://name:2375`, as in `DOCKER_HOST`. */
export function createDocker(host: string): Docker {
  const url = new URL(host);
  if (url.protocol !== 'unix:' && url.protocol !== 'tcp:')
    throw new Error(`No address of an engine: ${host}`);
  const where =
    url.protocol === 'unix:'
      ? { socketPath: url.pathname }
      : { host: url.hostname, port: Number(url.port || 2375) };

  function send(
    method: string,
    path: string,
    body?: unknown,
    signal?: AbortSignal,
  ): Promise<IncomingMessage> {
    const text = body === undefined ? '' : JSON.stringify(body);
    return new Promise((resolve, reject) => {
      const asked = request(
        {
          ...where,
          method,
          path: `${version}${path}`,
          headers: {
            host: 'docker',
            'content-length': Buffer.byteLength(text),
            ...(text === '' ? {} : { 'content-type': 'application/json' }),
          },
          ...(signal === undefined ? {} : { signal }),
        },
        resolve,
      );
      asked.on('error', reject);
      asked.end(text);
    });
  }
  async function textOf(answer: IncomingMessage): Promise<string> {
    const chunks: Buffer[] = [];
    for await (const chunk of answer) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks).toString('utf8');
  }
  async function good(answer: IncomingMessage): Promise<IncomingMessage> {
    const status = answer.statusCode ?? 500;
    if (status < 400) return answer;
    const text = await textOf(answer);
    let message = text;
    try {
      message = String(at(JSON.parse(text), 'message') ?? text);
    } catch {
      // Some errors of a proxy before the engine are plain text.
    }
    throw new DockerError(status, message.trim() || `The engine answered ${status}`);
  }
  async function call(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown, signal?: AbortSignal) {
    const text = await textOf(await good(await send(method, path, body, signal)));
    return text === '' ? null : (JSON.parse(text) as unknown);
  }

  return {
    call,
    async pull(image, signal) {
      const slash = image.lastIndexOf('/');
      const isDigest = image.includes('@');
      const colon = isDigest ? -1 : image.indexOf(':', slash + 1);
      const query = new URLSearchParams(
        colon < 0
          ? { fromImage: image, ...(isDigest ? {} : { tag: 'latest' }) }
          : { fromImage: image.slice(0, colon), tag: image.slice(colon + 1) },
      );
      const text = await textOf(await good(await send('POST', `/images/create?${query}`, undefined, signal)));
      // It answers 200 at once, and says further down what went wrong.
      for (const line of text.split('\n').filter((one) => one.trim() !== '')) {
        const error = at(JSON.parse(line), 'error');
        if (error !== undefined) throw new DockerError(500, String(error));
      }
    },
    async exec(container, { argv, env }, print, signal) {
      const made = await call(
        'POST',
        `/containers/${container}/exec`,
        {
          Cmd: argv,
          Env: Object.entries(env).map(([name, value]) => `${name}=${value}`),
          AttachStdout: true,
          AttachStderr: true,
        },
        signal,
      );
      const id = String(at(made, 'Id'));
      const stream = await good(
        await send('POST', `/exec/${id}/start`, { Detach: false, Tty: false }, signal),
      );
      // Each piece has eight bytes before it: the stream it is of, three empty ones, and its length.
      let rest = Buffer.alloc(0);
      const decoders = new Map<number, StringDecoder>();
      for await (const chunk of stream) {
        rest = Buffer.concat([rest, chunk as Buffer]);
        while (rest.length >= 8) {
          const length = rest.readUInt32BE(4);
          if (rest.length < 8 + length) break;
          const which = rest.readUInt8(0);
          const decoder = decoders.get(which) ?? new StringDecoder('utf8');
          decoders.set(which, decoder);
          print(decoder.write(rest.subarray(8, 8 + length)));
          rest = rest.subarray(8 + length);
        }
      }
      const code = at(await call('GET', `/exec/${id}/json`, undefined, signal), 'ExitCode');
      return typeof code === 'number' ? code : -1;
    },
  };
}
