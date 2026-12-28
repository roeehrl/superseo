/** The open tabs of the caller, as the operations of both servers show them. Chapter 01 section 11. */

import { refuse } from '@superseo/api-contract/ops';
import type { viewSchema } from '@superseo/api-contract/ops/main/gui';
import type { ApiCaller } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import type { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { ownerOf, type View, type ViewOwner, type Views } from '../../hub/index.ts';
import { callerKey } from '../../pipeline/who.ts';

export type ShownView = z.input<typeof viewSchema>;

/** Whose tabs, and whose settings. An agent of the platform and a job have neither. */
export function personOf({ caller }: Pick<ReadContext, 'caller'>): ViewOwner {
  const owner = ownerOf(caller);
  if (owner === null) {
    throw refuse.never({ text: 'Only a person has open pages and settings of their own, or their agent.' });
  }
  return owner;
}

export const isLinkOf = (caller: ApiCaller, view: View): boolean => view.link?.agent === callerKey(caller);

export function shownView(caller: ApiCaller, view: View): ShownView {
  const { id, screen, params, focused, dirty, reported_at, focused_at, link, stopped } = view;
  return {
    id,
    screen,
    params: { ...params },
    focused,
    dirty,
    reported_at,
    focused_at,
    link:
      link === null
        ? null
        : {
            name: link.name,
            login_id: link.login_id,
            linked_at: link.linked_at,
            is_yours: isLinkOf(caller, view),
          },
    stopped,
  };
}

/** The keys of those that may still call: `callerKey` of a login, or of a script's token. */
async function whoStillCall(trx: Trx, keys: readonly string[], now: Date): Promise<ReadonlySet<string>> {
  const idsOf = (kind: string) =>
    keys.flatMap((key) => (key.startsWith(`${kind}:`) ? [key.slice(kind.length + 1)] : []));
  const [logins, tokens] = [idsOf('login'), idsOf('token')];
  const activeLogins =
    logins.length === 0
      ? []
      : await trx
          .selectFrom('mcp_logins')
          .select('id')
          .where('id', 'in', logins)
          .where('state', '=', 'active')
          .where('expires_at', '>', now)
          .execute();
  const activeTokens =
    tokens.length === 0
      ? []
      : await trx
          .selectFrom('api_tokens')
          .select('id')
          .where('id', 'in', tokens)
          .where('state', '=', 'active')
          .where('expires_at', '>', now)
          .execute();
  return new Set([
    // A person who links under their own name has no login that could end.
    ...keys.filter((key) => !key.startsWith('login:') && !key.startsWith('token:')),
    ...activeLogins.map(({ id }) => `login:${id}`),
    ...activeTokens.map(({ id }) => `token:${id}`),
  ]);
}

/**
 * The open tabs of a person. The bar belongs to a login that is active (21 section 17), so the link of one that
 * ended or ran out ends here, and the tab is told. `trx` reads the logins of that person.
 */
export async function openTabs(trx: Trx, views: Views, owner: ViewOwner, now: Date): Promise<View[]> {
  const open = await views.list(owner);
  const linked = open.flatMap(({ link }) => (link === null ? [] : [link.agent]));
  if (linked.length === 0) return open;
  const live = await whoStillCall(trx, linked, now);
  const kept: View[] = [];
  for (const view of open) {
    const isOver = view.link !== null && !live.has(view.link.agent);
    if (isOver) await views.unlink(owner, { viewId: view.id });
    kept.push(isOver ? { ...view, link: null } : view);
  }
  return kept;
}

export const tabsOf = (ctx: ReadContext): Promise<View[]> =>
  openTabs(ctx.trx, ctx.page.views, personOf(ctx), ctx.now);

/** `gui.view_list`. */
export async function listViews(ctx: ReadContext): Promise<{ views: ShownView[] }> {
  const views = await tabsOf(ctx);
  return { views: views.map((view) => shownView(ctx.caller, view)) };
}

const noPage = () =>
  refuse.state('closed', 'No page of the app is open in a browser. Carry on, and give the person the link.');

/** The tab went in the moment between two steps. To its page this says: register again. */
export const closedView = () => refuse.notFound('open page');

/** Picks one tab by its id, or the one that the person looked at last. */
export function pickOpenView(views: readonly View[], viewId: string | undefined): View {
  if (viewId === undefined) {
    const [last] = views;
    if (last === undefined) throw noPage();
    return last;
  }
  const named = views.find((view) => view.id === viewId);
  if (named === undefined) throw closedView();
  return named;
}

/** One tab by its id, or the one that the person looked at last. */
export async function openView(ctx: ReadContext, viewId: string | undefined): Promise<View> {
  return pickOpenView(await tabsOf(ctx), viewId);
}
