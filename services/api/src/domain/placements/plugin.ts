/**
 * `/l/:code`: the redirect of a short link, for a visitor who has no caller. Chapter 15 sections 9.2 and 15.
 *
 * The link is on a host of the organization that points at the platform, and the edge hands `/<tag>` of such a host
 * over as `/l/<tag>`. The day is counted and nothing about the visitor is kept.
 *
 * A link that was retired and one that never was are answered in the same words after the same one question.
 */
import type { RateTaken } from '@superseo/api-contract/ports';
import { sql } from 'kysely';
import { type Api, definePlugin } from '../../wiring/define.ts';

/** Of one network address, which a whole office can share. */
const limit = { name: 'short links', amount: 240, per_ms: 60_000 };

/** Every browser begins like this, and so do the browsers inside the apps of the networks. */
const browser = /^(?:Mozilla|Opera)\//;
/**
 * What a program that begins like a browser says of itself: where to ask about it, `compatible` as crawlers write it
 * (an old Internet Explorer did too), or a name that ends in "bot". CUBOT is a make of phones.
 */
const programs = [
  /\+(?:https?:|mailto:)/i,
  /\bcompatible;(?! MSIE)/i,
  /(?<![a-z])(?!cubot(?![a-z]))[a-z]*bot(?![a-z])/i,
  /crawler|spider|slurp|preview|prerender|headless|lighthouse|facebookexternalhit|embedly/i,
];

interface Visit {
  readonly headers: Readonly<Record<string, string | string[] | undefined>>;
}

/** Judged by what the visit says of itself. A program that calls itself a browser counts as a reader. */
export function isAutomatic({ headers }: Visit): boolean {
  const agent = headers['user-agent'];
  const purpose = [headers.purpose, headers['sec-purpose'], headers['x-moz']].flat().join(' ');
  return (
    typeof agent !== 'string' ||
    !browser.test(agent) ||
    programs.some((mark) => mark.test(agent)) ||
    /prefetch|preview|prerender/i.test(purpose)
  );
}

/**
 * Answers where the visitor goes. Null: there is no such link, or it was retired. `visit` is null for whoever only
 * asks where a link leads, which is no click.
 */
async function follow(api: Api, host: string, code: string, visit: Visit | null): Promise<string | null> {
  const { rows } = await api.database.transaction({ kind: 'job', app: 'app' }, (trx) =>
    sql<{ org_id: string; link_id: string; redirect_to: string; retired_at: Date | null }>`
      select * from app.short_link(${host}, ${code})`.execute(trx),
  );
  const [link] = rows;
  if (link === undefined || link.retired_at !== null) return null;
  if (visit === null) return link.redirect_to;
  const { org_id, link_id } = link;
  try {
    await api.database.transaction({ kind: 'job', app: 'app', orgId: org_id }, (trx) =>
      sql`insert into link_clicks (org_id, product_id, link_id, day, clicks, clicks_automatic)
        select l.org_id, l.product_id, l.id,
          (${api.clock.now()}::timestamptz at time zone o.time_zone)::date, 1, ${isAutomatic(visit) ? 1 : 0}
        from links l join organizations o on o.id = l.org_id
        where l.org_id = ${org_id} and l.id = ${link_id} and l.product_id is not null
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
    /** The visitor gets where they were going while Redis is away. */
    const take = (who: string): Promise<RateTaken> =>
      api.ports.rates.take(limit, who).catch((error: unknown) => {
        api.log.error({ error }, 'The limit of the short links could not be read');
        return { ok: true };
      });

    app.route<{ Params: { code: string } }>({
      method: ['GET', 'HEAD'],
      url: '/l/:code',
      async handler(request, reply) {
        const taken = await take(request.ip);
        if (!taken.ok) {
          return reply
            .code(429)
            .header('retry-after', taken.retry_at.toUTCString())
            .type('text/plain; charset=utf-8')
            .send('Too many links were opened at once. Open it again in a minute.');
        }
        const visit = request.method === 'HEAD' ? null : request;
        const to = await follow(api, request.hostname, request.params.code, visit);
        if (to === null) {
          return reply.code(404).type('text/plain; charset=utf-8').send('This link leads nowhere any more.');
        }
        // Once, and never kept by a browser: a link that is retired stops at once.
        return reply.redirect(to, 302);
      },
    });
  },
});
