/**
 * Checks 11 and 19 of the parity test (chapter 26 section 3): every line and every screen has its sentence in
 * English, and none of what a person reads says "runway" (chapter 28 section 6).
 */
import { readFileSync } from 'node:fs';
import { adminScreenManifest, mainScreenManifest } from '@superseo/api-contract/screens';
import { catalogs, type Message, screenName } from '@superseo/i18n';
import { agentShows, operationSentence, screenSentence } from '@superseo/i18n/sentences';
import { everyWordOf } from '@superseo/i18n/testing';
import ts from 'typescript';
import { describe, expect, test } from 'vitest';
import { registries, servers } from './names.ts';

const manifests = { main: mainScreenManifest, admin: adminScreenManifest } as const;
const isSentence = (text: string) => /^[A-Z"“\d].*[.!?)]$/s.test(text);

describe.each(servers)('11: the %s server', (server) => {
  test('every line has its sentence', () => {
    const wrong = registries[server].filter(
      ({ name }) => !isSentence(operationSentence(server, name as never)),
    );
    expect(wrong.map(({ name }) => name)).toEqual([]);
  });

  test('every screen has its name and its sentence', () => {
    for (const { name } of manifests[server].screens) {
      expect(screenName('en', name), name).toMatch(/\p{L}/u);
      expect(isSentence(screenSentence('en', server, name as never)), name).toBe(true);
    }
  });

  test('a line that is not there has none', () => {
    expect(() => operationSentence(server, 'nothing.do' as never)).toThrow('nothing.do');
  });
});

/** Every text of the English catalog, by its key. */
const textsOf = (words: Readonly<Record<string, Message>>): [string, string][] =>
  Object.entries(words).flatMap(([key, message]) =>
    (typeof message === 'string' ? [message] : Object.values(message)).map((text): [string, string] => [
      key,
      text,
    ]),
  );
/** What a file of a server says itself: its text literals, without keys and names. */
function textsIn(path: string): string[] {
  const text = readFileSync(new URL(`../../../../${path}`, import.meta.url), 'utf8');
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) {
      if (/\s/.test(node.text)) found.push(node.text);
    }
    node.forEachChild(visit);
  };
  visit(source);
  return found;
}
const said = /runway/i;

describe('19: nothing that a person reads says "runway"', () => {
  test('no word of the catalog, those of every screen included', async () => {
    const words = await everyWordOf('en');
    expect(Object.keys(words)).toEqual(expect.arrayContaining(Object.keys(catalogs.en)));
    expect(textsOf(words).filter(([, text]) => said.test(text))).toEqual([]);
  });

  test('no sentence of an operation or of a screen, and nothing that the agent bar says', () => {
    for (const server of servers) {
      const sentences = registries[server].map(({ name }) => operationSentence(server, name as never));
      const screens = manifests[server].screens.flatMap(({ name }) => [
        screenSentence('en', server, name as never),
        agentShows('en', server, name as never) ?? '',
      ]);
      expect([...sentences, ...screens].filter((text) => said.test(text))).toEqual([]);
    }
  });

  test('no notice, no email and no page that a server writes', () => {
    const files = ['packages/i18n/src/catalog/en/server/notifier.ts', 'services/api/src/oauth/words.ts'];
    for (const file of files) {
      const texts = textsIn(file);
      expect(texts.length, file).toBeGreaterThan(20);
      expect(
        texts.filter((text) => said.test(text)),
        file,
      ).toEqual([]);
    }
  });

  test('the two phrases that stand in its place are there', () => {
    expect(catalogs.en['phrase.runs_alone_until']).toBe('Runs alone until {date}');
    expect(catalogs.en['phrase.first_stop']).toBe('First stop: {date}');
  });
});
