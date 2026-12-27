/** What the cache holds, for whom, and when it is asked for again. Chapter 05 sections 2 and 3, chapter 18a section 6. */
import { fixedId } from '@superseo/testing/ids';
import { act, screen as page, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { NotNow } from '../src/data/cache.ts';
import { useReadOperation, useReadPagesOperation } from '../src/data/read.ts';
import { useActOperation } from '../src/data/use-act.ts';
import { EngineContext } from '../src/define/engine.ts';
import { usePreferences } from '../src/session/index.ts';
import { away, ok, personOf, refused, stuck, tidewater } from '../src/testing/index.ts';
import { factOf, factsPage, product, renderScreen } from './sample.tsx';

const names = ok({ own_names: [], other_products: [] });
const one = 'Pad runs offline';
const answers = { 'fact.list': factsPage([one]), 'fact.names_get': names };
const text = () => document.body.textContent ?? '';
type Page = Awaited<ReturnType<typeof renderScreen>>;
const wrapperOf = ({ engine }: Page) => ({
  wrapper: ({ children }: { children: React.ReactNode }) => (
    <EngineContext value={engine}>{children}</EngineContext>
  ),
});
const facts = (more: object = {}) =>
  renderScreen('ProductProfile', { params: { product }, answers: { ...answers, ...more } as never });
const noNotices = ok({
  items: [],
  next_cursor: null,
  counts: { new: 0, open: { stop: 0, needs_you: 0 } },
});

describe('a phone', () => {
  const today = (more: object = {}) =>
    renderScreen('PhoneToday', { onPhone: true, answers: { 'notification.list': noNotices }, ...more });
  const keptNames = ({ platform }: Page) =>
    [...platform.seen.kept.keys()].filter((name) => name !== 'session');

  it('writes nothing for whoever has left while the answer was on its way', async () => {
    const drawn = await today({ answers: { 'notification.list': stuck } });
    const { cache } = drawn.engine;
    const key = cache.keyOf('notification.list', { limit: 1 });
    const reading = cache.read(
      key,
      'notification.list',
      { limit: 1 },
      { signal: new AbortController().signal, keep: true },
    );
    const cleared = drawn.engine.session.signOut(false);
    drawn.api.answer({ 'notification.list': noNotices });
    await act(async () => void (await Promise.allSettled([reading, cleared])));
    await drawn.settle();
    expect(drawn.platform.seen.kept.size).toBe(0);
  });

  it('forgets what it kept when the server no longer gives it, and not for a refusal for now', async () => {
    const drawn = await today();
    expect(keptNames(drawn)).toHaveLength(1);
    drawn.api.answer({ 'notification.list': refused('limit', 'Too many calls.') });
    await act(async () => drawn.engine.cache.refresh(['notification.list']));
    await drawn.settle();
    expect(keptNames(drawn)).toHaveLength(1);
    drawn.api.answer({ 'notification.list': refused('role', 'Not for you.') });
    await act(async () => drawn.engine.cache.refresh(['notification.list']));
    await drawn.settle();
    expect(keptNames(drawn)).toEqual([]);
  });

  it('opens although a kept reading is broken, and takes that away', async () => {
    const drawn = await today({ answers: { 'notification.list': away } });
    const { cache } = drawn.engine;
    const key = cache.keyOf('notification.list', {});
    drawn.platform.seen.kept.set(JSON.stringify(key), '{"answer":');
    await act(async () => drawn.engine.cache.refresh());
    await drawn.settle();
    expect(text()).toContain('Could not reach SuperSEO');
    expect(keptNames(drawn)).toEqual([]);
  });

  it('says that a reading is an old one, and reads it again once the server is there', async () => {
    const first = await today();
    const kept = [...first.platform.seen.kept];
    first.unmount();
    const drawn = await today({ person: null });
    drawn.api.isAway = true;
    drawn.platform.seen.secrets.set('session', 'session-of-the-test');
    for (const [name, value] of kept) drawn.platform.seen.kept.set(name, value);
    drawn.clock.set('2027-01-14T10:00:00.000Z');
    await act(() => drawn.engine.session.start());
    act(() => drawn.engine.router.replace('/today'));
    await drawn.settle();
    expect(text()).toContain('0 notices');
    // Two days old, so the day is in it.
    expect(text()).toMatch(/Could not refresh\. This is from [^.]*12/);
    // Nobody presses anything: the stream gets through.
    drawn.api.setPerson(personOf('main', 'owner'));
    drawn.api.isAway = false;
    await drawn.pass(60_000);
    expect(drawn.engine.session.get()).toMatchObject({ state: 'signed_in', is_kept: false });
    expect(text()).not.toContain('Could not refresh');
  });
});

describe('what became old while it was being read', () => {
  it('is read again when its first answer comes', async () => {
    const drawn = await facts({ 'fact.list': stuck });
    drawn.api.stream.event('product.planned');
    await drawn.pass(300);
    drawn.api.answer({ 'fact.list': factsPage(['Pad is new']) });
    await drawn.settle();
    expect(drawn.api.callsOf('fact.list')).toHaveLength(2);
  });

  it('is read again after the next page came, and the page is not lost', async () => {
    let isStuck = true;
    let isNew = false;
    const drawn = await facts({
      'fact.list': ({ cursor }: { cursor?: string }) => {
        if (cursor === undefined) return factsPage([isNew ? 'One is new' : 'One'], 'second');
        return isStuck ? stuck : factsPage(['Two']);
      },
    });
    await drawn.press('Show more');
    isNew = true;
    drawn.api.stream.event('product.planned');
    await drawn.pass(300);
    isStuck = false;
    drawn.api.answer({
      'fact.list': ({ cursor }) =>
        cursor === undefined ? factsPage(['One is new'], 'second') : factsPage(['Two']),
    });
    await drawn.settle();
    expect(text()).toContain('Two');
    expect(text()).toContain('One is new');
  });

  it('is not stopped by "Show more"', async () => {
    const drawn = await facts({ 'fact.list': factsPage(['One'], 'second') });
    drawn.api.answer({ 'fact.list': stuck });
    drawn.api.stream.event('product.planned');
    await drawn.pass(300);
    await drawn.press('Show more');
    drawn.api.answer({
      'fact.list': ({ cursor }) =>
        cursor === undefined ? factsPage(['One is new'], 'second') : factsPage(['Two']),
    });
    await drawn.settle();
    expect(text()).toContain('One is new');
    expect(text()).toContain('Two');
  });

  it('is read again when the stream began only after it', async () => {
    const drawn = await facts();
    drawn.api.stream.refuses = true;
    await act(async () => void (await drawn.engine.session.switchOrganization(tidewater)));
    await act(async () => drawn.engine.router.replace(`/p/${product}/profile`));
    await drawn.settle();
    const before = drawn.api.callsOf('fact.list').length;
    expect(before).toBe(2);
    drawn.api.stream.refuses = false;
    await drawn.pass(1000);
    expect(drawn.api.callsOf('fact.list')).toHaveLength(before + 1);
    // From a number that it has, nothing is missing.
    drawn.api.stream.drop();
    await drawn.pass(2000);
    expect(drawn.api.stream.isOpen).toBe(true);
    expect(drawn.api.callsOf('fact.list')).toHaveLength(before + 1);
  });
});

describe('a refusal for now', () => {
  it('leaves what is on the page, and says why', async () => {
    const drawn = await facts();
    drawn.api.answer({ 'fact.list': refused('limit', 'Too many calls in this minute.') });
    await drawn.event('product.planned');
    expect(text()).toContain(one);
    expect(text()).toContain('Could not refresh');
    expect(text()).toContain('Too many calls in this minute.');
  });

  it('of the next page takes no row away, and stands where the person asked', async () => {
    let isRefused = true;
    const drawn = await facts({
      'fact.list': ({ cursor }: { cursor?: string }) => {
        if (cursor === undefined) return factsPage(['One'], 'second');
        return isRefused ? refused('role', 'Older ones need an admin.') : factsPage(['Two']);
      },
    });
    await drawn.press('Show more');
    expect(text()).toContain('One');
    expect(text()).toContain('Older ones need an admin.');
    expect(page.queryByRole('button', { name: 'Show more' })).toBeNull();
    isRefused = false;
    await drawn.press('Retry');
    expect(text()).toContain('Two');
    expect(text()).not.toContain('Older ones need an admin.');
  });

  it('is a fault of its own kind', () => {
    const { refusal } = refused('limit', 'Wait.');
    expect(new NotNow('fact.list', refusal).refusal).toBe(refusal);
  });
});

describe('a list that is held', () => {
  it('keeps the rows that new ones push over the end of what is read', async () => {
    const drawn = await facts({ 'fact.list': factsPage(['One', 'Two', 'Three'], 'more') });
    await drawn.press('Hold');
    drawn.api.answer({ 'fact.list': factsPage(['New', 'One', 'Two'], 'more') });
    await drawn.event('product.planned');
    expect(text()).toContain('Three');
    expect(page.getByRole('button', { name: '1 new' })).toBeTruthy();
    // One from the middle is gone, and goes.
    drawn.api.answer({ 'fact.list': factsPage(['New', 'Newer', 'Two'], 'more') });
    await drawn.event('product.planned');
    expect(page.queryByTestId(`fact-${factOf('One').id}`)).toBeNull();
    await drawn.press('2 new');
    expect(text()).not.toContain('Three');
  });
});

describe('two parts of a page with one question', () => {
  const input = { product_id: product, states: ['retired'] };
  it('each say what makes it old, and one that goes takes nothing from the other', async () => {
    const drawn = await facts();
    const left = renderHook(
      () => useReadPagesOperation('fact.list', input, { events: ['lesson.applied'] }),
      wrapperOf(drawn),
    );
    const right = renderHook(
      () => useReadPagesOperation('fact.list', input, { events: ['product.*'] }),
      wrapperOf(drawn),
    );
    await drawn.settle();
    const count = () =>
      drawn.api.callsOf('fact.list').filter(({ input: sent }) => 'states' in (sent as object)).length;
    expect(count()).toBe(1);
    await drawn.event('lesson.applied');
    expect(count()).toBe(2);
    right.unmount();
    await drawn.event('lesson.applied');
    expect(count()).toBe(3);
    left.unmount();
  });
});

describe('what is shown before the answer', () => {
  const at = { showing_level: 'checkpoints', mode: 'simple', theme: 'day' } as const;
  it('leaves a newer reading as it is when it is taken back', async () => {
    const drawn = await facts({ 'gui.prefs_get': ok(at) });
    const { cache } = drawn.engine;
    const read = renderHook(() => useReadOperation('gui.prefs_get', {}, { events: [] }), wrapperOf(drawn));
    await drawn.settle();
    let undo = () => {};
    act(() => {
      undo = cache.change('gui.prefs_get', (now) => ({ ...(now as object), theme: 'night' }));
    });
    drawn.api.answer({ 'gui.prefs_get': ok({ ...at, mode: 'power' }) });
    await act(async () => cache.refresh(['gui.prefs_get']));
    await drawn.settle();
    // Whatever is asked again does not come, so this is what taking it back left there.
    drawn.api.answer({ 'gui.prefs_get': stuck });
    act(() => undo());
    await drawn.settle();
    expect(read.result.current.data).toMatchObject({ theme: 'day', mode: 'power' });
  });

  it('sends each of two preferences that are set in one go', async () => {
    const drawn = await facts({ 'gui.prefs_get': ok(at), 'gui.prefs_set': stuck });
    const prefs = renderHook(usePreferences, wrapperOf(drawn));
    await drawn.settle();
    act(() => {
      void prefs.result.current.set({ theme: 'night' });
      void prefs.result.current.set({ showing_level: 'steps' });
    });
    await drawn.settle();
    expect(prefs.result.current).toMatchObject({ scheme: 'night', showing_level: 'steps' });
    const both = ok({ ...at, theme: 'night', showing_level: 'steps' } as const);
    drawn.api.answer({ 'gui.prefs_get': both, 'gui.prefs_set': both });
    await drawn.settle();
    expect(
      drawn.api
        .callsOf('gui.prefs_set')
        .map(({ input }) => input)
        .filter((sent, i, all) => all.indexOf(sent) === i),
    ).toEqual([{ theme: 'night' }, { showing_level: 'steps' }]);
    expect(prefs.result.current).toMatchObject({ scheme: 'night', showing_level: 'steps' });
  });

  it('is off while another is on its way, for an act that does not queue', async () => {
    const drawn = await facts({ 'fact.confirm': stuck });
    const act_ = renderHook(() => useActOperation('fact.confirm'), wrapperOf(drawn));
    act(() => {
      void act_.result.current.act({ fact_id: product });
      void act_.result.current.act({ fact_id: fixedId('fact', 'x') });
    });
    await drawn.settle();
    expect(drawn.api.callsOf('fact.confirm')).toHaveLength(1);
  });
});

describe('the end of a stream', () => {
  it('is followed by another one while the person is signed in', async () => {
    const drawn = await facts();
    drawn.api.stream.send('ended', { reason: 'role' });
    await drawn.settle();
    expect(drawn.engine.live.get().state).toBe('connecting');
    await drawn.pass(1000);
    expect(drawn.engine.live.get().state).toBe('live');
    expect(drawn.api.stream.openings).toHaveLength(2);
    // Ended again at once: it waits longer each time.
    drawn.api.stream.send('ended', { reason: 'role' });
    await drawn.pass(1000);
    expect(drawn.api.stream.openings).toHaveLength(2);
    await drawn.pass(1000);
    expect(drawn.api.stream.openings).toHaveLength(3);
  });

  it('is the end when the session is over', async () => {
    const drawn = await facts();
    drawn.api.setPerson(null);
    drawn.api.stream.send('ended', { reason: 'expired' });
    await drawn.pass(60_000);
    expect(drawn.engine.live.get().state).toBe('off');
    expect(drawn.address()).toContain('/sign-in');
  });
});
