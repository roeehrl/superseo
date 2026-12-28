import type { TextStyle, ViewStyle } from 'react-native';

export interface Option<Value extends string = string> {
  readonly value: Value;
  readonly label: string;
  readonly disabled?: boolean;
}

/** What the two sides of the platform are given to draw a choice from a list. */
export interface ChoiceProps {
  id: string;
  label: string;
  labelledBy: string | undefined;
  describedBy: string | undefined;
  invalid: boolean;
  options: readonly Option[];
  value: string | null;
  onChange(value: string): void;
  disabled: boolean;
  box: ViewStyle;
  text: TextStyle;
  /** What stands there while nothing is chosen. */
  empty: string;
  /** The word on the button that closes the list of a phone. */
  close: string;
}

/** The same for a day or a time of day. */
export interface MomentProps {
  id: string;
  label: string;
  labelledBy: string | undefined;
  describedBy: string | undefined;
  invalid: boolean;
  kind: 'date' | 'time';
  /** `2027-01-14`, `09:30`, or nothing. */
  value: string;
  onChange(value: string): void;
  min: string | undefined;
  max: string | undefined;
  disabled: boolean;
  box: ViewStyle;
  text: TextStyle;
}

const shapes = { date: /^\d{4}-\d{2}-\d{2}$/, time: /^\d{2}:\d{2}$/ } as const;

/** Puts the marks between the digits that a person types on a phone, where there is no picker of the page. */
export function typedMoment(kind: 'date' | 'time', typed: string): string {
  const digits = typed.replace(/\D/g, '');
  const parts =
    kind === 'date'
      ? [digits.slice(0, 4), digits.slice(4, 6), digits.slice(6, 8)]
      : [digits.slice(0, 2), digits.slice(2, 4)];
  return parts.filter((part) => part !== '').join(kind === 'date' ? '-' : ':');
}

/** Whether it is a day or a time that exists, and inside its bounds. */
export function isMoment(kind: 'date' | 'time', value: string, min?: string, max?: string): boolean {
  if (!shapes[kind].test(value)) return false;
  if (kind === 'time') {
    const [hours, minutes] = value.split(':').map(Number) as [number, number];
    if (hours > 23 || minutes > 59) return false;
  } else {
    const at = new Date(`${value}T00:00:00Z`);
    if (Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== value) return false;
  }
  return (min === undefined || value >= min) && (max === undefined || value <= max);
}
