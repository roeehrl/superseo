/** Open tabs for the tests of `gui`, on both servers: a page that registers, listens and answers. */
import { createRates } from '@superseo/api/adapters';
import { createTestApp, type TestApp } from '@superseo/api/testing';
import type { Server } from '@superseo/api-contract/ops';
import { SAMPLE_NOW } from '@superseo/api-contract/primitives';
import { fixedId } from '@superseo/testing';
import { busOf, channels } from '../../../../src/hub/bus.ts';
import type { PageMessage, PostedAnswer, ViewOwner, ViewState } from '../../../../src/hub/views.ts';

export interface Intent {
  readonly id: string;
  readonly kind: string;
  readonly body: Readonly<Record<string, unknown>>;
}
export type Answers = (intent: Intent) => PostedAnswer | null;

export interface Tab {
  readonly id: string;
  /** The intents that came, and those that were taken: only then a page acts. */
  readonly asked: Intent[];
  readonly taken: string[];
  /** What the bar was told. */
  readonly bar: { link: { name: string } | null; stopped: boolean }[];
  close(): void;
}

let opened = 0;

export const viewsOf = (app: TestApp, server: Server) => app[server].api.ports.page.views;

/** Opens a tab. It answers `ok` to everything, or what `answers` says. Null: it sleeps. */
export async function openTab(
  app: TestApp,
  owner: ViewOwner,
  state: Partial<ViewState> = {},
  answers: Answers = () => ({ answer: 'ok' }),
): Promise<Tab> {
  opened += 1;
  const id = fixedId('view', String(opened));
  const views = viewsOf(app, owner.server);
  const tab: Tab = { id, asked: [], taken: [], bar: [], close: () => leave() };
  const leave = await busOf(app[owner.server].api.redis).subscribe(
    channels.page(owner.server, owner.orgId, owner.identityId),
    (text) => {
      if (text === null) return;
      const message = JSON.parse(text) as PageMessage;
      if (message.view_id !== id) return;
      if (message.type === 'view') {
        tab.bar.push({ link: message.link, stopped: message.stopped });
        return;
      }
      const { intent } = message;
      tab.asked.push(intent);
      const answer = answers(intent);
      if (answer === null) return;
      void views.answer(owner, id, intent.id, answer).then((taken) => {
        if (taken) tab.taken.push(intent.id);
      });
    },
  );
  const screen = owner.server === 'main' ? 'Approvals' : 'AdminOperations';
  await views.register(owner, id, { screen, params: {}, focused: true, dirty: false, ...state });
  return tab;
}

/** An app with the real limits, which are counted in its own part of Redis. */
export async function createShownApp(): Promise<TestApp> {
  const app: TestApp = await createTestApp({
    ports: {
      rates: {
        take: (limit, who) => createRates({ redis: app.main.api.redis, clock: app.clock }).take(limit, who),
      },
    },
  });
  return app;
}

/**
 * Closes every tab and forgets the limits of the test before, on both servers: this app's part of Redis is
 * emptied. The clock goes back to its start, because the tokens of the agents live an hour.
 */
export async function startAnew(app: TestApp): Promise<void> {
  app.clock.set(SAMPLE_NOW);
  const { redis } = app.main.api;
  const prefix = redis.options.keyPrefix ?? '';
  if (prefix === '') throw new Error('Redis is shared, and this app has no part of its own');
  const keys = await redis.keys(`${prefix}*`);
  if (keys.length > 0) await redis.del(keys.map((key) => key.slice(prefix.length)));
}

/** Lets what is on its way arrive. */
export async function until(isSo: () => boolean): Promise<void> {
  const began = performance.now();
  while (!isSo()) {
    if (performance.now() - began > 4000) throw new Error(`It never came to this: ${isSo}`);
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

/** An answer that is awaited later, and by nobody where the test ends before it. */
export function onItsWay<Answer>(answer: Promise<Answer>): Promise<Answer> {
  answer.catch(() => {});
  return answer;
}
