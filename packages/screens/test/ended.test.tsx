/** The outcome of a notice that has ended. Chapter 18b section 6.8, chapter 21 section 27. */
import { machinesOfWork } from '@superseo/api-contract/manifest/machines/index.a';
import { machinesB } from '@superseo/api-contract/manifest/machines/index.b';
import { recordMachines } from '@superseo/api-contract/manifest/machines/index.c';
import { createTranslator } from '@superseo/i18n';
import { screen as page } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { endedBy, wordOfEnd } from '../src/records/ended.ts';
import { type Notice, NoticeRow } from '../src/records/index.ts';
import { main, mrfix, pages } from './frames.tsx';

const at = '2027-01-12T08:00:00.000Z';
const t = createTranslator('en');
const notice = (more: Partial<Notice>): Notice => ({
  id: mrfix,
  event: 'plan_item.proposed',
  urgency: 'needs_you',
  state: 'closed',
  product: null,
  record: { kind: 'plan_item', id: mrfix, state: 'accepted', is_gone: false },
  opens: null,
  text: { subject: 'An item of the plan', line: 'It waited.', why: '', if_nobody_acts: '', action: '' },
  at,
  ends_at: null,
  is_new: false,
  opened_at: null,
  belongs_to: null,
  nudged: { count: 0, next_at: null },
  also_told: { backup_person_at: null, owners_at: null },
  left: null,
  acted: null,
  closed: null,
  can_leave: false,
  why_not_leave: null,
  ...more,
});
const show = (more: Partial<Notice>) => {
  pages.Leads = () => <NoticeRow notice={notice(more)} />;
  return main.renderScreen('Leads', { answers: {} });
};
afterEach(() => {
  delete pages.Leads;
});

describe('a notice that has ended', () => {
  it('says what the platform decided without the person', async () => {
    await show({ closed: { event: 'decision.defaulted', at } });
    expect(
      page.getByText(/^Decided without you, as the platform recommended, .*08:00\. Nobody acted on it$/),
    ).not.toBeNull();
  });

  it('says when it ended where the event is not known', async () => {
    await show({ closed: { event: null, at } });
    expect(page.getByText(/^It ended .*08:00, and nobody acted on it$/)).not.toBeNull();
  });

  it('says what was answered, and by whom', async () => {
    await show({
      state: 'acted',
      record: { kind: 'approval', id: mrfix, state: 'approved', is_gone: false },
      acted: { by: { id: mrfix, name: 'Lin Park', via: null }, at },
    });
    expect(page.getByText(/^Lin Park acted on it, /)).not.toBeNull();
    expect(page.getByText('How it stands now: Approved')).not.toBeNull();
  });
});

/** The records that a notice can be about, and the states in which it still waits (28 section 8.1). */
const waiting: Record<string, readonly string[]> = {
  approvals: ['pending'],
  standing_approvals: ['proposed', 'paused'],
  mailboxes: ['paused_itself', 'reconnect_needed'],
  connections: ['lost', 'connecting'],
  sequences: ['draft', 'waiting_for_approval', 'paused_itself', 'paused'],
  handoffs: ['open'],
  webhooks: ['paused', 'failing'],
  mail_threads: ['needs_answer', 'needs_reading', 'answer_waiting', 'awaiting_reply', 'handled'],
  plan_items: ['proposed', 'running', 'done'],
  campaigns: ['proposed', 'paused', 'active', 'finished'],
  revisions: ['proposed', 'in_discussion', 'applied'],
  org_lessons: ['proposed', 'waiting_review', 'rolled_back'],
};

it('has words for every event that ends such a record', () => {
  const machines = [...Object.values(machinesOfWork), ...machinesB, ...Object.values(recordMachines)];
  const lacking = machines.flatMap(({ table, transitions }) =>
    transitions.flatMap(({ to, events }) =>
      waiting[table] === undefined || to.every((state: string) => waiting[table]?.includes(state))
        ? []
        : events.filter((event) => wordOfEnd(event) === null).map((event) => `${table}: ${event}`),
    ),
  );
  expect([...new Set(lacking)]).toEqual([]);
  for (const key of Object.values(endedBy)) expect(t(key)).not.toBe('');
});
