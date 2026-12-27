/** The link between an agent and the tab in front. Chapter 18b section 4.6. */
import { refuse } from '@superseo/api-contract/ops';
import type { WriteContext } from '../../context.ts';
import type { View } from '../../hub/index.ts';
import { isLinkOf, openView, personOf, type ShownView, shownView } from './views.ts';

/** The audit row and the event name the tab by the screen that it showed. */
export const recordView = (ctx: WriteContext, view: Pick<View, 'id' | 'screen'>): void =>
  ctx.record({ kind: 'view', id: view.id, name: view.screen });

const behind = () =>
  refuse.state(
    'behind another tab',
    'An agent links to the tab that the person looked at last. Leave out view_id to link to that one.',
  );

const taken = (name: string) =>
  refuse.state(
    'linked to another agent',
    `${name} is showing in that tab. Its link ends when it or the person ends it: the bar has Disconnect.`,
  );

/**
 * `gui.link_set`: with no prompt, because the bar is the notice (D42). The link goes to the tab in front and to
 * no other, so that nothing moves where the person cannot see it. A tab has one agent, and its link "ends when the
 * agent or the person ends it" (18b section 4.6), so a second agent does not take the tab from the first.
 */
export async function setLink(ctx: WriteContext, viewId: string | undefined): Promise<{ view: ShownView }> {
  const owner = personOf(ctx);
  const front = await openView(ctx, undefined);
  if (viewId !== undefined && (await openView(ctx, viewId)).id !== front.id) throw behind();
  recordView(ctx, front);
  if (isLinkOf(ctx.caller, front)) {
    ctx.unchanged();
    return { view: shownView(ctx.caller, front) };
  }
  if (front.link !== null) throw taken(front.link.name);
  const linked = await ctx.page.views.link(owner, ctx.caller);
  // The person can go to another tab, or close this one, in the moment between.
  if (linked === null) throw refuse.state('closed', 'The page was closed just now.');
  if (viewId !== undefined && linked.id !== viewId) {
    await ctx.page.views.unlink(owner, { caller: ctx.caller });
    throw behind();
  }
  // Another agent linked in the same moment, and the bar names that one.
  if (linked.link !== null && !isLinkOf(ctx.caller, linked)) throw taken(linked.link.name);
  recordView(ctx, linked);
  return { view: shownView(ctx.caller, linked) };
}

/** `gui.link_remove`: an agent ends its own link, and the person the link of the tab they are in. */
export async function removeLink(
  ctx: WriteContext,
  viewId: string | undefined,
): Promise<{ ended_view_ids: string[] }> {
  const owner = personOf(ctx);
  const { views } = ctx.page;
  if (viewId !== undefined) {
    const view = await openView(ctx, viewId);
    if (view.link !== null && ctx.caller.kind === 'person_agent' && !isLinkOf(ctx.caller, view)) {
      throw refuse.state('linked to another agent', 'An agent ends its own link. The person ends any.');
    }
    recordView(ctx, view);
  }
  const mine = (await views.list(owner)).find((view) => isLinkOf(ctx.caller, view));
  if (viewId === undefined && mine !== undefined) recordView(ctx, mine);
  const ended = await views.unlink(owner, viewId === undefined ? { caller: ctx.caller } : { viewId });
  if (ended.length === 0) ctx.unchanged();
  return { ended_view_ids: ended };
}
