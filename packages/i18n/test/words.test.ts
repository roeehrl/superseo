/** Plurals, numbers, dates, durations, money and direction. */
import { describe, expect, test } from 'vitest';
import {
  createFormatter,
  createTranslator,
  designPhrases,
  directionOf,
  directionOfTag,
  formatMessage,
  isolate,
  markWord,
  needsRole,
  physicalSide,
  refusalWord,
  resolveLocale,
  screenName,
  standingKindWord,
  stateWord,
  translate,
  urgencyWord,
  withheldWord,
} from '../src/index.ts';

describe('translate', () => {
  test('puts values in, and chooses the plural form', () => {
    const t = createTranslator('en');
    const values = { product: 'MrFix' };
    expect(t('notice.plan_item.proposed.line', { ...values, count: 1 })).toBe(
      'MrFix: one plan item is proposed.',
    );
    expect(t('notice.plan_item.proposed.line', { ...values, count: 1200 })).toBe(
      'MrFix: 1,200 plan items are proposed.',
    );
  });

  test('refuses a place with no value', () => {
    expect(() => formatMessage('en', 'For {product}')).toThrow('product');
  });

  test('a message with places asks for their values', () => {
    // @ts-expect-error the date is missing
    expect(() => translate('en', 'phrase.first_stop')).toThrow('date');
  });

  test('says the words of the design', () => {
    expect(stateWord('en', 'mailboxes', 'paused_itself')).toBe('Paused itself');
    expect(stateWord('en', 'tasks.gates', 'not_met')).toBe('Not met');
    expect(stateWord('en', 'tasks', 'needs_person')).toBe('Needs you');
    expect(standingKindWord('en', 'post_api')).toBe('Posts through the API');
    expect(urgencyWord('en', 'fyi')).toBe('For your information');
    expect(needsRole('en', 'admin')).toBe('Needs an admin');
    expect(refusalWord('en', 'budget')).toBe('The budget is spent');
    expect(screenName('en', 'Main')).toBe('Today');
    expect(markWord('en', 'step', { n: 2, what: 'Send for approval' })).toBe('Step 2, at Send for approval');
    expect(withheldWord('en', 5)).toBe('under 5');
    expect(designPhrases('en').runsAloneUntil('Mon 1 Feb')).toBe('Runs alone until Mon 1 Feb');
  });

  // @ts-expect-error a state of another machine
  const _wrong = () => stateWord('en', 'files', 'held');
});

describe('format', () => {
  const format = createFormatter('en');
  const moment = '2027-01-14T08:21:00Z';

  test('dates and times as the design writes them', () => {
    expect(format.day(moment)).toBe('Thu 14 Jan');
    expect(format.date(moment)).toBe('14 Jan 2027');
    expect(format.time(moment)).toBe('08:21');
    expect(format.dateTime(moment)).toBe('Thu 14 Jan, 08:21');
  });

  test('uses Intl.DateTimeFormat directly for time and dateTime outside English', () => {
    const other = createFormatter('fr' as never, { timeZone: 'UTC' });
    const expectedTime = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'UTC',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(moment));
    const expectedDateTime = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'UTC',
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(moment));
    expect(other.time(moment)).toBe(expectedTime);
    expect(other.dateTime(moment)).toBe(expectedDateTime);
  });

  test('in the time zone of the person', () => {
    const there = createFormatter('en', { timeZone: 'Pacific/Auckland' });
    expect(there.dateTime('2027-01-14T23:30:00Z')).toBe('Fri 15 Jan, 12:30');
  });

  test('a day of the calendar is that day in every time zone', () => {
    for (const timeZone of ['Pacific/Auckland', 'America/Los_Angeles', 'UTC']) {
      const there = createFormatter('en', { timeZone });
      expect(there.day('2027-01-14')).toBe('Thu 14 Jan');
      expect(there.date('2027-01-14')).toBe('14 Jan 2027');
    }
  });

  test('numbers, shares and money', () => {
    expect(format.number(31_200)).toBe('31,200');
    expect(format.percent(0.124, 1)).toBe('12.4%');
    expect(format.shareWithRange(0.22, 0.15, 0.3)).toBe('22% 15–30');
    expect(format.money(1_840_000)).toBe('$1.84');
    expect(format.money(12_000_000, 'EUR')).toBe('€12.00');
  });

  test('durations by their two largest units', () => {
    expect(format.duration(2 * 86_400_000 + 3 * 3_600_000 + 5 * 60_000)).toBe('2 days, 3 hours');
    expect(format.duration(5 * 60_000)).toBe('5 minutes');
    expect(format.duration(0)).toBe('0 seconds');
    expect(format.duration(400)).toBe('< 1 second');
  });

  test('lists', () => {
    expect(format.list(['MrFix', 'Pad', 'hopsesh'])).toBe('MrFix, Pad and hopsesh');
  });
});

describe('languages and direction', () => {
  test('the first wish that the platform has, and English without one', () => {
    expect(resolveLocale(null, 'he-IL', 'en-US')).toBe('en');
    expect(resolveLocale(undefined, 'fr')).toBe('en');
  });

  test('right to left', () => {
    expect(directionOf('en')).toBe('ltr');
    expect(directionOfTag('he-IL')).toBe('rtl');
    expect(directionOfTag('az-Arab')).toBe('rtl');
    expect(directionOfTag('ks-Deva')).toBe('ltr');
    expect(physicalSide('rtl', 'start')).toBe('right');
    expect(physicalSide('ltr', 'end')).toBe('right');
    expect(isolate('דנה')).toBe('\u2068דנה\u2069');
  });
});
