import { createTestDatabase, type TestDatabase } from '@superseo/db/testing';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { Build } from '../../src/builders/build.ts';
import { buildProduct } from '../../src/builders/product.ts';
import {
  buildAgentTrial,
  buildAnswerCitation,
  buildAnswerMention,
  buildAudit,
  buildAuditFinding,
  buildCitedSource,
  buildEarnedLink,
  buildNamedProduct,
  buildPageSet,
  buildPrompt,
  buildPromptSet,
  buildQueryGroup,
  buildSampleRound,
  buildSearchQuery,
  buildSearchRow,
  buildSitePage,
  buildTrackedQuery,
  buildVenueListing,
} from '../../src/builders/search_answers.ts';
import { buildVenue } from '../../src/builders/venue.ts';
import { createTestClock } from '../../src/clock.ts';
import { codonic, seedWorld, tidewater } from '../../src/world/index.ts';

const clock = createTestClock();
let db: TestDatabase;
let build: Build;
let ours: { org_id: string; product_id: string };

beforeAll(async () => {
  db = await createTestDatabase({ clock });
  ({ build } = await seedWorld(db.owner, clock));
  const product = await buildProduct(build, { org_id: codonic.id });
  ours = { org_id: codonic.id, product_id: product.id };
});

afterAll(async () => {
  await db?.drop();
});

/** An answer that one prompt got in one round. */
async function sample() {
  const set = await buildPromptSet(build, { ...ours, state: 'released' });
  const round = await buildSampleRound(build, { ...ours, prompt_set_id: set.id });
  const prompt = await buildPrompt(build, ours);
  return build.row('samples', {
    ...ours,
    kind: 'ai_answer',
    engine: 'chatgpt',
    prompt_id: prompt.id,
    round_id: round.id,
    run_no: 1,
    interface: 'api',
  });
}

test('each builder makes one row in the first state of its machine', async () => {
  expect(await buildPageSet(build, ours)).toMatchObject({ ...ours, state: 'proposed' });
  expect(await buildSitePage(build, ours)).toMatchObject({ ...ours, state: 'new' });
  expect(await buildQueryGroup(build, ours)).toMatchObject({ ...ours, intent: 'task' });
  expect(await buildSearchQuery(build, ours)).toMatchObject({ ...ours, origin: 'search_console' });
  expect(await buildSearchRow(build, ours)).toMatchObject({
    ...ours,
    date: '2027-01-12',
    data_state: 'fresh',
  });
  const audit = await buildAudit(build, ours);
  expect(audit).toMatchObject({ ...ours, engine: 'search' });
  expect(await buildAuditFinding(build, { ...ours, audit_id: audit.id })).toMatchObject({
    ...ours,
    audit_id: audit.id,
    state: 'open',
  });
  expect(await buildTrackedQuery(build, ours)).toMatchObject({ ...ours, state: 'active' });
  expect(await buildEarnedLink(build, ours)).toMatchObject({ ...ours, linked: true });
  const set = await buildPromptSet(build, ours);
  expect(set).toMatchObject({ ...ours, state: 'draft' });
  expect(await buildPrompt(build, ours)).toMatchObject({ ...ours, state: 'pilot' });
  expect(await buildSampleRound(build, { ...ours, prompt_set_id: set.id })).toMatchObject({
    ...ours,
    prompt_set_id: set.id,
    state: 'planned',
  });
  const named = await buildNamedProduct(build, ours);
  expect(named).toMatchObject(ours);
  const answer = await sample();
  const of = { ...ours, sample_id: answer.id, sampled_at: answer.sampled_at };
  expect(await buildAnswerMention(build, { ...of, named_product_id: named.id })).toMatchObject({
    ...of,
    named_product_id: named.id,
  });
  expect(await buildCitedSource(build, ours)).toMatchObject({ ...ours, names_us: 'unknown' });
  expect(await buildAnswerCitation(build, of)).toMatchObject(of);
  const venue = await buildVenue(build);
  expect(await buildVenueListing(build, { ...ours, venue_id: venue.id })).toMatchObject({
    ...ours,
    venue_id: venue.id,
    state: 'absent',
  });
  expect(await buildAgentTrial(build, ours)).toMatchObject({ ...ours, kind: 'install', result: null });
});

test('a later state brings what its row has to hold', async () => {
  await buildPageSet(build, { ...ours, state: 'expanding' });
  await buildTrackedQuery(build, { ...ours, state: 'removed' });
  const audit = await buildAudit(build, ours);
  await buildAuditFinding(build, { ...ours, audit_id: audit.id, state: 'dismissed' });
  const set = await buildPromptSet(build, { ...ours, state: 'released' });
  for (const state of ['open', 'closed', 'skipped', 'stopped']) {
    await buildSampleRound(build, { ...ours, prompt_set_id: set.id, state });
  }
  expect(await buildEarnedLink(build, { ...ours, linked: false })).toMatchObject({ to_url: null });
  expect(await buildAgentTrial(build, { ...ours, result: 'picked' })).toMatchObject({ kind: 'pick' });
});

test('two calls of a builder make two rows, in either organization', async () => {
  const product = await buildProduct(build, { org_id: tidewater.id });
  const theirs = { org_id: tidewater.id, product_id: product.id };
  for (const of of [theirs, theirs]) {
    await buildSitePage(build, of);
    await buildSearchQuery(build, of);
    await buildSearchRow(build, of);
    await buildTrackedQuery(build, of);
    await buildEarnedLink(build, of);
    await buildPrompt(build, of);
    await buildNamedProduct(build, of);
    await buildCitedSource(build, of);
  }
  const audit = await buildAudit(build, theirs);
  await buildAuditFinding(build, { ...theirs, audit_id: audit.id });
  await buildAuditFinding(build, { ...theirs, audit_id: audit.id });
  const set = await buildPromptSet(build, { ...theirs, state: 'released' });
  await buildSampleRound(build, { ...theirs, prompt_set_id: set.id });
  await buildSampleRound(build, { ...theirs, prompt_set_id: set.id });
});
