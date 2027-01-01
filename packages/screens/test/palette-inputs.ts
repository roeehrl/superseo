/** An input for any operation, made from its schema, and a person who fills it into the form of the command box. */
import { fieldTag } from '@superseo/api-contract/ops';
import { fireEvent } from '@testing-library/react';
import { z } from 'zod';
import type { JsonSchema } from '../src/call/print.ts';
import { dayAndTimeOf, type FieldPlan, labelOf, optionOf } from '../src/palette/schema.ts';

/** The schema of an input as `mcp.operation_get` answers it. */
export const schemaIn = (input: z.ZodType): JsonSchema =>
  z.toJSONSchema(input, {
    io: 'input',
    reused: 'inline',
    override: ({ zodSchema, jsonSchema }) => {
      if (jsonSchema.format !== undefined) delete jsonSchema.pattern;
      if (fieldTag(zodSchema)?.kind === 'secret') jsonSchema.writeOnly = true;
    },
  }) as JsonSchema;

/** Whether every field that may be left out is given, or none of them. */
const hows = ['all', 'needed'] as const;
type How = (typeof hows)[number];

function textOf(schema: JsonSchema, place: number): string {
  switch (schema.format) {
    case 'uuid':
      return `018f0000-0000-7000-8000-00000000000${place}`;
    case 'date':
      return `2027-01-1${place}`;
    case 'date-time':
      return `2027-01-1${place}T09:30:00.000Z`;
    case 'uri':
      return `https://example.com/${place}`;
    case 'email':
      return `dana${place}@example.com`;
    default:
      return `a${place}`.padEnd(schema.minLength ?? 0, 'b').slice(0, schema.maxLength);
  }
}

function valueFor(schema: JsonSchema, how: How, pick: number, place = 1, secret?: string): unknown {
  if (schema.writeOnly === true && secret !== undefined) return secretIn(schema, pick, secret);
  const options = schema.anyOf ?? schema.oneOf;
  const option = options?.[pick % options.length];
  if (option !== undefined) return valueFor(option, how, pick, place, secret);
  if (schema.const !== undefined) return schema.const;
  if (schema.enum !== undefined) return schema.enum[(place - 1) % schema.enum.length];
  switch (typeof schema.type === 'object' ? schema.type[0] : schema.type) {
    case 'string':
      return textOf(schema, place);
    case 'integer':
    case 'number':
      return Math.max(1, schema.minimum ?? 1, (schema.exclusiveMinimum ?? 0) + 1);
    case 'boolean':
      return true;
    case 'null':
      return null;
    case 'array': {
      const { items, prefixItems: places } = schema;
      if (places !== undefined) return places.map((one, at) => valueFor(one, how, pick, at + 1, secret));
      if (typeof items !== 'object') return [];
      return Array.from({ length: Math.max(1, schema.minItems ?? 1) }, (_, at) =>
        valueFor(items, how, pick, at + 1, secret),
      );
    }
    case 'object': {
      const { properties, additionalProperties: more } = schema;
      if (properties !== undefined)
        return Object.fromEntries(
          Object.entries(properties)
            .filter(([name]) => how === 'all' || schema.required?.includes(name) === true)
            .map(([name, one]) => [name, valueFor(one, how, pick, 1, secret)]),
        );
      const { propertyNames: names } = schema as { readonly propertyNames?: JsonSchema };
      return typeof more === 'object'
        ? { [String(names?.enum?.[0] ?? 'one')]: valueFor(more, how, pick, 1, secret) }
        : {};
    }
    default:
      return { any: 1 };
  }
}

export type Input = Readonly<Record<string, unknown>>;
/** So many shapes one part of an input has at the most. */
const shapes = 6;
const picks = Array.from({ length: shapes }, (_, pick) => pick);

/** The secret in the shape that its schema has: a text, or several under their names. */
function secretIn(schema: JsonSchema, pick: number, secret: string): unknown {
  const { writeOnly: _, ...open } = schema;
  const value = valueFor(open, 'all', pick);
  return typeof value === 'object' && value !== null ? { ...value, one: secret } : secret;
}

/** Every shape that the schema has, with all of its fields. Not every contract takes all of them at once. */
export function shapesOf(schema: JsonSchema, secret?: string): readonly Input[] {
  const all = picks.map((pick) => valueFor(schema, 'all', pick, 1, secret) as Input);
  return [...new Map(all.map((one) => [JSON.stringify(one), one])).values()];
}

/**
 * Inputs that the contract takes: one with every field that it takes at once, and one with the fewest. `own` is one
 * for a contract with a rule that no schema says.
 */
export function inputsOf(schema: JsonSchema, contract: z.ZodType, own: Input | undefined): readonly Input[] {
  const taken = hows.flatMap((how) => {
    const all = picks.map((pick) => valueFor(schema, how, pick) as Input);
    const found = all.find((one) => contract.safeParse(one).success);
    return found === undefined ? [] : [found];
  });
  return own === undefined ? taken : [own, ...taken];
}

const id = '018f0000-0000-7000-8000-000000000001';
const digest = `sha256:${'a'.repeat(64)}`;
const base64Of = (length: number) => btoa('a'.repeat(length));

/** For the contracts with a rule that no schema says: a pattern, or a field that goes with another or without it. */
export const ownInputs: Readonly<Record<'main' | 'admin', Readonly<Record<string, Input>>>> = {
  main: {
    'org.update': { name: 'Codonic' },
    'org.export_start': { records: ['facts'], from: '2027-01-01' },
    'member.invite': { email: 'lin@example.com', role: 'member' },
    'fact.never_say_add': { kind: 'phrase', value: 'the best', reason: 'Nobody can show it' },
    'source.metadata_set': {
      task_id: id,
      repository: 'codonic/pad',
      homepage: 'https://pad.example.com',
      description: 'Notes for the Mac',
      topics: ['notes', 'macos'],
    },
    'plan.item_accept': { item_id: id },
    'campaign.confirm': { campaign_id: id },
    'draft.get': { draft_version_id: id },
    'sample.tracked_query_add': { product_id: id, text: 'plan review', country: 'NO', language: 'en' },
    'insight.save': {
      surface: 'search',
      kind: 'change',
      sentence: 'Clicks went up to {now}',
      slots: [{ slot: 'now', lineage: 'search.clicks', value: 'now' }],
      evidence: ['search.clicks'],
      confidence: 'fact',
      confidence_reason: 'Both windows are whole',
    },
    'revision.accept': { revision_id: id },
    'event.webhook_save': { url: 'https://example.com/hook', events: ['approval.approved', 'fact.*'] },
  },
  admin: {
    'customer.invite': { email: 'first@example.com', name: 'Tidewater' },
    'model.route_draft_save': {
      task: 'orchestrator.turn',
      pairs: [{ provider: 'anthropic', model: 'a-model' }],
      note: 'It answers sooner',
    },
    'venue.get': { change_id: id },
    'venue.propose': { network: 'a_forum', entry: { name: 'A forum' } },
    'job.get': { job_id: '42' },
    'job.retry': { job_id: '42' },
    'job.ack': { job_id: '42', note: 'It was a wrong address' },
    'job.cancel': { job_id: '42' },
    'staff.invite': { email: 'support@example.com', role: 'support' },
    'release.record': { kind: 'server', version: '1.2.3', commit_sha: 'abcdef0', images: { app: digest } },
    'release.runner_publish': {
      version: '1.2.3',
      channel: 'stable',
      commit_sha: 'abcdef0',
      images: { container: digest },
      signature: base64Of(64),
      signing_key_id: 'key-1',
    },
  },
};

/* The person at the form. */

const boxOf = (element: Element) => element.parentElement?.closest('fieldset, [role="group"]') ?? null;
const mine = (box: Element, what: string) =>
  [...box.querySelectorAll<HTMLElement>(what)].filter((one) => boxOf(one) === box);

function groupIn(box: Element, label: string): HTMLElement {
  const found = mine(box, '[role="group"]').find((one) => one.getAttribute('aria-label') === label);
  if (found === undefined) throw new Error(`There is no part ${label}`);
  return found;
}
function fieldIn(box: Element, label: string): HTMLElement {
  const found = mine(box, 'label').find((one) => one.textContent === label) as HTMLLabelElement | undefined;
  const field = found === undefined ? null : box.querySelector<HTMLElement>(`[id="${found.htmlFor}"]`);
  if (field === null) throw new Error(`There is no field ${label}`);
  return field;
}
function pressIn(box: Element, label: string): void {
  const found = mine(box, 'button').find(
    (one) => one.getAttribute('aria-label') === label || one.textContent === label,
  );
  if (found === undefined) throw new Error(`There is no button ${label}`);
  fireEvent.click(found);
}
const write = (field: HTMLElement, value: string) =>
  field instanceof HTMLSelectElement
    ? fireEvent.change(field, { target: { value } })
    : fireEvent.input(field, { target: { value } });

/** Fills one part of the form, with what a person has: its labels, its lists and its buttons. */
export function fill(box: Element, plan: FieldPlan, name: string, value: unknown, zone: string): void {
  if (value === undefined) return;
  const label = labelOf(name);
  switch (plan.kind) {
    case 'group': {
      const own = groupIn(box, label);
      for (const { name: field, plan: of, needed } of plan.fields) {
        const held = (value as Input)[field];
        if (of.kind === 'fixed' && needed) continue;
        fill(own, of, field, held, zone);
      }
      return;
    }
    case 'list': {
      const own = groupIn(box, label);
      for (const [place, one] of (value as readonly unknown[]).entries()) {
        pressIn(own, `Add ${label}`);
        fill(own, plan.item, `${name} ${place + 1}`, one, zone);
      }
      return;
    }
    case 'pairs': {
      const own = groupIn(box, label);
      for (const [key, one] of Object.entries(value as Input)) {
        if (plan.names === null) {
          write(fieldIn(own, 'Name'), key);
          pressIn(own, `Add ${label}`);
        }
        fill(own, plan.value, key, one, zone);
      }
      return;
    }
    case 'one_of': {
      const own = groupIn(box, label);
      const chosen = optionOf(plan, value) ?? 0;
      const option = plan.options[chosen];
      write(fieldIn(own, `Which ${label}`), String(chosen));
      if (option !== undefined && option.plan.kind !== 'fixed')
        fill(own, option.plan, option.name, value, zone);
      return;
    }
    case 'or_none':
      if (value === null) pressIn(box, `Set ${label} to none`);
      else fill(box, plan.plan, name, value, zone);
      return;
    case 'any':
      write(fieldIn(box, label), JSON.stringify(value));
      return;
    case 'moment': {
      const { day, time } = dayAndTimeOf(String(value), zone);
      write(fieldIn(box, label), day);
      write(fieldIn(box, `Time of ${label}`), time);
      return;
    }
    case 'fixed':
      pressIn(box, `Give ${label}`);
      return;
    default:
      write(fieldIn(box, label), String(value));
  }
}
