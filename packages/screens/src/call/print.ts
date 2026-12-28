/**
 * The call behind a control as a coding agent makes it, and what it is answered. Chapter 18b section 4.7. Nothing
 * here is run: it is printed from the line of the operation and the values that the control would send now.
 */

import type { DataOf, Server } from '../define/types.ts';
import { stateOfRelease } from './release.ts';

/** The line of an operation as `mcp.operation_list` gives it, and with its schema and its route. */
export type OperationLine = DataOf<'main', 'mcp.operation_list'>['items'][number];
export type OperationDetail = DataOf<'main', 'mcp.operation_get'> | DataOf<'admin', 'mcp.operation_get'>;

/** The part of JSON Schema that the contracts of this repository are written in. */
export interface JsonSchema {
  readonly type?: string | readonly string[];
  readonly title?: string;
  readonly description?: string;
  readonly properties?: Readonly<Record<string, JsonSchema>>;
  readonly required?: readonly string[];
  readonly additionalProperties?: boolean | JsonSchema;
  readonly items?: JsonSchema | false;
  readonly prefixItems?: readonly JsonSchema[];
  readonly enum?: readonly unknown[];
  readonly const?: unknown;
  readonly anyOf?: readonly JsonSchema[];
  readonly oneOf?: readonly JsonSchema[];
  readonly allOf?: readonly JsonSchema[];
  readonly format?: string;
  readonly default?: unknown;
  readonly writeOnly?: boolean;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly exclusiveMinimum?: number;
  readonly exclusiveMaximum?: number;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly minItems?: number;
  readonly maxItems?: number;
  readonly pattern?: string;
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const choicesOf = (schema: JsonSchema): readonly JsonSchema[] => [
  ...(schema.anyOf ?? []),
  ...(schema.oneOf ?? []),
  ...(schema.allOf ?? []),
];

/** Whether anything in it is a secret. */
export function holdsSecret(schema: JsonSchema): boolean {
  if (schema.writeOnly === true) return true;
  return [
    ...Object.values(schema.properties ?? {}),
    ...(typeof schema.items === 'object' ? [schema.items] : []),
    ...(schema.prefixItems ?? []),
    ...(typeof schema.additionalProperties === 'object' ? [schema.additionalProperties] : []),
    ...choicesOf(schema),
  ].some(holdsSecret);
}

const oneOf = (schema: JsonSchema): readonly JsonSchema[] => [
  ...(schema.anyOf ?? []),
  ...(schema.oneOf ?? []),
];

/** Whether the field is a secret itself, also one that may be none. */
const isSecret = (schema: JsonSchema): boolean =>
  schema.writeOnly === true || oneOf(schema).some(isSecret) || (schema.allOf ?? []).some(isSecret);

/** Whether a value matches one primitive or structural JSON Schema type. */
function matchesType(type: string, value: unknown): boolean {
  switch (type) {
    case 'null':
      return value === null;
    case 'boolean':
      return typeof value === 'boolean';
    case 'string':
      return typeof value === 'string';
    case 'number':
      return typeof value === 'number';
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value);
    case 'array':
      return Array.isArray(value);
    case 'object':
      return isRecord(value);
    default:
      return true;
  }
}

/** Whether a value may be of this shape, by the words that tell the shapes of a choice apart. */
function mayBe(schema: JsonSchema, value: unknown): boolean {
  if (schema.const !== undefined) return schema.const === value;
  if (schema.enum !== undefined) return schema.enum.includes(value);
  if (typeof schema.type === 'string' && !matchesType(schema.type, value)) return false;
  if (Array.isArray(schema.type) && !schema.type.some((type) => matchesType(type, value))) return false;
  if (!isRecord(value)) return schema.type !== 'object';
  const { properties: known } = schema;
  if (known === undefined) return schema.type === 'object' || schema.type === undefined;
  return (
    Object.keys(value).every((name) => known[name] !== undefined || schema.additionalProperties !== false) &&
    Object.entries(known).every(([name, one]) => one.const === undefined || value[name] === one.const)
  );
}

/**
 * The input with a sentence in the place of every secret, whether it was typed yet or not. Of a choice, no shape says
 * a secret that it holds, and what is not typed yet is said of the shape that the input has.
 */
export function withoutSecrets(input: unknown, schema: JsonSchema, said: string): unknown {
  return blanked(input, schema, said, true);
}

function blanked(input: unknown, schema: JsonSchema, said: string, saysUntyped: boolean): unknown {
  if (schema.writeOnly === true) return input === undefined && !saysUntyped ? input : said;
  let now = input;
  for (const one of schema.allOf ?? []) now = blanked(now, one, said, saysUntyped);
  const shapes = oneOf(schema);
  const mine = shapes.find((one) => mayBe(one, input));
  if (mine?.type === 'null') return now;
  for (const one of shapes.filter(holdsSecret)) now = blanked(now, one, said, saysUntyped && one === mine);
  if (Array.isArray(now) && typeof schema.items === 'object') {
    const { items } = schema;
    return now.map((one) => blanked(one, items, said, saysUntyped));
  }
  if (!isRecord(now)) return now;
  const known = schema.properties ?? {};
  const more = typeof schema.additionalProperties === 'object' ? schema.additionalProperties : null;
  const held = now;
  const given = Object.entries(held).map(([name, value]) => {
    const of = known[name] ?? more;
    return [name, of === null ? value : blanked(value, of, said, saysUntyped)] as const;
  });
  const untyped = Object.entries(known)
    .filter(([name, one]) => saysUntyped && isSecret(one) && held[name] === undefined)
    .map(([name]) => [name, said] as const);
  return Object.fromEntries([...given, ...untyped]);
}

export const toolPrefix = (server: Server) => (server === 'admin' ? 'superseoadmin_' : 'superseo_');

export interface PrintedCall {
  readonly tool: string;
  readonly input: Readonly<Record<string, unknown>>;
}

/** Null for a line that no agent may call. */
export function callOf(options: {
  readonly server: Server;
  readonly line: Pick<OperationDetail, 'name' | 'tool' | 'input_schema'>;
  readonly input: unknown;
  readonly secret: string;
}): PrintedCall | null {
  const { server, line, input, secret } = options;
  if (line.tool === null) return null;
  return {
    tool: `${toolPrefix(server)}${line.tool}`,
    input: {
      operation: line.name,
      input: withoutSecrets(input ?? {}, line.input_schema as JsonSchema, secret),
      ...(line.tool === 'act' ? { confirm: true } : {}),
    },
  };
}

/** What `superseo_gui_show` is given to open the same view, for a control that has no operation. */
export const showCallOf = (
  server: Server,
  screen: string,
  params: Readonly<Record<string, string>>,
): PrintedCall => ({
  tool: `${toolPrefix(server)}gui_show`,
  input: { screen, ...(Object.keys(params).length === 0 ? {} : { params }) },
});

export const textOfCall = ({ tool, input }: PrintedCall): string =>
  `${tool}(${JSON.stringify(input, null, 2)})`;

/** Which of its two releases a `by_state` line has for the input in hand. The server knows it. */
export type ReleaseNow = NonNullable<OperationDetail['release_now']>;

/** What `mcp.operation_get` says of it when it was given an input. Null where it says nothing. */
export function releaseNowOf(line: {
  readonly release_now?: OperationDetail['release_now'];
}): ReleaseNow | null {
  return line.release_now === 'confirm' || line.release_now === 'person' ? line.release_now : null;
}

export interface PrintedAnswer {
  readonly key: 'answer' | 'first' | 'confirmed' | 'waits' | 'released' | 'role' | 'never';
  readonly body: Readonly<Record<string, unknown>>;
}

const cutTo = 3;
const some = '…';

/** The first lines of what was read: three of each list, and two levels deep. */
export function firstLines(value: unknown, deep = 0): unknown {
  if (Array.isArray(value)) {
    if (value.length > 0 && deep > 2) return [some];
    const shown = value.slice(0, cutTo).map((one) => firstLines(one, deep + 1));
    return value.length > cutTo ? [...shown, some] : shown;
  }
  if (typeof value === 'string') return value.length > 80 ? `${value.slice(0, 79)}${some}` : value;
  if (!isRecord(value)) return value;
  if (deep > 2) return some;
  return Object.fromEntries(Object.entries(value).map(([name, one]) => [name, firstLines(one, deep + 1)]));
}

/** What comes back, by the kind of the line. A line above the person's role answers that and nothing else. */
export function answersOf(options: {
  readonly server?: Server | undefined;
  readonly line: OperationDetail;
  readonly inRole: boolean;
  /** What the page read with this very call, where it did. */
  readonly data?: unknown;
  /** The release that holds for the record now. Only its answers are printed then. */
  readonly now?: ReleaseNow | null | undefined;
}): readonly PrintedAnswer[] {
  const { server, line, inRole, data, now } = options;
  const { effect, release, role, screen, never } = line;
  if (never !== null)
    return [
      {
        key: 'never',
        body: {
          status: 'refused',
          refusal: {
            reason: 'never',
            next: { text: some, ...(never.screen === '' ? {} : { screen: never.screen }) },
          },
        },
      },
    ];
  if (!inRole)
    return [
      { key: 'role', body: { status: 'refused', refusal: { reason: 'role', needs: role, next: some } } },
    ];
  const show = screen === '' ? {} : { show: { result: { screen } } };
  const answer = { status: 'ok', data: data === undefined ? some : firstLines(data) };
  if (effect === 'READ') return [{ key: 'answer', body: answer }];
  const done = { ...answer, event: some, ...show };
  if (effect === 'WRITE') return [{ key: 'answer', body: done }];
  const first = { status: 'needs_confirm', would: { what: some, cost_micros: some } };
  const approvalShow =
    server === 'admin'
      ? screen === ''
        ? {}
        : { show: { result: { screen } } }
      : { show: { result: { screen: 'ApprovalDetail' } } };
  const waits = {
    status: 'pending_approval',
    approval: { id: some, state: 'pending', fingerprint: some, expires_at: some, link: some },
    ...approvalShow,
    event: some,
  };
  const released = {
    status: 'released',
    released_under: {
      standing_approval_id: some,
      approval_id: some,
      fingerprint: some,
      leaves_at: some,
      link: some,
    },
    event: some,
  };
  const { asks, waitsForPerson } = stateOfRelease(now ?? release);
  return [
    ...(asks ? [{ key: 'first', body: first } as const, { key: 'confirmed', body: done } as const] : []),
    ...(waitsForPerson
      ? [
          { key: 'waits', body: waits } as const,
          ...(line.can_be_released ? [{ key: 'released', body: released } as const] : []),
        ]
      : []),
  ];
}
