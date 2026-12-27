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
import { seedAnswers } from './answers.ts';
import { seedBrowser } from './browser.ts';
import { seedConnections } from './connections.ts';
import { seedChats, seedDesk, seedNotices } from './desk.ts';
import * as ids from './ids.ts';
import { withKit } from './kit.ts';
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
  seedStanding,
} from './releases.ts';
import { seedRuns } from './runs.ts';
import { seedSearch } from './search.ts';
import { seedFiles, seedStores } from './stores.ts';
import { seedTidewater } from './tidewater.ts';
import { findPlaces } from './venues.ts';

export * as sampleIds from './ids.ts';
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
