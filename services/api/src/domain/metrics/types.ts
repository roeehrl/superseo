/** What `values.ts` is asked for and what it answers. */
import type { MetricValue } from '@superseo/api-contract/ops/main/metric';
import type { DayRow, Subject } from './rows.ts';
import type { Window } from './window.ts';

type WithDate<Item> = Omit<Item, 'fetched_at'> & { readonly fetched_at: Date | null };
/** `metricValueSchema`, before it is written as JSON. */
export type Value = WithDate<Omit<MetricValue, 'parts'>> & {
  readonly parts: WithDate<MetricValue['parts'][number]>[];
};
export interface Point {
  readonly day: string;
  readonly value: number | null;
  readonly parts: { source: string; value: number | null }[];
  readonly withheld: boolean;
  readonly is_provisional: boolean;
}
export interface Read {
  readonly value: Value;
  readonly series: Point[] | null;
  /** The rows of the window that the value was made of, and for a rate those of both its parts. */
  readonly rows: readonly DayRow[];
}

export interface Asked {
  readonly window: Window;
  readonly compare: boolean;
  readonly subjects: readonly Subject[];
  readonly by?: string | undefined;
  readonly dimensions?: Readonly<Record<string, string>> | undefined;
  readonly series?: 'day' | 'week' | undefined;
}

export type Dimensions = Readonly<Record<string, string>>;
