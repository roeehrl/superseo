import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { agentTypeKeys } from '@superseo/api-contract/manifest/agents';
import { describe, expect, it } from 'vitest';
import { loadDefinitions } from '../src/load.ts';

describe('the definitions that a program starts with', () => {
  it('are one for every agent type of the manifest', async () => {
    const definitions = await loadDefinitions();
    expect(definitions.map(({ key }) => key)).toEqual([...agentTypeKeys]);
    for (const { base } of definitions) expect(base.items.length).toBeGreaterThan(3);
  });
  it('are not loaded where one is missing, or where the folder is', async () => {
    const empty = mkdtempSync(join(tmpdir(), 'agent-types-'));
    try {
      await expect(loadDefinitions(pathToFileURL(`${empty}/`))).rejects.toThrow(/orchestrator, supervisor/);
      await expect(loadDefinitions(pathToFileURL(`${empty}/none/`))).rejects.toThrow('have no definition');
    } finally {
      rmSync(empty, { recursive: true });
    }
  });
});
