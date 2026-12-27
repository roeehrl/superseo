/**
 * What the frame itself reads. The frame is one for both apps, so each reading says whose operation it is and is
 * silent in the other app, before a session and where the person belongs to no organization.
 */
import type { DependsOn } from '../data/events.ts';
import { type Read, useReadOperation } from '../data/read.ts';
import { useEngine } from '../define/engine.ts';
import { useStore } from '../define/store.ts';
import type { AnyOperation, DataOf, InputOf, Server } from '../define/types.ts';

function useIsIn(server: Server): boolean {
  const { app, session } = useEngine();
  const now = useStore(session);
  if (app.server !== server || now.state !== 'signed_in') return false;
  return server === 'admin' || now.person.org_id !== null;
}

export function useMainRead<Operation extends AnyOperation<'main'>>(
  operation: Operation,
  input: InputOf<'main', Operation> | null,
  on: DependsOn,
): Read<DataOf<'main', Operation>> {
  const isIn = useIsIn('main');
  return useReadOperation(operation, isIn ? (input as object | null) : null, on) as Read<
    DataOf<'main', Operation>
  >;
}

export function useAdminRead<Operation extends AnyOperation<'admin'>>(
  operation: Operation,
  input: InputOf<'admin', Operation> | null,
  on: DependsOn,
): Read<DataOf<'admin', Operation>> {
  const isIn = useIsIn('admin');
  return useReadOperation(operation, isIn ? (input as object | null) : null, on) as Read<
    DataOf<'admin', Operation>
  >;
}

/** How many rows a list has, as the menu writes it. One more page makes it "200+". */
export interface Count {
  readonly count: number;
  readonly isMore: boolean;
}
export const mostCounted = 200;
export function countOf(read: Read<unknown>): Count | null {
  if (read.state !== 'ready') return null;
  const { items, next_cursor } = read.data as { items?: readonly unknown[]; next_cursor?: string | null };
  return items === undefined ? null : { count: items.length, isMore: (next_cursor ?? null) !== null };
}
