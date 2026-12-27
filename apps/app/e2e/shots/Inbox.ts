/** The replies of the mockup: one of each kind, the open one with its answer, and one that the Sorter was not sure of. */
import { buildLeadFact, buildSuppression } from '../../../../packages/testing/src/builders/outreach.ts';
import { buildProduct } from '../../../../packages/testing/src/builders/product.ts';
import { mailVenue } from '../../../../services/api/test/routes/main/outreach/world.ts';
import {
  answerDraft,
  answeredAlone,
  reply,
  running,
  written,
} from '../../../../services/api/test/routes/main/thread/world.ts';
import { codonic, type Fill, hours, type Platform } from '../support/index.ts';

const org_id = codonic.id;

const replies = [
  {
    name: 'Marit S.',
    studio: 'Vindfang Arkitekter',
    text: 'This is timely, we had a set returned in November. Could you show it on one of our own sets?',
    kind: 'interested',
    detail: 'wants_to_go_on',
    state: 'needs_answer',
  },
  {
    name: 'Jonas E.',
    studio: 'Kvist & Sønn',
    text: 'Thanks. My partner handles this kind of thing, though not before the summer.',
    kind: null,
    detail: null,
    state: 'needs_reading',
  },
  {
    name: 'Sofia L.',
    studio: 'Atelier Lindahl',
    text: 'We are in the middle of a move. Please write again in March.',
    kind: 'not_now',
    detail: 'later',
    state: 'needs_answer',
  },
  {
    name: 'Peter V.',
    studio: 'Bureau Vos',
    text: 'Please take me off your list.',
    kind: 'unsubscribe',
    detail: 'asks_to_stop',
    state: 'handled',
  },
  {
    name: 'Anna R.',
    studio: 'Rautio Studio',
    text: 'I am away until Monday 18 January.',
    kind: 'out_of_office',
    detail: 'away',
    state: 'handled',
  },
] as const;

/** Five people who answered the first message of a sequence, and what became of each. */
export async function anInbox({ app }: Platform) {
  const { build } = app;
  const product = await buildProduct(build, { org_id, key: 'mrfix', name: 'MrFix' });
  const world = await running(app, product.id);
  const email = (await mailVenue(app)).id;
  const threads = [];
  for (const [at, one] of replies.entries()) {
    const happened_at = build.at(-hours(1 + at * 3));
    const made = await written(app, product.id, world, {
      thread: {
        state: one.state,
        reply_kind: one.kind,
        subject: 'Checking a plan set',
        last_message_at: happened_at,
      },
    });
    await app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
      await trx.updateTable('leads').set({ name: one.studio }).where('id', '=', made.lead.id).execute();
      await trx
        .updateTable('lead_people')
        .set({ name: one.name, role: 'Partner' })
        .where('id', '=', made.person.id)
        .execute();
    });
    await buildLeadFact(build, {
      org_id,
      lead_id: made.lead.id,
      claim: 'The studio wrote that a permit application came back for a wrong plan',
      source_url: 'https://studio.example/news',
      used_for: 'signal',
      read_at: build.at(-hours(200)),
    });
    await reply(app, made, one.text, {
      happened_at,
      reply_kind: one.kind,
      reply_detail: one.detail,
      ...(one.kind === null
        ? {}
        : { sorted_by: 'model', sorted_at: happened_at, sort_confidence: at === 0 ? '0.94' : '0.88' }),
    });
    threads.push(made);
  }
  const [marit, , sofia, , anna] = threads as [
    (typeof threads)[number],
    (typeof threads)[number],
    (typeof threads)[number],
    (typeof threads)[number],
    (typeof threads)[number],
  ];
  const answer = await answerDraft(app, product.id, email, marit);
  await answerDraft(app, product.id, email, sofia);
  await answeredAlone(app, product.id, world.from.id, anna.thread.id);
  for (const source of ['reply', 'hard_bounce', 'complaint'] as const)
    await buildSuppression(build, { org_id, source });
  return { product, world, marit, sofia, answer };
}

const fill: Fill = async (platform) => {
  await anInbox(platform);
};
export default fill;
