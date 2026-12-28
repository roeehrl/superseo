import type { EventName } from '@superseo/api-contract/manifest/events';
import type { MainOperationName } from '@superseo/api-contract/registry';
import type { LiveEvent } from '../live/reader.ts';

type GroupOf<Name extends string> = Name extends `${infer Group}.${string}` ? Group : never;
/**
 * The name of an event, or `lesson.*` for all of one record. A change with no event of its own is named after its
 * operation (`services/api/src/hub/write.ts`), so operation groups such as `billing.*` are valid patterns too.
 */
export type EventPattern = EventName | `${GroupOf<EventName>}.*` | `${GroupOf<MainOperationName>}.*`;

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
