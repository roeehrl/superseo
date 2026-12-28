/** The contracts of every operation: chapter 26 sections 3 and 4. */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { findBreaking } from '../scripts/breaking.ts';
import {
  readIndex,
  readsFile,
  renderIndex,
  renderReads,
  serverNames,
  servers,
} from '../scripts/generate-ops.ts';
import { committedGroups, envelopeFile, readPart } from '../scripts/openapi-files.ts';
import { contractsOf, openApiComponents, openApiPart } from '../src/openapi.ts';
import {
  type AnyContract,
  decodeQuery,
  encodeQuery,
  isBuiltContract,
  isTextField,
  type OperationContract,
  type Server,
  screenOf,
  shownOnce,
  unwrapped,
  walkSchema,
} from '../src/ops/index.ts';
import type { OperationEntry } from '../src/registry/index.ts';

interface Line {
  server: Server;
  entry: OperationEntry;
  contract: AnyContract;
}
const lines: Line[] = [];
for (const server of serverNames) {
  for (const { name } of servers[server].groups) {
    const { operations } = await contractsOf(server, name);
    for (const entry of servers[server].operations) {
      if (entry.group !== name) continue;
      const contract = operations[entry.name];
      if (contract === undefined) throw new Error(`${entry.name} is in no contract file`);
      lines.push({ server, entry, contract });
    }
  }
}
const built = lines.filter((line): line is Line & { contract: OperationContract } =>
  isBuiltContract(line.contract),
);
const each = built.map((line) => [`${line.server} ${line.entry.name}`, line] as const);

/** The groups whose answers can hold the platform's own material: chapter 20 section 1. */
const withMaterial = new Set(['instruction', 'knowledge', 'lesson', 'run', 'agent', 'chat']);
/** The operations that show a new secret one time: chapter 24 sections 5, 9 and 10. */
const showsOnce = new Set([
  'mcp.token_create',
  'runner.enroll_start',
  'event.webhook_save',
  // Whoever has the address is on the customer's page at the payment provider.
  'billing.portal_open',
  // Whoever has the address can write the file until it ends: chapter 24 sections 2 and 9.
  'file.upload_start',
  // What a page shows is kept nowhere: chapter 02 section 4.
  'gui.intent_send',
]);

describe('the files of the contracts', () => {
  it.each(serverNames)('the index of %s matches the registry', (server) => {
    const run = 'run: pnpm --filter @superseo/api-contract generate:ops';
    expect(readIndex(server), run).toBe(renderIndex(server));
    expect(readFileSync(readsFile, 'utf8'), run).toBe(renderReads());
  });

  it('declares every line of both registries', () => {
    expect(lines).toHaveLength(servers.main.operations.length + servers.admin.operations.length);
  });
});

describe('the committed description of the API', () => {
  const groups = serverNames.flatMap((server) =>
    servers[server].groups.map((group) => [server, group.name] as const),
  );
  it.each(groups)('%s %s is as it was committed', async (server, group) => {
    const part = await openApiPart(server, group);
    const committed = readPart(server, group);
    const expected = Object.keys(part.paths).length === 0 ? undefined : JSON.parse(JSON.stringify(part));
    expect(
      committed === undefined ? undefined : JSON.parse(committed),
      `run: pnpm --filter @superseo/api-contract generate:openapi ${group}`,
    ).toEqual(expected);
  });

  it('has no other files, and the envelope', () => {
    for (const server of serverNames) {
      const known = servers[server].groups.map((group) => group.name as string);
      expect(committedGroups(server).filter((group) => !known.includes(group))).toEqual([]);
    }
    expect(existsSync(envelopeFile)).toBe(true);
    expect(JSON.parse(readFileSync(envelopeFile, 'utf8'))).toEqual(
      JSON.parse(JSON.stringify(openApiComponents)),
    );
  });
});

describe.each(each)('%s', (_name, { server, entry, contract }) => {
  it('refuses a field it does not know', () => {
    expect((contract.input as z.ZodObject)._zod.def.catchall?._zod.def.type, 'use z.strictObject').toBe(
      'never',
    );
  });

  it('has a query that can be written and read back', () => {
    if (entry.effect !== 'READ') return;
    for (const [name, field] of Object.entries(contract.input.shape)) {
      const { def } = (unwrapped(field) as z.core.$ZodTypes)._zod;
      if (def.type !== 'union') continue;
      const texts = def.options.filter((option) => isTextField(option));
      expect(
        texts.length === 0 || texts.length === def.options.length,
        `${name} is text and something else`,
      ).toBe(true);
    }
  });

  it('answers no secret, and shows one once only where the design says so', () => {
    walkSchema(contract.output, ({ tag, path }) => {
      expect(tag?.kind, `${path.join('.')} is marked secret()`).not.toBe('secret');
      if (tag?.kind === 'shown_once') expect(showsOnce).toContain(entry.name);
    });
    walkSchema(contract.input, ({ tag, path }) => {
      expect([undefined, 'secret'], path.join('.')).toContain(tag?.kind);
    });
  });

  it('names any outside-text output field outside', () => {
    walkSchema(contract.output, ({ def, path, tag }) => {
      const fieldName = path.findLast((segment) => segment !== '[]');
      if ((tag as { kind?: string } | undefined)?.kind === 'outside') {
        expect(fieldName, `${path.join('.')} is tagged outside`).toBe('outside');
      }
      if (def.type !== 'object') return;
      const keys = Object.keys(def.shape);
      const carriesOutsideText =
        keys.includes('from') &&
        keys.includes('source') &&
        keys.includes('read_at') &&
        (keys.includes('text') || keys.includes('quote'));
      if (carriesOutsideText) {
        expect(fieldName, `${path.join('.')} carries outside text`).toBe('outside');
      }
    });
  });

  it("names the subject of the platform's own material", () => {
    const marked = new Set<string>();
    walkSchema(contract.output, ({ tag }) => {
      if (tag?.kind !== 'material') return;
      const { subject } = tag.rule;
      for (const key of typeof subject === 'string' ? [subject] : subject) marked.add(key);
    });
    expect([...marked].sort()).toEqual([...(contract.subjects ?? [])].sort());
    if (marked.size > 0) expect(withMaterial).toContain(entry.group);
  });

  it('shows a screen that is there, with parameters that it has', () => {
    for (const target of [contract.show?.while, contract.show?.result]) {
      if (target === undefined) continue;
      const screen = screenOf(server, target.screen);
      expect(screen, target.screen).toBeDefined();
      for (const [name, from] of Object.entries(target.params ?? {})) {
        expect(screen?.params.map((param) => param.name)).toContain(name);
        const [root, field] = from.split('.');
        if (root === 'input') expect(Object.keys(contract.input.shape)).toContain(field);
      }
    }
  });
});

describe('an address', () => {
  const input = z.strictObject({
    text: z.string().optional(),
    amount: z.int().optional(),
    on: z.boolean().optional(),
    states: z.array(z.enum(['a', 'b'])).optional(),
  });
  it.each([
    { text: '5' },
    { text: 'true & "more"', amount: 5, on: false, states: ['a', 'b'] },
    { states: [] },
    {},
  ])('carries %j', (value) => {
    const query = Object.fromEntries(new URLSearchParams(encodeQuery(value)));
    expect(input.parse(decodeQuery(input, query))).toEqual(value);
  });
});

describe('a value that is shown once', () => {
  it('may be missing, as it is in a repeated answer', () => {
    const output = z.strictObject({ token: shownOnce(z.string()) });
    expect(output.safeParse({}).success).toBe(true);
  });
});

describe('a breaking change', () => {
  const line = (input: object, data: object, required: string[] = []) => ({
    '/v1/a/b': {
      post: {
        operationId: 'a.b',
        'x-effect': 'WRITE',
        requestBody: {
          content: { 'application/json': { schema: { type: 'object', properties: input, required } } },
        },
        responses: {
          default: {
            content: {
              'application/json': {
                schema: {
                  oneOf: [
                    {
                      type: 'object',
                      properties: {
                        status: { type: 'string', const: 'ok' },
                        data: { type: 'object', properties: data },
                      },
                    },
                    { $ref: '#/components/schemas/AnswerRefused' },
                  ],
                },
              },
            },
          },
        },
      },
    },
  });
  const text = { type: 'string' };
  const state = (...values: string[]) => ({ type: 'string', enum: values });
  const before = line({ name: text, state: state('a', 'b') }, { id: text, state: state('x') });

  it.each([
    ['nothing changed', before, []],
    [
      'a field is new',
      line({ name: text, state: state('a', 'b', 'c'), more: text }, { id: text, state: state('x'), n: text }),
      [],
    ],
    ['the operation is gone', {}, ['the operation is gone']],
    [
      'an answer lost a field',
      line({ name: text, state: state('a', 'b') }, { state: state('x') }),
      ['id: the field is gone'],
    ],
    [
      'an input is required',
      line({ name: text, state: state('a', 'b') }, { id: text, state: state('x') }, ['name']),
      ['became required'],
    ],
    [
      'an input takes less',
      line({ name: text, state: state('a') }, { id: text, state: state('x') }),
      ['no longer takes "b"'],
    ],
    [
      'an answer says more',
      line({ name: text, state: state('a', 'b') }, { id: text, state: state('x', 'y') }),
      ['a new value "y"'],
    ],
    [
      'a type changed',
      line({ name: { type: 'integer' }, state: state('a', 'b') }, { id: text, state: state('x') }),
      ['the type was'],
    ],
  ])('%s', (_name, after, expected) => {
    const found = findBreaking(before, after);
    expect(found).toHaveLength(expected.length);
    for (const [index, words] of expected.entries()) expect(found[index]).toContain(words);
  });
});
