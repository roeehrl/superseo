/**
 * The page's half of showing the work: a tab registers, says how it stands, answers what an agent asks, and
 * carries the Stop and the Resume of the person. Chapter 18b section 4.6. No agent calls any of it.
 */
import type { pageWordSchema, viewRegisterInput, viewStateSchema } from '@superseo/api-contract/ops/main/gui';
import type { z } from 'zod';
import type { WriteContext } from '../../context.ts';
import type { View } from '../../hub/index.ts';
import { isAskedByLinked } from './intents.ts';
import { recordView } from './links.ts';
import { checkReported } from './screens.ts';
import { closedView, openView, personOf, type ShownView, shownView } from './views.ts';

type State = z.output<typeof viewStateSchema>;

/** `gui.view_register`. The id is the server's: with it the page opens its stream. */
export async function registerView(
  ctx: WriteContext,
  { stopped = false, ...state }: z.output<typeof viewRegisterInput>,
): Promise<{ view: ShownView }> {
  const owner = personOf(ctx);
  checkReported(ctx.server, state);
  const { views } = ctx.page;
  const made = await views.register(owner, ctx.ids.next(), state);
  const view = stopped ? await views.stop(owner, made.id, true) : made;
  if (view === null) throw closedView();
  recordView(ctx, view);
  return { view: shownView(ctx.caller, view) };
}

function isAsBefore(before: View, { screen, params, focused, dirty }: State): boolean {
  const names = Object.keys(params);
  return (
    before.screen === screen &&
    before.focused === focused &&
    before.dirty === dirty &&
    names.length === Object.keys(before.params).length &&
    names.every((name) => before.params[name] === params[name])
  );
}

/** `gui.view_state_put`. A tab that was silent for a minute is not found, and registers again. */
export async function reportView(
  ctx: WriteContext,
  viewId: string,
  state: State,
): Promise<{ view: ShownView }> {
  const owner = personOf(ctx);
  const before = await openView(ctx, viewId);
  checkReported(ctx.server, state);
  const view = await ctx.page.views.report(owner, viewId, state);
  if (view === null) throw closedView();
  recordView(ctx, view);
  if (isAsBefore(before, state)) ctx.unchanged();
  return { view: shownView(ctx.caller, view) };
}

/**
 * `gui.view_result_post`. The page takes the intent first and acts second: only `taken` lets it move. A yes that
 * crossed the person's Stop or Disconnect on its way, or that another agent's link overtook, is told to the agent
 * as `stopped`, and nothing moves. The tab is read again after the taking, for what came between the two.
 */
export async function postResult(
  ctx: WriteContext,
  posted: {
    readonly view_id: string;
    readonly intent_id: string;
    readonly answer: z.output<typeof pageWordSchema>;
    readonly result?:
      | Readonly<Record<string, unknown> & { state?: z.output<typeof viewStateSchema> | undefined }>
      | undefined;
  },
): Promise<{ taken: boolean }> {
  const owner = personOf(ctx);
  const { view_id, intent_id, result } = posted;
  const view = await openView(ctx, view_id);
  if (result?.state !== undefined) checkReported(ctx.server, result.state);
  const mayAct = (now: View | null) => posted.answer !== 'ok' || isAskedByLinked(intent_id, now);
  const crossed = !mayAct(view);
  const answer = crossed ? 'stopped' : posted.answer;
  const taken = await ctx.page.views.answer(owner, view_id, intent_id, {
    answer,
    ...(crossed || result === undefined ? {} : { result }),
  });
  const acts = taken && !crossed && mayAct(await ctx.page.views.get(owner, view_id));
  recordView(ctx, view);
  ctx.audit({ details: { intent_id, answer: taken && !acts ? 'stopped' : answer } });
  if (!taken) ctx.unchanged();
  return { taken: acts };
}

/** `gui.showing_stop` and `gui.showing_resume`: in this tab alone, and the work goes on (D43). */
export async function stopShowing(
  ctx: WriteContext,
  viewId: string,
  stopped: boolean,
): Promise<{ view: ShownView }> {
  const owner = personOf(ctx);
  const before = await openView(ctx, viewId);
  recordView(ctx, before);
  if (before.stopped === stopped) {
    ctx.unchanged();
    return { view: shownView(ctx.caller, before) };
  }
  const view = await ctx.page.views.stop(owner, viewId, stopped);
  if (view === null) throw closedView();
  return { view: shownView(ctx.caller, view) };
}
