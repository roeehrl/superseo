/**
 * The tenancy map against chapter 27: every table of its sections 2 to 18 is there once, behind the wall and
 * with the marks that its row names, and the walled list of section 20 is exact.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { TableShape } from '../src/tenancy.ts';
import { loadTenancyMap } from '../tenancy-map.ts';

const chapter = readFileSync(new URL('../../../docs/design/27-data-model-full.md', import.meta.url), 'utf8');
const between = (from: string, to: string) => {
  const start = chapter.indexOf(`\n${from}`);
  const end = chapter.indexOf(`\n${to}`, start);
  if (start < 0 || end < 0) throw new Error(`Chapter 27 has no part from ${from} to ${to}`);
  return chapter.slice(start, end);
};

const rows = [
  ...between('## 2.', '## 19.').matchAll(/^\| `([a-z_]+)` \|([^|]*)\|([^|]*)\|.*\|([^|]*)\|$/gm),
].map(([, table = '', , wall = '', kept = '']) => ({ table, wall: wall.trim().toLowerCase(), kept }));
// All of it, whatever part of the migrations SUPERSEO_DB_ONLY selects.
const { tables } = await loadTenancyMap(['']);

/** Records that an operation of chapter 20 or a rule of chapter 21 needs and chapter 27 does not name. */
const added: Record<string, string> = {
  customer_notes: 'customer.note_add',
  event_counters: 'the numbers of events go on rising after the events are deleted',
  job_acks: 'job.ack',
  venue_requests: 'venue.request_add, venue.report and venue.request_list',
};

const isLog = (shape: TableShape) => shape.shape === 'log' || shape.appendOnly;
const isWalled = (shape: TableShape) =>
  shape.shape === 'org_private' || shape.shape === 'secret' || ('walled' in shape && shape.walled);

describe('the tenancy map and chapter 27', () => {
  it('have the same tables', () => {
    const named = rows.map(({ table }) => table);
    expect(new Set(named).size).toBe(named.length);
    expect(Object.keys(tables).sort()).toEqual([...named, ...Object.keys(added)].sort());
  });

  it.each(rows)('put $table behind the same wall', ({ table, wall, kept }) => {
    const shape = tables[table];
    if (shape === undefined) throw new Error(`${table} is not in the map`);
    const words = wall.split(/[,.]/).map((word) => word.trim());
    const has = (mark: string) => words.includes(mark);
    const holdsPlatformRows = 'platformRows' in shape && shape.platformRows !== 'none';

    // abuse_flags always names an organization. Behind that organization's policy one customer's flags stay
    // hidden from the next. As behind the wall Platform, only the admin app writes them.
    if (table === 'abuse_flags') {
      expect(shape).toMatchObject({ shape: 'org', adminRead: 'all', adminWrite: 'named', apiWrite: false });
      return;
    }
    if (words[0] === 'platform') {
      expect(has('secret') ? 'secret' : 'platform').toBe(shape.shape);
      if (shape.shape === 'secret') expect(shape.holder).toBe('platform');
    } else if (words[0] === 'person') {
      expect(shape.shape).toBe('person');
    } else {
      expect(['org', 'log', 'org_private', 'secret']).toContain(shape.shape);
      if (shape.shape === 'secret') expect(shape.holder).toBe('org');
      if (words[0] === 'mixed') expect(holdsPlatformRows).toBe(true);
    }
    expect(shape.shape === 'org_private').toBe(has('private'));
    expect(shape.shape === 'secret').toBe(has('secret'));
    if (has('walled')) expect(isWalled(shape)).toBe(true);
    if (has('log')) expect(isLog(shape)).toBe(true);
    expect(shape.monthly !== null).toBe(has('monthly'));
    const days = /^\s*(\d+) days/.exec(kept)?.[1];
    if (shape.monthly && days) expect(shape.monthly.keptDays).toBe(Number(days));
  });

  it('wall the same tables', () => {
    const list = /The walled tables of 24 §2 are ([\s\S]*?)\.\n/.exec(chapter)?.[1] ?? '';
    const named = [...list.matchAll(/`([a-z_]+)`/g)].map(([, table]) => table);
    expect(named).toHaveLength(11);
    // A secret has no grant for the admin app either, whether or not its row says walled.
    const alsoSecret = ['org_keys', 'provider_apps', 'provider_keys'];
    const walled = Object.entries(tables).filter(([, shape]) => isWalled(shape));
    expect(walled.map(([table]) => table).sort()).toEqual([...named, ...alsoSecret].sort());
  });
});
