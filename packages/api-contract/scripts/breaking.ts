/**
 * What of a change to the API breaks a caller of the release before. Chapter 26 section 4: an operation or a
 * field that is gone, a type that changed, a value of an answer's list that is new, a value of an input's
 * list that is gone, and an input that became required.
 */
type Json = Readonly<Record<string, unknown>>;
type Direction = 'input' | 'output';

const isRecord = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const record = (value: unknown): Json => (isRecord(value) ? value : {});
const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** What tells apart the parts of a union: the value of their `status` or `kind`, or their type. */
function optionKey(option: unknown, index: number): string {
  const schema = record(option);
  if (typeof schema.$ref === 'string') return schema.$ref.replace(/^.*\//, '');
  for (const [name, property] of Object.entries(record(schema.properties))) {
    if ('const' in record(property)) return `${name}=${String(record(property).const)}`;
  }
  return typeof schema.type === 'string' && schema.type !== 'object' ? schema.type : `option ${index + 1}`;
}

function compareSchemas(before: unknown, after: unknown, at: string, way: Direction, found: string[]): void {
  const [old, now] = [record(before), record(after)];
  const typeOf = (schema: Json) => schema.type ?? ('const' in schema ? typeof schema.const : undefined);
  if (typeOf(old) !== undefined && !same(typeOf(old), typeOf(now))) {
    found.push(
      `${at}: the type was ${JSON.stringify(typeOf(old))} and is ${JSON.stringify(typeOf(now) ?? 'mixed')}`,
    );
    return;
  }
  const values = (schema: Json): readonly unknown[] | undefined =>
    'const' in schema ? [schema.const] : Array.isArray(schema.enum) ? schema.enum : undefined;
  const [oldValues, nowValues] = [values(old), values(now)];
  if (way === 'input' && nowValues !== undefined) {
    const gone = oldValues?.filter((value) => !nowValues.includes(value));
    if (gone === undefined) found.push(`${at}: it took any value and takes only a list`);
    else for (const value of gone) found.push(`${at}: it no longer takes ${JSON.stringify(value)}`);
  }
  if (way === 'output' && oldValues !== undefined) {
    const added = nowValues?.filter((value) => !oldValues.includes(value));
    if (added === undefined) found.push(`${at}: it answered a list of values and answers any`);
    else for (const value of added) found.push(`${at}: it answers a new value ${JSON.stringify(value)}`);
  }
  const [oldFields, nowFields] = [record(old.properties), record(now.properties)];
  const nowRequired = list(now.required);
  const oldRequired = list(old.required);
  for (const [name, schema] of Object.entries(oldFields)) {
    const next = nowFields[name];
    if (next === undefined) found.push(`${at}.${name}: the field is gone`);
    else {
      if (way === 'output' && oldRequired.includes(name) && !nowRequired.includes(name)) {
        found.push(`${at}.${name}: it was always there and can be missing`);
      }
      compareSchemas(schema, next, `${at}.${name}`, way, found);
    }
  }
  if (way === 'input') {
    for (const name of nowRequired) {
      if (!oldRequired.includes(name)) found.push(`${at}.${String(name)}: it became required`);
    }
  }
  if (old.items !== undefined) compareSchemas(old.items, now.items, `${at}[]`, way, found);
  if (isRecord(old.additionalProperties)) {
    compareSchemas(old.additionalProperties, now.additionalProperties, `${at}{}`, way, found);
  }
  for (const key of ['anyOf', 'oneOf']) {
    if (!Array.isArray(old[key])) continue;
    const options = new Map(list(now[key]).map((option, index) => [optionKey(option, index), option]));
    for (const [index, option] of list(old[key]).entries()) {
      const name = optionKey(option, index);
      const next = options.get(name);
      if (next === undefined) found.push(`${at}: ${name} is gone`);
      else compareSchemas(option, next, `${at}(${name})`, way, found);
    }
    if (way === 'output') {
      const known = new Set(list(old[key]).map(optionKey));
      for (const name of options.keys()) if (!known.has(name)) found.push(`${at}: it can answer ${name}`);
    }
  }
}

const bodyOf = (holder: unknown): unknown =>
  record(record(record(holder).content)['application/json']).schema;

/** The same for what all answers share. */
export function findBreakingEnvelope(before: Json, after: Json): string[] {
  const found: string[] = [];
  for (const [name, schema] of Object.entries(before)) {
    if (after[name] === undefined) found.push(`${name}: it is gone from the envelope`);
    else compareSchemas(schema, after[name], name, 'output', found);
  }
  return found;
}

/** One line for each thing that breaks. Both are the `paths` of an OpenAPI document. */
export function findBreaking(before: Json, after: Json): string[] {
  const found: string[] = [];
  for (const [path, methods] of Object.entries(before)) {
    for (const [method, line] of Object.entries(record(methods))) {
      const old = record(line);
      const name = String(old.operationId ?? `${method} ${path}`);
      const now = record(record(after[path])[method]);
      if (now.operationId === undefined) {
        found.push(`${name}: the operation is gone, or its method changed`);
        continue;
      }
      if (old['x-effect'] !== now['x-effect']) found.push(`${name}: its effect changed`);
      if (old.requestBody !== undefined) {
        compareSchemas(bodyOf(old.requestBody), bodyOf(now.requestBody), `${name} body`, 'input', found);
      }
      const parameters = new Map(list(now.parameters).map((entry) => [record(entry).name, record(entry)]));
      const oldParameters = new Map(list(old.parameters).map((entry) => [record(entry).name, record(entry)]));
      const schemaOf = (parameter: Json) => parameter.schema ?? bodyOf(parameter);
      for (const [key, parameter] of oldParameters) {
        const next = parameters.get(key);
        if (next === undefined) found.push(`${name} ?${String(key)}: the parameter is gone`);
        else compareSchemas(schemaOf(parameter), schemaOf(next), `${name} ?${String(key)}`, 'input', found);
      }
      for (const [key, parameter] of parameters) {
        if (parameter.required === true && oldParameters.get(key)?.required !== true) {
          found.push(`${name} ?${String(key)}: it became required`);
        }
      }
      compareSchemas(
        bodyOf(record(old.responses).default),
        bodyOf(record(now.responses).default),
        `${name} answer`,
        'output',
        found,
      );
    }
  }
  return found;
}
