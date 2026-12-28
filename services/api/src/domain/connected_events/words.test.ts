/** In-app notice wording fragments in both `en` and `pseudo`. */
import { untranslated } from '@superseo/i18n/testing';
import { describe, expect, test } from 'vitest';
import { noticeText } from './words.ts';

const baseFor = {
  zone: 'UTC',
  organization: 'Codonic',
  product: 'MrFix',
  sentence: null,
} as const;

describe('connected_events noticeText', () => {
  test('renders trips, asks, defaults, lead fallback, prompt_set, and decision states in en and pseudo', () => {
    const at = new Date('2027-01-14T08:21:00Z');
    const cases = [
      {
        name: 'standing.paused trip removed',
        notice: {
          event: 'standing.paused',
          record_kind: 'standing_approval',
          params: { trip: 'removed', name: 'AutoPost' },
          ends_at: null,
        },
        expectEn: 'a post that it released was removed',
      },
      {
        name: 'standing.paused unknown trip',
        notice: {
          event: 'standing.paused',
          record_kind: 'standing_approval',
          params: { trip: 'unknown', name: 'AutoPost' },
          ends_at: null,
        },
        expectEn: 'the person who gave it may no longer approve',
      },
      {
        name: 'handoff.opened ask captcha',
        notice: {
          event: 'handoff.opened',
          record_kind: 'handoff',
          params: { reason: 'captcha', place: 'LinkedIn' },
          ends_at: at,
        },
        expectEn: 'The page asks a person to solve its check.',
      },
      {
        name: 'handoff.opened ask unknown',
        notice: {
          event: 'handoff.opened',
          record_kind: 'handoff',
          params: { reason: 'other_thing', place: 'LinkedIn' },
          ends_at: at,
        },
        expectEn: 'The page asks for a person.',
      },
      {
        name: 'webhook timeout',
        notice: {
          event: 'webhook.paused_itself',
          record_kind: 'webhook',
          params: { place: 'https://hooks.example' },
          ends_at: null,
        },
        expectEn: 'nothing within 10 seconds',
      },
      {
        name: 'connection lost',
        notice: {
          event: 'connection.lost',
          record_kind: 'connection',
          params: { name: 'GitHub' },
          ends_at: null,
        },
        expectEn: 'The access that was given is no longer accepted.',
      },
      {
        name: 'decision.defaulted product_profile',
        notice: {
          event: 'decision.defaulted',
          record_kind: 'product_profile',
          params: { name: 'Pricing claim' },
          ends_at: null,
        },
        expectEn: 'Went on without an answer: Pricing claim',
      },
      {
        name: 'decision.defaulted plan_item',
        notice: {
          event: 'decision.defaulted',
          record_kind: 'plan_item',
          params: { name: 'Launch post' },
          ends_at: null,
        },
        expectEn: 'Accepted without you: Launch post',
      },
      {
        name: 'thread.reply_sorted lead fallback',
        notice: {
          event: 'thread.reply_sorted',
          record_kind: 'mail_thread',
          params: {},
          ends_at: null,
        },
        expectEn: 'A lead replied',
      },
      {
        name: 'approval.requested decided prompt_set',
        notice: {
          event: 'approval.requested',
          record_kind: 'prompt_set',
          params: { name: '3', decided: 'yes' },
          ends_at: at,
        },
        expectEn: 'Version 3 of the prompts',
      },
      {
        name: 'plan_item.proposed without ends_at',
        notice: {
          event: 'plan_item.proposed',
          record_kind: 'plan_item',
          params: { name: 'Launch post' },
          ends_at: null,
        },
        expectEn: 'It keeps waiting. It is not decided without a person.',
      },
    ];

    for (const one of cases) {
      const en = noticeText(one.notice, { ...baseFor, locale: 'en' });
      const pseudo = noticeText(one.notice, { ...baseFor, locale: 'pseudo' });
      const enJoined = Object.values(en).join(' ');
      expect(enJoined, `en:${one.name}`).toContain(one.expectEn);
      for (const [part, text] of Object.entries(pseudo)) {
        expect(untranslated(text), `pseudo:${one.name}.${part}`).toBe('');
      }
    }
  });
});
