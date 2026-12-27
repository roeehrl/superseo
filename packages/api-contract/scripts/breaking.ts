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

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (isRecord(value)) {
    const entries = Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

function formatConst(value: unknown): string {
  if (
    typeof value === 'string' &&
    /^[A-Za-z_][\w-]*$/.test(value) &&
    value !== 'true' &&
    value !== 'false' &&
    value !== 'null'
  ) {
    return value;
  }
  return JSON.stringify(value);
}

/** What tells apart the parts of a union: `$ref`, all `properties.*.const`, top-level `const`, `enum`, or type. */
function optionKey(option: unknown): string | undefined {
  const schema = record(option);
  if (typeof schema.$ref === 'string') return schema.$ref.replace(/^.*\//, '');
  const discriminators = Object.entries(record(schema.properties))
    .filter(([, property]) => 'const' in record(property))
    .sort(([a], [b]) => a.localeCompare(b));
  if (discriminators.length > 0) {
    return discriminators
      .map(([name, property]) => `${name}=${formatConst(record(property).const)}`)
      .join(',');
  }
  const type = typeof schema.type === 'string' ? schema.type : undefined;
  if ('const' in schema) return `${type ?? typeof schema.const}=${formatConst(schema.const)}`;
  if (Array.isArray(schema.enum)) return `${type ?? 'enum'}:enum`;
  if (type !== undefined && type !== 'object') return type;
  return undefined;
}

const isSoftMatchable = (option: unknown): boolean => {
  const schema = record(option);
  if (typeof schema.$ref === 'string' || 'const' in schema) return false;
  return !Object.values(record(schema.properties)).some((property) => 'const' in record(property));
};

function overlapRatio(left: readonly string[], right: readonly string[]): number {
  const a = new Set(left);
  const b = new Set(right);
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const item of a) if (b.has(item)) shared += 1;
  return shared / Math.max(a.size, b.size);
}

function similarity(before: unknown, after: unknown): number {
  const [old, now] = [record(before), record(after)];
  if (Array.isArray(old.enum) && Array.isArray(now.enum)) {
    return overlapRatio(old.enum.map(canonicalJson), now.enum.map(canonicalJson));
  }
  const [oldProps, nowProps] = [Object.keys(record(old.properties)), Object.keys(record(now.properties))];
  if (oldProps.length > 0 && nowProps.length > 0) return overlapRatio(oldProps, nowProps);
  for (const key of ['oneOf', 'anyOf']) {
    if (Array.isArray(old[key]) && Array.isArray(now[key])) {
      const tokensOf = (items: readonly unknown[]) =>
        items.map((entry) => {
          const entryKey = optionKey(entry);
          if (entryKey !== undefined) return `k:${entryKey}`;
          const props = Object.keys(record(record(entry).properties)).sort();
          return props.length > 0 ? `p:${props.join(',')}` : `c:${canonicalJson(entry)}`;
        });
      return overlapRatio(tokensOf(old[key]), tokensOf(now[key]));
    }
  }
  return 0;
}

function matchUnionOptions(
  oldOptions: readonly unknown[],
  nowOptions: readonly unknown[],
): { pairs: [number, number][]; removed: number[]; added: number[] } {
  const pairs: [number, number][] = [];
  const usedOld = new Set<number>();
  const usedNow = new Set<number>();
  const pair = (oldIndex: number, nowIndex: number) => {
    pairs.push([oldIndex, nowIndex]);
    usedOld.add(oldIndex);
    usedNow.add(nowIndex);
  };

  // Pass 1: exact canonical equality (guarantees reflexivity and handles duplicate/reordered options).
  const nowByCanonical = new Map<string, number[]>();
  for (const [index, option] of nowOptions.entries()) {
    const key = canonicalJson(option);
    const bucket = nowByCanonical.get(key) ?? [];
    bucket.push(index);
    nowByCanonical.set(key, bucket);
  }
  for (const [index, option] of oldOptions.entries()) {
    const candidate = nowByCanonical.get(canonicalJson(option))?.shift();
    if (candidate !== undefined) pair(index, candidate);
  }

  // Pass 2: unique remaining option with the same discriminator key.
  const groupUnmatchedByKey = (options: readonly unknown[], used: Set<number>) => {
    const map = new Map<string, number[]>();
    for (const [index, option] of options.entries()) {
      if (used.has(index)) continue;
      const key = optionKey(option);
      if (key === undefined) continue;
      const bucket = map.get(key) ?? [];
      bucket.push(index);
      map.set(key, bucket);
    }
    return map;
  };
  const oldByKey = groupUnmatchedByKey(oldOptions, usedOld);
  const nowByKey = groupUnmatchedByKey(nowOptions, usedNow);
  for (const [key, oldIndices] of oldByKey) {
    const nowIndices = nowByKey.get(key);
    if (oldIndices.length !== 1 || nowIndices?.length !== 1) continue;
    const [oldIndex] = oldIndices;
    const [nowIndex] = nowIndices;
    if (oldIndex !== undefined && nowIndex !== undefined) pair(oldIndex, nowIndex);
  }

  // Pass 3: greedy best match among colliding options sharing the same key.
  const pairBest = (candidates: { oldIndex: number; nowIndex: number; score: number }[]) => {
    candidates.sort((a, b) => b.score - a.score || a.oldIndex - b.oldIndex || a.nowIndex - b.nowIndex);
    for (const { oldIndex, nowIndex } of candidates) {
      if (!usedOld.has(oldIndex) && !usedNow.has(nowIndex)) pair(oldIndex, nowIndex);
    }
  };
  const sameKeyCandidates: { oldIndex: number; nowIndex: number; score: number }[] = [];
  for (const [key, oldIndices] of oldByKey) {
    const nowIndices = nowByKey.get(key);
    if (nowIndices === undefined) continue;
    for (const oldIndex of oldIndices) {
      if (usedOld.has(oldIndex)) continue;
      for (const nowIndex of nowIndices) {
        if (usedNow.has(nowIndex)) continue;
        const score = similarity(oldOptions[oldIndex], nowOptions[nowIndex]);
        if (score > 0) sameKeyCandidates.push({ oldIndex, nowIndex, score });
      }
    }
  }
  pairBest(sameKeyCandidates);

  // Pass 4: soft match for non-discriminated options (e.g. enum widened to plain string, unkeyed objects, nested unions).
  const softCandidates: { oldIndex: number; nowIndex: number; score: number }[] = [];
  for (const [oldIndex, oldOption] of oldOptions.entries()) {
    if (usedOld.has(oldIndex) || !isSoftMatchable(oldOption)) continue;
    const oldSchema = record(oldOption);
    for (const [nowIndex, nowOption] of nowOptions.entries()) {
      if (usedNow.has(nowIndex) || !isSoftMatchable(nowOption)) continue;
      const nowSchema = record(nowOption);
      const [oldType, nowType] = [oldSchema.type, nowSchema.type];
      if (typeof oldType === 'string' && oldType !== 'object' && oldType === nowType) {
        softCandidates.push({ oldIndex, nowIndex, score: 0.1 + similarity(oldOption, nowOption) });
      } else {
        const score = similarity(oldOption, nowOption);
        if (score > 0) softCandidates.push({ oldIndex, nowIndex, score });
      }
    }
  }
  pairBest(softCandidates);

  pairs.sort((a, b) => a[0] - b[0]);
  const removed = oldOptions.map((_, index) => index).filter((index) => !usedOld.has(index));
  const added = nowOptions.map((_, index) => index).filter((index) => !usedNow.has(index));
  return { pairs, removed, added };
}

const optionLabel = (option: unknown, index: number): string => optionKey(option) ?? `option ${index + 1}`;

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
    const oldOptions = list(old[key]);
    const nowOptions = list(now[key]);
    const { pairs, removed, added } = matchUnionOptions(oldOptions, nowOptions);
    for (const index of removed) {
      found.push(`${at}: ${optionLabel(oldOptions[index], index)} is gone`);
    }
    for (const [oldIndex, nowIndex] of pairs) {
      compareSchemas(
        oldOptions[oldIndex],
        nowOptions[nowIndex],
        `${at}(${optionLabel(oldOptions[oldIndex], oldIndex)})`,
        way,
        found,
      );
    }
    if (way === 'output') {
      for (const index of added) {
        found.push(`${at}: it can answer ${optionLabel(nowOptions[index], index)}`);
      }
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
