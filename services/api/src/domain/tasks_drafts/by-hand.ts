/** The steps of a task that a person does themselves, and what the agents do after it. Chapter 18a section 8.5. */
import type { Wire } from '@superseo/api-contract/ops';
import type { taskFullSchema } from '@superseo/api-contract/ops/main/task';
import type { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { isPosted } from './close.ts';
import { openStates, type TaskView } from './tasks.ts';

type FullTask = Wire<z.output<typeof taskFullSchema>>;
type Step = FullTask['steps'][number];
interface Where {
  readonly name: string;
  readonly url: string | null;
  readonly text_tier: string;
  readonly disclosure: { readonly maker: string | null };
}

/** A brief and a text are both the person's to post. A place on another route is the platform's work. */
const isByHand = (task: TaskView): boolean => task.route === 'by_hand' || task.draft_kind === 'brief';

export async function stepsOf(
  ctx: ReadContext,
  task: TaskView,
  place: Where | null,
): Promise<readonly Step[]> {
  if (!isByHand(task)) return [];
  const at = (says: string, url: string | null = null): Step => ({ says, url });
  if (!isPosted(task) || task.kind === 'stores.listing_experiment') {
    return [
      at(place === null ? task.title : `Open ${place.name}: ${task.title}`, place?.url ?? null),
      at(
        task.kind === 'stores.listing_experiment'
          ? 'Come back and close the task with the day you started it.'
          : 'Come back and close the task with what you did.',
      ),
    ];
  }
  const account =
    task.account_id === null
      ? undefined
      : await ctx.trx
          .selectFrom('accounts')
          .select('handle')
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', task.account_id)
          .executeTakeFirst();
  const name = place?.name ?? 'the place';
  const steps: Step[] = [
    task.opportunity_url === null
      ? at(`Open ${name}.`, place?.url ?? null)
      : at(`Open the conversation on ${name}.`, task.opportunity_url),
  ];
  if (account !== undefined) steps.push(at(`Sign in as ${account.handle}.`));
  if (task.draft_kind === 'text' && place?.text_tier === 'draft_ok') steps.push(at('Paste the text.'));
  else if (task.draft_kind === 'text')
    steps.push(at('Write it in your own words, with the draft as a suggestion.'));
  else steps.push(at('Write it in your own words, from the points and the facts of the brief.'));
  // Whatever the place asks for, the platform never hides that the author is the maker (23 section 7).
  const asked = place?.disclosure.maker ?? null;
  steps.push(at(`Say that you make the product.${asked === null ? '' : ` The place says: ${asked}`}`));
  steps.push(at('Post it, copy its address, and record it here with "I posted it".'));
  return steps;
}

/** The checks and the watch are those of 13 sections 5.9 and 5.10, and 21 section 9. */
export async function afterOf(ctx: ReadContext, task: TaskView): Promise<readonly string[]> {
  const says: string[] = [];
  if (isPosted(task) && task.kind !== 'stores.listing_experiment' && task.engine === 'communities')
    says.push(
      'The Listener looks at the post as a stranger would: after 10 minutes, 2 hours, 24 hours and 48 hours, and on day 7 and day 28.',
      'It reads the answers under the post for 14 days. One that wants an answer becomes a task.',
    );
  if (task.kind === 'stores.listing_experiment')
    says.push(
      'The other changes of that listing wait while the experiment runs.',
      'On its read date a task asks for the result.',
    );
  const followers = await ctx.trx
    .selectFrom('tasks')
    .select('title')
    .where('org_id', '=', ctx.orgId)
    .where('after_task_id', '=', task.id)
    .where('state', 'in', [...openStates])
    .orderBy('due_date')
    .orderBy('id')
    .execute();
  says.push(...followers.map(({ title }) => `"${title}" goes on, which waits for this.`));
  return says;
}
