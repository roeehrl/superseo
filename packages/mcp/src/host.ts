/**
 * What the tools need from the program that serves them. The library reaches nothing else: no database, no
 * network and no clock of its own. The API makes one host for each request, bound to its caller.
 */
import type { LoginLevel } from '@superseo/api-contract/manifest/access';
import type { Server } from '@superseo/api-contract/ops';
import type { Answer, Clock, IdSource, Refusal } from '@superseo/api-contract/primitives';

export const showingLevels = ['off', 'result', 'checkpoints', 'steps'] as const;
/** How much of its work an agent shows in the person's page. Chapter 01 section 11. */
export type ShowingLevel = (typeof showingLevels)[number];

export interface AnswerSize {
  readonly characters?: number | undefined;
  readonly part?: number | undefined;
}

export interface OperationCall extends AnswerSize {
  readonly operation: string;
  readonly input: Readonly<Record<string, unknown>>;
  /** The full name of the tool, for the call log. */
  readonly tool: string;
  readonly confirm?: boolean | undefined;
  /** Every WRITE and DANGER has one. */
  readonly idempotencyKey?: string | undefined;
  /** Valid W3C `traceparent` from HTTP request header or MCP `_meta.traceparent`. */
  readonly traceContext?: string | undefined;
}

/** One event of the hub: ids, names, dates and counts, never content. */
export interface HubEvent {
  /** The cursor of the next read. */
  readonly number: number;
  /** `record.what_happened`. */
  readonly name: string;
}

export interface HubPage {
  /** The cursor is older than the events that are kept. `events` is then empty. */
  readonly missed: boolean;
  readonly events: readonly HubEvent[];
  readonly cursor: number;
  readonly more: boolean;
}

export interface HubWatch {
  /** Left out: from now on. */
  readonly after?: number | undefined;
  readonly limit?: number | undefined;
  readonly names?: readonly string[] | undefined;
  readonly records?: readonly HubRecord[] | undefined;
  readonly productId?: string | undefined;
  readonly forMs: number;
  readonly signal: AbortSignal;
}

export interface HubRecord {
  readonly kind: string;
  readonly id: string;
}

export interface HubFollow<Value> {
  readonly records: readonly HubRecord[];
  read(): Promise<{ readonly done: boolean; readonly value: Value }>;
  readonly after?: number | undefined;
  readonly forMs: number;
  onLine?(line: string): void;
  readonly signal: AbortSignal;
}

export interface HubFollowed<Value> {
  readonly done: boolean;
  readonly value: Value;
  readonly lines: readonly string[];
  readonly cursor: number;
}

/**
 * The one event hub of the platform, as this caller reads it. The page's stream reads the same rows. It
 * throws a RefusedError when the login has ended, or holds as many calls as it may.
 */
export interface HubReads {
  /** `orgId` names a customer, on the admin server alone. Null: the caller's organization, or the platform. */
  watch(orgId: string | null, request: HubWatch): Promise<HubPage>;
  follow<Value>(request: HubFollow<Value>): Promise<HubFollowed<Value>>;
}

export interface FileFound {
  readonly name: string;
  readonly content_type: string;
  readonly size_bytes: number | null;
  readonly state: string;
  /** It needs the caller's own sign-in. Null while the file is not ready. */
  readonly link: string | null;
}

export interface McpHost {
  readonly server: Server;
  readonly level: LoginLevel;
  /** The origin of this server's app, for links. */
  readonly origin: string;
  readonly clock: Clock;
  readonly ids: IdSource;
  /** Counts a call of a tool, before it runs. Throws the refusal of a login that is over its limit. */
  takeCall(): Promise<void>;
  /** Runs one operation as the caller, through the one pipeline. A refusal is an answer. */
  call(request: OperationCall): Promise<Answer<unknown>>;
  /** Cuts an answer to its size, and says in `part` how to narrow the call. The pipeline's own rule. */
  cut(answer: Answer<unknown>, size: AnswerSize): Answer<unknown>;
  /** Logs a call that ended in the tool itself, before any operation. */
  logTool(row: {
    tool: string;
    outcome: Answer<unknown>['status'] | 'failed';
    refusal?: Refusal;
    durationMs: number;
  }): Promise<void>;
  /** A fault of the platform. The agent is told that something failed, and never what. */
  fault(error: unknown, tool: string): void;
  /** The person's showing level for this app. Undefined when it cannot be read: showing never stops work. */
  showing(): Promise<ShowingLevel | undefined>;
  readonly hub: HubReads;
  /** The bytes behind a link that the platform itself made. Null: not one of its links, or too large. */
  fetchFile(link: string, mostBytes: number): Promise<{ content_type: string; bytes: Uint8Array } | null>;
  /**
   * A file of the platform itself, such as an export of its audit log. The admin server alone has it: its
   * registry has no line for a download. Never a customer's. Throws the refusal of a caller who may not have it.
   */
  platformFile?(id: string): Promise<FileFound | null>;
}
