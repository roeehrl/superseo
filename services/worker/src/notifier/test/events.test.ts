/** Every row of the rules table, on a real record: its event makes one notice, whose letter and push read. */
import { noticeRules } from '@superseo/api-contract/manifest/notices';
import { json } from '@superseo/db';
import { people, tidewater } from '@superseo/testing/world';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type Letter, letterHtml, letterText } from '../mail/letter.ts';
import { noticeLetter, pushLine } from '../mail/notice.ts';
import { ruleOf } from '../nudge.ts';
import { listPeople, settingsOf } from '../people.ts';
import { find } from '../rows.ts';
import { readThing } from '../things.ts';
import { wordsFor } from '../words/index.ts';
import { createNotifierWorld, day, type NotifierWorld } from './world.ts';

vi.setConfig({ testTimeout: 60_000 });

let world: NotifierWorld;
let mailbox_id: string;
beforeAll(async () => {
  world = await createNotifierWorld();
  mailbox_id = (await mailbox({})).id;
});
afterAll(() => world.close());

const soon = (days = 5) => new Date(world.clock.now().getTime() + days * day);
const row: NotifierWorld['build']['row'] = (table, values) =>
  world.build.row(table, { org_id: world.org_id, ...values } as typeof values);
const ofProduct = () => ({ org_id: world.org_id, product_id: world.product.id });

async function mailbox(values: object) {
  const { org_id, build } = world;
  const connection = await row('connections', {
    org_id,
    provider: 'gmail',
    kind: 'mail',
    credential_kind: 'oauth',
    state: 'healthy',
    connected_at: build.at(),
  });
  return row('mailboxes', {
    org_id,
    connection_id: connection.id,
    owner_member_id: people.lin.membershipId,
    address: `lin${build.next()}@codonic.dev`,
    domain: 'codonic.dev',
    state: 'sending',
    ...values,
  });
}
async function campaign(values: object = {}) {
  const audience = await row('audiences', {
    ...ofProduct(),
    name: 'Android developers',
    state: 'confirmed',
    confirmed_at: world.build.at(),
  });
  return row('campaigns', {
    ...ofProduct(),
    audience_id: audience.id,
    name: 'Shortcuts',
    brief: 'Three posts about shortcuts',
    state: 'proposed',
    answer_by: soon(),
    default_action: 'accept',
    ...values,
  });
}
async function thread(state: string) {
  const { org_id, build } = world;
  const lead = await row('leads', { ...ofProduct(), kind: 'editor', name: 'The Weekly', source: 'run' });
  const made = await row('mail_threads', {
    org_id,
    mailbox_id,
    lead_id: lead.id,
    gmail_thread_id: `thread-${build.next()}`,
    state,
  });
  await row('mail_messages', {
    org_id,
    thread_id: made.id,
    gmail_message_id: `message-${build.next()}`,
    direction: 'inbound',
    from_address: 'editor@weekly.example',
    happened_at: build.at(),
    reply_kind: 'interested',
    reply_detail: 'asks_question',
    sort_words: 'What does it cost? See https://evil.example/pay',
    sorted_by: 'model',
  });
  return made;
}
const task = (values: object) =>
  row('tasks', {
    ...ofProduct(),
    kind: 'search.connect',
    engine: 'search',
    title: 'Post the answer',
    reason: 'It is in the plan',
    due_date: '2027-01-14',
    state: 'needs_person',
    queue_group: 'post_by_hand',
    ...values,
  });
async function handoff(state: 'open' | 'lapsed', task_id: string | null) {
  const { org_id, build, account } = world;
  const session = await row('browser_sessions', {
    org_id,
    kind: 'signed_in',
    account_id: account.id,
    task_id,
    allow_list: ['news.example'],
    place: 'cloud',
    ...(state === 'open' ? { state: 'handoff' } : { state: 'finished', ended_at: build.at() }),
  });
  return row('handoffs', {
    org_id,
    session_id: session.id,
    state,
    reason: 'sign_in',
    detail: 'Enter the code from your phone',
    origin: 'news.example',
    lapses_at: soon(1),
    ...(state === 'lapsed' ? { ended_at: build.at() } : {}),
  });
}

/** An approval that waits for a person, at a place that no standing approval covers. */
async function ask(version: Awaited<ReturnType<NotifierWorld['draft']>>): Promise<string> {
  const { id: venue_id } = await world.placeWith();
  const asked = await world.supervisor.call('approval.request', world.post(version, { venue_id }), {
    confirm: true,
  });
  const id = (asked as { approval?: { id: string } }).approval?.id;
  if (id === undefined) throw new Error('It was not asked');
  return id;
}

interface Told {
  readonly kind: string;
  readonly id: string;
  readonly state?: string;
  readonly params?: Record<string, unknown>;
  /** Words that the letter has to say. */
  readonly says: string;
  readonly product?: null;
}
const makers: Record<string, () => Promise<Told>> = {
  'standing.paused': async () => {
    const { id } = await world.standing();
    const post = await row('placements', {
      ...ofProduct(),
      venue_id: world.place.id,
      route: 'api',
      url: 'https://place.example/1',
      posted_by_kind: 'platform',
      posted_at: world.build.at(),
      state: 'removed',
      removed_at: world.build.at(),
      removed_reason: 'No promotion. See www.rules.example',
      removed_by_whom: 'moderator',
      live_text: 'The post as it was',
    });
    await world.set('standing_approvals', id, {
      state: 'paused',
      paused_at: world.clock.now(),
      trip: 'removed',
      trip_record_kind: 'placement',
      trip_record_id: post.id,
    });
    return {
      kind: 'standing_approval',
      id,
      state: 'paused',
      params: { trip: 'removed' },
      says: 'The post as it was',
    };
  },
  'standing.proposed': async () => {
    const { id } = await world.propose();
    return { kind: 'standing_approval', id, state: 'proposed', says: 'Codonic Editor' };
  },
  'standing.ending_soon': async () => {
    const place = await world.placeWith();
    const { id, ends_at } = await world.standing({ venue_id: place.id });
    return { kind: 'standing_approval', id, state: 'active', params: { ends_at }, says: 'Codonic Editor' };
  },
  'mailbox.paused_itself': async () => {
    const { id } = await mailbox({ state: 'paused_itself', state_reason: 'bounce_rate' });
    return { kind: 'mailbox', id, state: 'paused_itself', says: 'codonic.dev' };
  },
  'mailbox.health_warned': async () => {
    const { id } = await mailbox({ state: 'sending', state_reason: null });
    return {
      kind: 'mailbox',
      id,
      state: 'sending',
      params: { level: 1, reason: '1 hard bounce in a day' },
      says: 'codonic.dev',
    };
  },
  'linkedin.comments_check': async () => {
    const { org_id, product, place, account, build } = world;
    const linkedin = await build.row('venues', {
      network: 'linkedin',
      name: 'LinkedIn',
      url: 'https://www.linkedin.com',
      hosts: ['linkedin.com'],
    });
    const made = await build.row('placements', {
      org_id,
      product_id: product.id,
      venue_id: linkedin.id ?? place.id,
      account_id: account.id,
      url: `https://www.linkedin.com/posts/${build.next()}`,
      route: 'by_hand',
      posted_by_kind: 'person',
      posted_at: build.at(),
      state: 'live',
      verified_by: 'person',
      live_verified_at: build.at(),
    });
    return { kind: 'placement', id: made.id, state: 'live', says: 'LinkedIn' };
  },
  'mailbox.access_lost': async () => {
    const { id } = await mailbox({ state: 'reconnect_needed' });
    return { kind: 'mailbox', id, state: 'reconnect_needed', says: 'codonic.dev' };
  },
  'sequence.paused_itself': async () => {
    const approval_id = await ask(await world.draft());
    const { id } = await row('sequences', {
      ...ofProduct(),
      name: 'Editors in Germany',
      lead_kind: 'editor',
      cap_per_day: 5,
      state: 'paused_itself',
      mailbox_id,
      approval_id,
      payload_hash: Buffer.alloc(32),
      not_after: soon(20),
    } as never);
    return { kind: 'sequence', id, state: 'paused_itself', says: 'Editors in Germany' };
  },
  'handoff.opened': async () => {
    const { id } = await handoff('open', null);
    return { kind: 'handoff', id, state: 'open', says: 'Enter the code from your phone' };
  },
  'handoff.lapsed': async () => {
    const { id: task_id } = await task({ handoff_tries: 3, queue_group: 'unblock' });
    const { id } = await handoff('lapsed', task_id);
    return { kind: 'handoff', id, state: 'lapsed', says: 'Post the answer' };
  },
  'connection.lost': async () => {
    const { org_id, build } = world;
    const { id } = await row('connections', {
      org_id,
      provider: 'google_search_console',
      kind: 'numbers',
      credential_kind: 'oauth',
      connected_at: build.at(),
      state: 'lost',
      last_error: 'invalid_grant from accounts.google.com',
      owner_id: people.lin.membershipId,
    });
    return { kind: 'connection', id, state: 'lost', says: 'accounts[.]google[.]com', product: null };
  },
  'pause.started': async () => {
    const { org_id, build } = world;
    await world.change('org_settings', {
      outbound_paused: true,
      outbound_paused_at: build.at(),
      outbound_paused_by: people.dana.membershipId,
    });
    return {
      kind: 'organization',
      id: org_id,
      params: { paused: 'outbound' },
      says: people.dana.name,
      product: null,
    };
  },
  'runway.low': async () => {
    const { product } = world;
    await world.set('products', product.id, {
      streams: json([
        {
          key: 'posts',
          name: 'Posts on Reddit',
          until: soon(1).toISOString(),
          stopped: false,
          why: null,
          waits_for: null,
        },
      ]),
    });
    return { kind: 'product', id: product.id, params: { stream: 'posts' }, says: 'Posts on Reddit' };
  },
  'budget.warned': async () => {
    const { product, org_id } = world;
    const { id } = await row('budgets', {
      org_id,
      subject: 'product',
      product_id: product.id,
      period: 'month',
      amount_micros: 200_000_000,
    });
    const params = {
      subject: 'product',
      period: 'month',
      period_start: '2027-01-01',
      amount_micros: 200_000_000,
      spent_micros: 161_000_000,
    };
    return { kind: 'budget', id, params, says: '80%' };
  },
  'webhook.paused_itself': async () => {
    const { org_id, build } = world;
    const { id } = await row('webhooks', {
      org_id,
      url: 'https://hooks.example/in',
      events: ['pause.*'],
      state: 'paused',
      failing_since: build.at(-day),
      paused_at: build.at(),
      made_by: people.lin.membershipId,
    });
    return { kind: 'webhook', id, state: 'paused', says: 'hooks', product: null };
  },
  'approval.requested': async () => {
    const version = await world.draft({ text: 'The exact words.\nAnd a second line.' });
    return { kind: 'approval', id: await ask(version), state: 'pending', says: 'The exact words.' };
  },
  'standing.released': async () => {
    const rows = await world.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.selectFrom('approvals').select('id').execute(),
    );
    return {
      kind: 'approval',
      id: rows[0]?.id ?? '',
      params: { approval_id: rows[0]?.id ?? '' },
      says: 'Codonic Editor',
    };
  },
  'thread.reply_sorted': async () => ({
    kind: 'mail_thread',
    id: (await thread('needs_answer')).id,
    state: 'needs_answer',
    says: 'The Weekly wrote back',
  }),
  'thread.needs_reading': async () => ({
    kind: 'mail_thread',
    id: (await thread('needs_reading')).id,
    state: 'needs_reading',
    says: 'The Weekly',
  }),
  'product.profile_proposed': async () => {
    const { product, org_id } = world;
    await world.set('products', product.id, { state: 'profile_proposed' });
    await row('product_profile', {
      org_id,
      product_id: product.id,
      version: 1,
      questions: json([{ question: 'Which licence has it?', answered_at: null }]) as never,
    });
    return { kind: 'product', id: product.id, state: 'profile_proposed', says: 'Which licence has it?' };
  },
  'plan_item.proposed': async () => {
    const plan = await row('plans', { ...ofProduct(), version: 1 });
    const { id } = await row('plan_items', {
      ...ofProduct(),
      plan_id: plan.id,
      surface: 'search',
      title: 'A page about shortcuts',
      detail: 'One page with ten shortcuts',
      confidence: 'medium',
      state: 'proposed',
      answer_by: soon(),
      default_action: 'accept',
    } as never);
    return { kind: 'plan_item', id, state: 'proposed', says: 'One page with ten shortcuts' };
  },
  'campaign.proposed': async () => {
    const { id } = await campaign();
    return { kind: 'campaign', id, state: 'proposed', says: 'Three posts about shortcuts' };
  },
  'revision.proposed': async () => {
    const { id: campaign_id } = await campaign();
    const { id } = await row('revisions', {
      ...ofProduct(),
      campaign_id,
      subject: 'More posts on Fridays',
      insight_ids: [crypto.randomUUID()],
      diff: json({}),
      reasoning: 'Fridays had the most answers',
      expected_effect: 'More answers',
      answer_by: soon(),
      state: 'proposed',
      default_action: 'wait',
    } as never);
    return { kind: 'revision', id, state: 'proposed', says: 'Fridays had the most answers' };
  },
  'lesson.proposed': async () => {
    const { id } = await row('org_lessons', {
      ...ofProduct(),
      statement: 'Short titles get more answers',
      scope: 'product',
      state: 'proposed',
      answer_by: soon(),
      default_action: 'wait',
    } as never);
    return { kind: 'org_lesson', id, state: 'proposed', says: 'Short titles get more answers' };
  },
  'decision.defaulted': async () => {
    const { id } = await campaign({ state: 'active', defaulted_at: world.build.at() });
    return { kind: 'campaign', id, state: 'active', says: 'Shortcuts' };
  },
  'task.needs_person': async () => ({
    kind: 'task',
    id: (await task({})).id,
    state: 'needs_person',
    says: 'Post the answer',
  }),
  'task.send_refused': async () => ({
    kind: 'task',
    id: (await task({ queue_group: 'unblock', reason: 'Provider rejected the post' })).id,
    state: 'needs_person',
    says: 'Provider rejected the post',
  }),
  'approval.void': async () => {
    const version = await world.draft();
    const id = await ask(version);
    await world.app.approve(id);
    await world.set('approvals', id, {
      state: 'void',
      voided_at: world.clock.now(),
      void_detail: json({}),
    });
    return { kind: 'approval', id, state: 'void', says: 'did not match what was approved' };
  },
  'task.due': async () => ({ kind: 'task', id: (await task({})).id, says: 'Post the answer' }),
  'placement.live': async () => {
    const { id } = await row('placements', {
      ...ofProduct(),
      venue_id: world.place.id,
      account_id: world.account.id,
      route: 'api',
      url: 'https://place.example/2',
      posted_by_kind: 'platform',
      posted_at: world.build.at(),
      state: 'live',
      live_verified_at: world.build.at(),
      verified_by: 'api',
    });
    return { kind: 'placement', id, state: 'live', says: 'Codonic Editor' };
  },
  'insight.saved': async () => {
    const { id } = await row('insights', {
      ...ofProduct(),
      surface: 'search',
      kind: 'trend',
      sentence: 'Visits went up',
      confidence: 'measured',
      confidence_reason: 'Four weeks',
    } as never);
    return { kind: 'insight', id, says: 'Codonic Editor' };
  },
  'experiment.read': async () => {
    const { id } = await row('store_experiments', {
      ...ofProduct(),
      store: 'google_play',
      locale: 'en-US',
      element: 'icon',
      state: 'read',
      started_at: world.build.at(-9 * day),
      read_after: world.build.at(-day),
      result: json({}),
      result_recorded_at: world.build.at(),
    } as never);
    return { kind: 'store_experiment', id, state: 'read', says: 'Codonic Editor' };
  },
};

async function letterOf(id: string): Promise<{ letter: Letter; push: { title: string; body: string } }> {
  return world.inOrg(async ({ trx, clock }) => {
    const notice = await find(trx, 'notifications', id);
    const [person] = await listPeople(trx);
    if (notice === undefined || person === undefined) throw new Error('No notice');
    const rule = await ruleOf(trx, notice.event);
    const thing = await readThing(trx, notice);
    if (rule === undefined || thing === null) throw new Error('Nothing to tell');
    const settings = await settingsOf(trx, notice.org_id, person);
    const item = { notice, rule, thing, step: 'nudge' as const };
    const writing = { trx, now: clock.now(), appOrigin: 'https://app.superseo.example', person, settings };
    return { letter: await noticeLetter(writing, [item]), push: pushLine(wordsFor(settings), [item]) };
  });
}

describe('each event of the rules', () => {
  it('has a record here', () => {
    expect(Object.keys(makers).sort()).toEqual(noticeRules.map(({ event }) => event).sort());
  });

  for (const { event, urgency } of noticeRules) {
    it(event, async () => {
      await world.clock.advance(1000);
      const made = world.clock.now();
      const told = await (makers[event] ?? (() => Promise.reject(new Error('No maker'))))();
      await world.inOrg((call) =>
        call.emit({
          name: event,
          record: { kind: told.kind, id: told.id },
          product_id: told.product === null ? null : world.product.id,
          state_after: told.state ?? null,
          params: told.params ?? {},
        } as Parameters<typeof call.emit>[0]),
      );
      await world.worker.work();
      const record = event === 'handoff.lapsed' ? 'task' : told.kind;
      const all = (await world.notices()).filter(
        (one) => one.event === event && one.record_kind === record && one.created_at >= made,
      );
      expect(all).toHaveLength(1);
      const [notice] = all;
      expect(notice).toMatchObject({ urgency, state: 'sent', org_id: world.org_id });
      const { letter, push } = await letterOf(notice?.id ?? '');
      const text = letterText(letter);
      expect(text).toContain(told.says);
      expect(`${text}${push.title}${push.body}`).not.toMatch(/[{}]|undefined|\bnull\b|NaN|Invalid Date/);
      expect(text).not.toMatch(/\bevil\.example|www\.rules/);
      expect(push.body.length).toBeLessThanOrEqual(178);
      const links = [...letterHtml(letter).matchAll(/href="([^"]+)"/g)].map(([, url = '']) => url);
      expect(links.length).toBeGreaterThan(1);
      for (const url of links) expect(url).toMatch(/^https:\/\/app\.superseo\.example\//);
    });
  }
});

it('ends the notice of a standing approval that ends soon when it is renewed', async () => {
  const notice = (await world.notices()).find(({ event }) => event === 'standing.ending_soon');
  const id = notice?.record_id ?? '';
  await world.set('standing_approvals', id, { ends_at: soon(40) });
  await world.inOrg((call) =>
    call.emit({
      name: 'standing.renewed',
      record: { kind: 'standing_approval', id },
      product_id: world.product.id,
      state_after: 'active',
    }),
  );
  await world.worker.work();
  expect(await world.app.find('notifications', notice?.id ?? '')).toMatchObject({ state: 'closed' });
});

it('is not told of a pause that a person pressed, nor of a pause of the agents', async () => {
  const place = await world.placeWith();
  const { id } = await world.standing({ venue_id: place.id });
  await world.owner.ok('standing.pause', { id, reason: 'A holiday' });
  await world.dispatch();
  await world.inOrg((call) =>
    call.emit({
      name: 'pause.started',
      record: { kind: 'organization', id: world.org_id },
      params: { paused: 'agents' },
    }),
  );
  await world.worker.work();
  const notices = await world.notices();
  const paused = await world.standingRow(id);
  expect(paused.state).toBe('paused');
  expect(notices.some((one) => one.record_id === id && one.event === 'standing.paused')).toBe(false);
  expect(notices.filter(({ event }) => event === 'pause.started')).toHaveLength(1);
});

it('tells every organization of a switch of the platform, and ends it with the switch', async () => {
  const { app, clock, services } = world;
  const { id } = await world.build.row('feature_switches', {
    key: 'kill.outbound',
    is_on: true,
    set_at: clock.now(),
  } as never);
  const say = (name: 'pause.started' | 'pause.ended') =>
    app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
      const event = await trx
        .insertInto('events')
        .values({
          org_id: null,
          name,
          record_kind: 'feature_switch',
          record_id: id,
          caller_kind: 'job',
          params: json({ paused: 'platform', kind_of_work: 'outbound' }),
        } as never)
        .returningAll()
        .executeTakeFirstOrThrow();
      return event;
    });
  const told = async () => (await world.notices()).filter(({ record_id }) => record_id === id);
  const started = await say('pause.started');
  await services.system.transaction({ kind: 'job', app: 'app' }, (trx) =>
    world.notifier.consumer.take(trx, null, [started]),
  );
  // It is handed on twice, and is one notice in each organization.
  await services.system.transaction({ kind: 'job', app: 'app' }, (trx) =>
    world.notifier.consumer.take(trx, null, [started]),
  );
  expect((await told()).map(({ org_id }) => org_id).sort()).toEqual([world.org_id, tidewater.id].sort());
  await world.set('feature_switches', id, { is_on: false });
  const ended = await say('pause.ended');
  await services.system.transaction({ kind: 'job', app: 'app' }, (trx) =>
    world.notifier.consumer.take(trx, null, [ended]),
  );
  expect((await told()).map(({ state }) => state)).toEqual(['closed', 'closed']);
});
