/**
 * A form over the input of an operation. The contract's own schema says what fits, so the page and the server never
 * disagree, and there is no second list of rules.
 *
 *   const form = useForm('lesson.update', { initial: { lesson_id, text }, source: { text: lesson.text } });
 *   const text = form.field('text');
 *   <Field label={...} error={text.error}><Input value={text.value ?? ''} onChange={text.onChange} /></Field>
 *   <ActButton form={form} label={t('lessons.save')} kind="ink" />
 */
import { isBuiltContract, type OperationContract } from '@superseo/api-contract/ops/contract';
import { walkSchema } from '@superseo/api-contract/ops/walk';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ActOptions } from '../data/act.ts';
import { canonical } from '../data/cache.ts';
import { type Act, useActOperation } from '../data/use-act.ts';
import { contractOf } from '../define/app.ts';
import { useEngine } from '../define/engine.ts';
import { problemsOf } from './problems.ts';

export interface FormOptions<Input, Data> extends Pick<ActOptions<Data, Input>, 'onDone'> {
  /**
   * What it begins with. Another record begins it anew: where an id in it changes, which is a field `id` or `..._id`
   * that `source` has not, or where `record` does.
   */
  readonly initial: Partial<Input>;
  /** Which record this is, where no id in `initial` says so. */
  readonly record?: string | undefined;
  /**
   * The record as the page reads it now, in the fields of the form. When it changes under a person who has edits,
   * nothing is overwritten: `changed` says so, with both (18a section 6).
   */
  readonly source?: Partial<Input> | undefined;
  /**
   * Where the page goes once it is done, such as to the record that was made: `thenGo: ({ id }) => go('Lead', { lead: id })`.
   * It comes after `onDone`, when the form has let go of its edits, so nobody is asked about them. What was typed after
   * the send is an edit that would be lost: then the page stays.
   */
  readonly thenGo?: ((data: Data, input: Input) => void) | undefined;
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

/** A field that holds a password or a key, however deep. What was typed goes as soon as it was sent. */
const isSecret = (contract: OperationContract, name: string): boolean => {
  const field = contract.input.shape[name];
  let found = false;
  if (field !== undefined)
    walkSchema(field, ({ tag }) => {
      found ||= tag?.kind === 'secret';
    });
  return found;
};

const isId = (name: string) => name === 'id' || name.endsWith('_id');
const isEmpty = (value: unknown) => value === undefined || value === null || value === '';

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
  const heldNow = useRef('');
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

  /* Another record in the same place, as in a drawer that stays open while the list beside it is walked. */
  const ofSource = options.source ?? {};
  const ids = Object.entries(options.initial).filter(
    ([name]) => isId(name) && !Object.hasOwn(ofSource, name),
  );
  const record = JSON.stringify([options.record ?? null, canonical(Object.fromEntries(ids))]);
  const [heldRecord, setHeldRecord] = useState(record);
  const source = options.source === undefined ? null : JSON.stringify(canonical(options.source));
  const heldSource = useRef(source);
  const skippedSource = useRef<{ readonly key: string; readonly value: Values } | null>(null);
  if (heldRecord !== record) {
    // Before anything is drawn: what was typed belongs to the other one, and must not be sent to this one.
    setHeldRecord(record);
    setBase(options.initial);
    setValues(options.initial);
    setErrors({});
    setSettled(null);
    heldSource.current = source;
    skippedSource.current = null;
  }

  heldNow.current = record;
  // What an act said about the other record is not said of this one.
  const saidOf = useRef(record);

  const isDirty = !same(values, base);
  useEffect(() => (isDirty ? holds.hold('dirty') : undefined), [holds, isDirty]);
  /** What it begins with beside the record, which may come later, or change. */
  const beside = JSON.stringify(
    canonical(
      Object.fromEntries(Object.entries(options.initial).filter(([name]) => !Object.hasOwn(ofSource, name))),
    ),
  );
  const heldBeside = useRef(beside);
  /** The fields as they stood when they were sent. */
  const asSent = useRef<{ readonly record: string; readonly values: Values } | null>(null);
  /** What was answered about the record that stands here, for `thenGo`. State, so that it comes with the clean form. */
  const [answered, setAnswered] = useState<{ readonly data: unknown; readonly input: Values } | null>(null);
  const tookOurs = useRef(false);
  const act = useActOperation(operation, {
    ...(options.refresh === undefined ? {} : { refresh: options.refresh }),
    forgets: true,
    // Also where it waits for a yes or leaves by itself: the server has it, and it is no unsaved edit any more.
    onTaken: () => {
      const sent = asSent.current;
      asSent.current = null;
      tookOurs.current = sent !== null && sent.record === record;
      if (sent === null || sent.record !== record) return;
      if (contract === null) {
        // Nobody can say which of these is a secret, so none of them stays.
        const clean = { ...options.initial, ...options.source };
        setBase(clean);
        setValues(clean);
        heldSource.current = source;
        skippedSource.current = null;
        return;
      }
      const open = (all: Values): Values =>
        Object.fromEntries(
          Object.entries(all).map(([name, value]) => [name, isSecret(contract, name) ? undefined : value]),
        );
      // What was typed since then is an edit again. The record as it stands behind the form is older than this.
      setBase(open(sent.values));
      setValues(open(latest.current));
      setSettled(source);
      heldSource.current = source;
      skippedSource.current = null;
      heldBeside.current = beside;
    },
    onDone: (data: unknown, input: Values) => {
      options.onDone?.(data, input);
      if (options.thenGo !== undefined && tookOurs.current) setAnswered({ data, input });
    },
  } as ActOptions<never, never>);

  const { thenGo } = options;
  useEffect(() => {
    if (answered === null) return;
    // The hold of the edits was given back just before this, with the render that made the form clean.
    setAnswered(null);
    if (!isDirty) thenGo?.(answered.data, answered.input);
  }, [answered, isDirty, thenGo]);

  const { close } = act;
  useEffect(() => {
    if (saidOf.current === record) return;
    saidOf.current = record;
    close();
  }, [record, close]);

  /** The fields that the page asked for. */
  const drawn = useRef(new Set<string>());

  /* The record behind the form. */
  const names = Object.keys(options.source ?? {});
  const theirs = names.filter((name) => !same(options.source?.[name], base[name]));
  const theirsNow = useRef(options.source);
  theirsNow.current = options.source;
  useEffect(() => {
    if (source === null || theirsNow.current === undefined) {
      skippedSource.current = null;
      return;
    }
    if (isDirty) {
      if (source !== heldSource.current) skippedSource.current = { key: source, value: theirsNow.current };
      return;
    }
    const pending = skippedSource.current;
    if (source !== heldSource.current || pending !== null) {
      const next = pending !== null && pending.key === source ? pending.value : theirsNow.current;
      heldSource.current = source;
      skippedSource.current = null;
      setBase((held) => ({ ...held, ...next }));
      setValues((held) => ({ ...held, ...next }));
    }
  }, [source, isDirty]);
  useEffect(() => {
    if (heldBeside.current === beside || isDirty) return;
    heldBeside.current = beside;
    setBase((held) => ({ ...held, ...JSON.parse(beside) }));
    setValues((held) => ({ ...held, ...JSON.parse(beside) }));
  }, [beside, isDirty]);

  const changed: Changed<Values> | null =
    isDirty && theirs.length > 0 && settled !== source && !act.isBusy
      ? {
          by: options.sourceBy ?? null,
          fields: theirs.map((name) => ({ name, theirs: options.source?.[name], yours: values[name] })),
          takeTheirs() {
            // The fields that they changed. An edit of another one is still the person's, and still unsaved.
            const taken = Object.fromEntries(theirs.map((name) => [name, options.source?.[name]]));
            setBase((held) => ({ ...held, ...options.source }));
            set(taken);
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

  /**
   * An empty field that may be left out is left out where it was empty before. One that was emptied is sent, because
   * to leave it out would keep what it held.
   */
  function sendable(): { readonly input: Values; readonly stuck: readonly string[] } {
    const input: Record<string, unknown> = {};
    const stuck: string[] = [];
    for (const [name, value] of Object.entries(values)) {
      if (value === undefined) continue;
      const field = contract?.input.shape[name];
      if (value !== '' || field === undefined || !field.safeParse(undefined).success) input[name] = value;
      else if (isEmpty(base[name])) continue;
      else if (field.safeParse('').success) input[name] = '';
      else if (field.safeParse(null).success) input[name] = null;
      else stuck.push(name);
    }
    return { input, stuck };
  }

  /** The server named the field: its sentence stands there, and goes when the field changes. */
  const { now } = act;
  useEffect(() => {
    if (now.state !== 'refused' || now.refusal.reason !== 'invalid' || now.refusal.field === undefined)
      return;
    // It was sent about the record that stood here before.
    if (asSent.current?.record !== heldNow.current) return;
    const { field, next } = now.refusal;
    setErrors((held) => ({ ...held, [field]: next?.text ?? words('form.wrong') }));
  }, [now, words]);

  function submit(): void {
    const { input, stuck } = sendable();
    const checked = contract?.input.safeParse(input);
    const problems = {
      ...(checked?.error === undefined ? {} : problemsOf(checked.error, input, words)),
      ...Object.fromEntries(stuck.map((name) => [name, words('form.needed')])),
    };
    setErrors(problems);
    if (Object.keys(problems).length > 0) return;
    if (!act.isBusy) asSent.current = { record, values };
    void act.act(input);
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
    // Before the contract is read nobody knows which field is a secret, so none is shown.
    shown:
      contract === null
        ? {}
        : Object.fromEntries(Object.entries(values).filter(([name]) => !isSecret(contract, name))),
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
