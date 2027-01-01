/** Server-side catalogs (`notifier`, `system-mail`, `connected-events`, `refusals`) and screen sentences. */
import type { Refusal } from '@superseo/api-contract/primitives';
import { adminScreenManifest, mainScreenManifest } from '@superseo/api-contract/screens';
import { describe, expect, test } from 'vitest';
import {
  catalogProblems,
  connectedEventsEn,
  formatConnectedEventsMessage,
  formatNotifierMessage,
  formatRefusalMessage,
  formatSystemMail,
  getNotifierCatalog,
  icuCatalogProblems,
  isAnyLocale,
  locales,
  localizeRefusal,
  notifierEn,
  parseAcceptLanguage,
  pseudoIcuText,
  refusalsEn,
  resolveAnyLocale,
  serverCatalogProblems,
  systemMailEn,
} from '../src/index.ts';
import { agentShows, operationSentence, screenSentence } from '../src/sentences.ts';
import { untranslated } from '../src/testing.ts';

describe('server catalog validation', () => {
  test.each(locales.map(({ key }) => key))('of %s lacks nothing', (locale) => {
    expect(serverCatalogProblems(locale)).toEqual([]);
  });

  test('detects missing, unknown, and mismatched ICU placeholders', () => {
    const first = {
      a: '{trip, select, removed {A post for {name}} other {Stopped}}',
      b: '{count, plural, one {# item} other {# items}}',
      c: 'Plain text',
    };
    const other = {
      a: '{trip, select, removed {Otro} other {Parado}}',
      b: '{total, plural, one {# elemento} other {# elementos}}',
      d: 'Extra',
    };
    expect(icuCatalogProblems(first, other)).toEqual([
      'a: has places for {trip}, and needs {name, trip}',
      'b: has places for {total}, and needs {count}',
      'c: missing',
      'd: unknown',
    ]);
  });

  test('rejects prototype keys such as toString and constructor as unknown', () => {
    const first = { ok: 'Hello {name}' };
    const other: Record<string, string> = { ok: 'Hola {name}' };
    Object.defineProperty(other, 'toString', { value: 'extra', enumerable: true });
    Object.defineProperty(other, 'constructor', { value: 'extra', enumerable: true });
    expect(catalogProblems(first, other)).toEqual(['toString: unknown', 'constructor: unknown']);
    expect(icuCatalogProblems(first, other)).toEqual(['toString: unknown', 'constructor: unknown']);
  });

  test('supports isAnyLocale, parseAcceptLanguage, and resolveAnyLocale', () => {
    expect(isAnyLocale('en')).toBe(true);
    expect(isAnyLocale('pseudo')).toBe(true);
    expect(isAnyLocale('fr')).toBe(false);
    expect(parseAcceptLanguage('en;q=0.5, pseudo;q=0.9, fr;q=0')).toEqual(['pseudo', 'en']);
    expect(parseAcceptLanguage('pseudo;q=99, en;q=1')).toEqual(['en']);
    expect(resolveAnyLocale(...parseAcceptLanguage('pseudo;q=99, en;q=1'))).toBe('en');
    expect(
      parseAcceptLanguage('pseudo;q=-0.5, pseudo;q=1.2, pseudo;q=NaN, pseudo;q=abc, pseudo;q=0., en;q=0.5'),
    ).toEqual(['en']);
    expect(resolveAnyLocale(...parseAcceptLanguage('pseudo, en;q=0.8'))).toBe('pseudo');
    expect(resolveAnyLocale(...parseAcceptLanguage('en-US, pseudo;q=0.4'))).toBe('en');
    expect(resolveAnyLocale(null, 'fr', 'PSEUDO')).toBe('pseudo');
    expect(resolveAnyLocale(null, undefined)).toBe('en');
  });
});

describe('notifier catalog (en and pseudo)', () => {
  const sampleDate = new Date('2027-01-14T08:21:00Z');
  const values = {
    name: 'AutoPost',
    product: 'MrFix',
    place: 'LinkedIn',
    organization: 'Codonic',
    address: 'hello@codonic.dev',
    provider: 'GitHub',
    cause: 'bounce limit',
    code: '503',
    by: 'Dana',
    who: 'Dana',
    person: 'Lin',
    people: 'Dana, Lin',
    email: 'dana@codonic.dev',
    from: 'outside@example.org',
    move: 'Approve drafts',
    what: 'LinkedIn queue',
    time: '07:00',
    day: 'monday',
    period: 'day',
    subject: 'organization',
    trip: 'removed',
    reason: 'captcha',
    record: 'plan_item',
    decided: 'yes',
    kind: 'asks_question',
    confidence: 'measured',
    both: 'yes',
    try: 2,
    count: 3,
    n: 1,
    hours: 4,
    days: 2,
    checks: 2,
    readers: 1,
    at: sampleDate,
    since: sampleDate,
    until: sampleDate,
    ends_at: sampleDate,
    leaves_at: sampleDate,
    first: sampleDate,
  };

  test('distinguishes automatic acceptance from waiting for an answer', () => {
    const key = 'notice.plan_item.proposed.if_nobody_acts';
    expect(formatNotifierMessage('en', key, values, 'UTC')).toContain('accepted automatically');
    expect(formatNotifierMessage('en', key, { ...values, decided: 'no' }, 'UTC')).toBe(
      'It will wait for your decision.',
    );
  });

  test('names the automatic plan decision without implying publication', () => {
    const subject = 'notice.decision.defaulted.subject';
    expect(formatNotifierMessage('en', subject, values, 'UTC')).toContain('Accepted automatically');
    expect(formatNotifierMessage('en', 'notice.decision.defaulted.why', values, 'UTC')).toContain(
      'Publishing requires separate approval',
    );
    expect(
      formatNotifierMessage('en', subject, { ...values, record: 'product_profile' }, 'UTC'),
    ).not.toContain('Accepted automatically');
  });

  test('renders every notifier key in en and pseudo with zero untranslated text', () => {
    const pseudoCatalog = getNotifierCatalog('pseudo');
    for (const key of Object.keys(notifierEn) as (keyof typeof notifierEn)[]) {
      expect(pseudoCatalog[key]).not.toBe(notifierEn[key]);
      const enText = formatNotifierMessage('en', key, values, 'UTC');
      const pseudoText = formatNotifierMessage('pseudo', key, values, 'UTC');
      expect(enText, `en:${key}`).not.toMatch(/[{}]|undefined|null|NaN|Invalid/);
      expect(pseudoText, `pseudo:${key}`).not.toMatch(/[{}]|undefined|null|NaN|Invalid/);
      expect(untranslated(pseudoText), `untranslated:${key}`).toBe('');
    }
  });

  test('formats EmailStop, EmailNeedsYou, and EmailDigest wording in both locales', () => {
    expect(formatNotifierMessage('en', 'notice.standing.paused.subject', values, 'UTC')).toBe(
      'Stopped: AutoPost paused itself, Thu 14 Jan, 08:21',
    );
    expect(formatNotifierMessage('en', 'notice.approval.requested.subject', values, 'UTC')).toBe(
      'Approve by Thu 14 Jan: AutoPost for MrFix',
    );
    expect(formatNotifierMessage('en', 'digest.title.alone', values, 'UTC')).toBe(
      'Codonic runs alone until Thu 14 Jan.',
    );
    expect(pseudoIcuText('{count, plural, one {# item} other {# items}}')).toContain('{count, plural,');
    expect(untranslated(formatNotifierMessage('pseudo', 'mail.chip.stop', values, 'UTC'))).toBe('');
    expect(untranslated(formatNotifierMessage('pseudo', 'mail.chip.needs_you', values, 'UTC'))).toBe('');
    expect(untranslated(formatNotifierMessage('pseudo', 'digest.eyebrow', values, 'UTC'))).toBe('');
  });

  test('bounds the Intl.DateTimeFormat cache across more than 128 time zones', () => {
    const zones = Intl.supportedValuesOf('timeZone').slice(0, 150);
    expect(zones.length).toBe(150);
    for (const zone of zones) {
      const rendered = formatNotifierMessage('en', 'date', { at: sampleDate }, zone);
      expect(rendered, zone).toMatch(/Jan/);
    }
    expect(() => formatNotifierMessage('en', 'date', { at: sampleDate }, 'Invalid/Zone_Name')).toThrow();
    expect(formatNotifierMessage('en', 'date', { at: sampleDate }, 'UTC')).toBe('Thu 14 Jan');
  });
});

describe('system-mail catalog (en and pseudo)', () => {
  const values = {
    place: 'SuperSEO',
    who: 'Dana',
    organization: 'Codonic',
    role: 'member',
    email: 'new@people.example',
    day: '19 January 2027',
  };

  test('renders every system-mail template in en and pseudo with zero untranslated text', () => {
    for (const key of Object.keys(systemMailEn) as (keyof typeof systemMailEn)[]) {
      const enText = formatSystemMail('en', key, values);
      const pseudoRendered = formatSystemMail('pseudo', key, values);
      expect(enText, `en:${key}`).not.toMatch(/[{}]/);
      expect(pseudoRendered, `pseudo:${key}`).not.toBe(enText);
      expect(untranslated(pseudoRendered), `untranslated:${key}`).toBe('');
    }
  });
});

describe('connected-events catalog (en and pseudo)', () => {
  const values = {
    name: 'Autumn launch',
    version: '4',
    when: 'Thu 14 Jan, 08:21',
  };

  test('renders every connected-events fragment in en and pseudo with zero untranslated text', () => {
    for (const key of Object.keys(connectedEventsEn) as (keyof typeof connectedEventsEn)[]) {
      const enText = formatConnectedEventsMessage('en', key, values);
      const pseudoRendered = formatConnectedEventsMessage('pseudo', key, values);
      expect(enText, `en:${key}`).not.toMatch(/[{}]/);
      expect(pseudoRendered, `pseudo:${key}`).not.toBe(enText);
      expect(untranslated(pseudoRendered), `untranslated:${key}`).toBe('');
    }
  });
});

describe('refusals catalog (en and pseudo)', () => {
  const values = {
    operation: 'org.delete',
    reason: 'maintenance',
    switch: 'read_only',
    record: 'product',
    needs: 'owner',
    current: 'paused',
    detail: 'Resume it first.',
    screen: 'StandingApprovalDetail',
    amount: '10',
    name: 'calls',
    period: 'per minute',
  };

  test('renders every refusal key in en and pseudo with zero untranslated text', () => {
    for (const key of Object.keys(refusalsEn) as (keyof typeof refusalsEn)[]) {
      const enText = formatRefusalMessage('en', key, values);
      const pseudoRendered = formatRefusalMessage('pseudo', key, values);
      expect(enText, `en:${key}`).not.toMatch(/[{}]/);
      expect(pseudoRendered, `pseudo:${key}`).not.toBe(enText);
      expect(untranslated(pseudoRendered), `untranslated:${key}`).toBe('');
    }
  });

  test('localizes known refusal shapes while preserving programmatic reason codes', () => {
    const cases: readonly Refusal[] = [
      { reason: 'not_found', next: { text: 'There is no such product in this organization.' } },
      { reason: 'role', needs: 'owner', next: { text: 'This needs the role owner.' } },
      {
        reason: 'level',
        needs: 'operate',
        next: {
          text: 'This login needs the level operate. The person approves a new login at that level.',
          screen: 'OAuthApprove',
        },
      },
      { reason: 'expired', next: { text: 'Sign in first.', screen: 'SignIn' } },
      {
        reason: 'switch',
        next: { text: 'SuperSEO is read only for now. The reason: upgrade Ask SuperSEO support.' },
      },
      {
        reason: 'never',
        next: {
          text: 'Only a person does this, on StandingApprovalDetail. You may propose a standing approval, make one stricter, pause it or end it.',
          screen: 'StandingApprovalDetail',
        },
      },
      {
        reason: 'state',
        next: {
          text: 'It is paused. Line one.\nLine two.',
        },
      },
    ];

    for (const refusal of cases) {
      expect(localizeRefusal('en', refusal)).toBe(refusal);
      const localized = localizeRefusal('pseudo', refusal);
      expect(localized.reason).toBe(refusal.reason);
      expect(localized.needs).toBe(refusal.needs);
      expect(localized.next?.screen).toBe(refusal.next?.screen);
      expect(untranslated(localized.next?.text ?? '')).toBe('');
    }
  });
});

describe('sentences resolution across locales', () => {
  test('renders every screen sentence in en and pseudo while keeping operation sentences English', () => {
    for (const { name } of mainScreenManifest.screens) {
      expect(untranslated(screenSentence('pseudo', 'main', name))).toBe('');
      expect(screenSentence('en', 'main', name)).not.toBe(screenSentence('pseudo', 'main', name));
    }
    for (const { name } of adminScreenManifest.screens) {
      expect(untranslated(screenSentence('pseudo', 'admin', name))).toBe('');
    }
    expect(agentShows('pseudo', 'admin', 'AdminOperations')).not.toBeNull();
    expect(untranslated(agentShows('pseudo', 'admin', 'AdminOperations') ?? '')).toBe('');
    expect(operationSentence('main', 'approval.list')).not.toContain('⟦');
  });
});
