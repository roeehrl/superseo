import { createHash } from 'node:crypto';
import { SAMPLE_NOW } from '@superseo/api-contract/primitives';
import pg from 'pg';
import type { SampleWorld, TableShape } from '../tenancy.ts';

function idOf(words: string): string {
  const hex = createHash('sha256').update(words).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/**
 * The ids of one sample organization. `row` tells apart several rows of the same organization: it changes
 * what id() gives, and leaves the organization and its person as they are.
 */
export function sampleWorld(organization: 'a' | 'b', row = ''): SampleWorld {
  return {
    index: organization.charCodeAt(0) - 'a'.charCodeAt(0),
    orgId: idOf(`${organization}:organization`),
    identityId: idOf(`${organization}:person`),
    membershipId: idOf(`${organization}:membership`),
    id: (words) => idOf(`${organization}:${row}:${words}`),
    at: SAMPLE_NOW,
  };
}

/** Inserts one row and returns where it is, which names it whatever its key is. */
export function insertStatement(
  table: string,
  row: Record<string, unknown>,
): { text: string; values: unknown[] } {
  const columns = Object.keys(row);
  const values = Object.values(row);
  return {
    text: `insert into ${pg.escapeIdentifier(table)} (${columns.map((c) => pg.escapeIdentifier(c)).join(', ')})
      values (${columns.map((_, index) => `$${index + 1}`).join(', ')})`,
    values,
  };
}

/** The sample row that belongs to the platform, of a table that also holds such rows. */
export function platformSample(shape: TableShape, world: SampleWorld): Record<string, unknown> {
  const own = 'platformRow' in shape ? shape.platformRow?.(world) : undefined;
  return { ...shape.sample(world), ...own, org_id: null };
}
