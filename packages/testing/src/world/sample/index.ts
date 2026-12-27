/**
 * The work of the two organizations that `seedWorld` makes: what Codonic did in 90 days with four products, and a
 * smaller world of Tidewater, as the mockups of the design show them. Chapter 26 section 2.
 *
 *   await seedWorld(owner, clock);
 *   await seedSample(owner, clock);
 *
 * It is one transaction and it is done once: a second call finds the first product and changes nothing. Every row
 * is made by a builder. Every time is a distance from the clock, and every id is fixed: those that others name are
 * in `ids.ts`.
 */
import type { Database } from '@superseo/db';
import { codonic, loginIdOf, people, tidewater } from '../index.ts';
import { seedAnswers } from './answers.ts';
import { seedBrowser } from './browser.ts';
import { seedConnections } from './connections.ts';
import { seedChats, seedDesk, seedNotices } from './desk.ts';
import * as ids from './ids.ts';
import { type Kit, withKit } from './kit.ts';
import { seedKnowledge } from './knowledge.ts';
import { seedInsights, seedLessons, seedRevisions } from './learning.ts';
import { seedLogs, seedSecurity } from './logs.ts';
import { seedNumbers } from './numbers.ts';
import { seedLeads, seedMailboxes, seedSequences } from './outreach.ts';
import { seedAgents, seedPlanning } from './planning.ts';
import { seedPlatform } from './platform.ts';
import { seedProducts } from './products.ts';
import {
  seedApprovals,
  seedDrafts,
  seedLinks,
  seedMailApprovals,
  seedMailDrafts,
  seedPlacements,
  seedReplies,
  seedStanding,
} from './releases.ts';
import { seedRuns } from './runs.ts';
import { seedSearch } from './search.ts';
import { seedFiles, seedStores } from './stores.ts';
import { seedTidewater } from './tidewater.ts';
import { findPlaces } from './venues.ts';

export * as sampleIds from './ids.ts';
export { seedSampleJobs } from './queue.ts';
export { type SampleFile, sampleFiles } from './stored.ts';

/** Answers whether it wrote anything. */
export async function seedSample(owner: Database, clock: { now(): Date }): Promise<boolean> {
  let wrote = false;
  await withKit(owner, clock, async (kit) => {
    const before = await kit.trx
      .selectFrom('products')
      .select('id')
      .where('id', '=', ids.products.mrfix)
      .executeTakeFirst();
    if (before !== undefined) return;
    const places = await findPlaces(kit);
    await seedProducts(kit);
    await seedConnections(kit, places);
    await seedAge(kit);
    await seedKnowledge(kit);
    await seedAgents(kit);
    await seedPlanning(kit, places);
    await seedRuns(kit);
    await seedBrowser(kit);
    await seedFiles(kit);
    const written = await seedLeads(kit);
    await seedMailboxes(kit);
    await seedLinks(kit);
    await seedDrafts(kit, places);
    await seedStanding(kit, places);
    await seedApprovals(kit, places, written);
    await seedSequences(kit, written);
    await seedMailDrafts(kit, places);
    await seedMailApprovals(kit, places);
    await seedPlacements(kit, places);
    await seedReplies(kit, places);
    await seedNumbers(kit);
    await seedSearch(kit, places);
    await seedAnswers(kit);
    await seedStores(kit);
    // The numbers of an insight are read back from what was written so far.
    await kit.flush();
    await seedInsights(kit);
    await seedRevisions(kit, places);
    await seedLessons(kit);
    await seedChats(kit);
    await seedNotices(kit);
    await seedDesk(kit, places);
    await seedLogs(kit);
    await seedSecurity(kit);
    await seedTidewater(kit, places);
    await kit.flush();
    await seedPlatform(kit, places);
    await kit.flush();
    wrote = true;
  });
  return wrote;
}

/**
 * `seedWorld` founds both organizations at the moment of the clock. A customer with a quarter of work behind it
 * began before that work, and its people joined it then: the weekly review shows no week from before the first day.
 */
async function seedAge({ trx, moment, now }: Kit): Promise<void> {
  for (const [{ id }, days] of [
    [codonic, 92],
    [tidewater, 41],
  ] as const) {
    const created_at = moment(days, '08:20');
    await trx.updateTable('organizations').set({ created_at }).where('id', '=', id).execute();
    await trx
      .updateTable('memberships')
      .set({ joined_at: created_at, created_at })
      .where('org_id', '=', id)
      .execute();
  }
  // Dana's coding agent works at Operate every day. The login that administers was approved this morning, for 8 hours.
  const agent = loginIdOf.bind(null, people.dana.identityId);
  const minutes = (count: number) => new Date(now.getTime() - count * 60_000);
  const hours = (from: Date, count: number) => new Date(from.getTime() + count * 3_600_000);
  for (const [id, approved_at, renewed_at, last_used_at, lives] of [
    [agent('read_only'), moment(60, '10:12'), moment(3, '09:20'), moment(2, '16:04'), 720],
    [agent('operate'), moment(39, '09:42'), moment(9, '09:42'), minutes(12), 720],
    [agent('administer'), minutes(75), null, minutes(41), 8],
    [loginIdOf(people.ravi.identityId, 'administer'), minutes(300), null, moment(0, '05:10'), 8],
  ] as const) {
    await trx
      .updateTable('mcp_logins')
      .set({
        approved_at,
        asked_at: approved_at,
        created_at: approved_at,
        renewed_at,
        last_used_at,
        expires_at: hours(renewed_at ?? approved_at, lives),
      })
      .where('id', '=', id)
      .execute();
  }
}
