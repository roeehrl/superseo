/** A limit in the unit that a person thinks in: a count, dollars or gigabytes. The contract holds the smallest unit. */
import type { Formatter } from '@superseo/i18n';
import { useWords } from '@superseo/screens/define';
import { Checkbox, Col, Field, Input } from '@superseo/ui';
import { useState } from 'react';
import type { Limit } from './customer.ts';

type Unit = Limit['unit'];

const factors = { count: 1, micros: 1_000_000, bytes: 1_000_000_000 } as const satisfies Record<Unit, number>;

export function amount(format: Formatter, unit: Unit, value: number): string {
  if (unit === 'micros') return format.money(value);
  if (unit === 'count') return format.number(value);
  const [size, name] =
    value >= factors.bytes ? ([factors.bytes, 'gigabyte'] as const) : ([1_000_000, 'megabyte'] as const);
  return format.number(value / size, { style: 'unit', unit: name, maximumFractionDigits: 1 });
}

/** What was typed, in the unit of the contract. Undefined: it is no such number. */
export function amountOf(unit: Unit, typed: string): number | undefined {
  const text = typed.trim();
  if (!(unit === 'count' ? /^\d+$/ : /^\d+(\.\d+)?$/).test(text)) return undefined;
  const value = Math.round(Number(text) * factors[unit]);
  return Number.isSafeInteger(value) ? value : undefined;
}

const typedOf = (unit: Unit, value: number | null | undefined): string =>
  value === null || value === undefined ? '' : String(value / factors[unit]);

const unitWords = {
  count: 'adminCustomers.amount.count',
  micros: 'adminCustomers.amount.micros',
  bytes: 'adminCustomers.amount.bytes',
} as const satisfies Record<Unit, string>;

/** A number, or no limit at all. Give it the limit as its key. */
export function AmountField({
  label,
  hint,
  unit,
  value,
  onChange,
  error,
  anchor,
}: {
  label: string;
  hint?: string | undefined;
  unit: Unit;
  /** Null: no limit. Undefined: nothing that fits was typed yet. */
  value: number | null | undefined;
  onChange: (value: number | null | undefined) => void;
  error?: string | undefined;
  anchor: string;
}) {
  const { t } = useWords();
  const [typed, setTyped] = useState(() => typedOf(unit, value));
  // The record changed behind it, so what stands here is no longer what was typed.
  const shown = value === undefined || amountOf(unit, typed) === value ? typed : typedOf(unit, value);
  const isWrong = value !== null && shown.trim() !== '' && amountOf(unit, shown) === undefined;
  return (
    <Col gap={8}>
      <Field
        label={label}
        hint={hint}
        error={
          isWrong
            ? t(unit === 'count' ? 'adminCustomers.amount.whole' : 'adminCustomers.amount.number')
            : error
        }
        disabled={value === null}
      >
        <Input
          value={shown}
          unit={t(unitWords[unit])}
          onChange={(next) => {
            setTyped(next);
            onChange(amountOf(unit, next));
          }}
          maxLength={20}
          anchor={anchor}
        />
      </Field>
      <Checkbox
        label={t('adminCustomers.amount.none')}
        checked={value === null}
        onChange={(isNone) => onChange(isNone ? null : amountOf(unit, typed))}
        anchor={`${anchor}-none`}
      />
    </Col>
  );
}
