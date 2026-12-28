/** Layer 1, on both servers: the catalog, and the three call tools split by effect (D32). */
import { nearestPath, refuse, type Server } from '@superseo/api-contract/ops';
import type { Answer } from '@superseo/api-contract/primitives';
import type { OperationEntry } from '@superseo/api-contract/registry';
import { z } from 'zod';
import { levelTooLow, noSuchOperation, ok, refusedWith, type ToolResult } from '../answers.ts';
import { callToolOf, levelMissing, nearestOperations, operationOf } from '../catalog.ts';
import { dataOf } from '../compose.ts';
import { listAt } from '../read.ts';
import {
  defineTool,
  given,
  keyField,
  namedOperations,
  sizeFields,
  type Tool,
  type ToolRun,
} from '../tool.ts';

const operationName = z
  .string()
  .min(1)
  .max(100)
  .describe('The name of the operation, such as "product.list". The operations tool finds it.');
const operationInput = z
  .record(z.string(), z.unknown())
  .default({})
  .describe('The input of the operation, by its exact schema. The operations tool returns the schema.');
const orgField = {
  org_id: z
    .uuid()
    .optional()
    .describe(
      'The customer that the operation is about. Give it for every operation that touches one customer.',
    ),
};
const confirmField = {
  confirm: z
    .boolean()
    .default(false)
    .describe(
      'True only after the person said yes to this act. Without it an operation with the release "confirm" does nothing, and the answer says what would happen and what it would cost.',
    ),
};

interface CallInput {
  readonly operation: string;
  readonly input: Record<string, unknown>;
  readonly org_id?: string | undefined;
  readonly confirm?: boolean;
}

/** A call through the wrong tool is stopped here, because the mark on this tool would be untrue for it. */
function check(run: ToolRun, tool: 'read' | 'write' | 'act', name: string): ToolResult | OperationEntry {
  const { server, level } = run.host;
  const entry = operationOf(server, name);
  if (entry === undefined) return { answer: noSuchOperation(server, name, run.named('operations')) };
  const right = callToolOf(entry);
  // A `never` line goes to the pipeline, which refuses it with its screen and logs it.
  if (right === tool || entry.agents === 'never') return entry;
  if (right === 'act' && run.set.directory === true) {
    return { answer: notHere(run, entry) };
  }
  const needed = levelMissing(entry, server, level);
  if (needed !== undefined) return { answer: levelTooLow(needed) };
  return {
    answer: refusedWith({
      reason: 'invalid',
      field: 'operation',
      next: {
        text: `${name} is a ${entry.effect} operation. Call it with ${run.named(right)}.`,
        operation: name,
      },
    }),
  };
}

/** A line that the set for a public directory cannot run: which tool asks for it, or where a person does it. */
function notHere(run: ToolRun, { name, screen }: OperationEntry): Answer<never> {
  const { server, origin } = run.host;
  const asks = run.listed.find((other) => namedOperations(other)?.includes(name));
  if (asks !== undefined) {
    return refusedWith(
      refuse.invalid('operation', `${name} is a DANGER operation. Ask for it with ${run.named(asks.name)}.`),
    );
  }
  const path = nearestPath(server, screen);
  return refusedWith(
    refuse.never({
      text: `This connector runs no DANGER operation, and ${name} is one. The person does it in the app, on ${screen}.`,
      screen,
      link: new URL(path ?? '/', origin).href,
    }),
  );
}

const callWith =
  (tool: 'read' | 'write' | 'act') =>
  async (run: ToolRun, input: CallInput): Promise<ToolResult> => {
    const checked = check(run, tool, input.operation);
    if ('answer' in checked) return checked;
    const answer = await run.call(
      checked.name,
      { ...input.input, ...(input.org_id === undefined ? {} : { org_id: input.org_id }) },
      { ...run.size, confirm: input.confirm },
    );
    return { answer, cut: true };
  };

export function callTools(server: Server): readonly Tool[] {
  const admin = server === 'admin';
  const org = admin ? orgField : {};
  const about = admin ? ' Give "org_id" when it touches one customer.' : '';
  return [
    defineTool({
      name: 'operations',
      title: 'Find an operation',
      effect: 'read',
      outward: false,
      operations: ['mcp.operation_list', 'mcp.operation_get'],
      description:
        'Finds what this server can do. With "operation" it returns that one operation with its exact input schema. With "words" or "group" it lists operations: name, effect, release, the role each needs and one sentence. Only what your level reaches is listed.',
      input: z.strictObject({
        operation: z
          .string()
          .max(100)
          .optional()
          .describe('One operation by its name, such as "draft.save". Returns its exact input schema.'),
        group: z.string().max(60).optional().describe('One group, such as "draft" or "run".'),
        words: z.string().max(200).optional().describe('Words to look for in the names and the sentences.'),
        limit: z.int().min(1).max(200).optional().describe('How many to list. 50 when left out.'),
        cursor: z.string().max(500).optional().describe('"next_cursor" of the answer before.'),
        ...sizeFields,
      }),
      async run(run, { operation, group, words, limit, cursor }) {
        if (operation !== undefined) {
          if (operationOf(server, operation) === undefined) {
            return { answer: noSuchOperation(server, operation, run.tool) };
          }
          const asked = { name: operation };
          return {
            answer: admin
              ? await run.admin('mcp.operation_get', asked, run.size)
              : await run.main('mcp.operation_get', asked, run.size),
            cut: true,
          };
        }
        const asked = given({ group, words, limit, cursor });
        const answer = admin
          ? await run.admin('mcp.operation_list', asked, run.size)
          : await run.main('mcp.operation_list', asked, run.size);
        if (words === undefined || listAt(dataOf(answer), 'items')?.length !== 0)
          return { answer, cut: true };
        return { answer: ok({ items: [], closest: nearestOperations(server, words) }) };
      },
    }),
    defineTool({
      name: 'read',
      title: 'Read',
      effect: 'read',
      outward: true,
      operations: { every: 'READ' },
      description: `Runs one READ operation by its name. It changes nothing.${about}`,
      input: z.strictObject({ operation: operationName, input: operationInput, ...org, ...sizeFields }),
      run: callWith('read'),
    }),
    defineTool({
      name: 'write',
      title: 'Change',
      effect: 'write',
      outward: true,
      operations: { every: 'WRITE' },
      description: `Runs one WRITE operation by its name. It changes a record or starts work, and nothing leaves in anyone's name.${about} When the answer holds the id of a run or a job, ${admin ? 'the wait tool' : 'superseo_wait'} follows it.`,
      input: z.strictObject({
        operation: operationName,
        input: operationInput,
        ...org,
        ...keyField,
        ...sizeFields,
      }),
      run: callWith('write'),
    }),
    defineTool({
      name: 'act',
      title: 'Act, with a confirmation',
      effect: 'act',
      outward: true,
      operations: { every: 'DANGER' },
      description: `Runs one DANGER operation by its name: something that is hard to undo, costs money or leaves in a person's name.${about} One with the release "confirm" does nothing without "confirm": true: call it without it first, tell the person what the answer says would happen and what it costs, and confirm only after their yes. ${
        admin
          ? 'One with the release "person" is asked for at once: it answers "pending_approval" and waits in the admin app for the platform owner.'
          : 'One with the release "person" is asked for at once: it answers "pending_approval" with the link where a person decides, or "released" when an active standing approval covers it.'
      }`,
      input: z.strictObject({
        operation: operationName,
        input: operationInput,
        ...org,
        ...confirmField,
        ...keyField,
        ...sizeFields,
      }),
      run: callWith('act'),
    }),
  ];
}
