/**
 * The release notes and the labels that go to the organization's own repository. Chapter 12 sections 5.1 and 5.5.
 * The jobs `send.release_draft` and `send.labels` ask GitHub, in the steps of `pull-requests.ts`.
 */
import type { IssueLabels } from '@superseo/api-contract/ops/main/source';
import type { MachinePort } from '@superseo/api-contract/ports';
import { json, type Tasks, type Trx } from '@superseo/db';
import type { Selectable } from 'kysely';
import { z } from 'zod';
import { waitForCustomer } from './pull-requests.ts';
import {
  type At,
  askedDraft,
  type Draft,
  type JobAt,
  namedRepository,
  ownRepository,
  stillStands,
} from './repository.ts';

type Machines = Pick<MachinePort<Trx>, 'transition' | 'created'>;

export interface ToWrite {
  readonly connection_id: string;
  readonly method: string;
  readonly args: Readonly<Record<string, unknown>>;
  readonly key: string;
}

/** `drafts.release_saved`. */
const savedSchema = z.strictObject({ tag: z.string(), name: z.string(), version_id: z.uuid() });

/**
 * What the last save left at GitHub under the same tag. The adapter writes over a draft release only while it still
 * says that, so nothing that the maintainer wrote there is lost.
 */
async function savedBefore(
  { trx, orgId }: At,
  draft: Draft,
): Promise<{ readonly name: string; readonly body: string } | null> {
  if (draft.release_saved === null) return null;
  const saved = savedSchema.parse(draft.release_saved);
  if (saved.tag !== draft.release_tag) return null;
  const version = await trx
    .selectFrom('draft_versions')
    .select('body')
    .where('org_id', '=', orgId)
    .where('draft_id', '=', draft.id)
    .where('id', '=', saved.version_id)
    .executeTakeFirst();
  return version === undefined ? null : { name: saved.name, body: version.body ?? '' };
}

/**
 * For the job: the draft release as `host.write` takes it. Null: nothing waits. It refuses what stopped being
 * allowed since, as `pullRequestToOpen` does.
 */
export async function releaseDraftToSave(
  call: JobAt,
  draftId: string,
): Promise<{ readonly product_id: string; readonly write: ToWrite } | null> {
  const asked = await askedDraft(call, draftId);
  if (asked === null || asked.draft.release_tag === null) return null;
  const { draft, version } = asked;
  await stillStands(call, draft, version);
  const target = await ownRepository(call, draft.product_id, namedRepository(draft), 'releases.write');
  const replaces = await savedBefore(call, draft);
  return {
    product_id: draft.product_id,
    write: {
      connection_id: target.connection_id,
      method: 'save_release_draft',
      args: {
        repository: target.repository,
        tag: draft.release_tag,
        name: draft.release_name ?? draft.release_tag,
        body: version.body ?? '',
        ...(draft.release_target === null ? {} : { target: draft.release_target }),
        ...(replaces === null ? {} : { replaces }),
      },
      key: `${version.id}:${draft.repository_asked_at?.toISOString()}`,
    },
  };
}

/** It stands at GitHub, where nobody outside sees it. Publishing it is the maintainer's. */
export async function recordReleaseDraft(
  call: JobAt,
  machines: Machines,
  draftId: string,
  saved: { readonly url: string },
): Promise<void> {
  const asked = await askedDraft(call, draftId);
  if (asked === null) return;
  await call.trx
    .updateTable('drafts')
    .set({
      repository_state: 'done',
      release_url: saved.url,
      release_saved: json({
        tag: asked.draft.release_tag ?? '',
        name: asked.draft.release_name ?? asked.draft.release_tag ?? '',
        version_id: asked.version.id,
      }),
    })
    .where('org_id', '=', call.orgId)
    .where('id', '=', draftId)
    .execute();
  await waitForCustomer(call, machines, asked.draft.task_id);
}

/** `tasks.label_changes`. */
const labelChangesSchema = z.strictObject({
  source_id: z.uuid(),
  issues: z.array(
    z.strictObject({
      number: z.int(),
      add: z.array(z.string()),
      remove: z.array(z.string()),
      /** Those of the issue once they were set. */
      labels: z.array(z.string()).nullable(),
      error: z.string().nullable(),
    }),
  ),
});
export type LabelChanges = z.infer<typeof labelChangesSchema>;

/** `before`: what was asked of the same issues already. Those that GitHub did set stay as they are. */
export const labelChanges = (
  sourceId: string,
  issues: readonly IssueLabels[],
  before: LabelChanges | null,
): LabelChanges => ({
  source_id: sourceId,
  issues: issues.map(({ number, add, remove }) => ({
    number,
    add,
    remove,
    labels: before?.issues.find((issue) => issue.number === number)?.labels ?? null,
    error: null,
  })),
});

/** Null: nothing was asked for the task yet. */
export const labelChangesOf = (task: Pick<Selectable<Tasks>, 'label_changes'>): LabelChanges | null =>
  task.label_changes === null ? null : labelChangesSchema.parse(task.label_changes);

async function askedLabels(
  { trx, orgId }: At,
  taskId: string,
): Promise<{ task: Selectable<Tasks>; changes: LabelChanges } | null> {
  const task = await trx
    .selectFrom('tasks')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('id', '=', taskId)
    .forUpdate()
    .executeTakeFirst();
  if (task === undefined || task.labels_state !== 'queued') return null;
  const changes = labelChangesOf(task);
  return changes === null ? null : { task, changes };
}

/** For the job: one write for each issue that is still to be done. Null: nothing waits. */
export async function labelsToSet(
  call: JobAt,
  taskId: string,
): Promise<{
  readonly product_id: string;
  readonly writes: readonly { readonly number: number; readonly write: ToWrite }[];
} | null> {
  const asked = await askedLabels(call, taskId);
  if (asked === null) return null;
  const { task, changes } = asked;
  const { repository: named } = await call.trx
    .selectFrom('product_sources')
    .select('repository')
    .where('org_id', '=', call.orgId)
    .where('id', '=', changes.source_id)
    .executeTakeFirstOrThrow();
  const target = await ownRepository(call, task.product_id, named, 'labels.write');
  const left = changes.issues.filter(({ labels, error }) => labels === null && error === null);
  return {
    product_id: task.product_id,
    writes: left.map(({ number, add, remove }) => ({
      number,
      write: {
        connection_id: target.connection_id,
        method: 'set_issue_labels',
        args: { repository: target.repository, number, add, remove },
        key: `${task.id}:${number}:${task.labels_asked_at?.toISOString()}`,
      },
    })),
  };
}

/**
 * What GitHub said of some issues: their labels, or why it did not set them. With the last one the task that
 * waits for a person is done, unless an issue was refused.
 */
export async function recordLabels(
  call: JobAt,
  machines: Machines,
  taskId: string,
  answers: ReadonlyMap<number, { readonly labels: readonly string[] } | { readonly error: string }>,
): Promise<void> {
  const asked = await askedLabels(call, taskId);
  if (asked === null) return;
  const { task, changes } = asked;
  const issues = changes.issues.map((issue) => {
    const answer = answers.get(issue.number);
    if (answer === undefined) return issue;
    return 'labels' in answer
      ? { ...issue, labels: [...answer.labels], error: null }
      : { ...issue, error: answer.error };
  });
  const isThrough = issues.every(({ labels, error }) => labels !== null || error !== null);
  const isRefused = issues.some(({ error }) => error !== null);
  await call.trx
    .updateTable('tasks')
    .set({
      label_changes: json({ ...changes, issues }),
      labels_state: isThrough ? (isRefused ? 'refused' : 'done') : 'queued',
    })
    .where('org_id', '=', call.orgId)
    .where('id', '=', task.id)
    .execute();
  if (isThrough && !isRefused && task.state === 'needs_person') {
    await machines.transition(call, { table: 'tasks', id: task.id, from: ['needs_person'], to: 'done' });
  }
}
