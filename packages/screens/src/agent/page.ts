/**
 * The tab as an agent meets it: a view that is registered and kept up to date, and the four intents. Chapter 01
 * section 11, chapter 18b section 4.6.
 *
 * An intent is taken first and done second. The page says what it will do, and does it only when the server
 * took the answer: one that came too late moves nothing, because the agent was told already that nobody saw it.
 */
import type { Refusal } from '@superseo/api-contract/primitives';
import { type Locale, screenName } from '@superseo/i18n';
import type { AnchorRegistry, Box } from '@superseo/ui';
import { roleReaches } from '../data/use-act.ts';
import { addressOf, readParams } from '../define/address.ts';
import { type ScreenInfo, screenOf } from '../define/app.ts';
import type { AgentEar, Engine } from '../define/engine.ts';
import type { HoldReason } from '../define/holds.ts';
import type { Place } from '../define/router.ts';
import { createStore, type Store } from '../define/store.ts';
import { lookAt } from './look.ts';
import { findMarks, type HeldMark, marksOnScreen } from './marks.ts';

export interface AgentLink {
  readonly name: string;
  readonly login_id: string | null;
  readonly linked_at: string;
}

export interface AgentState {
  readonly link: AgentLink | null;
  /** The person pressed Stop showing. The work goes on (D43). */
  readonly stopped: boolean;
  /** What the agent wanted while the page was held. Only the person lets it happen. */
  readonly waiting: { readonly reason: HoldReason; readonly go: () => void } | null;
  readonly marks: readonly HeldMark[];
}

/** The part of the page that marks are drawn over. */
export interface PageHost {
  /** In points of the window. */
  measure(): Promise<Box | null>;
  /** Brings a place of the page to where the person sees it. */
  reveal(box: Box): void;
}

export interface AgentPage extends Store<AgentState> {
  readonly viewId: () => string | null;
  /** What is open now. Null: a page that takes no part, such as a sign-in page, a consent page and a phone. */
  show(screen: ScreenInfo | null, place: Place): void;
  /** A window as narrow as a phone takes no part (D36). Its view and its link are there again when it is wide. */
  setNarrow(is: boolean): void;
  /** The browser takes this document away, for a reload perhaps, or brings back one that it had put aside. */
  setLeaving(is: boolean): void;
  /** Something changed that the server is to know: the page went behind another, or it holds edits. */
  report(): void;
  setHost(host: PageHost | null): void;
  host(): PageHost | null;
  stop(): void;
  resume(): void;
  /** Null once the link is gone. A refusal is said beside the button, and an answer that did not come throws. */
  disconnect(): Promise<Refusal | null>;
  clear(): void;
  closeMark(key: string): void;
  goNow(): void;
  /** Esc: once it takes the marks away, twice it is Stop. */
  escape(): void;
  start(): () => void;
}

interface Intent {
  readonly id: string;
  readonly kind: string;
  readonly body: Readonly<Record<string, unknown>>;
}
type Word = 'ok' | 'held' | 'stopped' | 'not_found' | 'forbidden' | 'unsupported';
/** A view, and whose it is: another organization is another view. */
interface OwnView {
  readonly id: string;
  readonly owner: string;
}
interface PageState {
  readonly screen: string;
  readonly params: Readonly<Record<string, string>>;
  readonly focused: boolean;
  readonly dirty: boolean;
}

const nothing: AgentState = { link: null, stopped: false, waiting: null, marks: [] };
const stoppedKey = 'agent.stopped';
/**
 * The view of the document before this one in the tab. It stands there between two documents alone: a tab that is
 * duplicated copies what the first one holds, and two pages would answer for one view.
 */
const viewKey = 'agent.view';
const tryAgainAfter = 5000;
const twiceWithin = 1000;
/** A mark may follow the `show` whose screen is still loading: so long its anchors are waited for. */
const freshFor = 5000;
const waitsForAnchors = 1500;
const longestParam = 500;
const longestWhy = 300;

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const readLink = (value: unknown): AgentLink | null =>
  isRecord(value) && typeof value.name === 'string'
    ? {
        name: value.name,
        login_id: typeof value.login_id === 'string' ? value.login_id : null,
        linked_at: String(value.linked_at ?? ''),
      }
    : null;

function readView(text: string | null): OwnView | null {
  if (text === null) return null;
  try {
    const held: unknown = JSON.parse(text);
    return isRecord(held) && typeof held.id === 'string' && typeof held.owner === 'string'
      ? { id: held.id, owner: held.owner }
      : null;
  } catch {
    return null;
  }
}

/** What the address says, and no more: what an agent gave wrong is not repeated to it. */
function paramsOf(screen: ScreenInfo, raw: Place['raw']): Record<string, string> {
  const given = Object.entries(readParams(screen, raw).params).filter(([, value]) => value !== null);
  return Object.fromEntries(
    given
      .map(([name, value]) => [name, String(value)] as const)
      .filter(([, value]) => value.length <= longestParam),
  );
}

export interface AgentPageOptions {
  readonly engine: Engine;
  readonly anchors: AnchorRegistry;
  /** How many dialogs, menus and panels are open, whoever opened them. */
  readonly overlaysOpen: () => number;
  readonly isSeen?: (() => boolean) | undefined;
  /** What a mark at a place of the page is said to be at. */
  readonly nowhere: string;
}

export function createAgentPage(options: AgentPageOptions): AgentPage {
  const { engine, anchors, overlaysOpen, nowhere } = options;
  const { app, cache, clock, holds, live, platform, session } = engine;
  const locale: Locale = engine.locale.key;
  const isSeen = options.isSeen ?? platform.life.isSeen;
  const store = createStore<AgentState>({ ...nothing, stopped: platform.tab.get(stoppedKey) !== null });
  const change = (some: Partial<AgentState>) => store.set({ ...store.get(), ...some });
  let life = new AbortController();
  const timers = new Map<string, AbortController>();

  let host: PageHost | null = null;
  let open: { readonly screen: ScreenInfo; readonly place: Place } | null = null;
  let view: OwnView | null = null;
  /** That of the document before. "The agent or the person ends it", so a reload does not end the link. */
  let before: OwnView | null = null;
  let isNarrow = false;
  let sent = '';
  let isReporting = false;
  let isOld = false;
  let lastEscape = Number.NEGATIVE_INFINITY;
  let marked = 0;
  let openedAt = 0;
  let intents = Promise.resolve();

  const call = (operation: string, input: object) => cache.call(operation, input, { background: true });

  function owner(): string | null {
    const now = session.get();
    // Whoever looks at a customer's app for support changes nothing there, a view of their own among it.
    if (now.state !== 'signed_in' || now.is_kept || now.person.view_as !== null) return null;
    return `${now.person.session_id} ${now.person.org_id ?? ''}`;
  }

  const stateOf = (screen: ScreenInfo, raw: Place['raw']): PageState => ({
    screen: screen.name,
    params: paramsOf(screen, raw),
    focused: isSeen() && !isNarrow,
    dirty: holds.has('dirty'),
  });

  /* Marks. */

  function drop(gone: (mark: HeldMark) => boolean): void {
    for (const mark of store.get().marks.filter(gone)) {
      timers.get(mark.key)?.abort();
      timers.delete(mark.key);
    }
    if (store.get().marks.some(gone)) change({ marks: store.get().marks.filter((mark) => !gone(mark)) });
  }
  const clear = () => drop(() => true);

  function draw(more: readonly HeldMark[], first: Box | null): void {
    const all = [...store.get().marks, ...more];
    const kept = new Set(all.slice(-marksOnScreen));
    drop((mark) => !kept.has(mark));
    change({ marks: [...kept] });
    for (const { key, mark } of more) {
      if (mark.seconds === undefined) continue;
      const timer = new AbortController();
      timers.set(key, timer);
      void clock.wait(mark.seconds * 1000, timer.signal).then(
        () => drop((one) => one.key === key),
        () => {},
      );
    }
    if (first !== null) host?.reveal(first);
  }

  /* The view. */

  function forget(): void {
    view = null;
    before = null;
    sent = '';
    live.setView(null);
    clear();
    change({ link: null, waiting: null });
  }

  function hear(link: AgentLink | null): void {
    if (link === null) clear();
    change(link === null ? { link, waiting: null } : { link });
  }

  /** One at a time, and the newest state last. True when the server knows this page as it is. */
  async function tell(): Promise<boolean> {
    const mine = owner();
    if (mine === null || open === null) {
      if (view !== null) forget();
      return true;
    }
    if (view !== null && view.owner !== mine) forget();
    if (before !== null && before.owner !== mine) before = null;
    // Nobody is told of a window that was narrow from its beginning.
    if (view === null && isNarrow) return true;
    const state = stateOf(open.screen, open.place.raw);
    const text = JSON.stringify(state);
    const { stopped } = store.get();
    let answer: Awaited<ReturnType<typeof call>>;
    const known = view ?? before;
    if (known === null)
      answer = await call('gui.view_register', { ...state, ...(stopped ? { stopped } : {}) });
    else if (view !== null && text === sent) return true;
    else answer = await call('gui.view_state_put', { view_id: known.id, ...state });
    if (life.signal.aborted) return true;
    if (answer.status === 'refused') {
      // A tab that slept for a minute is gone at the server. Nothing else is worth another try.
      if (answer.refusal.reason !== 'not_found' || known === null) return true;
      forget();
      return false;
    }
    if (answer.status !== 'ok' || !isRecord(answer.data) || !isRecord(answer.data.view)) return true;
    const { id, link, stopped: isStopped } = answer.data.view;
    // Somebody signed out, or into another organization, while the answer was on its way.
    if (typeof id !== 'string' || owner() !== mine) return false;
    view = { id, owner: mine };
    before = null;
    sent = text;
    live.setView(id);
    hear(readLink(link));
    if (store.get().stopped !== (isStopped === true)) await say(store.get().stopped);
    return text === JSON.stringify(stateOf(open.screen, open.place.raw));
  }

  function report(): void {
    isOld = true;
    if (isReporting) return;
    isReporting = true;
    void (async () => {
      while (isOld && !life.signal.aborted) {
        isOld = false;
        const isDone = await tell().catch(async () => {
          await clock.wait(tryAgainAfter, life.signal).catch(() => {});
          return false;
        });
        if (!isDone) isOld = true;
      }
      isReporting = false;
    })();
  }

  /** The person's Stop holds here at once, and at the server as soon as it hears of it. */
  async function say(stopped: boolean): Promise<void> {
    if (view !== null) await call(stopped ? 'gui.showing_stop' : 'gui.showing_resume', { view_id: view.id });
  }

  function setStopped(stopped: boolean): void {
    if (stopped) platform.tab.set(stoppedKey, 'true');
    else platform.tab.remove(stoppedKey);
    if (stopped) clear();
    change({ stopped, waiting: null });
    say(stopped).catch(() => {
      // Said again with the next state that gets through.
      sent = '';
      report();
    });
  }

  /* Intents. */

  const heldBy = (): HoldReason | null => {
    if (holds.has('typing')) return 'typing';
    if (holds.has('dialog') || overlaysOpen() > 0) return 'dialog';
    if (holds.has('dirty')) return 'dirty';
    if (holds.has('session')) return 'session';
    return null;
  };
  /** The page is read by an agent of any language, so why it did not move is said in words of the design. */
  const whyHeld: Record<HoldReason, string> = {
    typing: 'holding still: the person is typing',
    dialog: 'holding still: a dialog is open',
    dirty: 'holding still: the page holds unsaved edits',
    session: 'holding still: the person holds a browser session',
  };

  async function post(
    intent: Intent,
    answer: Word,
    result: Readonly<Record<string, unknown>>,
  ): Promise<boolean> {
    if (view === null) return false;
    const why = typeof result.why === 'string' ? { why: result.why.slice(0, longestWhy) } : {};
    const taken = await call('gui.view_result_post', {
      view_id: view.id,
      intent_id: intent.id,
      answer,
      result: { ...result, ...why },
    });
    return taken.status === 'ok' && isRecord(taken.data) && taken.data.taken === true;
  }

  const stateNow = () => (open === null ? {} : { state: stateOf(open.screen, open.place.raw) });
  const refuse = (intent: Intent, answer: Word, why: string) => post(intent, answer, { ...stateNow(), why });

  /** The person's page stays where it is, and the bar offers what the agent wanted. */
  function offer(reason: HoldReason, work: () => void): void {
    const go = () => {
      change({ waiting: null });
      work();
    };
    change({ waiting: { reason, go } });
  }
  /** The bar offers what the agent wanted, and the person lets it happen or does not. */
  async function wait(intent: Intent, reason: HoldReason, work: () => void): Promise<void> {
    if (await refuse(intent, 'held', whyHeld[reason])) offer(reason, work);
  }

  async function show(intent: Intent): Promise<void> {
    const { screen: name, params } = intent.body;
    const screen = screenOf(app, String(name));
    if (screen === undefined)
      return void (await refuse(intent, 'unsupported', `This page does not know the screen ${String(name)}`));
    const now = session.get();
    const role = now.state === 'signed_in' ? now.person.role : null;
    if (!screen.agent_may_show || screen.name === 'BrowserSession')
      return void (await refuse(intent, 'forbidden', `No agent may show ${screen.name}`));
    if (!roleReaches(app.server, role, screen.role))
      return void (await refuse(intent, 'forbidden', `${screen.name} needs the role ${screen.role}`));
    const given = isRecord(params) ? params : {};
    const raw = Object.fromEntries(Object.entries(given).map(([key, value]) => [key, String(value)]));
    const { params: read, wrong } = readParams(screen, raw);
    const unknown = Object.keys(raw).filter((key) => !screen.params.some((one) => one.name === key));
    const missing = screen.params.filter((one) => one.required === true && raw[one.name] === undefined);
    const faults = [...wrong, ...unknown, ...missing.map((one) => one.name)];
    if (faults.length > 0)
      return void (await refuse(intent, 'not_found', `Not known on ${screen.name}: ${faults.join(', ')}`));

    const address = addressOf(screen, read);
    const goThere = () => engine.go(address);
    const reason = heldBy();
    if (reason !== null) return wait(intent, reason, goThere);
    if (!(await post(intent, 'ok', { state: { ...stateOf(screen, raw) } }))) return;
    // The person may have begun to type while the answer was on its way: their page stays where it is.
    const since = heldBy();
    if (since !== null) offer(since, goThere);
    else {
      change({ waiting: null });
      engine.go(address, { by: 'agent' });
    }
  }

  /** Ends with the next piece that comes on the page, or after so long. */
  async function anchorsChange(longest: number): Promise<void> {
    const timer = new AbortController();
    const end = anchors.subscribe(() => timer.abort());
    await clock.wait(longest, timer.signal).catch(() => {});
    end();
  }

  async function mark(intent: Intent): Promise<void> {
    const asked = Array.isArray(intent.body.marks) ? intent.body.marks : [];
    marked += 1;
    const call = marked;
    const find = async () =>
      findMarks({
        asked,
        anchors,
        page: (await host?.measure()) ?? null,
        locale,
        nowhere,
        keyOf: (number) => `${call}-${number}`,
      });
    let found = await find();
    const until = clock.now().getTime() + waitsForAnchors;
    while (
      found.answers.some((one) => one.answer === 'not_found') &&
      clock.now().getTime() - openedAt < freshFor &&
      clock.now().getTime() < until
    ) {
      await anchorsChange(until - clock.now().getTime());
      found = await find();
    }
    const { answers, marks, first } = found;
    const path = pathOf(open);
    const drawNow = () => {
      if (pathOf(open) === path) draw(marks, first);
    };
    // To draw them may scroll the page, and that takes a field away from whoever types in it as `show` does.
    const reason = marks.length > 0 ? heldBy() : null;
    if (reason !== null) return wait(intent, reason, drawNow);
    const word =
      marks.length > 0
        ? 'ok'
        : answers.some((one) => one.answer === 'not_found')
          ? 'not_found'
          : 'unsupported';
    if (!(await post(intent, word, { ...stateNow(), marks: answers }))) return;
    const since = marks.length > 0 ? heldBy() : null;
    if (since !== null) offer(since, drawNow);
    else drawNow();
  }

  async function take(intent: Intent): Promise<void> {
    if (store.get().stopped)
      return void (await refuse(intent, 'stopped', 'The person pressed Stop showing in this tab'));
    if (isNarrow)
      return void (await refuse(
        intent,
        'unsupported',
        'The window is as narrow as a phone, and takes no part',
      ));
    switch (intent.kind) {
      case 'show':
        return show(intent);
      case 'mark':
        return mark(intent);
      case 'clear':
        if (await post(intent, 'ok', stateNow())) clear();
        return;
      case 'look': {
        if (open === null) return void (await refuse(intent, 'not_found', 'No view is open'));
        const content = await lookAt({
          server: app.server,
          anchors,
          page: (await host?.measure()) ?? null,
          screen: screenName(locale, open.screen.name as never),
          at: clock.now().toISOString(),
        });
        await post(intent, 'ok', { ...stateNow(), content });
        return;
      }
      default:
        await refuse(intent, 'unsupported', `This page does not know ${intent.kind}`);
    }
  }

  const ear: AgentEar = {
    intent(message) {
      if (view === null || !isRecord(message) || message.view_id !== view.id || !isRecord(message.intent))
        return;
      const { id, kind, body } = message.intent;
      if (typeof id !== 'string' || typeof kind !== 'string') return;
      const intent = { id, kind, body: isRecord(body) ? body : {} };
      // In the order they came: a mark belongs to the screen that was shown just before it.
      intents = intents.then(() => take(intent)).catch(() => {});
    },
    view(message) {
      if (view === null || !isRecord(message) || message.view_id !== view.id) return;
      hear(readLink(message.link));
    },
    viewGone() {
      forget();
      report();
    },
  };

  return {
    get: store.get,
    subscribe: store.subscribe,
    viewId: () => view?.id ?? null,
    show(screen, place) {
      const next =
        screen === null || !screen.registers_view || screen.name === 'BrowserSession'
          ? null
          : { screen, place };
      if (pathOf(next) !== pathOf(open)) {
        clear();
        change({ waiting: null });
        openedAt = clock.now().getTime();
      }
      open = next;
      report();
    },
    setNarrow(is) {
      if (is === isNarrow) return;
      isNarrow = is;
      if (is) {
        clear();
        change({ waiting: null });
      }
      report();
    },
    setLeaving(is) {
      const mine = view ?? before;
      if (is && mine !== null) platform.tab.set(viewKey, JSON.stringify(mine));
      else platform.tab.remove(viewKey);
    },
    report,
    setHost(next) {
      host = next;
    },
    host: () => host,
    stop: () => setStopped(true),
    resume: () => setStopped(false),
    async disconnect() {
      if (view === null) return null;
      const answer = await call('gui.link_remove', { view_id: view.id });
      if (answer.status === 'ok') hear(null);
      return answer.status === 'refused' ? answer.refusal : null;
    },
    clear,
    closeMark: (key) => drop((mark) => mark.key === key),
    goNow: () => store.get().waiting?.go(),
    escape() {
      const { link, stopped } = store.get();
      if (link === null || stopped) return;
      const now = clock.now().getTime();
      const isTwice = now - lastEscape <= twiceWithin;
      lastEscape = isTwice ? Number.NEGATIVE_INFINITY : now;
      if (isTwice) setStopped(true);
      else clear();
    },
    start() {
      life = new AbortController();
      before = readView(platform.tab.get(viewKey));
      platform.tab.remove(viewKey);
      const ends = [
        engine.listenAs(ear),
        holds.subscribe(report),
        session.subscribe(report),
        platform.life.onBack(report),
      ];
      report();
      return () => {
        life.abort();
        for (const end of ends) end();
        for (const timer of timers.values()) timer.abort();
        live.setView(null);
      };
    },
  };

  /** The record that is open is part of the page. A filter is not, and marks stay over it. */
  function pathOf(one: typeof open): string {
    return one === null ? '' : `${one.screen.name} ${one.place.address.split('?')[0]}`;
  }
}
