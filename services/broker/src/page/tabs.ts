/**
 * The tabs of one session, and the second wall around its allow-list: every request of every page, frame, pop-up
 * and worker stops here before it leaves (24 section 10, "The allow-list"). A tab, a frame and a worker are each
 * stopped at their birth, so none has made a request before it is watched.
 */
import type { Clock } from '@superseo/api-contract/primitives';
import { mayOpen, neverOpened, type RequestKind } from '@superseo/guardrails/browser';
import type { Protocol } from 'devtools-protocol';
import { BrowserGoneError, type Cdp, type CdpEvent, type CommandName, type ParamsOf } from '../chrome/cdp.ts';

export interface AddressList {
  readonly hosts: readonly string[];
  readonly platform_hosts: readonly string[];
}

export interface Tab {
  /** The id of its main frame too. */
  readonly target: string;
  readonly session: string;
  /** The sessions of the frames that another process draws, by the id of the frame. */
  readonly frames: Map<string, string>;
  /** The address that stands in it. */
  url: string;
  isLoading: boolean;
  /** Requests under way, with when each began. */
  readonly pending: Map<string, number>;
  /** When something last happened in it, by the clock of the machine. */
  stirredAt: number;
  /** Why the last page it was sent to was not opened. */
  blocked: string | null;
  /** It was opened by a page and has shown nothing yet. */
  isNew: boolean;
  /** The page waits for a file to be chosen. */
  wantsFiles: boolean;
}

export interface TabsOptions {
  readonly cdp: Cdp;
  readonly rules: AddressList;
  readonly pace: Clock;
  /** Another tab is in front now. */
  readonly onFront: (tab: Tab) => void;
  /** A page, a pop-up or a redirect was stopped. */
  readonly onBlocked: (address: string, reason: string, kind: RequestKind) => void;
  readonly onEvent: (event: CdpEvent, tab: Tab) => void;
  readonly onError: (error: unknown) => void;
}

const tabsMost = 10;
/** A request that is still open after so long is one that is meant to stay open. */
const staysOpenAfterMs = 4_000;
const quietMs = 400;

export function createTabs(options: TabsOptions) {
  const { cdp, rules, pace, onFront, onBlocked, onEvent, onError } = options;
  const tabs: Tab[] = [];
  const bySession = new Map<string, Tab>();
  const now = () => pace.now().getTime();
  let front: Tab | null = null;
  let isAsked = false;
  /** Set while a released press is under way: the first question that the page asks of it, and no other. */
  let expected: { readonly tab: Tab; text: string | null } | null = null;

  /** What nobody waits for. A page that went away meanwhile is no fault. */
  const aside = <Name extends CommandName>(method: Name, params: ParamsOf<Name>, session: string | null) =>
    cdp.send(method, params, session).catch((error: unknown) => {
      if (!(error instanceof BrowserGoneError) && isAsked) onError(error);
    });

  function bringForward(tab: Tab): void {
    if (front === tab) return;
    front = tab;
    void cdp.send('Page.bringToFront', undefined, tab.session).catch(() => {});
    onFront(tab);
  }

  const attachToAll = {
    autoAttach: true,
    waitForDebuggerOnStart: true,
    flatten: true,
  } as const;

  /** The commands go out in one breath, and the page runs only behind them. */
  function watch(session: string, type: string): void {
    const quietly = <Name extends CommandName>(method: Name, params: ParamsOf<Name>) =>
      void cdp.send(method, params, session).catch(() => {});
    quietly('Fetch.enable', { patterns: [{ urlPattern: '*' }], handleAuthRequests: true });
    if (type === 'page' || type === 'iframe') {
      quietly('Page.enable', {});
      quietly('Page.setInterceptFileChooserDialog', { enabled: true });
      quietly('Network.enable', {});
      quietly('Network.setBypassServiceWorker', { bypass: true });
      quietly('Accessibility.enable', undefined);
    }
    quietly('Target.setAutoAttach', attachToAll);
    if (type === 'page') {
      // Suppress blocking native OS passkey sheets inside headless Linux browsers so sites fall back
      // immediately to password + authenticator verification flows when configured in the vault.
      void cdp
        .send('WebAuthn.enable', { enableUI: false }, session)
        .then(() =>
          cdp.send(
            'WebAuthn.addVirtualAuthenticator',
            {
              options: {
                protocol: 'ctap2',
                transport: 'usb',
                hasResidentKey: false,
                hasUserVerification: false,
                automaticPresenceSimulation: true,
              },
            },
            session,
          ),
        )
        .catch(() => {})
        .finally(() => {
          quietly('Runtime.runIfWaitingForDebugger', undefined);
        });
      return;
    }
    quietly('Runtime.runIfWaitingForDebugger', undefined);
  }

  function attached({ sessionId, targetInfo }: Protocol.Target.AttachedToTargetEvent, from: string | null) {
    const { type, targetId } = targetInfo;
    if (type === 'page') {
      // Parts of its own window, such as the list below the address, are pages to the browser and no tab. The policy
      // lets no tab open such an address.
      if (/^(?:chrome|chrome-untrusted|devtools):/.test(targetInfo.url)) {
        void aside('Runtime.runIfWaitingForDebugger', undefined, sessionId);
        return;
      }
      if (tabs.some(({ target }) => target === targetId)) {
        void aside('Runtime.runIfWaitingForDebugger', undefined, sessionId);
        return;
      }
      const tab: Tab = {
        target: targetId,
        session: sessionId,
        frames: new Map(),
        url: targetInfo.url,
        isLoading: false,
        pending: new Map(),
        stirredAt: now(),
        blocked: null,
        isNew: tabs.length > 0,
        wantsFiles: false,
      };
      bySession.set(sessionId, tab);
      if (tabs.length >= tabsMost) {
        void aside('Target.closeTarget', { targetId }, null);
        return;
      }
      tabs.push(tab);
      watch(sessionId, type);
      if (front === null) bringForward(tab);
      return;
    }
    const parent = from === null ? undefined : bySession.get(from);
    if (parent !== undefined) {
      bySession.set(sessionId, parent);
      if (type === 'iframe') parent.frames.set(targetId, sessionId);
    }
    watch(sessionId, type);
  }

  function gone(session: string): void {
    const tab = bySession.get(session);
    bySession.delete(session);
    if (tab === undefined) return;
    for (const [frame, its] of tab.frames) if (its === session) tab.frames.delete(frame);
    if (tab.session !== session) return;
    const at = tabs.indexOf(tab);
    if (at >= 0) tabs.splice(at, 1);
    if (front !== tab) return;
    front = null;
    const next = tabs[Math.max(0, at - 1)] ?? tabs[0];
    if (next !== undefined) bringForward(next);
  }

  /** What the request is, when it opens a page. Null: a part of a page. */
  function kindOf(
    { resourceType, frameId, redirectedRequestId }: Protocol.Fetch.RequestPausedEvent,
    tab: Tab,
  ): RequestKind | null {
    if (resourceType !== 'Document') return null;
    if (frameId !== tab.target) return 'frame';
    if (tab.isNew) return 'popup';
    return redirectedRequestId === undefined ? 'navigation' : 'redirect';
  }

  function paused(event: Protocol.Fetch.RequestPausedEvent, session: string, tab: Tab | undefined): void {
    const { requestId, request } = event;
    const goOn = () => void aside('Fetch.continueRequest', { requestId }, session);
    if (/^(?:data|blob|about):/.test(request.url) && event.resourceType !== 'Document') {
      goOn();
      return;
    }
    const kind = tab === undefined ? null : kindOf(event, tab);
    const may =
      kind === null
        ? neverOpened(request.url.replace(/^ws/, 'http'), rules.platform_hosts)
        : mayOpen(request.url, rules, kind);
    if (may.ok) {
      goOn();
      return;
    }
    // Aborted: what stands in the tab goes on standing there.
    void aside('Fetch.failRequest', { requestId, errorReason: 'Aborted' }, session);
    if (tab === undefined || kind === null) return;
    onBlocked(request.url, may.reason, kind);
    if (kind === 'frame') return;
    tab.blocked = may.reason;
    if (kind === 'popup') void aside('Target.closeTarget', { targetId: tab.target }, null);
  }

  /** The browser's own policy looks at an address before this program does, and shows an error page. */
  function policyStopped(address: string, tab: Tab): void {
    const may = mayOpen(address, rules, tab.isNew ? 'popup' : 'navigation');
    if (may.ok) return;
    onBlocked(address, may.reason, tab.isNew ? 'popup' : 'navigation');
    tab.blocked = may.reason;
    if (tab.isNew) void aside('Target.closeTarget', { targetId: tab.target }, null);
  }

  cdp.on((event) => {
    const { sessionId } = event;
    if (event.method === 'Target.attachedToTarget') {
      attached(event.params, sessionId);
      return;
    }
    if (event.method === 'Target.detachedFromTarget') {
      gone(event.params.sessionId);
      return;
    }
    if (sessionId === null) return;
    const tab = bySession.get(sessionId);
    if (event.method === 'Fetch.requestPaused') {
      paused(event.params, sessionId, tab);
      if (tab !== undefined) tab.stirredAt = now();
      return;
    }
    if (event.method === 'Fetch.authRequired') {
      const answer = { response: 'CancelAuth' } as const;
      const { requestId } = event.params;
      void aside('Fetch.continueWithAuth', { requestId, authChallengeResponse: answer }, sessionId);
      return;
    }
    if (tab === undefined) return;
    switch (event.method) {
      case 'Page.frameNavigated':
        if (event.params.frame.id === tab.target) {
          tab.url = event.params.frame.url + (event.params.frame.urlFragment ?? '');
          tab.pending.clear();
          const { unreachableUrl } = event.params.frame;
          if (unreachableUrl !== undefined) policyStopped(unreachableUrl, tab);
          // A pop-up that opened a page it may open is what a person would have in front of them.
          if (tab.isNew && /^https?:/.test(tab.url)) {
            tab.isNew = false;
            bringForward(tab);
          }
        }
        tab.stirredAt = now();
        break;
      case 'Page.navigatedWithinDocument':
        if (event.params.frameId === tab.target) tab.url = event.params.url;
        tab.stirredAt = now();
        break;
      case 'Page.frameStartedLoading':
        if (event.params.frameId === tab.target) tab.isLoading = true;
        tab.stirredAt = now();
        break;
      case 'Page.frameStoppedLoading':
        if (event.params.frameId === tab.target) tab.isLoading = false;
        tab.stirredAt = now();
        break;
      case 'Page.javascriptDialogOpening': {
        // Nobody sees it, and nobody was asked: a question of the page is answered with no. The one that a released
        // press brings up, "Send it?", is a part of that press, and was released with it.
        const { type, message } = event.params;
        const isOfPress = type === 'confirm' && expected?.tab === tab && expected.text === null;
        if (isOfPress && expected !== null) expected.text = message;
        const accept = isOfPress || type === 'alert' || type === 'beforeunload';
        void aside('Page.handleJavaScriptDialog', { accept }, sessionId);
        break;
      }
      case 'Page.fileChooserOpened':
        tab.wantsFiles = true;
        break;
      case 'Network.requestWillBeSent':
        if (!/^(?:data|blob):/.test(event.params.request.url)) {
          tab.pending.set(event.params.requestId, now());
          tab.stirredAt = now();
        }
        break;
      case 'Network.loadingFinished':
      case 'Network.loadingFailed':
        tab.pending.delete(event.params.requestId);
        tab.stirredAt = now();
        break;
    }
    onEvent(event, tab);
  });

  return {
    /** Watches the tab that is there and every one that comes. */
    async start(): Promise<void> {
      await cdp.send('Browser.setDownloadBehavior', { behavior: 'deny' }, null);
      await cdp.send('Target.setDiscoverTargets', { discover: true }, null);
      await cdp.send('Target.setAutoAttach', attachToAll, null);
      isAsked = true;
      for (let turn = 0; front === null && turn < 400; turn += 1) await pace.wait(25);
      if (front === null) throw new Error('The browser opened no window');
    },

    get front(): Tab {
      if (front === null) throw new BrowserGoneError();
      return front;
    },
    get count(): number {
      return Math.max(1, tabs.length);
    },
    /**
     * Does `press`, a released one, and says yes to the question that it brings up on this page. The answer is the
     * text of that question, or null. Every other question gets its no.
     */
    async confirming(press: () => Promise<void>): Promise<string | null> {
      if (front === null) throw new BrowserGoneError();
      const mine = { tab: front, text: null as string | null };
      expected = mine;
      try {
        await press();
        return mine.text;
      } finally {
        if (expected === mine) expected = null;
      }
    },
    /** Closes every tab but the one in front. */
    async closeOthers(): Promise<void> {
      const others = tabs.filter((tab) => tab !== front);
      await Promise.all(others.map(({ target }) => aside('Target.closeTarget', { targetId: target }, null)));
    },
    /** The tab with this number, from 1. */
    change(number: number): boolean {
      const tab = tabs[number - 1];
      if (tab === undefined) return false;
      bringForward(tab);
      return true;
    },

    /**
     * Waits until the page in front has settled: it is loaded, nothing is on its way and nothing has moved for a
     * moment. A page that never does is taken as it stands when the time is over.
     */
    async settle(mostMs = 15_000, signal?: AbortSignal): Promise<void> {
      const from = now();
      await pace.wait(120, signal);
      while (now() - from < mostMs) {
        const tab = front;
        if (tab === null) throw new BrowserGoneError();
        for (const [id, since] of tab.pending) if (now() - since > staysOpenAfterMs) tab.pending.delete(id);
        if (!tab.isLoading && tab.pending.size === 0 && now() - tab.stirredAt >= quietMs) return;
        await pace.wait(50, signal);
      }
    },
  };
}
export type Tabs = ReturnType<typeof createTabs>;
