/**
 * `/u/:token`: the page behind the opt-out link, for a recipient who has no caller. Chapter 14 section 7.
 *
 * Opening the link applies it: no form, no sign-in and no second button. The one button of the page says that it was
 * a mistake, for 7 days. The mail program that sends the one-click form of RFC 8058 gets the same.
 */
import { createHash } from 'node:crypto';
import type { PortCall } from '@superseo/api-contract/ports';
import { mainOperation } from '@superseo/api-contract/registry';
import type { Trx } from '@superseo/db';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { sql } from 'kysely';
import { html } from '../../oauth/html.ts';
import { css, pagePolicy } from '../../oauth/style.ts';
import { writeAudit } from '../../pipeline/logs.ts';
import { type Api, definePlugin } from '../../wiring/define.ts';
import { asJob } from '../machines/call.ts';
import { actOf } from '../release/desk.ts';
import { takeOff } from './lift.ts';
import { entryName, putOnList } from './list.ts';
import { type OptOutWords, optOutWords } from './opt-out-words.ts';
import { keepTextsOfFewer } from './text-draft.ts';

const day = 86_400_000;
export const undoneWithin = 7 * day;
/** Some mail systems open every link as the message comes in. */
const scannedWithin = 60_000;

const limit = { name: 'opt-out links', amount: 60, per_ms: 60_000 };

interface Token {
  readonly org_id: string;
  readonly id: string;
  readonly address: string;
}

const tokenShape = /^[\w-]{16,128}$/;

async function findToken(api: Api, token: string): Promise<Token | null> {
  if (!tokenShape.test(token)) return null;
  const hash = createHash('sha256').update(token).digest();
  const { rows } = await api.database.transaction({ kind: 'job', app: 'app' }, (trx) =>
    sql<Token>`select org_id, id, address::text from app.opt_out_by_token(${hash})`.execute(trx),
  );
  return rows[0] ?? null;
}

/** Works in the organization of the token, as the platform: there is nobody to name. */
const within = <Result>(api: Api, { org_id }: Token, work: (call: PortCall<Trx>) => Promise<Result>) =>
  asJob(
    { database: api.database, clock: api.clock, ids: api.ids, jobs: api.ports.jobs },
    { server: 'main', orgId: org_id, jobKind: 'opt_out' },
    work,
  );

const lockToken = (trx: Trx, { org_id, id }: Token) =>
  trx
    .selectFrom('opt_out_tokens')
    .select(['address', 'used_at', 'undone_at'])
    .where('org_id', '=', org_id)
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirstOrThrow();

/** When the last message with this link, or the last one in a conversation with this address, went out. */
async function deliveredAt(trx: Trx, { org_id, id, address }: Token): Promise<Date | null> {
  const { rows } = await sql<{ at: Date | null }>`
    select greatest(
      (select max(m.sent_at) from sequence_messages m where m.org_id = ${org_id} and m.opt_out_token_id = ${id}),
      (select max(m.happened_at) from mail_messages m
        join mail_threads t on t.org_id = m.org_id and t.id = m.thread_id
        join lead_people p on p.org_id = t.org_id and p.id = t.lead_person_id
        where m.org_id = ${org_id} and m.direction = 'outbound' and p.email = ${address}::citext)) as at`.execute(
    trx,
  );
  return rows[0]?.at ?? null;
}

async function languageOf(trx: Trx, { org_id, address }: Token): Promise<string | null> {
  const row = await trx
    .selectFrom('lead_people')
    .select('language')
    .where('org_id', '=', org_id)
    .where('email', '=', address)
    .where('language', 'is not', null)
    .orderBy('updated_at', 'desc')
    .limit(1)
    .executeTakeFirst();
  return row?.language ?? null;
}

interface Applied {
  readonly address: string;
  readonly language: string | null;
  /** Whether the button still does something. */
  readonly may_undo: boolean;
}

/** The entry, the stop of every message to that address and what tells of them are one transaction. */
const apply = (api: Api, token: Token): Promise<Applied> =>
  within(api, token, async (call) => {
    const { trx } = call;
    const now = call.clock.now();
    const held = await lockToken(trx, token);
    const sent = await deliveredAt(trx, token);
    const { entry, changed, stopped } = await putOnList(actOf(call), {
      kind: 'address',
      value: held.address.toLowerCase(),
      reason: 'The opt-out link was opened',
      source: 'opt_out_link',
      maybe_automatic: sent !== null && now.getTime() - sent.getTime() <= scannedWithin,
      opt_out_token_id: token.id,
    });
    await keepTextsOfFewer(
      {
        trx,
        orgId: token.org_id,
        ids: api.ids,
        emit: call.emit,
        guardrails: api.ports.guardrails,
        port: call,
      },
      stopped.sequence_ids,
    );
    const isNewUse = held.used_at === null || held.undone_at !== null;
    if (isNewUse) {
      await trx
        .updateTable('opt_out_tokens')
        .set({ used_at: now, undone_at: null })
        .where('org_id', '=', token.org_id)
        .where('id', '=', token.id)
        .execute();
    }
    if (changed || stopped.people > 0) {
      await writeAudit(trx, {
        entry: mainOperation('suppression.add'),
        caller: call.caller,
        orgId: token.org_id,
        outcome: 'ok',
        record: { kind: 'suppression', id: entry.id, name: entryName(entry) },
        details: { source: 'opt_out_link', people: stopped.people, messages: stopped.messages },
      });
    }
    const used = isNewUse ? now : (held.used_at ?? now);
    return {
      address: held.address,
      language: await languageOf(trx, token),
      may_undo: entry.opt_out_token_id === token.id && now.getTime() - used.getTime() < undoneWithin,
    };
  });

/** "This was a mistake." It takes back what this link did, and nothing that somebody else put there. */
const undo = (api: Api, token: Token): Promise<Omit<Applied, 'may_undo'> & { readonly is_undone: boolean }> =>
  within(api, token, async (call) => {
    const { trx } = call;
    const now = call.clock.now();
    const held = await lockToken(trx, token);
    const about = { address: held.address, language: await languageOf(trx, token) };
    if (held.undone_at !== null) return { ...about, is_undone: true };
    if (held.used_at === null || now.getTime() - held.used_at.getTime() >= undoneWithin)
      return { ...about, is_undone: false };
    const entry = await trx
      .selectFrom('suppression')
      .selectAll()
      .where('org_id', '=', token.org_id)
      .where('opt_out_token_id', '=', token.id)
      .where('source', '=', 'opt_out_link')
      .where('lifted_at', 'is', null)
      .forUpdate()
      .executeTakeFirst();
    if (entry === undefined) return { ...about, is_undone: false };
    const reason = 'The recipient said that the opt-out was a mistake';
    const { leads } = await takeOff(actOf(call), entry, reason, 'recipient');
    await trx
      .updateTable('opt_out_tokens')
      .set({ undone_at: now })
      .where('org_id', '=', token.org_id)
      .where('id', '=', token.id)
      .execute();
    await writeAudit(trx, {
      entry: mainOperation('suppression.remove'),
      caller: call.caller,
      orgId: token.org_id,
      outcome: 'ok',
      reason,
      record: { kind: 'suppression', id: entry.id, name: entryName(entry) },
      details: { source: 'opt_out_link', leads: leads.length },
    });
    return { ...about, is_undone: true };
  });

function page(
  lang: string,
  words: OptOutWords,
  { title, text, button }: { title: string; text: string; button?: boolean },
): string {
  const form =
    button === true
      ? html`<form method="post"><input type="hidden" name="undo" value="1"><button class="btn" type="submit">${words.mistake}</button></form>`
      : null;
  return html`<!DOCTYPE html>
<html lang="${lang}" data-theme="day">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${title}</title>
<style>${{ markup: css }}</style>
</head>
<body>
<main class="narrow"><section class="card"><div class="card-h"><h1>${title}</h1></div><div class="card-b col"><p>${text}</p>${form}</div></section></main>
</body>
</html>`.markup;
}

type Asked = FastifyRequest<{ Params: { token: string } }>;

export default definePlugin({
  routes: ['opt_out'],
  async register(app, api) {
    app.addContentTypeParser(
      'application/x-www-form-urlencoded',
      { parseAs: 'string', bodyLimit: 2_000 },
      (_request, body, done) => done(null, Object.fromEntries(new URLSearchParams(String(body)))),
    );
    // The one-click form of RFC 8058 may come as `multipart/form-data`. What is in it changes nothing.
    app.addContentTypeParser(
      'multipart/form-data',
      { parseAs: 'buffer', bodyLimit: 10_000 },
      (_r, _b, done) => done(null, {}),
    );

    const send = (reply: FastifyReply, code: number, body: string) =>
      reply
        .code(code)
        .type('text/html; charset=utf-8')
        .header('content-security-policy', pagePolicy(null))
        .send(body);

    /** A guess of a token is held back. The request of somebody whose link is good is never lost for that. */
    async function tokenOf(request: Asked, reply: FastifyReply): Promise<Token | null> {
      const token = await findToken(api, request.params.token);
      if (token !== null) return token;
      const taken = await api.ports.rates.take(limit, request.ip);
      const { lang, words } = optOutWords(null);
      await send(reply, taken.ok ? 404 : 429, page(lang, words, { title: 'SuperSEO', text: words.unknown }));
      return null;
    }

    async function optOut(token: Token, reply: FastifyReply) {
      const { address, language, may_undo } = await apply(api, token);
      const { lang, words } = optOutWords(language);
      return send(
        reply,
        200,
        page(lang, words, { title: words.done, text: words.means(address), button: may_undo }),
      );
    }

    app.get<{ Params: { token: string } }>(
      '/u/:token',
      { exposeHeadRoute: false },
      async (request, reply) => {
        const token = await tokenOf(request, reply);
        return token === null ? reply : optOut(token, reply);
      },
    );
    app.post<{ Params: { token: string } }>('/u/:token', async (request, reply) => {
      const token = await tokenOf(request, reply);
      if (token === null) return reply;
      const { undo: asked } = (request.body ?? {}) as Record<string, string | undefined>;
      if (asked !== '1') return optOut(token, reply);
      const { address, language, is_undone } = await undo(api, token);
      const { lang, words } = optOutWords(language);
      return send(
        reply,
        is_undone ? 200 : 409,
        page(
          lang,
          words,
          is_undone
            ? { title: words.undone, text: words.undoneMeans(address) }
            : { title: words.done, text: words.over },
        ),
      );
    });
  },
});
