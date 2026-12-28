/** What a tool is, and what it works with. */
import type { ToolAnnotations } from '@modelcontextprotocol/server';
import type { LoginLevel } from '@superseo/api-contract/manifest/access';
import { codingAgentRates } from '@superseo/api-contract/manifest/guardrails';
import type { AdminInput, MainInput, Server } from '@superseo/api-contract/ops';
import type { Answer, Refusal } from '@superseo/api-contract/primitives';
import type { AdminOperationName, MainOperationName } from '@superseo/api-contract/registry';
import { z } from 'zod';
import type { ToolResult } from './answers.ts';
import type { AnswerSize, McpHost } from './host.ts';

/** What the tool tells a client about itself: `read` is read-only, `act` is destructive (D32). */
export type ToolEffect = 'read' | 'write' | 'act';

/** A call tool runs every line of its effect. Any other tool names each operation that it uses. */
export type UsedOperations = readonly string[] | { readonly every: 'READ' | 'WRITE' | 'DANGER' };

/** The operations that a tool names. Null: a call tool, which runs every line of its effect. */
export const namedOperations = (tool: Pick<Tool, 'operations'>): readonly string[] | null =>
  Array.isArray(tool.operations) ? (tool.operations as readonly string[]) : null;

export interface CallOptions extends AnswerSize {
  readonly confirm?: boolean | undefined;
  /** Added to the key of the tool's call, for each further operation of one tool. */
  readonly step?: string;
}

/** The tools that one login is shown. */
export interface ToolSet {
  readonly level: LoginLevel;
  /**
   * The set for a public directory of connectors: without what acts inside someone else's web app through the
   * browser. Chapter 01 section 6.
   */
  readonly directory?: boolean;
}

export interface ToolRun {
  readonly host: McpHost;
  /** With its prefix. */
  readonly tool: string;
  /** Another tool of the same server, with its prefix: `named('wait')`. */
  named(tool: string): string;
  readonly set: ToolSet;
  /** The tools of that set. */
  readonly listed: readonly Tool[];
  readonly signal: AbortSignal;
  readonly size: AnswerSize;
  /** Tells a client that asked for progress what happens meanwhile. */
  progress(message: string): Promise<void>;
  main<Name extends MainOperationName>(
    name: Name,
    input: MainInput<Name>,
    options?: CallOptions,
  ): Promise<Answer<unknown>>;
  admin<Name extends AdminOperationName>(
    name: Name,
    input: AdminInput<Name>,
    options?: CallOptions,
  ): Promise<Answer<unknown>>;
  /** For an operation that the agent named. */
  call(
    name: string,
    input: Readonly<Record<string, unknown>>,
    options?: CallOptions,
  ): Promise<Answer<unknown>>;
}

export interface Tool {
  /** Without the prefix of its server. */
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly effect: ToolEffect;
  /** Whether it can reach what is outside SuperSEO, such as a site, a mailbox or a store. */
  readonly outward: boolean;
  readonly operations: UsedOperations;
  readonly input: z.ZodObject;
  run(run: ToolRun, input: never): Promise<ToolResult>;
  /**
   * The answer of a tool that never stops the work, for a call that was refused or that failed inside. Null
   * is a fault, which is logged. Left out or undefined, a refusal is a refusal and a fault is an error.
   */
  notRun?(host: McpHost, input: unknown, refusal: Refusal | null): ToolResult | undefined;
}

export function defineTool<const Name extends string, Input extends z.ZodObject>(
  tool: Omit<Tool, 'input' | 'run' | 'name'> & {
    readonly name: Name;
    readonly input: Input;
    run(run: ToolRun, input: z.output<Input>): Promise<ToolResult>;
  },
): Tool & { readonly name: Name } {
  return tool as Tool & { readonly name: Name };
}

export const annotationsOf = (tool: Tool): ToolAnnotations => ({
  title: tool.title,
  readOnlyHint: tool.effect === 'read',
  destructiveHint: tool.effect === 'act',
  // A changing call acts once for one key, and a client may leave the key out.
  idempotentHint: tool.effect === 'read',
  openWorldHint: tool.outward,
});

/** The lowest level that is shown the tool. The admin server has no Operate. */
export const levelOf = (tool: Tool, server: Server): LoginLevel =>
  tool.effect === 'read' ? 'read_only' : server === 'admin' ? 'administer' : 'operate';

export const sizeFields = {
  characters: z
    .int()
    .min(1000)
    .max(codingAgentRates.answer_characters_most)
    .optional()
    .describe(
      `The longest answer to return, in characters. ${codingAgentRates.answer_characters_default} when left out, ${codingAgentRates.answer_characters_most} at most.`,
    ),
  part: z
    .int()
    .min(1)
    .optional()
    .describe('Which part of an answer that was cut. The answer says in "part" how many there are.'),
};

export const keyField = {
  idempotency_key: z
    .string()
    .min(8)
    .max(150)
    .optional()
    .describe('Your own key for this one act. Send the same key when you repeat a call: it then acts once.'),
};

type Given<Fields> = {
  [Name in keyof Fields as undefined extends Fields[Name] ? never : Name]: Fields[Name];
} & {
  [Name in keyof Fields as undefined extends Fields[Name] ? Name : never]?: Exclude<Fields[Name], undefined>;
};

/** The fields that were given, without those that were left out. */
export const given = <Fields extends Readonly<Record<string, unknown>>>(fields: Fields): Given<Fields> =>
  Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as Given<Fields>;
