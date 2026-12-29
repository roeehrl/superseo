/** What a run is for, in one sentence, and the records its brief names. Chapter 18 section 6. */
import { type AgentTypeKey, agentType, agentTypeKeys } from '@superseo/api-contract/manifest/agents';
import type { Trx } from '@superseo/db';

export interface RecordOfRun {
  readonly kind: string;
  readonly id: string;
  readonly name: string | null;
}

/** `run_content` of the kind `job`: what the run was asked. */
export interface StoredRequest {
  readonly kind: 'job' | 'turn' | 'chat';
  readonly brief?: unknown;
  readonly mode: string | null;
  readonly becomes: string | null;
  readonly campaign_id: string | null;
  readonly turn?: { readonly schedule: string | null };
  readonly chat?: { readonly thread_id: string };
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const objectOf = (value: unknown): Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

/** The fields of the briefs that name a record, over all agent types. */
const kindOfField: Readonly<Record<string, string>> = {
  task_id: 'task',
  draft_id: 'draft',
  source_id: 'product_source',
  source_ids: 'product_source',
  audience_id: 'audience',
  lead_id: 'lead',
  thread_id: 'mail_thread',
  session_id: 'browser_session',
  reading_id: 'reading',
};

/** The records that a request names, each once. */
export function recordsOf(request: StoredRequest): { kind: string; id: string }[] {
  const found = new Map<string, { kind: string; id: string }>();
  const add = (kind: string, id: unknown) => {
    if (typeof id === 'string' && uuid.test(id)) found.set(`${kind}:${id}`, { kind, id });
  };
  const brief = objectOf(request.brief);
  for (const [field, kind] of Object.entries(kindOfField)) {
    const value = brief[field];
    for (const id of Array.isArray(value) ? value : [value]) add(kind, id);
  }
  // The brief of an own subagent type lists its records itself.
  for (const entry of Array.isArray(brief.records) ? brief.records : []) {
    const { kind, id } = objectOf(entry);
    if (typeof kind === 'string') add(kind, id);
  }
  add('campaign', request.campaign_id);
  if (request.chat !== undefined) add('chat_thread', request.chat.thread_id);
  return [...found.values()];
}

/**
 * The names of records, by `kind:id`. The subject of a mail and the name of a lead came from outside, so these
 * have none here.
 */
export async function namesOf(
  trx: Trx,
  orgId: string,
  records: readonly { kind: string; id: string }[],
): Promise<ReadonlyMap<string, string>> {
  const names = new Map<string, string>();
  const idsOf = (kind: string) => [
    ...new Set(records.filter((entry) => entry.kind === kind && uuid.test(entry.id)).map(({ id }) => id)),
  ];
  const add = (kind: string, rows: readonly { id: string; name: string | null }[]) => {
    for (const { id, name } of rows) if (name !== null && name !== '') names.set(`${kind}:${id}`, name);
  };
  const titled = [
    ['task', 'tasks'],
    ['draft', 'drafts'],
    ['chat_thread', 'chat_threads'],
  ] as const;
  for (const [kind, table] of titled) {
    const ids = idsOf(kind);
    if (ids.length === 0) continue;
    const rows = await trx
      .selectFrom(table)
      .select(['id', 'title as name'])
      .where('org_id', '=', orgId)
      .where('id', 'in', ids)
      .execute();
    add(kind, rows);
  }
  const named = [
    ['audience', 'audiences'],
    ['campaign', 'campaigns'],
  ] as const;
  for (const [kind, table] of named) {
    const ids = idsOf(kind);
    if (ids.length === 0) continue;
    const rows = await trx
      .selectFrom(table)
      .select(['id', 'name'])
      .where('org_id', '=', orgId)
      .where('id', 'in', ids)
      .execute();
    add(kind, rows);
  }
  const sources = idsOf('product_source');
  if (sources.length > 0) {
    const rows = await trx
      .selectFrom('product_sources')
      .select(['id', 'repository', 'url', 'store_item_id'])
      .where('org_id', '=', orgId)
      .where('id', 'in', sources)
      .execute();
    add(
      'product_source',
      rows.map((row) => ({ id: row.id, name: row.repository ?? row.url ?? row.store_item_id })),
    );
  }
  return names;
}

export const agentNameOf = (type: string, ownName: string | null): string => {
  const key = agentTypeKeys.find((known) => known === type);
  return key === undefined ? (ownName ?? 'Own subagent') : agentType(key).name;
};

const counted = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;
const lengthOf = (value: unknown): number => (Array.isArray(value) ? value.length : 0);

/** One sentence for each type, from the brief it takes. A brief that asks in words is shown in those words. */
export function whatOf(type: string, request: StoredRequest, names: ReadonlyMap<string, string>): string {
  if (request.kind === 'chat') {
    const title = names.get(`chat_thread:${request.chat?.thread_id}`);
    return title === undefined ? 'Answers in a chat' : `Answers in the chat “${title}”`;
  }
  if (request.kind === 'turn') {
    const schedule = request.turn?.schedule ?? null;
    return schedule === null
      ? 'Works through what happened since its last turn'
      : `Its turn on a schedule: ${schedule.replaceAll('_', ' ')}`;
  }
  const brief = objectOf(request.brief);
  for (const field of ['question', 'goal', 'job']) {
    const words = brief[field];
    if (typeof words === 'string' && words.trim() !== '') return words.trim();
  }
  const about = (kind: string, field: string): string | undefined => {
    const name = names.get(`${kind}:${String(brief[field] ?? '')}`);
    return name === undefined ? undefined : `“${name}”`;
  };
  const { mode, becomes } = request;
  switch (type as AgentTypeKey) {
    case 'learner': {
      const count = lengthOf(brief.source_ids);
      return count === 0
        ? 'Learns the product from its sources'
        : `Learns the product from ${counted(count, 'source', 'sources')}`;
    }
    case 'auditor':
      return `Audits ${about('product_source', 'source_id') ?? 'the product'}`;
    case 'planner':
      return brief.revision === undefined || brief.revision === null
        ? 'Works out the plan'
        : 'Works out a change of the plan';
    case 'drafter':
      return `Writes ${about('draft', 'draft_id') ?? about('task', 'task_id') ?? 'a draft'}`;
    case 'reviewer':
      return `Checks ${about('draft', 'draft_id') ?? 'a draft'}`;
    case 'listener':
      return Array.isArray(brief.candidates)
        ? `Reads ${counted(brief.candidates.length, 'conversation', 'conversations')} that may fit`
        : 'Looks at a placement again';
    case 'sorter':
      return 'Sorts a reply';
    case 'analyst':
      return 'Explains a reading';
    case 'outreach': {
      const audience = about('audience', 'audience_id');
      if (mode === 'find') return `Finds people for ${audience ?? 'an audience'}`;
      if (mode === 'qualify') return 'Checks whether a person fits';
      return typeof brief.thread_id === 'string' ? 'Writes an answer to a reply' : 'Writes to a person';
    }
    default:
      return becomes ?? `A job of the ${agentNameOf(type, null)}`;
  }
}
