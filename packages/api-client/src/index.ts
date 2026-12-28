/**
 * The client of the API, typed by the contracts of @superseo/api-contract. Chapter 20 section 2.
 *
 *   const api = createApiClient({ server: 'main', baseUrl: 'https://api.superseo.app' });
 *   const answer = await api.call('settings.get', {});
 *   if (answer.status === 'ok') answer.data.approver_rule;
 *
 * Every answer is the envelope, a refusal too. It throws an ApiFault only when there is no envelope: the
 * server failed, or could not be reached.
 */
import {
  backgroundHeader,
  type CallBody,
  encodeQuery,
  operationPath,
} from '@superseo/api-contract/ops/address';
import { adminReads, mainReads } from '@superseo/api-contract/ops/reads.generated';
import type { AdminAnswer, AdminInput, MainAnswer, MainInput } from '@superseo/api-contract/ops/typed';
import type { Answer } from '@superseo/api-contract/primitives';
import type { AdminOperationName, MainOperationName } from '@superseo/api-contract/registry';

export interface CallOptions {
  /** A DANGER operation without it answers `needs_confirm`, and does nothing. */
  readonly confirm?: boolean | undefined;
  /**
   * One key for one act: the same key again gets the first answer back. Give the key of the first try when
   * a person tries again after a fault, and when they confirm. A new one is made without it.
   */
  readonly idempotencyKey?: string | undefined;
  readonly signal?: AbortSignal | undefined;
  /**
   * True when the person did not cause the call: a reading again after an event, or what a screen reads that
   * an agent opened. Every such call says so, because an agent never keeps the person's session alive.
   */
  readonly background?: boolean | undefined;
}

export interface ApiClientOptions<Server extends 'main' | 'admin'> {
  readonly server: Server;
  /** The origin of the API, with no slash at the end. */
  readonly baseUrl: string;
  /** The phone's session, or a script's token. A page leaves it out: the browser sends its cookie. */
  readonly bearer?: (() => string | null | Promise<string | null>) | undefined;
  /** The "View as" session that is open in the admin app. */
  readonly supportSession?: (() => string | null) | undefined;
  readonly fetch?: typeof fetch | undefined;
  readonly newKey?: (() => string) | undefined;
}

export interface MainClient {
  call<Name extends MainOperationName>(
    name: Name,
    input: MainInput<Name>,
    options?: CallOptions,
  ): Promise<MainAnswer<Name>>;
}

export interface AdminClient {
  call<Name extends AdminOperationName>(
    name: Name,
    input: AdminInput<Name>,
    options?: CallOptions,
  ): Promise<AdminAnswer<Name>>;
}

export class ApiFault extends Error {
  /** The HTTP status, or null when nothing came back. */
  readonly status: number | null;
  readonly requestId: string | null;

  constructor(operation: string, status: number | null, requestId: string | null, cause?: unknown) {
    super(`${operation} got no answer${status === null ? '' : ` (${status})`}`, { cause });
    this.name = 'ApiFault';
    this.status = status;
    this.requestId = requestId;
  }
}

const statuses: readonly unknown[] = ['ok', 'released', 'needs_confirm', 'pending_approval', 'refused'];
const isAnswer = (body: unknown): body is Answer<unknown> =>
  typeof body === 'object' && body !== null && 'status' in body && statuses.includes(body.status);

export function createApiClient(options: ApiClientOptions<'main'>): MainClient;
export function createApiClient(options: ApiClientOptions<'admin'>): AdminClient;
export function createApiClient(options: ApiClientOptions<'main' | 'admin'>): MainClient | AdminClient {
  const reads = options.server === 'main' ? mainReads : adminReads;
  const send = options.fetch ?? globalThis.fetch.bind(globalThis);
  const newKey = options.newKey ?? (() => globalThis.crypto.randomUUID());

  async function call(
    name: string,
    input: Readonly<Record<string, unknown>>,
    more: CallOptions = {},
  ): Promise<Answer<unknown>> {
    const [group = '', verb = ''] = name.split('.');
    const address = `${options.baseUrl}${operationPath({ group, verb })}`;
    const headers: Record<string, string> = { accept: 'application/json', 'x-superseo-app': '1' };
    const bearer = await options.bearer?.();
    if (bearer) headers.authorization = `Bearer ${bearer}`;
    const support = options.supportSession?.();
    if (support) headers['x-superseo-support-session'] = support;
    if (more.background === true) headers[backgroundHeader] = '1';
    const shared = {
      headers,
      credentials: options.bearer === undefined ? 'include' : 'omit',
      ...(more.signal === undefined ? {} : { signal: more.signal }),
    } as const;

    let response: Response;
    try {
      if (reads.has(name)) {
        const query = encodeQuery(input);
        response = await send(query === '' ? address : `${address}?${query}`, { ...shared, method: 'GET' });
      } else {
        const body: CallBody = {
          input,
          idempotency_key: more.idempotencyKey ?? newKey(),
          ...(more.confirm === undefined ? {} : { confirm: more.confirm }),
        };
        headers['content-type'] = 'application/json';
        response = await send(address, { ...shared, method: 'POST', body: JSON.stringify(body) });
      }
    } catch (error) {
      if (more.signal?.aborted) throw error;
      throw new ApiFault(name, null, null, error);
    }
    const body: unknown = await response.json().catch(() => null);
    if (isAnswer(body)) return body;
    throw new ApiFault(name, response.status, response.headers.get('x-request-id'));
  }

  return { call } as MainClient | AdminClient;
}
