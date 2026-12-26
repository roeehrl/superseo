/**
 * Takes the change of a lesson out of the instructions: a new version of the layer without it, which becomes
 * current. The history is kept, and an item that somebody changed since is left as it is. Chapter 16
 * section 8, step 8. Both `lesson.rollback` and `decision.undo` do this.
 */
import { isDeepStrictEqual } from 'node:util';
import type { MachinePort, PortCall } from '@superseo/api-contract/ports';
import { type JsonObject, json, type Trx } from '@superseo/db';

interface Item {
  readonly id: string;
}

const itemsOf = (value: unknown): Item[] => value as Item[];
const byId = (items: readonly Item[]) => new Map(items.map((item) => [item.id, item]));

/** Answers the id of the new version, or null where the lesson changed nothing that is still there. */
export async function withdrawLesson(
  call: PortCall<Trx>,
  machines: MachinePort<Trx>,
  lesson: { readonly id: string; readonly instruction_version_id: string | null },
): Promise<string | null> {
  if (lesson.instruction_version_id === null) return null;
  const { trx } = call;
  const made = await trx
    .selectFrom('instruction_versions')
    .select(['id', 'instruction_id', 'version', 'items'])
    .where('id', '=', lesson.instruction_version_id)
    .executeTakeFirst();
  if (made === undefined) return null;
  await trx
    .selectFrom('instructions')
    .select('id')
    .where('id', '=', made.instruction_id)
    .forUpdate()
    .execute();
  const versions = trx
    .selectFrom('instruction_versions')
    .select(['id', 'version', 'items', 'summary'])
    .where('instruction_id', '=', made.instruction_id);
  const before = await versions
    .where('version', '<', made.version)
    .where('made_current_at', 'is not', null)
    .orderBy('version', 'desc')
    .limit(1)
    .executeTakeFirst();
  const current = await versions.where('state', '=', 'current').executeTakeFirst();
  const last = await versions.orderBy('version', 'desc').limit(1).executeTakeFirstOrThrow();
  if (current === undefined) return null;

  const old = byId(itemsOf(before?.items ?? []));
  const withLesson = byId(itemsOf(made.items));
  const now = itemsOf(current.items);
  const present = byId(now);
  const removed: string[] = [];
  const restored: string[] = [];
  const items = now.flatMap((item): Item[] => {
    const was = old.get(item.id);
    const lessons = withLesson.get(item.id);
    if (lessons === undefined || isDeepStrictEqual(was, lessons)) return [item];
    if (was === undefined) {
      removed.push(item.id);
      return [];
    }
    if (!isDeepStrictEqual(item, lessons)) return [item];
    restored.push(item.id);
    return [was];
  });
  // An item that the lesson retired comes back.
  for (const item of old.values()) {
    if (withLesson.has(item.id) || present.has(item.id)) continue;
    restored.push(item.id);
    items.push(item);
  }
  if (removed.length === 0 && restored.length === 0) return null;

  await machines.transition(call, {
    table: 'instruction_versions',
    id: current.id,
    to: 'superseded',
    as: 'lesson.rollback',
  });
  const { caller } = call;
  const membershipId = 'membershipId' in caller ? (caller.membershipId ?? null) : null;
  const loginId = caller.kind === 'person_agent' ? caller.loginId : null;
  const { id } = await trx
    .insertInto('instruction_versions')
    .values({
      org_id: call.orgId,
      instruction_id: made.instruction_id,
      version: last.version + 1,
      state: 'current',
      items: json(items) as never,
      summary: current.summary,
      diff: json({ removed, restored } as JsonObject),
      author_kind: caller.kind === 'person_agent' ? 'coding_agent' : 'person',
      created_by: membershipId,
      created_via_login_id: loginId,
      lesson_id: lesson.id,
      made_current_at: call.clock.now(),
      made_current_by: membershipId,
      made_current_via_login_id: loginId,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  await trx
    .updateTable('instructions')
    .set({ current_version_id: id })
    .where('id', '=', made.instruction_id)
    .execute();
  return id;
}
