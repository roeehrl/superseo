/** The fields of any input schema. 18b section 4.5: the command box makes a form for whatever operation is chosen. */
import { Button, Col, DateInput, Field, Input, Mono, Row, Select, Text, Textarea } from '@superseo/ui';
import { useState } from 'react';
import { View } from 'react-native';
import { useEngine } from '../define/engine.ts';
import { useFrameWords } from '../shell/words.ts';
import {
  beginningOf,
  begunWith,
  changed,
  dayAndTimeOf,
  type FieldPlan,
  labelOf,
  momentOf,
  optionOf,
  unread,
} from './schema.ts';

export interface Known {
  readonly value: string;
  readonly label: string;
}

interface Around {
  /** What is wrong, by the path of the field. */
  readonly errors: Readonly<Record<string, string>>;
  /** What may be chosen in place of an id, by the name of the field: the products. */
  readonly known: Readonly<Record<string, readonly Known[]>>;
  /** What the page knows of the fields: the product, the record that is open. */
  readonly page?: Readonly<Record<string, string>> | undefined;
  /** On Enter. It runs nothing that needs a confirmation. */
  readonly onSubmit: () => void;
}

interface PlanProps {
  readonly plan: FieldPlan;
  readonly name: string;
  readonly path: string;
  readonly needed: boolean;
  readonly value: unknown;
  readonly onChange: (value: unknown) => void;
  readonly around: Around;
}

const isObject = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const within = (path: string, name: string | number) => (path === '' ? String(name) : `${path}.${name}`);
const textOf = (value: unknown) => (value === undefined || value === null ? '' : String(value));

export interface SchemaFormProps extends Around {
  readonly plan: FieldPlan;
  readonly value: Readonly<Record<string, unknown>>;
  readonly onChange: (value: Readonly<Record<string, unknown>>) => void;
}

export function SchemaForm({ plan, value, onChange, ...around }: SchemaFormProps) {
  return (
    <Fields
      plan={plan}
      name=""
      path=""
      needed
      value={value}
      onChange={(next) => onChange(isObject(next) ? next : {})}
      around={around}
    />
  );
}

/** One part of the schema. What holds others stands in a box of its own, one deeper. */
function Fields(props: PlanProps) {
  const { plan } = props;
  switch (plan.kind) {
    case 'group':
      return <Group {...props} plan={plan} />;
    case 'list':
      return <ListOf {...props} plan={plan} />;
    case 'pairs':
      return <Pairs {...props} plan={plan} />;
    case 'one_of':
      return <OneOf {...props} plan={plan} />;
    case 'or_none':
      return <OrNone {...props} plan={plan} />;
    case 'any':
      return <AnyValue {...props} />;
    case 'moment':
      return <Moment {...props} />;
    default:
      return <Plain {...props} plan={plan} />;
  }
}

function useNote(needed: boolean): { readonly note?: string } {
  const { t } = useFrameWords();
  return needed ? {} : { note: t('palette.optional') };
}

function Inner({
  title,
  note,
  error,
  children,
}: {
  title: string;
  note?: string;
  error?: string | undefined;
  children: React.ReactNode;
}) {
  return (
    <View role="group" aria-label={title}>
      <Col gap={8}>
        {title === '' ? null : (
          <Row gap={6}>
            <Text size="small" weight={600}>
              {title}
            </Text>
            {note === undefined ? null : (
              <Text size="small" tone="faint">
                {note}
              </Text>
            )}
          </Row>
        )}
        {error === undefined ? null : (
          <Text size="small" tone="foul">
            {error}
          </Text>
        )}
        <View style={title === '' ? { gap: 12 } : { gap: 12, paddingStart: 12 }}>{children}</View>
      </Col>
    </View>
  );
}

function Group({
  plan,
  name,
  path,
  needed,
  value,
  onChange,
  around,
}: PlanProps & { plan: Extract<FieldPlan, { kind: 'group' }> }) {
  const note = useNote(needed);
  return (
    <Inner title={labelOf(name)} {...note} error={around.errors[path]}>
      {plan.fields.map((field) => (
        <Fields
          key={field.name}
          plan={field.plan}
          name={field.name}
          path={within(path, field.name)}
          needed={field.needed}
          value={isObject(value) ? value[field.name] : undefined}
          onChange={(next) => {
            const now = changed(value, field.name, next);
            // An optional part without a field in it was not given.
            onChange(!needed && Object.keys(now).length === 0 ? undefined : now);
          }}
          around={around}
        />
      ))}
    </Inner>
  );
}

function ListOf({
  plan,
  name,
  path,
  needed,
  value,
  onChange,
  around,
}: PlanProps & { plan: Extract<FieldPlan, { kind: 'list' }> }) {
  const { t } = useFrameWords();
  const note = useNote(needed);
  const rows = Array.isArray(value) ? (value as readonly unknown[]) : [];
  const [rowKeys, setRowKeys] = useState<{ readonly next: number; readonly ids: readonly number[] }>(() => ({
    next: rows.length,
    ids: Array.from({ length: rows.length }, (_, i) => i + 1),
  }));
  let ids = rowKeys.ids;
  if (rowKeys.ids.length < rows.length) {
    const added = rows.length - rowKeys.ids.length;
    ids = [...rowKeys.ids, ...Array.from({ length: added }, (_, i) => rowKeys.next + i + 1)];
    setRowKeys({ next: rowKeys.next + added, ids });
  } else if (rowKeys.ids.length > rows.length) {
    ids = rowKeys.ids.slice(0, rows.length);
    setRowKeys({ next: rowKeys.next, ids });
  }
  const label = labelOf(name);
  const put = (next: readonly unknown[]) => onChange(next.length === 0 && !needed ? undefined : next);
  const isExact = plan.minItems !== undefined && plan.minItems === plan.maxItems;
  const atMax = plan.maxItems !== undefined && rows.length >= plan.maxItems;
  const atMin = needed && plan.minItems !== undefined && rows.length <= plan.minItems;
  const limitNote = isExact
    ? t('palette.list_exact', { count: plan.minItems })
    : plan.minItems !== undefined && plan.maxItems !== undefined
      ? t('palette.list_between', { min: plan.minItems, max: plan.maxItems })
      : plan.maxItems !== undefined
        ? t('palette.list_max', { count: plan.maxItems })
        : plan.minItems !== undefined
          ? t('palette.list_min', { count: plan.minItems })
          : undefined;
  return (
    <Inner title={label} {...note} error={around.errors[path]}>
      {limitNote === undefined ? null : (
        <Text size="small" tone="faint">
          {limitNote}
        </Text>
      )}
      {rows.map((row, place) => (
        <Row key={ids[place]} align="end" gap={8}>
          <View style={{ flex: 1 }}>
            <Fields
              plan={plan.item}
              name={`${name} ${place + 1}`}
              path={within(path, place)}
              needed
              value={row === null ? undefined : row}
              // JSON has no undefined in a list, so an empty row is null until something is in it.
              onChange={(next) => put(rows.map((one, other) => (other === place ? (next ?? null) : one)))}
              around={around}
            />
          </View>
          <Button
            label={t('palette.remove', { what: `${label} ${place + 1}` })}
            kind="ghost"
            size="small"
            icon="x"
            disabled={atMin}
            onPress={() => {
              setRowKeys((prev) => ({
                next: prev.next,
                ids: prev.ids.filter((_, other) => other !== place),
              }));
              put(rows.filter((_, other) => other !== place));
            }}
          />
        </Row>
      ))}
      <Row>
        <Button
          label={t('palette.add', { what: label })}
          size="small"
          icon="plus"
          disabled={atMax}
          onPress={() => {
            setRowKeys((prev) => ({ next: prev.next + 1, ids: [...prev.ids, prev.next + 1] }));
            put([...rows, beginningOf(plan.item) ?? null]);
          }}
        />
      </Row>
    </Inner>
  );
}

function Pairs({
  plan,
  name,
  path,
  needed,
  value,
  onChange,
  around,
}: PlanProps & { plan: Extract<FieldPlan, { kind: 'pairs' }> }) {
  const { t } = useFrameWords();
  const note = useNote(needed);
  const [adding, setAdding] = useState('');
  const held = isObject(value) ? value : {};
  const names = plan.names ?? Object.keys(held);
  const add = () => {
    const key = adding.trim();
    if (key === '' || key in held) return;
    onChange({ ...held, [key]: beginningOf(plan.value) ?? null });
    setAdding('');
  };
  return (
    <Inner title={labelOf(name)} {...note} error={around.errors[path]}>
      {names.map((key) => (
        <Fields
          key={key}
          plan={plan.value}
          name={key}
          path={within(path, key)}
          needed={false}
          value={held[key] === null ? undefined : held[key]}
          onChange={(next) => {
            const now = changed(held, key, next);
            onChange(!needed && Object.keys(now).length === 0 ? undefined : now);
          }}
          around={around}
        />
      ))}
      {plan.names !== null ? null : (
        <Row align="end" gap={8}>
          <View style={{ flex: 1 }}>
            <Field label={t('palette.pair_name')}>
              <Input value={adding} onChange={setAdding} onSubmit={add} mono />
            </Field>
          </View>
          <Button label={t('palette.add', { what: labelOf(name) })} size="small" icon="plus" onPress={add} />
        </Row>
      )}
    </Inner>
  );
}

function OneOf({
  plan,
  name,
  path,
  needed,
  value,
  onChange,
  around,
}: PlanProps & { plan: Extract<FieldPlan, { kind: 'one_of' }> }) {
  const { t } = useFrameWords();
  const { words } = useEngine();
  const note = useNote(needed);
  const [chosen, setChosen] = useState(() => optionOf(plan, value));
  const option = chosen === null ? undefined : plan.options[chosen];
  const label = labelOf(name);
  return (
    <Inner title={label} {...note}>
      <Field label={t('palette.which', { what: label })} error={around.errors[path]}>
        <Select
          options={plan.options.map((one, place) => ({ value: String(place), label: labelOf(one.name) }))}
          value={chosen === null ? null : String(chosen)}
          onChange={(place) => {
            setChosen(Number(place));
            const next = plan.options[Number(place)];
            onChange(next === undefined ? undefined : begunWith(next.plan, around.page ?? {}));
          }}
          empty={t('palette.choose')}
          closeLabel={words('answer.close')}
        />
      </Field>
      {option === undefined ? null : (
        <Fields
          key={chosen}
          plan={option.plan}
          name={option.name}
          path={path}
          needed
          value={value}
          onChange={onChange}
          around={around}
        />
      )}
    </Inner>
  );
}

function OrNone({ plan, ...props }: PlanProps & { plan: Extract<FieldPlan, { kind: 'or_none' }> }) {
  const { t } = useFrameWords();
  const isNone = props.value === null;
  return (
    <Col gap={4}>
      {isNone ? (
        <Field label={labelOf(props.name)}>
          <Text tone="faint">{t('palette.none_value')}</Text>
        </Field>
      ) : (
        <Fields {...props} plan={plan.plan} />
      )}
      <Row>
        <Button
          label={t(isNone ? 'palette.give_value' : 'palette.set_none', { what: labelOf(props.name) })}
          kind="ghost"
          size="small"
          pressed={isNone}
          onPress={() => props.onChange(isNone ? undefined : null)}
        />
      </Row>
    </Col>
  );
}

function AnyValue({ name, path, needed, value, onChange, around }: PlanProps) {
  const { t } = useFrameWords();
  const note = useNote(needed);
  const [text, setText] = useState(() =>
    value === undefined || value === unread ? '' : JSON.stringify(value, null, 2),
  );
  const [isWrong, setWrong] = useState(false);
  return (
    <Field
      label={labelOf(name)}
      {...note}
      hint={t('palette.json')}
      error={isWrong ? t('palette.json_wrong') : around.errors[path]}
    >
      <Textarea
        value={text}
        mono
        rows={3}
        onChange={(next) => {
          setText(next);
          if (next.trim() === '') {
            setWrong(false);
            onChange(undefined);
            return;
          }
          try {
            onChange(JSON.parse(next));
            setWrong(false);
          } catch {
            // It is on its way to being JSON, and nothing is sent until it is.
            setWrong(true);
            onChange(unread);
          }
        }}
      />
    </Field>
  );
}

function Moment({ name, path, needed, value, onChange, around }: PlanProps) {
  const { platform } = useEngine();
  const { t } = useFrameWords();
  const note = useNote(needed);
  const zone = platform.device.timeZone;
  const [parts, setParts] = useState(() => dayAndTimeOf(textOf(value), zone));
  const label = labelOf(name);
  const put = (next: typeof parts) => {
    setParts(next);
    onChange(momentOf(next.day, next.time === '' ? '00:00' : next.time, zone));
  };
  return (
    <Row gap={8} align="start" wrap>
      <View style={{ flex: 1, minWidth: 140 }}>
        <Field label={label} {...note} hint={t('palette.zone', { zone })} error={around.errors[path]}>
          <DateInput value={parts.day} onChange={(day) => put({ ...parts, day })} />
        </Field>
      </View>
      <View style={{ width: 120 }}>
        <Field label={t('palette.time_of', { what: label })}>
          <DateInput kind="time" value={parts.time} onChange={(time) => put({ ...parts, time })} />
        </Field>
      </View>
    </Row>
  );
}

type Simple = Extract<
  FieldPlan,
  { kind: 'text' | 'secret' | 'number' | 'yes_no' | 'date' | 'fixed' | 'choice' }
>;

function Plain({ plan, name, path, needed, value, onChange, around }: PlanProps & { plan: Simple }) {
  const { words } = useEngine();
  const { t } = useFrameWords();
  const note = useNote(needed);
  const label = labelOf(name);
  const field = { label, ...note, error: around.errors[path] };
  const known = around.known[name];
  const pick = (options: readonly Known[], put: (value: string) => void) => (
    <Field {...field}>
      <Select
        // A field that may be left out can be left out again.
        options={needed ? options : [{ value: '', label: t('palette.not_given') }, ...options]}
        value={value === undefined ? null : String(value)}
        onChange={(next) => (next === '' ? onChange(undefined) : put(next))}
        empty={t(needed ? 'palette.choose' : 'palette.not_given')}
        closeLabel={words('answer.close')}
      />
    </Field>
  );
  if (known !== undefined && plan.kind === 'text') return pick(known, onChange);
  switch (plan.kind) {
    case 'fixed':
      return (
        <Field {...field}>
          <Row gap={8}>
            <Mono>{String(plan.value)}</Mono>
            {needed ? null : (
              <Button
                label={t(value === undefined ? 'palette.give' : 'palette.leave_out', { what: label })}
                kind="ghost"
                size="small"
                onPress={() => onChange(value === undefined ? plan.value : undefined)}
              />
            )}
          </Row>
        </Field>
      );
    case 'choice':
      return pick(
        plan.values.map((one) => ({ value: one, label: labelOf(one) })),
        onChange,
      );
    case 'yes_no':
      return pick(
        [
          { value: 'true', label: t('palette.yes') },
          { value: 'false', label: t('palette.no') },
        ],
        (next) => onChange(next === 'true'),
      );
    case 'date':
      return (
        <Field {...field}>
          <DateInput value={textOf(value)} onChange={(next) => onChange(next === '' ? undefined : next)} />
        </Field>
      );
    case 'number':
      return (
        <Field {...field}>
          <Input
            type="number"
            value={textOf(value)}
            onSubmit={around.onSubmit}
            // What is no number stays as it was typed, and the contract says so.
            onChange={(next) =>
              onChange(
                next.trim() === '' ? undefined : /^-?\d+(\.\d+)?$/.test(next.trim()) ? Number(next) : next,
              )
            }
          />
        </Field>
      );
    case 'secret':
      return (
        <Field {...field}>
          <Text tone="faint">{t('palette.elsewhere')}</Text>
        </Field>
      );
    case 'text': {
      const put = (next: string) => onChange(next === '' ? undefined : next);
      return (
        <Field {...field}>
          {plan.long ? (
            <Textarea value={textOf(value)} onChange={put} />
          ) : (
            <Input
              value={textOf(value)}
              onChange={put}
              onSubmit={around.onSubmit}
              mono={plan.format === 'id'}
              type={plan.format === 'url' ? 'url' : plan.format === 'email' ? 'email' : 'text'}
            />
          )}
        </Field>
      );
    }
  }
}
