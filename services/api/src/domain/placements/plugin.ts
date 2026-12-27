/**
 * `/l/:code`: the redirect of a short link, for a visitor who has no caller. Chapter 15 sections 9.2 and 15.
 *
 * The link is on a host of the organization that points at the platform, and the edge hands `/<tag>` of such a host
 * over as `/l/<tag>`. The day is counted and nothing about the visitor is kept.
 */
import { sql } from 'kysely';
import { type Api, definePlugin } from '../../wiring/define.ts';
import { dayOf } from '../machines/side-fields.ts';

/** What fetches an address without a reader: previews of a chat, crawlers, and programs. */
const programs =
  /bot|crawl|spider|slurp|preview|fetch|scan|monitor|facebookexternalhit|embedly|whatsapp|telegram|skype|curl|wget|python|java\/|go-http|node|axios|okhttp|headless|lighthouse/i;

interface Visit {
  readonly method: string;
  readonly headers: Readonly<Record<string, string | string[] | undefined>>;
}

/** Judged by what the visit says of itself. A program that calls itself a browser counts as a reader. */
export function isAutomatic({ method, headers }: Visit): boolean {
  const agent = headers['user-agent'];
  const purpose = [headers.purpose, headers['sec-purpose'], headers['x-moz']].flat().join(' ');
  return (
    method === 'HEAD' ||
    typeof agent !== 'string' ||
    agent.trim() === '' ||
    programs.test(agent) ||
    /prefetch|preview|prerender/i.test(purpose)
  );
}

/** Answers where the visitor goes. Null: there is no such link, or it was retired. */
async function follow(api: Api, host: string, code: string, isByProgram: boolean): Promise<string | null> {
  const { rows } = await api.database.transaction({ kind: 'job', app: 'app' }, (trx) =>
    sql<{ org_id: string; link_id: string; redirect_to: string; retired_at: Date | null }>`
      select * from app.short_link(${host}, ${code})`.execute(trx),
  );
  const [link] = rows;
  if (link === undefined || link.retired_at !== null) return null;
  const { org_id, link_id } = link;
  try {
    await api.database.transaction({ kind: 'job', app: 'app', orgId: org_id }, (trx) =>
      sql`insert into link_clicks (org_id, product_id, link_id, day, clicks, clicks_automatic)
        select l.org_id, l.product_id, l.id, ${dayOf(api.clock.now())}::date, 1, ${isByProgram ? 1 : 0}
        from links l where l.org_id = ${org_id} and l.id = ${link_id} and l.product_id is not null
        on conflict (org_id, link_id, day) do update set clicks = link_clicks.clicks + 1,
          clicks_automatic = link_clicks.clicks_automatic + excluded.clicks_automatic`.execute(trx),
    );
  } catch (error) {
    // The visitor gets where they were going, whether they were counted or not.
    api.log.error({ error, link_id }, 'A click could not be counted');
  }
  return link.redirect_to;
}

export default definePlugin({
  routes: ['short_link'],
  async register(app, api) {
    app.route<{ Params: { code: string } }>({
      method: ['GET', 'HEAD'],
      url: '/l/:code',
      async handler(request, reply) {
        const to = await follow(api, request.hostname, request.params.code, isAutomatic(request));
        if (to === null) {
          return reply.code(404).type('text/plain; charset=utf-8').send('This link leads nowhere any more.');
        }
        // Once, and never kept by a browser: a link that is retired stops at once.
        return reply.redirect(to, 302);
      },
    });
  },
});
