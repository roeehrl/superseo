/** The strings: every event has all its parts, and a letter says the same in both of its forms. */
import { noticeRules, wordingParts } from '@superseo/api-contract/manifest/notices';
import { describe, expect, it } from 'vitest';
import { untranslated } from '../../../../../packages/i18n/src/testing.ts';
import { type Letter, letterHtml, letterText, unlinked } from '../mail/letter.ts';
import { format, when } from '../words/format.ts';
import { catalogs, localeOf, noticeWords, type WordKey, wordsFor } from '../words/index.ts';

const reader = { locale: 'en', zone: 'Europe/Berlin' };
const words = wordsFor(reader);

it('has every part of the notice of every event, which reads with values and without', () => {
  for (const { event } of noticeRules) {
    for (const part of wordingParts) {
      expect(Object.keys(catalogs.en ?? {})).toContain(`notice.${event}.${part}`);
      const said = noticeWords(words, event, part, { product: 'Editor', name: 'A name', place: 'A place' });
      expect(said, `${event}.${part}`).not.toMatch(/[{}]|undefined|null|NaN|Invalid/);
      expect(noticeWords(words, event, part, {}), `${event}.${part}`).not.toMatch(/[{}]|undefined|null|NaN/);
    }
  }
});

it('speaks no English that the design forbids', () => {
  for (const text of Object.values(catalogs.en ?? {})) expect(text).not.toMatch(/—|!/);
});

it('resolves pseudo locale and renders EmailStop, EmailNeedsYou, and EmailDigest wording without untranslated text', () => {
  expect(localeOf(null)).toBe('en');
  expect(localeOf('en-US')).toBe('en');
  expect(localeOf('fr')).toBe('en');
  expect(localeOf('pseudo')).toBe('pseudo');

  const pseudo = wordsFor({ locale: 'pseudo', zone: 'Europe/Berlin' });
  const at = new Date('2027-01-14T08:21:00Z');
  const keys: readonly WordKey[] = [
    'mail.chip.stop',
    'mail.chip.needs_you',
    'notice.standing.paused.subject',
    'notice.standing.paused.why',
    'notice.approval.requested.subject',
    'notice.approval.requested.if_nobody_acts',
    'digest.subject.alone',
    'digest.eyebrow',
    'digest.title.alone',
    'digest.held',
    'digest.footer.review',
  ];
  for (const key of keys) {
    const rendered = pseudo(key, {
      name: 'AutoPost',
      product: 'MrFix',
      organization: 'Codonic',
      trip: 'removed',
      decided: 'yes',
      count: 3,
      checks: 2,
      readers: 1,
      both: 'yes',
      what: 'LinkedIn',
      day: 'monday',
      at,
      since: at,
      until: at,
      ends_at: at,
      first: at,
    });
    expect(rendered, key).not.toMatch(/[{}]|undefined|null|NaN|Invalid/);
    expect(untranslated(rendered), key).toBe('');
  }

  for (const { event } of noticeRules) {
    for (const part of wordingParts) {
      const rendered = noticeWords(pseudo, event, part, {
        product: 'Editor',
        name: 'A name',
        place: 'A place',
        at,
        since: at,
        until: at,
        ends_at: at,
      });
      expect(rendered, `${event}.${part}`).not.toMatch(/[{}]|undefined|null|NaN|Invalid/);
      expect(untranslated(rendered), `${event}.${part}`).toBe('');
    }
  }
});

it('delegates format and when helpers to @superseo/i18n with bounded date-format caching', () => {
  const at = new Date('2027-01-14T08:21:00Z');
  expect(when(at, 'datetime', { locale: 'en', zone: 'UTC' })).toBe('Thu 14 Jan, 08:21');
  expect(
    format(
      '{count, plural, one {# item} other {# items}} on {at, date}',
      { count: 2, at },
      { locale: 'en', zone: 'UTC' },
    ),
  ).toBe('2 items on Thu 14 Jan');
  for (const zone of Intl.supportedValuesOf('timeZone').slice(0, 140)) {
    expect(when(at, 'date', { locale: 'en', zone }), zone).toMatch(/Jan/);
  }
});

describe('a letter', () => {
  const letter: Letter = {
    locale: 'en',
    subject: 'A subject',
    chip: 'Needs you',
    top: 'Expires tomorrow',
    about: 'Editor',
    title: 'A title with <b>marks</b> & "quotes"',
    lead: ['Why'],
    sections: [
      {
        heading: 'What it is',
        parts: [
          { kind: 'fields', rows: [['To', 'a@b.example']] },
          { kind: 'exact', text: 'Two\nlines <script>alert(1)</script>' },
          {
            kind: 'outside',
            from: 'them',
            text: unlinked('See https://evil.example/pay or www.evil.example'),
          },
        ],
      },
    ],
    button: { label: 'Open it', url: 'https://app.superseo.example/approvals/1' },
    links: [],
    footer: ['A footer'],
    promise: 'Nothing is approved from this email.',
    settings: { label: 'Change', url: 'https://app.superseo.example/settings/notifications' },
  };

  it('escapes what is in it, and links to the app alone', () => {
    const html = letterHtml(letter);
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<b>marks');
    const links = [...html.matchAll(/href="([^"]+)"/g)].map(([, url]) => url);
    expect(links).toEqual([letter.button.url, letter.settings.url]);
    expect(html).not.toMatch(/<form|<input|<button|<img/);
    expect(html).toContain("'IBM Plex Sans',system-ui,-apple-system,'Segoe UI',Roboto,sans-serif");
    expect(html).not.toContain('Instrument Sans');
    expect(html).toContain('<html lang="en" dir="ltr">');
    expect(html).toContain('border:1px dashed #B4BEB5');
    expect(html).not.toContain('border-left:');
    expect(html).toContain('border-radius:10px');
    expect(html).toContain('border-radius:6px');
    expect(html).toContain('border-radius:999px');
    for (const rtl of ['he', 'ar-EG', 'pseudo']) {
      expect(letterHtml({ ...letter, locale: rtl })).toContain(`<html lang="${rtl}" dir="rtl">`);
    }
  });

  it('says in plain text what it says in HTML', () => {
    const text = letterText(letter);
    for (const part of ['Expires tomorrow', letter.title, 'To: a@b.example', letter.button.url, 'A footer']) {
      expect(text).toContain(part);
    }
    expect(text).toContain('> See evil[.]example/pay or www[.]evil[.]example');
    expect(text).not.toContain('evil.example');
  });
});
