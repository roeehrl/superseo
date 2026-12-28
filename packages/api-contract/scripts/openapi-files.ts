/**
 * The committed description of the API, one file for each group that has a built operation:
 * packages/api-contract/openapi/<main|admin>/<group>.generated.json, with what all answers share beside them.
 * Chapter 26 section 4.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openApiComponents, openApiPart } from '../src/openapi.ts';
import { adminGroups, mainGroups } from '../src/registry/index.ts';

export const servers = {
  main: mainGroups.map((group) => group.name as string),
  admin: adminGroups.map((group) => group.name as string),
} as const;
export type ServerName = keyof typeof servers;

const formatter = fileURLToPath(new URL('../../../node_modules/.bin/biome', import.meta.url));
const folder = (server: ServerName) => new URL(`../openapi/${server}/`, import.meta.url);
export const partFile = (server: ServerName, group: string): URL =>
  new URL(`${group}.generated.json`, folder(server));

export const readPart = (server: ServerName, group: string): string | undefined =>
  existsSync(partFile(server, group)) ? readFileSync(partFile(server, group), 'utf8') : undefined;

export const committedGroups = (server: ServerName): string[] =>
  existsSync(folder(server))
    ? readdirSync(folder(server))
        .map((name) => name.replace(/\.generated\.json$/, ''))
        .sort()
    : [];

export async function writePart(server: ServerName, group: string): Promise<void> {
  const part = await openApiPart(server, group);
  const file = partFile(server, group);
  if (Object.keys(part.paths).length === 0) {
    rmSync(file, { force: true });
    return;
  }
  mkdirSync(folder(server), { recursive: true });
  write(file, part);
}

/** What the answers of every operation share: openapi/envelope.generated.json. */
export const envelopeFile = new URL('../openapi/envelope.generated.json', import.meta.url);
export const writeEnvelope = (): void => write(envelopeFile, openApiComponents);

function write(file: URL, value: unknown): void {
  writeFileSync(file, `${JSON.stringify(value)}\n`);
  execFileSync(formatter, ['format', '--write', fileURLToPath(file)], { stdio: 'pipe' });
}
