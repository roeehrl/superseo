import type { EventName } from '@superseo/api-contract/manifest/events';
import type { LiveEvent } from '../live/reader.ts';

type GroupOf<Name extends string> = Name extends `${infer Group}.${string}` ? Group : never;
/** The name of an event, or `lesson.*` for all of one record. Chapter 21, and the manifest of events. */
export type EventPattern = EventName | `${GroupOf<EventName>}.*`;

export interface RecordRef {
  /** The kind of the record as the server names it in an event: `run`, `connection`. */
  readonly kind: string;
  readonly id: string;
}

/** What makes a reading old. */
export interface DependsOn {
  readonly events: readonly EventPattern[];
  /** The records whose work in progress it shows. */
  readonly records?: readonly RecordRef[] | undefined;
}

export const concerns = ({ events }: DependsOn, { name }: Pick<LiveEvent, 'name'>): boolean =>
  events.some((pattern) =>
    pattern.endsWith('.*') ? name.startsWith(pattern.slice(0, -1)) : name === pattern,
  );

export const shows = ({ records = [] }: DependsOn, { kind, id }: RecordRef): boolean =>
  records.some((record) => record.kind === kind && record.id === id);
