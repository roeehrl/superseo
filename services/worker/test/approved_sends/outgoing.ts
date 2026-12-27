/** A network as its adapter takes it: the arguments of each call go through the adapter's own schema. */
import { loadConnectors } from '@superseo/connectors';
import { createTestClock } from '@superseo/testing';
import { createFakeFiles } from '@superseo/testing/fakes/files';
import type { Outgoing } from '../../src/approved_sends_jobs/networks.ts';
import type { Picture, TextPayload } from '../../src/approved_sends_jobs/shared.ts';

const connectors = new Map((await loadConnectors()).map((one) => [one.provider, one] as const));
export const files = createFakeFiles({ clock: createTestClock() });

export interface Call {
  readonly method: string;
  readonly args: unknown;
}
export type Said = Readonly<Record<string, unknown>>;

/** Holds the arguments of a call to what the adapter of a provider takes, and answers what the test says. */
export function checkedCalls(provider: string, said: Said) {
  const calls: Call[] = [];
  const connector = connectors.get(provider);
  if (connector === undefined) throw new Error(`${provider} has no adapter`);
  const answerTo = (
    method: string,
    args: unknown,
    operation: { args: { parse(given: unknown): unknown } } | undefined,
  ) => {
    if (operation === undefined) throw new Error(`${provider} has no ${method}`);
    calls.push({ method, args: operation.args.parse(args) });
    const answer = said[method];
    if (answer instanceof Error) throw answer;
    if (answer === undefined) throw new Error(`Nobody expected ${method}`);
    return typeof answer === 'function' ? (answer as (asked: unknown) => unknown)(args) : answer;
  };
  return {
    calls,
    read: async (method: string, args: unknown) => answerTo(method, args, connector.reads[method]),
    write: async (method: string, args: unknown) =>
      connector.writes[method]?.answer.parse(answerTo(method, args, connector.writes[method])),
  };
}

export const payloadOf = (network: string, values: object = {}): TextPayload =>
  ({
    draft_version_id: '00000000-0000-4000-8000-000000000001',
    action: 'post',
    venue: { id: 'v', network, community: null, name: network },
    account: null,
    title: 'A plain editor',
    text: 'An editor that keeps its files on your disk',
    fields: null,
    link: null,
    images: [],
    answers_url: null,
    language: 'en',
    record: null,
    ...values,
  }) as unknown as TextPayload;

export function outgoing(provider: string, said: Said, values: object = {}, more: Partial<Outgoing> = {}) {
  const { calls, read, write } = checkedCalls(provider, said);
  const out: Outgoing = {
    payload: payloadOf(provider, values),
    pictures: [],
    files: files.files,
    is_assisted: true,
    answered: null,
    handle: 'codonic',
    read,
    write,
    ...more,
  };
  return { calls, out };
}

export async function pictureOf(name: string, content_type: string, body: Buffer): Promise<Picture> {
  const key = `test/${name}`;
  await files.files.put({ key, body, content_type });
  return {
    asset_id: `asset-${name}`,
    kind: content_type.startsWith('video/') ? 'demo_recording' : 'screenshot',
    store_size: null,
    name,
    is_ai_made: false,
    width: 100,
    height: 100,
    video_url: null,
    file: { key, name, content_type, size_bytes: body.length },
  };
}
