/** What a mail is by rule alone: chapter 14 sections 4.4, 8.1 and 8.2, chapter 22 section 12. */
import { describe, expect, test } from 'vitest';
import type { IncomingMail } from '../src/mailbox_reading_jobs/index.ts';
import { verdictOf } from '../src/mailbox_reading_jobs/verdict.ts';

const ada = 'ada@press.example';
const own = 'dana@studio.example';
const mail = (text: string, given: Partial<IncomingMail> = {}): IncomingMail => ({
  id: 'm1',
  thread_id: 't1',
  direction: 'inbound',
  from: { name: 'Ada Holm', address: ada },
  happened_at: new Date('2027-01-12T09:00:00Z'),
  headers: {},
  text,
  report: null,
  ...given,
});
const verdict = (text: string, given?: Partial<IncomingMail>) =>
  verdictOf(mail(text, given), new Set([ada]), own);

describe('an opt-out', () => {
  test.each([
    'Unsubscribe',
    'unsubscribe please',
    'UNSUBSCRIBE!',
    'Unsubscribe.\nAda Holm',
    'Hi Dana, please unsubscribe me.',
    'Please unsubscribe',
    'Kindly unsubscribe us from your list.',
    "I don't want these mails, unsubscribe me",
    'I want to unsubscribe',
    "I'd like to opt out.",
    'How do I unsubscribe?',
    'How can I unsubscribe from this?',
    'Take me off your list.',
    'Remove me',
    'Stop emailing me!',
    "Please don't write to me again.",
    'Does it let readers unsubscribe? Anyway: stop contacting me.',
  ])('in plain words needs no model: %s', (text) => {
    expect(verdict(text)).toMatchObject({ kind: 'unsubscribe', detail: 'asks_to_stop' });
  });

  test.each([
    'Interested! Does your product let our readers unsubscribe with one click? Can you send a demo?',
    'How does unsubscribe work in your tool?',
    'Can users unsubscribe by themselves?',
    'We like that your newsletter has an unsubscribe link. Tell me more.',
    "I don't want to unsubscribe, I want to hear more!",
    'What is your unsubscribe rate?',
    'How do people opt out of the tracking?',
    'Yes, send it over.\n> To stop these mails, unsubscribe here',
  ])('is not told by the word alone: %s', (text) => {
    expect(verdict(text)).toBeNull();
  });

  test('that complains keeps its mark', () => {
    expect(verdict('This is spam. Unsubscribe me.')).toMatchObject({
      detail: 'complaint',
      is_complaint: true,
    });
  });
});

describe('an automatic reply of somebody who left', () => {
  const auto = { headers: { 'auto-submitted': 'auto-replied' } };
  test.each([
    ['I have left, write to Mia Lund, mia@press.example', 'Mia Lund <mia@press.example>'],
    [
      'Ada has left the company. Please contact Mia Lund (mia@press.example).',
      'Mia Lund <mia@press.example>',
    ],
    [
      'I no longer work here. Contact my colleague Mia Lund <mia@press.example> instead.',
      'Mia Lund <mia@press.example>',
    ],
    ['I no longer work here. Please write to mia@press.example.', 'mia@press.example'],
    [
      "Ada has left the company. Please contact Seán O'Neill at sean.o'neill@press.example",
      "Seán O'Neill <sean.o'neill@press.example>",
    ],
    ['Ada is no longer with us. My successor is Mia Lund.', 'Mia Lund'],
    ['I have a new address: ada@home.example', 'Ada Holm <ada@home.example>'],
  ])('keeps whom it names: %s', (text, named_colleague) => {
    expect(verdict(text, auto)).toMatchObject({
      kind: 'out_of_office',
      detail: 'left_or_new_address',
      named_colleague,
      names_somebody: false,
    });
  });

  test('that names somebody nobody can read asks a person', () => {
    expect(verdict('I have left the company. Please contact the front desk.', auto)).toMatchObject({
      detail: 'left_or_new_address',
      named_colleague: null,
      names_somebody: true,
    });
  });

  test('never names them, us or a robot', () => {
    const text = `Ada has left the company. Write to ${ada}, ${own} or no-reply@press.example`;
    expect(verdict(text, auto)).toMatchObject({ named_colleague: null });
  });

  test.each([
    'I have left for the day and am back tomorrow.',
    'I have left the office. Urgent? Contact Mia Lund, mia@press.example',
    'I am away until 25 January 2027. Contact Mia Lund, mia@press.example',
  ])('is told from an absence: %s', (text) => {
    expect(verdict(text, auto)).toMatchObject({ kind: 'out_of_office', detail: 'away' });
  });
});

describe('a delivery report', () => {
  const report = (outcome: 'hard' | 'soft' | 'delivered', is_final: boolean, status: string | null) =>
    verdict('', {
      from: { name: '', address: 'mailer-daemon@googlemail.com' },
      report: {
        kind: 'delivery',
        recipients: [{ address: ada, outcome, is_final, status, names_spam: false }],
      },
    });

  test('of a server that is still tried is a soft bounce of which nothing follows', () => {
    expect(report('soft', false, '4.4.1')).toMatchObject({
      kind: 'bounce',
      detail: 'soft',
      words: 'delayed: 4.4.1',
      is_note: true,
    });
  });
  test('of a mail that arrived is no bounce, and nothing follows from it', () => {
    expect(report('delivered', true, '2.0.0')).toMatchObject({ kind: 'out_of_office', is_note: true });
  });
  test('of a refusal is counted', () => {
    expect(report('hard', true, '5.1.1')?.is_note).toBeUndefined();
    expect(report('soft', true, '4.2.2')).toMatchObject({ detail: 'soft', words: '4.2.2' });
  });
});
