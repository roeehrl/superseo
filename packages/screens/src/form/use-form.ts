/**
 * A form over the input of an operation. The contract's own schema says what fits, so the page and the server never
 * disagree, and there is no second list of rules.
 *
 *   const form = useForm('lesson.update', { initial: { lesson_id, text }, source: { text: lesson.text } });
 *   const text = form.field('text');
 *   <Field label={...} error={text.error}><Input value={text.value ?? ''} onChange={text.onChange} /></Field>
 *   <ActButton act={form.act} label="Save the lesson" onPress={form.submit} />
 */
import { isBuiltContract, type OperationContract } from '@superseo/api-contract/ops/contract';
import { fieldTag } from '@superseo/api-contract/ops/tags';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ActOptions } from '../data/act.ts';
import { canonical } from '../data/cache.ts';
import { type Act, useActOperation } from '../data/use-act.ts';
import { contractOf } from '../define/app.ts';
import { useEngine } from '../define/engine.ts';
import { problemsOf } from './problems.ts';

export interface FormOptions<Input, Data> extends Pick<ActOptions<Data, Input>, 'onDone'> {
  readonly initial: Partial<Input>;
  /**
   * The record as the page reads it now, in the fields of the form. When it changes under a person who has edits,
   * nothing is overwritten: `changed` says so, with both (18a section 6).
   */
  readonly source?: Partial<Input> | undefined;
  /** Who changed it last, by name. */
  readonly sourceBy?: string | undefined;
}

export interface FieldProps<Value> {
  readonly value: Value;
  readonly onChange: (value: Value) => void;
  readonly error: string | undefined;
}

export interface Changed<Input> {
  readonly by: string | null;
  readonly fields: readonly {
    readonly name: keyof Input & string;
    readonly theirs: unknown;
    readonly yours: unknown;
  }[];
  readonly takeTheirs: () => void;
  readonly keepMine: () => void;
}

export interface Form<Input, Data> {
  readonly values: Partial<Input>;
  /** Of the fields, by their path: `text`, or `links.0.url`. */
  readonly errors: Readonly<Record<string, string>>;
  readonly isDirty: boolean;
  readonly set: (change: Partial<Input>) => void;
  /** For a field of the kit. */
  field<Name extends keyof Input & string>(name: Name): FieldProps<Partial<Input>[Name]>;
  /** Checks, and sends what fits. The first field that does not is named in `errors`. */
  readonly submit: () => void;
  readonly act: Act<Data, Input>;
  /** Back to what it began with. */
  readonly reset: () => void;
  readonly changed: Changed<Input> | null;
  /** The values without the secret ones, for "show the call". */
  readonly shown: Partial<Input>;
  /** What is wrong with a field that the page does not draw. It is said beside the button. */
  readonly stray: readonly string[];
}

type Values = Readonly<Record<string, unknown>>;
const same = (one: unknown, other: unknown) =>
  JSON.stringify(canonical(one)) === JSON.stringify(canonical(other));

/** A field that holds a password or a key. What was typed goes as soon as it was sent. */
const isSecret = (contract: OperationContract | null, name: string): boolean => {
  const field = contract?.input.shape[name];
  return field !== undefined && fieldTag(field)?.kind === 'secret';
};

export function useFormOperation(
  operation: string,
  options: FormOptions<Values, unknown> & { readonly refresh?: readonly string[] },
): Form<Values, unknown> {
  const engine = useEngine();
  const { app, holds, words } = engine;
  const [base, setBase] = useState<Values>(options.initial);
  const [values, setValues] = useState<Values>(options.initial);
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  const [contract, setContract] = useState<OperationContract | null>(null);
  /** The version of the record that the person saw and chose to write over. */
  const [settled, setSettled] = useState<unknown>(null);
  const latest = useRef(values);
  latest.current = values;

  useEffect(() => {
    let isHere = true;
    void contractOf(app, operation).then(
      (found) => {
        if (isHere && isBuiltContract(found)) setContract(found);
      },
      // With no contract the server checks alone, and names the field.
      () => {},
    );
    return () => {
      isHere = false;
    };
  }, [app, operation]);

  const isDirty = !same(values, base);
  useEffect(() => (isDirty ? holds.hold('dirty') : undefined), [holds, isDirty]);

  const act = useActOperation(operation, {
    ...(options.refresh === undefined ? {} : { refresh: options.refresh }),
    forgets: true,
    onDone: (data: unknown, input: Values) => {
      // What was sent is saved. What was typed since then is an edit again.
      const kept = Object.fromEntries(
        Object.entries(latest.current).map(([name, value]) => [
          name,
          isSecret(contract, name) ? undefined : value,
        ]),
      );
      const sent = Object.fromEntries(
        Object.entries({ ...kept, ...input }).map(([name, value]) => [
          name,
          isSecret(contract, name) ? undefined : value,
        ]),
      );
      setBase(sent);
      setValues(kept);
      options.onDone?.(data, input);
    },
  } as ActOptions<never, never>);

  /** The fields that the page asked for. */
  const drawn = useRef(new Set<string>());

  /* The record behind the form. */
  const source = options.source === undefined ? null : JSON.stringify(canonical(options.source));
  const names = Object.keys(options.source ?? {});
  const theirs = names.filter((name) => !same(options.source?.[name], base[name]));
  const theirsNow = useRef(options.source);
  theirsNow.current = options.source;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new version of the record is the one cause
  useEffect(() => {
    if (source === null || isDirty) return;
    setBase((held) => ({ ...held, ...theirsNow.current }));
    setValues((held) => ({ ...held, ...theirsNow.current }));
  }, [source]);

  const changed: Changed<Values> | null =
    isDirty && theirs.length > 0 && settled !== source && !act.isBusy
      ? {
          by: options.sourceBy ?? null,
          fields: theirs.map((name) => ({ name, theirs: options.source?.[name], yours: values[name] })),
          takeTheirs() {
            const next = { ...values, ...options.source };
            setBase(next);
            setValues(next);
            setErrors({});
          },
          keepMine: () => setSettled(source),
        }
      : null;

  const set = useCallback((change: Values) => {
    setValues((held) => ({ ...held, ...change }));
    setErrors((held) =>
      Object.fromEntries(
        Object.entries(held).filter(([path]) => !Object.hasOwn(change, path.split('.')[0] ?? '')),
      ),
    );
  }, []);

  /** The server named the field: its sentence stands there, and goes when the field changes. */
  const { now } = act;
  useEffect(() => {
    if (now.state !== 'refused' || now.refusal.reason !== 'invalid' || now.refusal.field === undefined)
      return;
    const { field, next } = now.refusal;
    setErrors((held) => ({ ...held, [field]: next?.text ?? words('form.wrong') }));
  }, [now, words]);

  function submit(): void {
    // An empty field that may be left out is left out.
    const input = Object.fromEntries(
      Object.entries(values).filter(
        ([name, value]) =>
          value !== undefined && !(value === '' && contract?.input.shape[name]?.safeParse(undefined).success),
      ),
    );
    const checked = contract?.input.safeParse(input);
    const problems = checked?.error === undefined ? {} : problemsOf(checked.error, input, words);
    setErrors(problems);
    if (Object.keys(problems).length === 0) void act.act(input);
  }

  return {
    values,
    errors,
    isDirty,
    set,
    field(name) {
      drawn.current.add(name);
      return {
        value: values[name] as never,
        onChange: (value: unknown) => set({ [name]: value }),
        error: errors[name] ?? Object.entries(errors).find(([path]) => path.startsWith(`${name}.`))?.[1],
      };
    },
    shown: Object.fromEntries(Object.entries(values).filter(([name]) => !isSecret(contract, name))),
    stray: Object.entries(errors)
      .filter(([path]) => !drawn.current.has(path.split('.')[0] ?? ''))
      .map(([path, text]) => `${path}: ${text}`),
    submit,
    act,
    reset() {
      setValues(base);
      setErrors({});
      act.close();
    },
    changed,
  };
}
