/**
 * The day-one rulebook: one entry of `venues` for each file of `knowledge/rulebook`. Chapter 13 section 5.12. The
 * README there says what a file holds.
 *
 * An entry is inserted where its place is missing, and a place that is there is left as it is: its later versions
 * belong to the platform's team and to the checks by date.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { venueEditSchema } from '@superseo/api-contract/ops/admin/venue';
import { browserRuleShape } from '../../../packages/guardrails/src/shapes.ts';
import { json } from '../src/database.ts';
import type { Seed } from '../src/seed.ts';

const folder = join(import.meta.dirname, '../../../knowledge/rulebook');

/** The kinds that a standing approval for directories can name (28 section 2.2). The README explains each. */
export const directoryKinds = [
  'startup_directory',
  'launch_site',
  'software_directory',
  'review_site',
  'app_directory',
  'download_site',
  'audio_plugin_database',
  'assistant_directory',
  'marketplace',
] as const;

const { name, directory_kind, automation_rule_read_on } = venueEditSchema.shape;
const required = {
  name: true,
  url: true,
  hosts: true,
  listen_route: true,
  post_route: true,
  reply_route: true,
  text_tier: true,
  tier_reason: true,
  self_promotion: true,
  rules_source: true,
  rules: true,
  verify_every_days: true,
} as const;

/** One file: what an admin may write of an entry, with its place and when it was read. */
const fileSchema = venueEditSchema.required(required).extend({
  network: name.unwrap(),
  community: directory_kind.unwrap(),
  verify_state: name.unwrap().refine((state) => state === 'verified' || state === 'unverified', {
    error: 'verified or unverified',
  }),
  last_verified_at: automation_rule_read_on.unwrap(),
});

/** What the columns cannot say about an entry. */
function faultsOf(entry: ReturnType<typeof fileSchema.parse>): string[] {
  const { verify_state, last_verified_at, directory_kind, rules, rules_source } = entry;
  const pages = rules.filter(({ source_url }) => source_url !== undefined).length;
  const isRead = last_verified_at !== null;
  return [
    directory_kind != null && !directoryKinds.some((kind) => kind === directory_kind)
      ? `"${directory_kind}" is no word of directory_kind`
      : null,
    verify_state === 'unverified' && isRead ? 'An unverified entry has no last_verified_at' : null,
    verify_state === 'unverified' && rules_source === 'own_page'
      ? 'An unverified entry has no rules of its own page'
      : null,
    verify_state === 'verified' && isRead && pages === 0 ? 'A verified entry names the page of a rule' : null,
    verify_state === 'verified' && !isRead && pages > 0
      ? 'A verified entry says when its pages were read'
      : null,
    (rules_source === null) !== (pages === 0) ? 'rules_source goes with the page of a rule' : null,
  ].filter((fault) => fault !== null);
}

/** The file of a place, by its network and its community. */
export const fileOf = (network: string, community: string | null): string =>
  `${network}/${community === null ? '_network' : community.replaceAll('/', '__')}.json`;

/** Every entry of the folder, checked. The networks come first, so that their rows are the older ones. */
export function readRulebook() {
  const files = readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((network) => readdirSync(join(folder, network.name)).map((file) => `${network.name}/${file}`))
    .sort();
  const entries = files.map((file) => {
    const read = fileSchema.safeParse(JSON.parse(readFileSync(join(folder, file), 'utf8')));
    if (!read.success) throw new Error(`knowledge/rulebook/${file}: ${read.error.message}`);
    const entry = read.data;
    const faults = faultsOf(entry);
    if (fileOf(entry.network, entry.community) !== file) faults.push('The file is not named after its place');
    if (faults.length > 0) throw new Error(`knowledge/rulebook/${file}: ${faults.join('. ')}`);
    return entry;
  });
  return entries.sort((a, b) => Number(a.community !== null) - Number(b.community !== null));
}

const atMidnight = (day: string): Date => new Date(`${day}T00:00:00.000Z`);

const seed: Seed = async (trx) => {
  for (const entry of readRulebook()) {
    const { rules, last_verified_at, pacing, account_gates, fields, browser_rule, ...plain } = entry;
    const { disclosure_maker = null, disclosure_ai = null, ...values } = plain;
    const readAt = last_verified_at === null ? null : atMidnight(last_verified_at);
    const added = await trx
      .insertInto('venues')
      .values({
        ...values,
        last_verified_at: readAt,
        rules: json(rules),
        disclosure_maker: disclosure_maker === null ? null : json(disclosure_maker),
        disclosure_ai: disclosure_ai === null ? null : json(disclosure_ai),
        pacing: json(pacing ?? {}),
        account_gates: json(account_gates ?? {}),
        fields: json(fields ?? {}),
        browser_rule: json(browserRuleShape.parse(browser_rule ?? {})),
      })
      .onConflict((conflict) => conflict.columns(['network', 'community']).doNothing())
      .returning('id')
      .executeTakeFirst();
    if (added === undefined || readAt === null) continue;
    // The first line of the entry's history: the pages that were read for it. Nobody decided on it in the admin app,
    // so it names no decision.
    const pages = new Set(rules.flatMap(({ source_url }) => source_url ?? []));
    await trx
      .insertInto('venue_verifications')
      .values({
        venue_id: added.id,
        trigger: 'admin',
        result: 'new_entry',
        pages_read: json([...pages].map((url) => ({ url, read_at: readAt.toISOString() }))),
        finished_at: readAt,
      })
      .execute();
  }
};
export default seed;
