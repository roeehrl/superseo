/** The strings: every event has all its parts, and a letter says the same in both of its forms. */
import { noticeRules, wordingParts } from '@superseo/api-contract/manifest/notices';
import { describe, expect, it } from 'vitest';
import { type Letter, letterHtml, letterText, unlinked } from '../mail/letter.ts';
import { catalogs, noticeWords, wordsFor } from '../words/index.ts';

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
