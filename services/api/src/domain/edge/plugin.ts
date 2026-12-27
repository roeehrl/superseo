/**
 * `/edge/host?domain=`: whether a name is one of a customer that points at the platform: the opt-out host of a
 * mailbox (chapter 14 section 7) or the host of a short link (chapter 15 section 9.2). The edge asks before it takes
 * a certificate for a name that is not its own, so that nobody makes it ask for certificates of any name they like.
 *
 * Only the edge gets an answer. What it hands on from the internet has the header of a proxy, and is told that there
 * is nothing here: else anybody could ask which domains belong to a customer.
 */
import { isClosedAddress } from '@superseo/guardrails/browser';
import { sql } from 'kysely';
import { definePlugin } from '../../wiring/define.ts';

const hostnamePattern = /^[a-z0-9.-]+$/i;

export default definePlugin({
  routes: ['edge_host'],
  async register(app, api) {
    app.get<{ Querystring: { domain?: string } }>('/edge/host', async (request, reply) => {
      const answer = (code: number) => reply.code(code).type('text/plain; charset=utf-8').send('');
      if (
        request.headers['x-forwarded-for'] !== undefined ||
        request.headers['x-forwarded-host'] !== undefined ||
        request.headers.forwarded !== undefined ||
        !isClosedAddress(request.ip)
      ) {
        return answer(404);
      }
      const { domain } = request.query;
      if (
        typeof domain !== 'string' ||
        domain.length === 0 ||
        domain.length > 253 ||
        !hostnamePattern.test(domain)
      ) {
        return answer(404);
      }
      const { rows } = await api.database.transaction({ kind: 'job', app: 'app' }, (trx) =>
        sql<{ is_ours: boolean }>`select app.is_edge_host(${domain.toLowerCase()}) as is_ours`.execute(trx),
      );
      return answer(rows[0]?.is_ours === true ? 200 : 404);
    });
  },
});
