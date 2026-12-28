/** The made-up locale: right to left, longer, and with its texts between marks. */
import { describe, expect, test } from 'vitest';
import {
  createFormatter,
  createTranslator,
  directionOf,
  isLocale,
  isolate,
  locales,
  resolveLocale,
  stateWord,
} from '../src/index.ts';
import { agentShows, screenSentence } from '../src/sentences.ts';
import { loadEveryWord, untranslated } from '../src/testing.ts';

describe('the pseudo-locale', () => {
  const t = createTranslator('pseudo');
  const format = createFormatter('pseudo');

  test('runs from right to left, and nobody can choose it', () => {
    expect(directionOf('pseudo')).toBe('rtl');
    expect(isLocale('pseudo')).toBe(false);
    expect(resolveLocale('pseudo')).toBe('en');
    expect(locales.map(({ key }) => key)).not.toContain('pseudo');
  });

  test('is made from English, with its values and plural forms', () => {
    expect(t('ui.optional')).toMatch(/^⟦[א-ת]+ Ópţíóñáł⟧$/u);
    expect(t('shell.count.approvals', { count: 1200 })).toMatch(/^⟦[א-ת]+ 1,200 ŵáíţ fóř ýóúř ýéš⟧$/u);
    expect(stateWord('pseudo', 'tasks', 'done')).toBe('⟦אב Đóñé⟧');
  });

  test('marks dates and lengths of time, and leaves numbers alone', () => {
    expect(format.dateTime('2027-01-14T08:21:00Z')).toBe('⟦Thu 14 Jan, 08:21⟧');
    expect(format.duration(300_000)).toBe('⟦5 minutes⟧');
    expect(format.money(1_840_000)).toBe('$1.84');
  });

  test('loads what English has', async () => {
    await expect(loadEveryWord('pseudo')).resolves.toBeUndefined();
  });

  test('keeps the places of what the bar says', () => {
    expect(agentShows('pseudo', 'main', 'Draft', { venue: 'LinkedIn' })).toContain('ţĥé đřáfţ fóř LinkedIn');
    expect(untranslated(screenSentence('pseudo', 'main', 'Lessons'))).toBe('');
  });
});

describe('untranslated', () => {
  const t = createTranslator('pseudo');

  test('finds what a component wrote itself', () => {
    expect(untranslated(`${t('ui.optional')} Send it now · 12`)).toBe('Send it now');
    expect(untranslated(t('ui.optional'))).toBe('');
  });

  test('takes out what came from outside, what the test gave, and a text inside a text', () => {
    const inside = t('shell.pause.platform_always', { what: t('shell.pause.open') });
    expect(untranslated(`${inside} ${isolate('Is it free?')} MrFix Pro`, ['MrFix', 'MrFix Pro'])).toBe('');
  });
});

describe('what the agent bar says of a screen', () => {
  test('with the values that the page knows, and nothing without them', () => {
    expect(agentShows('en', 'main', 'Draft', { venue: 'LinkedIn' })).toBe('the draft for LinkedIn');
    expect(agentShows('en', 'main', 'Draft')).toBeNull();
    expect(agentShows('en', 'main', 'RunDetail', { record: 'of the Drafter' })).toBe('run of the Drafter');
    expect(agentShows('en', 'main', 'PhoneToday')).toBeNull();
    expect(agentShows('en', 'admin', 'AdminOperations')).toBe('the queues');
  });
});
