import contracts from '@superseo/api-contract/ops/main/task';
import { actorsOf } from '../../actors.ts';
import { mainRoutes } from '../../declare.ts';
import { checkGates, updateTask } from '../../domain/tasks_drafts/change.ts';
import {
  cancelTask,
  completeTask,
  reopenTask,
  skipTask,
  snoozeTask,
} from '../../domain/tasks_drafts/close.ts';
import { createActsOn, createTask } from '../../domain/tasks_drafts/create.ts';
import { howTasksLeave } from '../../domain/tasks_drafts/leaves.ts';
import { changedTask, findTask, ownersOf, selectTasks, showTask } from '../../domain/tasks_drafts/tasks.ts';
import { wholeTask } from '../../domain/tasks_drafts/whole-task.ts';
import { mustBeThere } from '../../named.ts';
import { isAfter, readCursor, toPage } from '../../page.ts';

export default mainRoutes(contracts, {
  'task.list': {
    async run(ctx, input) {
      await mustBeThere(ctx, input);
      const { product_id = ctx.productId } = input;
      let query = selectTasks(ctx.trx, ctx.orgId).where(
        isAfter('tasks.created_at', 'tasks.id', readCursor(input.cursor)),
      );
      if (product_id !== null) query = query.where('tasks.product_id', '=', product_id);
      for (const name of ['campaign_id', 'plan_item_id', 'venue_id', 'owner_id', 'engine', 'kind'] as const) {
        const value = input[name];
        if (value !== undefined) query = query.where(`tasks.${name}`, '=', value);
      }
      if (input.states !== undefined) query = query.where('tasks.state', 'in', input.states);
      if (input.due_from !== undefined) query = query.where('tasks.due_date', '>=', input.due_from);
      if (input.due_to !== undefined) query = query.where('tasks.due_date', '<=', input.due_to);
      const rows = await query
        .orderBy('tasks.created_at', 'desc')
        .orderBy('tasks.id', 'desc')
        .limit(input.limit + 1)
        .execute();
      const named = await actorsOf(ctx, ownersOf(rows));
      const leaves = await howTasksLeave(ctx, rows);
      return toPage(
        rows,
        input.limit,
        (row) => [row.created_at, row.id],
        (row) => ({ ...showTask(row, named), leaves: leaves(row) }),
      );
    },
  },

  'task.get': {
    async run(ctx, { task_id }) {
      return wholeTask(ctx, await findTask(ctx, task_id));
    },
  },

  'task.create': {
    acts_on: createActsOn,
    async run(ctx, input) {
      return changedTask(ctx, await createTask(ctx, input));
    },
  },

  'task.update': {
    async run(ctx, input) {
      await updateTask(ctx, await findTask(ctx, input.task_id, true), input);
      return changedTask(ctx, input.task_id);
    },
  },

  'task.gate_check': {
    async run(ctx, input) {
      await checkGates(ctx, await findTask(ctx, input.task_id, true), input);
      return changedTask(ctx, input.task_id);
    },
  },

  'task.skip': {
    async run(ctx, { task_id, reason }) {
      await skipTask(ctx, await findTask(ctx, task_id, true), reason);
      return changedTask(ctx, task_id);
    },
  },

  'task.snooze': {
    async run(ctx, { task_id, until }) {
      await snoozeTask(ctx, await findTask(ctx, task_id, true), until);
      return changedTask(ctx, task_id);
    },
  },

  'task.complete': {
    async run(ctx, input) {
      await completeTask(ctx, await findTask(ctx, input.task_id, true), input);
      return changedTask(ctx, input.task_id);
    },
  },

  'task.reopen': {
    async run(ctx, { task_id }) {
      await reopenTask(ctx, await findTask(ctx, task_id, true));
      return changedTask(ctx, task_id);
    },
  },

  'task.cancel': {
    async run(ctx, { task_id, reason }) {
      await cancelTask(ctx, await findTask(ctx, task_id, true), reason);
      return changedTask(ctx, task_id);
    },
  },
});
