/**
 * The terms of a standing approval as fields: its caps, its budget, its end and its hold. The page of one, the list
 * and the review ask for them in the same way, and each gives its own words. Chapter 28 section 2.1.
 */
import { standingLimits } from '@superseo/api-contract/manifest/standing-kinds';
import type { FieldProps } from '@superseo/screens/form';
import { dayIn, plusDays } from '@superseo/screens/records';
import { Col, Cols, DateInput, Field, Input, Segments } from '@superseo/ui';
import { useState } from 'react';

const dayMs = 86_400_000;

/** The day of a moment, as a field of a date holds it. */
export const dayOf = (at: string | number): string => new Date(at).toISOString().slice(0, 10);
/** The middle of the day: it is that day in the time zone of the organization too. */
export const momentOf = (day: string): string => `${day}T12:00:00.000Z`;
/** The days that a yes of now may name, from tomorrow to the longest period. */
export const endsBetween = (now: number) => ({
  min: plusDays(dayOf(now), 1),
  usual: plusDays(dayOf(now), standingLimits.default_days),
  max: plusDays(dayOf(now), standingLimits.max_days - 1),
});
/** Whole calendar days from `now` to `at` in `zone`. */
export const daysUntil = (at: string, now: number, zone = 'UTC'): number => {
  const from = Date.parse(`${dayIn(now, zone)}T00:00:00.000Z`);
  const to = Date.parse(`${dayIn(at, zone)}T00:00:00.000Z`);
  return Math.max(0, Math.round((to - from) / dayMs));
};

export interface Caps {
  readonly per_day?: number | null | undefined;
  readonly per_week?: number | null | undefined;
}

export interface TermWords {
  readonly per_day: string;
  readonly per_week: string;
  readonly day_hint?: string | undefined;
  readonly week_hint?: string | undefined;
  readonly budget: string;
  readonly budget_unit: string;
  readonly budget_hint?: string | undefined;
  readonly ends: string;
  readonly ends_hint?: string | undefined;
  readonly hold: string;
  readonly hold_none: string;
  /** "30 minutes" of a number of minutes. */
  readonly holdOf: (minutes: number) => string;
}

const holds = [0, 30, 120, 1440] as const;
const centsOf = (text: string): number | undefined =>
  /^\d{1,7}(?:\.\d{1,2})?$/.test(text) ? Math.round(Number(text) * 100) : undefined;

/** Dollars, as a person types them. What is no amount is no value, so it cannot be sent. */
function Dollars({ field, unit }: { field: FieldProps<number | undefined>; unit: string }) {
  const [text, setText] = useState<string | null>(null);
  // Typed text stays as it is for as long as it says the value of the form.
  const isMine = text !== null && centsOf(text) === field.value;
  return (
    <Input
      type="number"
      value={isMine ? text : field.value === undefined ? '' : String(field.value / 100)}
      onChange={(typed) => {
        setText(typed);
        field.onChange(centsOf(typed));
      }}
      unit={unit}
      anchor="field-budget"
    />
  );
}

export function Terms({
  words,
  caps,
  capErrors,
  budget,
  ends,
  hold,
  between,
  leastHold = 0,
}: {
  words: TermWords;
  caps: FieldProps<Caps | undefined>;
  capErrors: Readonly<Record<string, string>>;
  budget: FieldProps<number | undefined>;
  ends: FieldProps<string | undefined>;
  hold: FieldProps<number | undefined>;
  between: { readonly min: string; readonly max: string };
  /** A hold that holds already only becomes longer. */
  leastHold?: number;
}) {
  const cap = (key: 'per_day' | 'per_week') => {
    const value = caps.value?.[key];
    return (
      <Input
        type="number"
        value={value === undefined || value === null ? '' : String(value)}
        onChange={(typed) =>
          caps.onChange({ ...caps.value, [key]: /^\d{1,6}$/.test(typed) ? Number(typed) : null })
        }
        anchor={`field-${key}`}
      />
    );
  };
  const minutes = hold.value ?? 0;
  const offered = [...new Set<number>([...holds.filter((one) => one >= leastHold), leastHold, minutes])].sort(
    (a, b) => a - b,
  );
  return (
    <Col gap={16}>
      <Cols min={200}>
        <Field
          label={words.per_day}
          hint={words.day_hint}
          error={capErrors['caps.per_day'] ?? capErrors.caps}
        >
          {cap('per_day')}
        </Field>
        <Field label={words.per_week} hint={words.week_hint} error={capErrors['caps.per_week']}>
          {cap('per_week')}
        </Field>
        <Field label={words.budget} hint={words.budget_hint} error={budget.error}>
          <Dollars field={budget} unit={words.budget_unit} />
        </Field>
        <Field label={words.ends} hint={words.ends_hint} error={ends.error}>
          <DateInput
            value={ends.value === undefined ? '' : dayOf(ends.value)}
            onChange={(day) => ends.onChange(day === '' ? undefined : momentOf(day))}
            min={between.min}
            max={between.max}
            anchor="field-ends"
          />
        </Field>
      </Cols>
      <Field label={words.hold} error={hold.error} group>
        <Segments
          value={String(minutes)}
          onChange={(value) => hold.onChange(Number(value))}
          options={offered.map((one) => ({
            value: String(one),
            label: one === 0 ? words.hold_none : words.holdOf(one),
          }))}
          anchor="field-hold"
        />
      </Field>
    </Col>
  );
}
