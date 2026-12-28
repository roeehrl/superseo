import { describe, expect, it } from 'vitest';
import { parseCatalog, readCommitted, registryNames, renderRegistry } from '../scripts/generate-registry.ts';
import {
  adminGroups,
  adminOperations,
  callTool,
  canBeReleased,
  levelNeeded,
  mainGroups,
  mainOperation,
  mainOperations,
  type OperationEntry,
} from '../src/index.ts';

describe('the generated registries', () => {
  it.each(registryNames)('%s matches the catalog', (registry) => {
    expect(readCommitted(registry), 'run: pnpm --filter @superseo/api-contract generate').toBe(
      renderRegistry(registry),
    );
  });
});

/** The table of chapter 20 section 8. */
function count(entries: readonly OperationEntry[], server: 'main' | 'admin') {
  const of = (test: (entry: OperationEntry) => boolean) => entries.filter(test).length;
  return {
    all: entries.length,
    read: of((e) => e.effect === 'READ'),
    write: of((e) => e.effect === 'WRITE'),
    confirm: of((e) => e.release === 'confirm'),
    person: of((e) => e.release === 'person'),
    byState: of((e) => e.release === 'by_state'),
    never: of((e) => e.agents === 'never'),
    readOnly: of((e) => levelNeeded(e, server) === 'read_only'),
    operate: of((e) => levelNeeded(e, server) === 'operate'),
    administer: of((e) => levelNeeded(e, server) === 'administer'),
  };
}

describe('the counts of chapter 20 section 8', () => {
  it('holds for the main registry', () => {
    expect(mainGroups).toHaveLength(46);
    expect(count(mainOperations, 'main')).toEqual({
      all: 483,
      read: 190,
      write: 215,
      confirm: 66,
      person: 11,
      byState: 1,
      never: 31,
      readOnly: 190,
      operate: 204,
      administer: 58,
    });
  });

  it('holds for the admin registry', () => {
    expect(adminGroups).toHaveLength(27);
    expect(count(adminOperations, 'admin')).toEqual({
      all: 157,
      read: 63,
      write: 48,
      confirm: 45,
      person: 1,
      byState: 0,
      never: 16,
      readOnly: 63,
      operate: 0,
      administer: 78,
    });
  });

  it('names the five lines that can answer released', () => {
    const released = [...mainOperations, ...adminOperations].filter(canBeReleased).map((entry) => entry.name);
    expect(released.sort()).toEqual([
      'approval.request',
      'browser.act',
      'outreach.note_send',
      'outreach.sequence_start',
      'thread.reply_send',
    ]);
  });
});

describe('a line', () => {
  it('is found by its name', () => {
    const line = mainOperation('standing.give');
    expect(line).toMatchObject({ effect: 'DANGER', release: 'confirm', agents: 'never', group: 'standing' });
    expect(callTool(line)).toBe('act');
  });
});

describe('the catalog reader', () => {
  const roles = { Viewer: 'viewer' };
  const read = (line: string) => () => parseCatalog(`## org|The organization\n${line}`, roles);

  it.each([
    ['org.get|R|n|y|Viewer|Settings', 'seven fields'],
    ['org.get|X|n|y|Viewer|Settings|Reads.', 'Unknown effect'],
    ['org.get|R|n|y|Boss|Settings|Reads.', 'Unknown role'],
    ['org.get|R|c|y|Viewer|Settings|Reads.', 'Only a DANGER line'],
    ['org.stop|D|n|y|Viewer|Settings|Stops.', 'Only a DANGER line'],
    ['plan.get|R|n|y|Viewer|Settings|Reads.', 'another group'],
    ['org.get|R|n|n:Settings:mood|Viewer|Settings|Reads.', 'known reason'],
    ['org.get|R|n|y|Viewer|A|Reads.\norg.get|R|n|y|Viewer|A|Reads.', 'used twice'],
  ])('refuses %s', (line, why) => {
    expect(read(line)).toThrow(why);
  });
});
