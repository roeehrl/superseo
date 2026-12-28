/** All 5 manifest `unnamedNotices` events create and deliver notices with their declared urgency and wording. */
import { unnamedNotices } from '@superseo/api-contract/manifest/notices';
import { people } from '@superseo/testing/world';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { letterHtml, letterText } from '../src/notifier/mail/letter.ts';
import { noticeLetter, pushLine } from '../src/notifier/mail/notice.ts';
import { ruleOf } from '../src/notifier/nudge.ts';
import { listPeople, settingsOf } from '../src/notifier/people.ts';
import { find } from '../src/notifier/rows.ts';
import { createNotifierWorld, type NotifierWorld } from '../src/notifier/test/world.ts';
import { readThing } from '../src/notifier/things.ts';
import { wordsFor } from '../src/notifier/words/index.ts';

vi.setConfig({ testTimeout: 60_000 });

let world: NotifierWorld;
beforeAll(async () => {
  world = await createNotifierWorld();
  await world.phone('dana');
  await world.phone('lin');
});
afterAll(() => world.close());

type UnnamedEvent = (typeof unnamedNotices)[number]['event'];
type Made = { kind: string; id: string; says: string; state?: string; params?: Record<string, unknown> };

const row: NotifierWorld['build']['row'] = (table, values) =>
  world.build.row(table, { org_id: world.org_id, ...values } as typeof values);

const makers: Readonly<Record<UnnamedEvent, () => Promise<Made>>> = {
  'chat.question_asked': async () => {
    const made = await row('chat_threads', {
      org_id: world.org_id,
      product_id: world.product.id,
      agent_type: 'supervisor',
      owner_identity_id: people.lin.identityId,
      title: 'Which region to target',
      opened_by_agent: true,
    });
    return {
      kind: 'chat_thread',
      id: made.id,
      says: world.product.name,
      params: { owner_identity_id: people.lin.identityId },
    };
  },
  'pull_request.opened': async () => {
    const made = await row('placements', {
      org_id: world.org_id,
      product_id: world.product.id,
      venue_id: world.place.id,
      account_id: world.account.id,
      url: `https://github.com/codonic/site/pull/${world.build.next()}`,
      route: 'pull_request',
      posted_by_kind: 'platform',
      posted_at: world.build.at(),
      state: 'recorded',
      pr_number: 42,
      pr_state: 'open',
      pr_close_at: new Date(world.clock.now().getTime() + 10 * 86_400_000),
    });
    return { kind: 'placement', id: made.id, says: '#42', state: 'open' };
  },
  'issue_reply.prepared': async () => {
    const made = await row('tasks', {
      org_id: world.org_id,
      product_id: world.product.id,
      kind: 'oss.issue_reply',
      engine: 'oss',
      title: 'Reply on issue 17',
      reason: 'Maintainer asked a follow-up',
      due_date: '2027-01-14',
      state: 'needs_person',
      queue_group: 'unblock',
      owner_id: people.lin.membershipId,
    });
    return { kind: 'task', id: made.id, says: 'Reply on issue 17', state: 'needs_person' };
  },
  'search.manual_action': async () => ({
    kind: 'product',
    id: world.product.id,
    says: world.product.name,
  }),
  'metric_source.at_risk': async () => {
    const made = await row('metric_sources', {
      org_id: world.org_id,
      product_id: world.product.id,
      source: 'github_stats',
      target: 'codonic/editor',
      state: 'at_risk',
    });
    return { kind: 'metric_source', id: made.id, says: 'codonic/editor', state: 'at_risk' };
  },
};

describe('unnamedNotices delivery (Ch 28 §8.1)', () => {
  it('delivers all 5 unnamedNotices without adding notification_rules rows', async () => {
    const beforeRules = await world.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.selectFrom('notification_rules').select('event').execute(),
    );
    const dbEvents = new Set(beforeRules.map(({ event }) => event));
    for (const entry of unnamedNotices) {
      expect(dbEvents.has(entry.event), entry.event).toBe(false);
    }

    for (const entry of unnamedNotices) {
      await world.clock.advance(1000);
      const madeAt = world.clock.now();
      const pushesBefore = world.push.sent.length;
      const mailsBefore = world.mail.sent.length;
      const made = await makers[entry.event]();

      await world.inOrg((call) =>
        call.emit({
          name: entry.event,
          record: { kind: made.kind, id: made.id },
          product_id: world.product.id,
          state_after: made.state ?? null,
          params: made.params ?? {},
        } as Parameters<typeof call.emit>[0]),
      );
      await world.worker.work();

      const notices = (await world.notices()).filter(
        (one) => one.event === entry.event && one.created_at >= madeAt,
      );
      expect(notices, entry.event).toHaveLength(1);
      const [notice] = notices;
      expect(notice, entry.event).toMatchObject({ urgency: entry.urgency, state: 'sent' });

      const rendered = await world.inOrg(async ({ trx, clock }) => {
        const stored = await find(trx, 'notifications', notice?.id ?? null);
        const [person] = await listPeople(trx);
        const rule = await ruleOf(trx, entry.event);
        const thing = stored === undefined ? null : await readThing(trx, stored);
        if (stored === undefined || person === undefined || rule === undefined || thing === null) {
          throw new Error(`Missing data to render ${entry.event}`);
        }
        const settings = await settingsOf(trx, stored.org_id, person);
        const item = { notice: stored, rule, thing, step: 'first' as const };
        const writing = {
          trx,
          now: clock.now(),
          appOrigin: 'https://app.superseo.example',
          person,
          settings,
        };
        return {
          letter: await noticeLetter(writing, [item]),
          push: pushLine(wordsFor(settings), [item]),
        };
      });

      expect(letterText(rendered.letter), entry.event).toContain(made.says);
      expect(letterHtml(rendered.letter), entry.event).toContain(made.says);
      expect(rendered.push.body, entry.event).toContain(made.says);
      expect(world.push.sent.length, `${entry.event} push delivered`).toBeGreaterThan(pushesBefore);
      if (entry.urgency === 'stop') {
        expect(world.mail.sent.length, `${entry.event} stop email delivered`).toBeGreaterThan(mailsBefore);
      }
    }

    const afterRules = await world.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.selectFrom('notification_rules').select('event').execute(),
    );
    expect(afterRules.length).toBe(beforeRules.length);
  });
});
