/** The words of one screen, which are loaded with it. */
import { describe, expect, test } from 'vitest';
import { prefixOf, screenWords, translate, type WordKey } from '../src/index.ts';
import { createWordLoader, type PrefixedWords } from '../src/screen-files.ts';

const lessons = screenWords('Lessons', {
  title: 'What was learned',
  'state.applied': { one: '{count} applied by {who}', other: '{count} applied by {who}' },
});

describe('screenWords', () => {
  test('puts the name of the screen before each key, and keeps the texts for the types', () => {
    const typed: PrefixedWords<
      'Lessons',
      { title: string; 'state.applied': { one: string; other: string } }
    > = lessons;
    expect(Object.keys(typed)).toEqual(['lessons.title', 'lessons.state.applied']);
    const title: 'What was learned' = lessons['lessons.title'];
    expect(title).toBe('What was learned');
    expect(prefixOf('ProductAIAnswers')).toBe('productAIAnswers');
  });

  test('knows the screens of the lists only', () => {
    // @ts-expect-error there is no such screen
    expect(screenWords('Dashboard', {})).toEqual({});
  });
});

describe('the loader', () => {
  test('gives the words of a screen once they are loaded, and says what is missing before', async () => {
    let reads = 0;
    const loader = createWordLoader({
      en: {
        Lessons: async () => {
          reads += 1;
          return { default: lessons };
        },
      },
    });
    // No screen of the build has these words, so their keys are given as any key of a screen is typed.
    const title = 'lessons.title' as WordKey as 'ui.optional';
    const other = loader.screens.includes('Leads');
    expect([loader.screens, other]).toEqual([['Lessons'], false]);
    if (reads === 0) await loader.load('en', 'Leads');
    expect(reads).toBe(0);
    await loader.load('pseudo', 'Lessons');
    expect(reads).toBe(1);
    expect(translate('en', title)).toBe('What was learned');
    expect(translate('pseudo', title)).toContain('Ŵĥáţ ŵáš łéářñéđ');
    expect(() => translate('en', 'leads.none' as WordKey as 'ui.optional')).toThrow('mainWords.load');
  });
});
