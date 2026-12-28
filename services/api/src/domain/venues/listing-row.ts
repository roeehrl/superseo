/**
 * The row of a product in a place that shows products. It begins `absent`, the place fits and nobody has seen the
 * product there, and its first reading says whether that is so. Chapter 10 sections 3 and 5.4, chapter 12 section 5.4.
 */
import type { TaskKind } from '@superseo/api-contract/manifest/task-kinds';
import type { Listing } from '@superseo/api-contract/ops/main/venue';
import type { WriteContext } from '../../context.ts';

export type ListingKind = Listing['kind'];

/** The work that ends in an entry, and what kind of place that entry is in. */
export const listingKinds: Partial<Record<TaskKind, ListingKind>> = {
  'oss.list_submission': 'curated_list',
  'oss.registry_listing': 'registry',
  'answers.agent_directory_submission': 'assistant_directory',
  'communities.directory_submission': 'directory',
};

/** Registries that are a network of their own, and those that are a repository whose files are the entries. */
const registries = new Set(['npm', 'mcp_registry', 'pypi', 'crates', 'docker_hub']);
const registryRepositories = new Set([
  'homebrew/homebrew-core',
  'homebrew/homebrew-cask',
  'scoopinstaller/main',
  'scoopinstaller/extras',
  'microsoft/winget-pkgs',
]);

/** Null: the place holds conversations and no entries. */
export function listingKindOf(place: {
  readonly network: string;
  readonly community: string | null;
  readonly directory_kind: string | null;
  readonly listen_route: string;
}): ListingKind | null {
  const { network, community, directory_kind } = place;
  if (directory_kind === 'review_site' || directory_kind === 'assistant_directory') return directory_kind;
  if (directory_kind !== null) return 'directory';
  if (registries.has(network)) return 'registry';
  if (network !== 'github' || community === null) return null;
  if (registryRepositories.has(community.toLowerCase())) return 'registry';
  // A repository of others that nobody listens to is in the rulebook for its list.
  return place.listen_route === 'none' ? 'curated_list' : null;
}

/** Makes the row where there is none, and has the place read where it has an address. */
export async function expectListing(
  ctx: WriteContext,
  at: { readonly product_id: string; readonly venue_id: string; readonly kind: ListingKind },
): Promise<void> {
  const made = await ctx.trx
    .insertInto('venue_listings')
    .values({ org_id: ctx.orgId, ...at })
    .onConflict((conflict) => conflict.columns(['org_id', 'product_id', 'venue_id']).doNothing())
    .returning('id')
    .executeTakeFirst();
  if (made === undefined) return;
  const { url } = await ctx.trx
    .selectFrom('venues')
    .select('url')
    .where('id', '=', at.venue_id)
    .executeTakeFirstOrThrow();
  if (url === null) return;
  await ctx.enqueue({
    kind: 'collect.venue_listing',
    payload: { venue_listing_id: made.id },
    key: `collect.venue_listing:${made.id}`,
  });
}
