/** The saved cases of the organization's test bench. Chapter 16 sections 8 and 11.1. */
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/instruction';
import { type JsonObject, json } from '@superseo/db';
import { sql } from 'kysely';
import type { ReadContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import {
  type CaseRow,
  countTasks,
  findCase,
  knownTasks,
  neededCases,
  readCase,
  type StoredInputs,
  showCases,
  testedTasks,
} from '../../../domain/instructions/index.ts';
import { isAfter, readCursor, toPage } from '../../../page.ts';

/** Every case with its task alone, for the counts. */
const tasksOfAll = async (ctx: ReadContext) =>
  (
    await ctx.trx
      .selectFrom('instruction_cases')
      .select('task')
      .where('org_id', '=', ctx.orgId)
      .where('task', 'in', knownTasks)
      .orderBy('task')
      .execute()
  ).map(({ task }) => ({ task: task as CaseRow['task'] }));

const givesNoText = (place: number) =>
  refuse.invalid('inputs', `Give the text of the outside block ${place}: the saved case has none there.`);

export default mainPart(contracts, {
  'instruction.case_list': {
    async run(ctx, { task, limit, cursor }) {
      const rows = await ctx.trx
        .selectFrom('instruction_cases')
        .selectAll()
        .where('org_id', '=', ctx.orgId)
        .where('task', 'in', task === undefined ? knownTasks : [task])
        .where(isAfter('created_at', 'id', readCursor(cursor)))
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(limit + 1)
        .execute();
      const page = toPage(rows, limit, (row) => [row.created_at, row.id], readCase);
      return {
        items: await showCases(ctx, page.items),
        next_cursor: page.next_cursor,
        tasks: countTasks(await tasksOfAll(ctx)),
        needed_cases: neededCases,
      };
    },
  },

  'instruction.case_save': {
    async run(ctx, input) {
      const before = input.case_id === undefined ? null : await findCase(ctx, input.case_id, true);
      const task = input.task ?? before?.task;
      if (task === undefined) throw refuse.invalid('task', 'Name the model task that the case is for.');
      if (!testedTasks.has(task)) {
        throw refuse.invalid('task', 'No agent does this task, so none of your layers is in its prompt.');
      }
      const name = input.name ?? before?.name;
      if (name === undefined) throw refuse.invalid('name', 'Give the case a name.');
      const inputs: StoredInputs | undefined =
        input.inputs === undefined
          ? before?.inputs
          : {
              ...input.inputs,
              outside: input.inputs.outside.map(({ source, text }, place) => {
                const kept = before?.inputs.outside[place];
                const words = text ?? (kept?.source === source ? kept.text : undefined);
                if (words === undefined) throw givesNoText(place);
                return { source, text: words };
              }),
            };
      if (inputs === undefined) throw refuse.invalid('inputs', 'Give what the agent is asked and reads.');
      const expected = input.expected ?? before?.expected;
      if (
        expected === undefined ||
        (expected.answer === null && expected.rubric === null && expected.checks.length === 0)
      ) {
        throw refuse.invalid(
          'expected',
          'Say what is expected: a good answer, a check that has to hold, or what the judge looks for.',
        );
      }

      const id = before?.id ?? ctx.ids.next();
      const values = {
        task,
        name,
        inputs: json(inputs as unknown as JsonObject),
        expected: json(expected as unknown as JsonObject),
        saved_by: ctx.who.membership_id,
        saved_via_login_id: ctx.who.login_id,
      };
      if (before === null) {
        await ctx.trx
          .insertInto('instruction_cases')
          .values({ id, org_id: ctx.orgId, ...values, created_at: ctx.now, updated_at: ctx.now })
          .execute();
      } else {
        // The database compares the values, because it keeps the keys of an object in an order of its own.
        const { rows } = await sql<{ id: string }>`
          select id from instruction_cases where org_id = ${ctx.orgId} and id = ${id} and task = ${task}
            and name = ${name} and inputs = ${JSON.stringify(inputs)}::jsonb
            and expected = ${JSON.stringify(expected)}::jsonb`.execute(ctx.trx);
        if (rows.length > 0) ctx.unchanged();
        else {
          await ctx.trx
            .updateTable('instruction_cases')
            .set(values)
            .where('org_id', '=', ctx.orgId)
            .where('id', '=', id)
            .execute();
        }
      }
      ctx.record({ kind: 'instruction_case', id, name });
      ctx.audit({
        details: {
          task,
          is_new: before === null,
          outside_texts: inputs.outside.length,
          checks: expected.checks.length,
        },
      });
      const [shown] = await showCases(ctx, [await findCase(ctx, id)]);
      if (shown === undefined) throw new Error(`The case ${id} was not kept`);
      return shown;
    },
  },

  'instruction.case_remove': {
    async run(ctx, { case_id }) {
      const { task, name } = await findCase(ctx, case_id, true);
      // A test that ran keeps the case by its id, its task and its name of that day, in the result of the version.
      await ctx.trx
        .deleteFrom('instruction_cases')
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', case_id)
        .execute();
      const left = (await tasksOfAll(ctx)).filter((one) => one.task === task).length;
      ctx.record({ kind: 'instruction_case', id: case_id, name });
      ctx.audit({ details: { task, left } });
      return { case_id, task, name, left, is_enough: left >= neededCases };
    },
  },
});
