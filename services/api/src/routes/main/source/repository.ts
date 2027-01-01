/** Release notes and labels on the connected repository. Chapter 12 sections 5.1 and 5.5. */
import { refuse } from '@superseo/api-contract/ops';
import contracts, { acceptedLabelsSchema, type IssueLabels } from '@superseo/api-contract/ops/main/source';
import { json, type Tasks } from '@superseo/db';
import type { Selectable } from 'kysely';
import { actorsOf } from '../../../actors.ts';
import type { ReadContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import {
  askRepository,
  type Draft,
  findDraft,
  labelChanges,
  labelChangesOf,
  namedRepository,
  type OwnRepository,
  ownRepository,
  readyVersion,
  taskIsOpen,
  workOn,
} from '../../../domain/sources/index.ts';

type Task = Selectable<Tasks>;

async function findTask(ctx: ReadContext, id: string, lock = false): Promise<Task> {
  let query = ctx.trx.selectFrom('tasks').selectAll().where('org_id', '=', ctx.orgId).where('id', '=', id);
  if (lock) query = query.forUpdate();
  const task = await query.executeTakeFirst();
  if (task === undefined) throw refuse.notFound('task');
  ctx.inScope(task.product_id);
  return task;
}

async function showRelease(ctx: ReadContext, draft: Draft, repository: string) {
  const asker = { by: draft.repository_asked_by, via: draft.repository_asked_via_login_id };
  const named = await actorsOf(ctx, [asker]);
  return {
    draft_id: draft.id,
    repository,
    tag: draft.release_tag ?? '',
    name: draft.release_name ?? '',
    state: draft.repository_state as 'queued' | 'done' | 'refused',
    url: draft.release_url,
    error: draft.repository_error,
    asked: { by: named(asker), at: (draft.repository_asked_at ?? ctx.now).toISOString() },
  };
}

/** The labels that were asked for, with what GitHub answered for each issue. */
async function showLabels(ctx: ReadContext, task: Task, repository: string) {
  const asker = { by: task.labels_asked_by, via: task.labels_asked_via_login_id };
  const named = await actorsOf(ctx, [asker]);
  return {
    task_id: task.id,
    repository,
    state: task.labels_state as 'queued' | 'done' | 'refused',
    issues: (labelChangesOf(task)?.issues ?? []).map((issue) => ({
      ...issue,
      url: `https://github.com/${repository}/issues/${issue.number}`,
    })),
    asked: { by: named(asker), at: (task.labels_asked_at ?? ctx.now).toISOString() },
  };
}

const sorted = (names: readonly string[]): string => JSON.stringify([...names].sort());

/** What a person accepted in the task, or confirmed here before. An agent sets no other label (12 section 5.1). */
function checkAccepted(task: Task, issues: readonly IssueLabels[]): void {
  const confirmed = task.labels_asked_by !== null && task.labels_asked_via_login_id === null;
  const accepted =
    task.completed_by === null && !confirmed ? undefined : acceptedLabelsSchema.safeParse(task.proof);
  if (accepted?.success !== true) {
    throw refuse.state('not accepted', 'The maintainer accepts the list of labels first.', 'task.complete');
  }
  const wrong = issues.find(({ number, add, remove }) => {
    const own = accepted.data.issues.find((issue) => issue.number === number);
    return own === undefined || sorted(own.add) !== sorted(add) || sorted(own.remove) !== sorted(remove);
  });
  if (wrong !== undefined) {
    throw refuse.invalid('issues', `The maintainer accepted something else for issue ${wrong.number}.`);
  }
}

/** Each issue with what is asked for it, whatever the order. */
const listOf = (issues: readonly IssueLabels[]): string =>
  JSON.stringify(
    issues
      .map(({ number, add, remove }) => [number, sorted(add), sorted(remove)] as const)
      .sort(([a], [b]) => a - b),
  );
/** The very list was asked of GitHub before. */
const isAskedAlready = (task: Task, issues: readonly IssueLabels[]): boolean =>
  task.labels_state !== null && listOf(labelChangesOf(task)?.issues ?? []) === listOf(issues);

/** All that has to hold before labels are set. */
async function mayLabel(
  ctx: ReadContext,
  task: Task,
  issues: readonly IssueLabels[],
): Promise<OwnRepository> {
  if (task.kind !== 'oss.first_issues') {
    throw refuse.invalid('task_id', 'A task of the kind oss.first_issues.');
  }
  if (task.state === 'skipped' || task.state === 'cancelled' || task.state === 'not_posted') {
    throw refuse.state(task.state.replaceAll('_', ' '), 'Its list is not wanted any more.');
  }
  if (task.labels_state === 'queued' && !isAskedAlready(task, issues)) {
    throw refuse.state('being labelled', 'GitHub is asked now.', 'task.get');
  }
  const numbers = new Set<number>();
  for (const { number, add, remove } of issues) {
    if (numbers.has(number)) throw refuse.invalid('issues', `Issue ${number} is there twice.`);
    numbers.add(number);
    if (add.length + remove.length === 0) {
      throw refuse.invalid('issues', `Give issue ${number} a label to add or to remove.`);
    }
    const both = add.find((label) => remove.includes(label));
    if (both !== undefined) {
      throw refuse.invalid('issues', `${both} is both added to and removed from issue ${number}.`);
    }
  }
  // A signed-in person who confirms the list is the one who accepts it.
  if (ctx.caller.kind !== 'person') checkAccepted(task, issues);
  // A task may name the repository that it is about.
  const about =
    task.record_kind !== 'product_source' || task.record_id === null
      ? undefined
      : await ctx.trx
          .selectFrom('product_sources')
          .select('repository')
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', task.record_id)
          .executeTakeFirst();
  return ownRepository(ctx, task.product_id, about?.repository ?? null, 'labels.write');
}

export default mainPart(contracts, {
  'source.release_draft_save': {
    async acts_on(ctx, input) {
      const draft = await findDraft(ctx, input.draft_id);
      return {
        product_id: draft.product_id,
        venue_id: draft.venue_id,
        record: { kind: 'draft', id: draft.id },
      };
    },
    async run(ctx, input) {
      const { tag, name = input.tag, target = null } = input;
      const draft = await findDraft(ctx, input.draft_id, true);
      await workOn(ctx, draft.product_id);
      if (draft.route === 'pull_request' || draft.answers_url !== null) {
        throw refuse.state('no release note', 'Give a draft that holds the notes of a release.');
      }
      if (draft.task_id !== null) {
        const task = await findTask(ctx, draft.task_id);
        if (task.kind !== 'oss.release_notes') {
          throw refuse.state('no release note', 'It was written for a task of another kind.');
        }
      }
      await taskIsOpen(ctx, draft, false);
      const version = await readyVersion(ctx, draft);
      if ((version.body ?? '').trim() === '') {
        throw refuse.state('empty', 'Save the text of the notes first.', 'draft.save');
      }
      const repository = await ownRepository(ctx, draft.product_id, namedRepository(draft), 'releases.write');
      ctx.record({ kind: 'draft', id: draft.id, name: draft.title, product_id: draft.product_id });
      const isSame =
        draft.repository_version_id === version.id &&
        draft.release_tag === tag &&
        draft.release_name === name &&
        draft.release_target === target;
      if (isSame && (draft.repository_state === 'queued' || draft.repository_state === 'done')) {
        ctx.unchanged();
        return showRelease(ctx, draft, repository.repository);
      }
      if (draft.repository_state === 'queued') {
        throw refuse.state('being saved', 'GitHub is asked now. Save the change after that.');
      }
      await askRepository(ctx, draft, {
        version_id: version.id,
        source_id: repository.source.id,
        now: ctx.now,
        who: ctx.who,
        release: { tag, name, target },
      });
      await ctx.enqueue({
        kind: 'send.release_draft',
        payload: { draft_id: draft.id },
        key: `send.release_draft:${draft.id}`,
      });
      ctx.audit({ details: { repository: repository.repository, tag, version: version.version } });
      return showRelease(ctx, await findDraft(ctx, draft.id), repository.repository);
    },
  },

  'source.metadata_set': {
    async acts_on(ctx, input) {
      const task = await findTask(ctx, input.task_id);
      return { product_id: task.product_id, record: { kind: 'task', id: task.id } };
    },
    async would(ctx, input) {
      const task = await findTask(ctx, input.task_id);
      if (task.kind !== 'oss.repo_settings')
        throw refuse.invalid('task_id', 'Choose a repository settings task.');
      return {
        what: `Update the public GitHub repository ${input.repository} with description “${input.description}”, homepage ${input.homepage} and additional topics ${input.topics.join(', ')}. Other settings and existing topics stay unchanged.`,
        cost_micros: 0,
      };
    },
    async run(ctx, input) {
      const task = await findTask(ctx, input.task_id, true);
      if (
        task.kind !== 'oss.repo_settings' ||
        !['scheduled', 'preparing', 'held', 'needs_person'].includes(task.state)
      )
        throw refuse.invalid('task_id', 'Choose an open repository settings task.');
      await workOn(ctx, task.product_id);
      const { repository, connection_id, source } = await ownRepository(
        ctx,
        task.product_id,
        input.repository,
        'metadata.write',
      );
      const connection = await ctx.trx
        .selectFrom('connections')
        .select('scopes')
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', connection_id)
        .executeTakeFirstOrThrow();
      if (!connection.scopes.includes('administration:write'))
        throw refuse.state(
          'read only',
          'Grant administration write access for repository metadata at GitHub.',
          'connection.reconnect',
        );
      if (
        task.repository_update &&
        typeof task.repository_update === 'object' &&
        'state' in task.repository_update &&
        task.repository_update.state === 'queued'
      )
        throw refuse.state('queued', 'GitHub is already being asked to update this repository.');
      const request = ctx.ids.next();
      const { task_id, ...fields } = input;
      ctx.record({ kind: 'task', id: task.id, name: task.title, product_id: task.product_id });
      const repositoryUpdate = json({
        request,
        source_id: source.id,
        connection_id,
        fields: { ...fields, repository },
        state: 'queued',
        error: null,
      });
      await ctx.trx
        .updateTable('tasks')
        .set({ repository_update: repositoryUpdate })
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', task_id)
        .execute();
      await ctx.enqueue({
        kind: 'send.labels',
        payload: { task_id, metadata_request: request },
        key: `repository-metadata:${task_id}:${request}`,
      });
      ctx.audit({ details: { repository, request } });
      return { task_id, repository, state: 'queued' as const, error: null };
    },
  },
  'source.label_set': {
    async acts_on(ctx, input) {
      const task = await findTask(ctx, input.task_id);
      return { product_id: task.product_id, record: { kind: 'task', id: task.id } };
    },
    async would(ctx, input) {
      const task = await findTask(ctx, input.task_id);
      const { repository } = await mayLabel(ctx, task, input.issues);
      const isAgain = isAskedAlready(task, input.issues);
      if (isAgain && task.labels_state !== 'refused') {
        const how = task.labels_state === 'done' ? 'They are set' : 'GitHub is asked now';
        return { what: `Changes nothing. ${how} on ${repository}.`, cost_micros: 0 };
      }
      if (isAgain) {
        const refused = labelChangesOf(task)?.issues.filter(({ error }) => error !== null) ?? [];
        const which = refused.map(({ number }) => number).join(', ');
        const what = `Asks GitHub again for the labels that it refused, on ${repository}: issue ${which}.`;
        return { what, cost_micros: 0 };
      }
      const n = input.issues.length;
      const labels = [...new Set(input.issues.flatMap(({ add, remove }) => [...add, ...remove]))];
      return {
        what: `Changes the labels ${labels.join(', ')} on ${n} issue${n === 1 ? '' : 's'} of ${repository}.`,
        cost_micros: 0,
      };
    },
    async run(ctx, input) {
      const task = await findTask(ctx, input.task_id, true);
      const { source, repository } = await mayLabel(ctx, task, input.issues);
      await workOn(ctx, task.product_id);
      ctx.record({ kind: 'task', id: task.id, name: task.title, product_id: task.product_id });
      const isAgain = isAskedAlready(task, input.issues);
      if (isAgain && task.labels_state !== 'refused') {
        ctx.unchanged();
        return showLabels(ctx, task, repository);
      }
      const isAcceptedNow = ctx.caller.kind === 'person' && task.proof === null;
      await ctx.trx
        .updateTable('tasks')
        .set({
          label_changes: json(
            // What GitHub did set of the same list is not asked again.
            labelChanges(source.id, input.issues, isAgain ? labelChangesOf(task) : null),
          ),
          ...(isAcceptedNow ? { proof: json({ issues: input.issues }) } : {}),
          labels_state: 'queued',
          labels_asked_at: ctx.now,
          labels_asked_by: ctx.who.membership_id,
          labels_asked_via_login_id: ctx.who.login_id,
        })
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', task.id)
        .execute();
      await ctx.enqueue({
        kind: 'send.labels',
        payload: { task_id: task.id },
        key: `send.labels:${task.id}`,
      });
      ctx.audit({ details: { repository, issues: input.issues.map(({ number }) => number) } });
      return showLabels(ctx, await findTask(ctx, task.id), repository);
    },
  },
});
