import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import { json } from '@superseo/db';
import { buildDraft, buildStandingApproval } from '@superseo/testing/builders/draft';
import { buildFact, buildNeverSay, buildProduct } from '@superseo/testing/builders/product';
import { buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

let app: TestApp;
const org_id = codonic.id;
const day = 86_400_000;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

const asJob = { kind: 'job', app: 'app' } as const;
/** A check of a version that found something, some days ago. */
const stop = (versionId: string, check: string, flags: { flag: string; text: string }[], days = 1) =>
  app.owner.transaction(asJob, async (trx) => {
    const row = {
      result: 'fail',
      flags: json(
        flags.map((one, n) => ({
          id: `${one.flag}:${n}`,
          words: 'words',
          rule: { id: one.flag, version: '1' },
          level: 'fail',
          can_override: false,
          ...one,
        })),
      ) as never,
    };
    await trx
      .updateTable('guardrail_checks')
      .set({ first_failed_at: app.build.at(-days * day) })
      .where('draft_version_id', '=', versionId)
      .where('check_key', '=', check)
      .execute();
    await trx
      .updateTable('guardrail_checks')
      .set(row)
      .where('draft_version_id', '=', versionId)
      .where('check_key', '=', check)
      .execute();
  });

describe('fact.list', () => {
  test('names the standing approvals whose drafts rest on a fact, as retiring it would pause them', async () => {
    const { id: product_id } = await buildProduct(app.build, { org_id, name: 'Pad' });
    const [held, free] = [
      await buildFact(app.build, { org_id, product_id, state: 'confirmed' }),
      await buildFact(app.build, { org_id, product_id, state: 'confirmed' }),
    ];
    const venue = await buildVenue(app.build, { name: 'The network' });
    const drafts = [
      await buildDraft(app.build, { org_id, product_id, fact_ids: [held.id] }),
      await buildDraft(app.build, { org_id, product_id }),
      await buildDraft(app.build, { org_id, product_id }),
    ];
    const standing = await buildStandingApproval(app.build, {
      org_id,
      product_id,
      venue_id: venue.id,
      state: 'active',
      examples: json(drafts.map(({ version }) => ({ draft_version_id: version.id }))) as never,
      given_by: people.dana.membershipId,
      given_at: app.build.at(),
      starts_at: app.build.at(),
    });
    const list = async () => {
      const { items } = await app.as.viewer.ok('fact.list', { product_id });
      return new Map(items.map((one) => [one.id, one.standing_approvals]));
    };
    const before = await list();
    expect(before.get(held.id)).toEqual([
      { id: standing.id, sentence: expect.stringContaining('The network'), state: 'active' },
    ]);
    expect(before.get(free.id)).toEqual([]);
    const done = await app.as.member.ok('fact.retire', { fact_id: held.id });
    expect(done.standing_approvals_paused).toEqual([standing.id]);
    expect((await list()).get(held.id)).toMatchObject([{ id: standing.id, state: 'paused' }]);
  });

  test('counts the drafts that the sheet stopped in 28 days, once each', async () => {
    const { id: product_id } = await buildProduct(app.build, { org_id });
    const draft = () => buildDraft(app.build, { org_id, product_id });
    const [one, two, old] = [await draft(), await draft(), await draft()];
    const flag = { flag: 'claim_off_sheet', text: 'No fact holds it.' };
    await stop(one.version.id, 'fact_sheet', [flag, flag]);
    await stop(one.version.id, 'reviewer', [{ ...flag, flag: 'review_claim_off_sheet' }]);
    await stop(two.version.id, 'reviewer', [{ ...flag, flag: 'review_claim_off_sheet' }]);
    await stop(old.version.id, 'fact_sheet', [flag], 30);
    expect((await app.as.viewer.ok('fact.list', { product_id })).stopped_28_days).toBe(2);
    const other = await buildProduct(app.build, { org_id });
    expect((await app.as.viewer.ok('fact.list', { product_id: other.id })).stopped_28_days).toBe(0);
    expect((await app.as.viewer.ok('fact.list', {})).stopped_28_days).toBe(2);
  });
});

describe('fact.never_say_list', () => {
  test('says how many drafts the list stopped, and how many each entry did where code reads for it', async () => {
    const { id: product_id } = await buildProduct(app.build, { org_id });
    const entry = (kind: string, value: string) =>
      buildNeverSay(app.build, { org_id, product_id, kind, value, state: 'confirmed' });
    const [best, bestOf, topic] = [
      await entry('phrase', 'the best'),
      await entry('phrase', 'the best of'),
      await entry('topic', 'Politics'),
    ];
    const says = (value: string) => ({
      flag: 'never_say_phrase',
      text: `On your never-say list: "${value}". Added by Lin Wei on 12 January.`,
    });
    const draft = () => buildDraft(app.build, { org_id, product_id });
    const [one, two, three] = [await draft(), await draft(), await draft()];
    await stop(one.version.id, 'never_say', [says('the best'), says('the best')]);
    await stop(two.version.id, 'never_say', [says('the best'), says('the best of')]);
    await stop(three.version.id, 'reviewer', [
      { flag: 'review_never_say_topic', text: 'It is about politics.' },
    ]);
    const answer = await app.as.viewer.ok('fact.never_say_list', { product_id });
    const of = new Map(answer.items.map((row) => [row.id, row.stopped_28_days]));
    expect(answer.stopped_28_days).toBe(3);
    expect([of.get(best.id), of.get(bestOf.id), of.get(topic.id)]).toEqual([2, 1, null]);
  });
});
