/**
 * What the old client knows how to ask, from its own contracts: an input for a read, and what in an answer it would not
 * understand. New fields are none of that: a client leaves alone what it does not know (chapter 20 section 1).
 */
export type Json = Record<string, unknown>;
export interface Issue {
  readonly code: string;
  readonly path: readonly PropertyKey[];
  readonly message: string;
  readonly errors?: readonly (readonly Issue[])[];
}

/** The faults of an answer, without the fields that are new. */
export function realFaults(issues: readonly Issue[]): string[] {
  return issues.flatMap((issue) => {
    if (issue.code === 'unrecognized_keys') return [];
    const options = (issue.errors ?? []).map(realFaults);
    if (issue.code === 'invalid_union' && options.some((faults) => faults.length === 0)) return [];
    return [`${issue.path.map(String).join('.') || 'the answer'}: ${issue.message}`];
  });
}

/** Remembers the ids that answers hold, by the name that an input gives them: `fact.list` has a `fact_id` in `id`. */
export function createIds() {
  const known = new Map<string, unknown>();
  const keep = (name: string, value: unknown) => {
    if (typeof value === 'string' && !known.has(name)) known.set(name, value);
  };
  function learn(group: string, value: unknown): void {
    if (Array.isArray(value)) for (const one of value) learn(group, one);
    else if (typeof value === 'object' && value !== null) {
      for (const [name, one] of Object.entries(value)) {
        if (name === 'id') keep(`${group}_id`, one);
        else if (name.endsWith('_id')) keep(name, one);
        learn(group, one);
      }
    }
  }
  /** Null where it needs something that no answer has told. */
  function inputFor(required: readonly string[]): Json | null {
    const found = required.map((name) => [name, known.get(name)] as const);
    return found.some(([, value]) => value === undefined) ? null : Object.fromEntries(found);
  }
  return { learn, inputFor };
}
