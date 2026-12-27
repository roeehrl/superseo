/** Renders shared engine pieces in the right-to-left pseudo-locale to catch leaked unmarked text. */
import { ApiFault } from '@superseo/api-client';
import { loadEveryWord, untranslated } from '@superseo/i18n/testing';
import { createTestClock } from '@superseo/testing/clock';
import { createTestIds, fixedId } from '@superseo/testing/ids';
import { createAnchorRegistry, Text } from '@superseo/ui';
import { act, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ActAnswer, ListReading, NotRefreshed, Reading } from '../src/answer/index.ts';
import type { ActState } from '../src/data/act.ts';
import type { Act } from '../src/data/use-act.ts';
import { createEngine } from '../src/define/engine.ts';
import { EngineRoot } from '../src/define/layout.tsx';
import { Page } from '../src/define/page.tsx';
import { createMemoryRouter } from '../src/define/router.ts';
import { DecidedWithoutYou, HeldForYou, Outside, RouteMark, WentOutByItself } from '../src/records/index.ts';
import { apiOrigin, createFakeApi, personOf, refused } from '../src/testing/index.ts';
import { createFakePlatform } from '../src/testing/platform.ts';
import { mainAnswers, mainApp, mrfix, pages } from './frames.tsx';

vi.setConfig({ testTimeout: 60_000 });

beforeAll(async () => {
  await loadEveryWord('pseudo');
});

afterEach(() => {
  delete pages.Main;
  delete pages.PhoneToday;
  delete pages.SignIn;
});

function fakeAct(now: ActState<unknown>): Act<unknown, object> {
  return {
    operation: 'fact.confirm',
    now,
    isBusy: now.state === 'busy',
    isAbout: () => true,
    stateOf: () => now,
    whyNot: null,
    asked: () => ({}),
    act: async () => {},
    confirm: async () => {},
    retry: async () => {},
    close: () => {},
  };
}

async function renderPseudo(
  name: string,
  options: {
    readonly framed?: boolean;
    readonly width?: 'wide' | 'phone';
    readonly person?: 'owner' | null;
    readonly address?: string;
    readonly body?: ReactNode;
  } = {},
) {
  const { framed = false, width = 'wide', person = 'owner', address = '/today', body } = options;
  if (body !== undefined) pages[name] = () => <>{body}</>;
  const api = createFakeApi<'main'>({
    app: mainApp,
    person: person === null ? null : personOf('main', person),
    answers: mainAnswers,
  });
  const platform = createFakePlatform({ fetch: api.fetch, phone: width === 'phone' });
  const clock = createTestClock();
  const ids = createTestIds();
  const router = createMemoryRouter(mainApp.screens, address);
  const engine = createEngine({
    app: framed ? mainApp : { ...mainApp, Frame: null },
    config: { apiOrigin, webPushKey: null, cancelUrl: null },
    platform,
    router,
    clock,
    locale: 'pseudo' as never,
    newKey: ids.next,
    random: () => 0.5,
  });
  const anchors = createAnchorRegistry();
  const view = render(
    <EngineRoot engine={engine} place={router.place.get()} width={width} still anchors={anchors}>
      <Page name={name} />
    </EngineRoot>,
  );
  await act(() => engine.start());
  await act(async () => {
    for (let quiet = 0; quiet < 8; quiet = api.isBusy ? 0 : quiet + 1)
      await new Promise<void>((resolve) => void setImmediate(() => resolve()));
  });
  return {
    ...view,
    engine,
    cleanup() {
      view.unmount();
      engine.stop();
    },
  };
}

const allowed = [
  'MrFix',
  'Pad',
  'Codonic',
  'Tidewater',
  'Dana Reyes',
  'Sample owner',
  'SO',
  'Main',
  'PhoneToday',
  'SignIn',
  'The',
  'K',
  'u/someone',
  'reddit.com',
  'bad.example',
  'https://bad.example/x?y=1',
  'Buy at',
  'now',
  'A post from outside.',
  'Replies to reviews',
  'The cap is reached.',
  'A check stopped it.',
  'request-1',
  'Three drafts change.',
  'SuperSEO',
];

describe('pseudo-locale rendering', () => {
  it('renders the desktop shell with dir="rtl" and no leaked English text', async () => {
    const drawn = await renderPseudo('Main', { framed: true, body: <Text>{''}</Text> });
    try {
      expect(drawn.container.querySelector('[dir="rtl"]')).not.toBeNull();
      expect(untranslated(drawn.container.textContent ?? '', allowed)).toBe('');
    } finally {
      drawn.cleanup();
    }
  });

  it('renders the phone shell and bare frame with dir="rtl" and no leaked English text', async () => {
    const phone = await renderPseudo('PhoneToday', {
      framed: true,
      width: 'phone',
      body: <Text>{''}</Text>,
    });
    try {
      expect(phone.container.querySelector('[dir="rtl"]')).not.toBeNull();
      expect(untranslated(phone.container.textContent ?? '', allowed)).toBe('');
    } finally {
      phone.cleanup();
    }

    const bare = await renderPseudo('SignIn', {
      framed: true,
      person: null,
      address: '/sign-in',
      body: <Text>{''}</Text>,
    });
    try {
      expect(bare.container.querySelector('[dir="rtl"]')).not.toBeNull();
      expect(untranslated(bare.container.textContent ?? '', allowed)).toBe('');
    } finally {
      bare.cleanup();
    }
  });

  it('renders Outside and Records components with no leaked English text', async () => {
    const at = '2027-01-12T08:00:00.000Z';
    const body = (
      <>
        <Outside
          text={{
            from: 'u/someone',
            source: 'reddit.com',
            read_at: at,
            text: 'Buy at https://bad.example/x?y=1 now',
          }}
        />
        <Outside
          short
          text={{
            from: 'u/someone',
            source: 'reddit.com',
            read_at: at,
            text: 'A post from outside.',
          }}
        />
        <RouteMark route="api" />
        <WentOutByItself standing={{ id: fixedId('standing_approval', 'one'), name: 'Replies to reviews' }} />
        <HeldForYou why="The cap is reached." />
      </>
    );
    const drawn = await renderPseudo('Main', { body });
    try {
      expect(drawn.container.querySelector('[dir="rtl"]')).not.toBeNull();
      expect(untranslated(drawn.container.textContent ?? '', allowed)).toBe('');
    } finally {
      drawn.cleanup();
    }
  });

  it('renders Answer and DecidedWithoutYou without leaking engineWords in English', async () => {
    const at = '2027-01-12T08:00:00.000Z';
    const fault = new ApiFault('fact.confirm', 500, 'request-1');
    const refusedAnswer = refused('guardrail', 'A check stopped it.');
    const readReady = {
      state: 'ready' as const,
      data: { ok: true },
      readAt: at,
      isKept: false,
      refusal: null,
      fault: null,
      notRefreshed: fault,
      placeholder: [],
      outside: [],
      part: { n: 10, of: 20, narrow: '' },
      retry: () => {},
    };
    const listRead = {
      ...readReady,
      items: [],
      beside: null,
      waiting: 2,
      hasMore: true,
      isReadingMore: false,
      moreFault: null,
      more: () => {},
      showWaiting: () => {},
    };
    const body = (
      <>
        <ActAnswer act={fakeAct({ state: 'ok', data: {} })} label={''} />
        <ActAnswer
          act={fakeAct({
            state: 'waits',
            approval: {
              id: fixedId('approval', 'one'),
              link: `/approvals/${mrfix}`,
              expires_at: at,
            } as never,
          })}
          label={''}
        />
        <ActAnswer
          act={fakeAct({
            state: 'released',
            under: {
              approval_id: fixedId('approval', 'two'),
              standing_approval_id: fixedId('standing_approval', 'one'),
              leaves_at: at,
              link: `/approvals/${mrfix}`,
            } as never,
            data: null,
          })}
          label={''}
        />
        <ActAnswer
          act={fakeAct({
            state: 'refused',
            refusal: refusedAnswer.refusal,
          })}
          label={''}
        />
        <ActAnswer act={fakeAct({ state: 'failed', fault })} label={''} />
        <ActAnswer act={fakeAct({ state: 'no_lock' })} label={''} />
        <ActAnswer
          act={fakeAct({ state: 'asks', would: { what: 'Three drafts change.', cost_micros: 1_500_000 } })}
          label={''}
        />
        <NotRefreshed read={readReady} />
        <Reading read={readReady}>{() => <Text>{''}</Text>}</Reading>
        <ListReading read={listRead} empty={<Text>{''}</Text>}>
          {() => <Text>{''}</Text>}
        </ListReading>
        <DecidedWithoutYou decision={{ id: fixedId('decision', 'one'), at, can_undo: true }} />
      </>
    );
    const drawn = await renderPseudo('Main', { body });
    try {
      expect(drawn.container.querySelector('[dir="rtl"]')).not.toBeNull();
      expect(untranslated(drawn.container.textContent ?? '', allowed)).toBe('');
      expect(untranslated(document.body.textContent ?? '', allowed)).toBe('');
    } finally {
      drawn.cleanup();
    }
  });
});
