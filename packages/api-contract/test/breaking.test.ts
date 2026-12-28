/** Regression tests for breaking-change detection on OpenAPI schemas and unions. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { findBreaking, findBreakingEnvelope } from '../scripts/breaking.ts';
import { committedGroups, envelopeFile, readPart, type ServerName } from '../scripts/openapi-files.ts';

type Json = Readonly<Record<string, unknown>>;

const loadPaths = (server: ServerName): Json => {
  const paths: Record<string, unknown> = {};
  for (const group of committedGroups(server)) {
    const text = readPart(server, group);
    if (text === undefined) continue;
    Object.assign(paths, (JSON.parse(text) as { paths: Json }).paths);
  }
  return paths;
};

const reverseUnions = (node: unknown): unknown => {
  if (Array.isArray(node)) return node.map(reverseUnions);
  if (typeof node !== 'object' || node === null) return node;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    out[key] =
      (key === 'anyOf' || key === 'oneOf') && Array.isArray(value)
        ? [...value].reverse().map(reverseUnions)
        : reverseUnions(value);
  }
  return out;
};

const operation = (input: Json, output: Json, required: string[] = []): Json => ({
  '/v1/sample/op': {
    post: {
      operationId: 'sample.op',
      'x-effect': 'WRITE',
      requestBody: {
        content: {
          'application/json': { schema: { type: 'object', properties: input, required } },
        },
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
                      data: output,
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

const ok = { type: 'object', properties: { id: { type: 'string' } } };

describe('breaking-change reflexivity', () => {
  it.each(['main', 'admin'] as const)('reports no changes for identical %s OpenAPI specs', (server) => {
    const paths = loadPaths(server);
    expect(findBreaking(paths, paths)).toEqual([]);
    expect(findBreaking(paths, JSON.parse(JSON.stringify(paths)) as Json)).toEqual([]);
    expect(findBreaking(paths, reverseUnions(paths) as Json)).toEqual([]);
  });

  it('reports no changes for identical envelope schemas', () => {
    const envelope = JSON.parse(readFileSync(envelopeFile, 'utf8')) as Json;
    expect(findBreakingEnvelope(envelope, envelope)).toEqual([]);
  });

  it('handles colliding union shapes identically', () => {
    const spec = operation(
      {
        agent_type: {
          anyOf: [
            { type: 'string', enum: ['orchestrator', 'drafter'] },
            { type: 'string', const: 'custom' },
          ],
        },
        store: { anyOf: [{ type: 'string' }, { type: 'string', const: 'none' }] },
        window: {
          anyOf: [
            { type: 'string', enum: ['28d', '6w'] },
            { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
          ],
        },
        days: {
          anyOf: [
            { type: 'number', const: 7 },
            { type: 'number', const: 28 },
            { type: 'number', const: 90 },
          ],
        },
        literal_vs_string: {
          anyOf: [
            { type: 'string', const: 'true' },
            { type: 'boolean', const: true },
            { type: 'string', const: '7' },
            { type: 'number', const: 7 },
          ],
        },
        nullable: { anyOf: [{ type: 'string' }, { type: 'null' }] },
        duplicate: {
          anyOf: [
            { type: 'object', properties: { a: { type: 'string' } } },
            { type: 'object', properties: { a: { type: 'string' } } },
          ],
        },
      },
      {
        type: 'object',
        properties: {
          caught_by: {
            anyOf: [
              { type: 'string', enum: ['new_person', 'paid_collection'] },
              { type: 'string', enum: ['paid_collection', 'outbound_release'] },
            ],
          },
          graders: {
            anyOf: [
              {
                oneOf: [
                  {
                    type: 'object',
                    properties: {
                      kind: { type: 'string', const: 'code' },
                      check: { type: 'string', const: 'equals' },
                      value: { type: 'string' },
                    },
                  },
                  {
                    type: 'object',
                    properties: {
                      kind: { type: 'string', const: 'code' },
                      check: { type: 'string', const: 'named' },
                      name: { type: 'string' },
                    },
                  },
                ],
              },
              { type: 'object', properties: { kind: { type: 'string', const: 'judge' } } },
            ],
          },
        },
      },
    );
    expect(findBreaking(spec, spec)).toEqual([]);
    expect(findBreaking(spec, reverseUnions(spec) as Json)).toEqual([]);
  });

  it('ignores object property order inside identical union branches', () => {
    const before = operation(
      {
        filter: { anyOf: [{ type: 'object', properties: { a: { type: 'string' }, b: { type: 'number' } } }] },
      },
      ok,
    );
    const after = operation(
      {
        filter: { anyOf: [{ properties: { b: { type: 'number' }, a: { type: 'string' } }, type: 'object' }] },
      },
      ok,
    );
    expect(findBreaking(before, after)).toEqual([]);
  });
});

describe('breaking-change detection on unions and schemas', () => {
  it('catches removed enum values and removed const branches in enum + const unions', () => {
    const union = (...branches: Json[]) => operation({ agent_type: { anyOf: branches } }, ok);
    const before = union(
      { type: 'string', enum: ['orchestrator', 'drafter'] },
      { type: 'string', const: 'custom' },
    );

    expect(
      findBreaking(
        before,
        union({ type: 'string', enum: ['orchestrator'] }, { type: 'string', const: 'custom' }),
      ),
    ).toEqual(['sample.op body.agent_type(string:enum): it no longer takes "drafter"']);

    expect(findBreaking(before, union({ type: 'string', enum: ['orchestrator', 'drafter'] }))).toEqual([
      'sample.op body.agent_type: string=custom is gone',
    ]);

    expect(
      findBreaking(
        before,
        union(
          { type: 'string', enum: ['orchestrator', 'drafter', 'analyst'] },
          { type: 'string', const: 'custom' },
          { type: 'string', const: 'other' },
        ),
      ),
    ).toEqual([]);
  });

  it('catches removed number const branches and added output const branches', () => {
    const daysInput = (...values: number[]) =>
      operation({ days: { anyOf: values.map((value) => ({ type: 'number', const: value })) } }, ok);
    expect(findBreaking(daysInput(7, 28, 90), daysInput(7, 90))).toEqual([
      'sample.op body.days: number=28 is gone',
    ]);
    expect(findBreaking(daysInput(7, 28), daysInput(7, 28, 90))).toEqual([]);

    const daysOutput = (...values: number[]) =>
      operation(
        {},
        {
          type: 'object',
          properties: { days: { anyOf: values.map((value) => ({ type: 'number', const: value })) } },
        },
      );
    expect(findBreaking(daysOutput(7, 28), daysOutput(7, 28, 90))).toEqual([
      'sample.op answer(status=ok).data.days: it can answer number=90',
    ]);
  });

  it('tracks overlapping enum branches without cross-branch false positives', () => {
    const before = operation(
      {},
      {
        type: 'object',
        properties: {
          caught_by: {
            anyOf: [
              { type: 'string', enum: ['new_person', 'paid_collection'] },
              { type: 'string', enum: ['paid_collection', 'outbound_release'] },
            ],
          },
        },
      },
    );
    const after = operation(
      {},
      {
        type: 'object',
        properties: {
          caught_by: {
            anyOf: [
              { type: 'string', enum: ['paid_collection', 'outbound_release'] },
              { type: 'string', enum: ['new_person', 'paid_collection', 'spend_over'] },
            ],
          },
        },
      },
    );
    expect(findBreaking(before, after)).toEqual([
      'sample.op answer(status=ok).data.caught_by(string:enum): it answers a new value "spend_over"',
    ]);
  });

  it('pinpoints changes inside discriminated unions sharing kind=code', () => {
    const code = (check: string, extra: Json) => ({
      type: 'object',
      properties: {
        kind: { type: 'string', const: 'code' },
        check: { type: 'string', const: check },
        ...extra,
      },
    });
    const wrap = (branches: Json[]) =>
      operation(
        {},
        {
          type: 'object',
          properties: {
            graders: {
              anyOf: [
                { oneOf: branches },
                { type: 'object', properties: { kind: { type: 'string', const: 'judge' } } },
              ],
            },
          },
        },
      );
    const equals = code('equals', { path: { type: 'string' }, value: {} });
    const named = code('named', { name: { type: 'string' } });
    const before = wrap([equals, named]);

    expect(findBreaking(before, wrap([code('equals', { path: { type: 'string' } }), named]))).toEqual([
      'sample.op answer(status=ok).data.graders(option 1)(check=equals,kind=code).value: the field is gone',
    ]);
    expect(findBreaking(before, wrap([equals]))).toEqual([
      'sample.op answer(status=ok).data.graders(option 1): check=named,kind=code is gone',
    ]);
    expect(
      findBreaking(before, wrap([equals, named, code('regex', { pattern: { type: 'string' } })])),
    ).toEqual(['sample.op answer(status=ok).data.graders(option 1): it can answer check=regex,kind=code']);
  });

  it('handles nullable unions and enum widening in input vs output', () => {
    const nullable = (schema: Json) => ({ anyOf: [schema, { type: 'null' }] });
    const str = { type: 'string' };
    expect(
      findBreaking(operation({ note: { anyOf: [str] } }, ok), operation({ note: nullable(str) }, ok)),
    ).toEqual([]);
    expect(
      findBreaking(operation({ note: nullable(str) }, ok), operation({ note: { anyOf: [str] } }, ok)),
    ).toEqual(['sample.op body.note: null is gone']);
    expect(
      findBreaking(
        operation({}, { type: 'object', properties: { note: { anyOf: [str] } } }),
        operation({}, { type: 'object', properties: { note: nullable(str) } }),
      ),
    ).toEqual(['sample.op answer(status=ok).data.note: it can answer null']);

    const enumBefore = { anyOf: [{ type: 'string', enum: ['a', 'b'] }] };
    const anyString = { anyOf: [str] };
    expect(findBreaking(operation({ kind: enumBefore }, ok), operation({ kind: anyString }, ok))).toEqual([]);
    expect(
      findBreaking(
        operation({}, { type: 'object', properties: { kind: enumBefore } }),
        operation({}, { type: 'object', properties: { kind: anyString } }),
      ),
    ).toEqual([
      'sample.op answer(status=ok).data.kind(string:enum): it answered a list of values and answers any',
    ]);
  });

  it('still catches core breaking changes outside unions', () => {
    const before = operation(
      { name: { type: 'string' }, count: { type: 'integer' } },
      { type: 'object', properties: { id: { type: 'string' }, role: { type: 'string', enum: ['a'] } } },
    );
    expect(findBreaking(before, {})).toEqual(['sample.op: the operation is gone, or its method changed']);
    expect(
      findBreaking(
        before,
        operation(
          { name: { type: 'number' }, count: { type: 'integer' } },
          { type: 'object', properties: { role: { type: 'string', enum: ['a', 'b'] } } },
          ['count'],
        ),
      ),
    ).toEqual([
      'sample.op body.name: the type was "string" and is "number"',
      'sample.op body.count: it became required',
      'sample.op answer(status=ok).data.id: the field is gone',
      'sample.op answer(status=ok).data.role: it answers a new value "b"',
    ]);
  });

  it('detects breaking changes in the envelope', () => {
    const before = { AnswerOk: { type: 'object', properties: { status: { type: 'string', const: 'ok' } } } };
    expect(findBreakingEnvelope(before, {})).toEqual(['AnswerOk: it is gone from the envelope']);
  });
});
