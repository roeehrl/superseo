/**
 * System-wide Companion Chat UI: persistent panel (docked column on wide desktop, floating rail on tablet/desktop,
 * half/full bottom sheet on phone) plus the header launcher button.
 *
 * Rendered inside `<Chrome>` so its controls never pollute the page's `AnchorRegistry`.
 */
import { screenName, type Translator } from '@superseo/i18n';
import type { DataOf } from '@superseo/screens/define';
import {
  AgentBadge,
  type AnchorRegistry,
  Avatar,
  Button,
  Chip,
  Icon,
  IconButton,
  Link,
  List,
  ListRow,
  Mono,
  Note,
  overlaysOpen,
  Panel,
  Prose,
  Row,
  Stack,
  Strong,
  Tag,
  Text,
  Textarea,
  useInsets,
  useTheme,
} from '@superseo/ui';
import {
  type ComponentRef,
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { PanResponder, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { ActAnswer, ActButton, isHidden } from '../answer/index.ts';
import { useReadOperation, useReadPagesOperation } from '../data/read.ts';
import { useActOperation } from '../data/use-act.ts';
import { addressOf } from '../define/address.ts';
import { type ScreenInfo, screenOf } from '../define/app.ts';
import { useEngine } from '../define/engine.ts';
import { usePlace } from '../define/place.tsx';
import { useStore } from '../define/store.ts';
import { useChatAnswer } from '../live/chat-stream.ts';
import { useMainRead } from '../shell/reads.ts';
import { onWindow } from '../shell/window.ts';
import { useFrameWords } from '../shell/words.ts';
import { snapshotCompanionContext } from './context-snapshot.ts';
import { MarkdownProse } from './markdown.tsx';
import { useCompanionPageOpen } from './presence.ts';
import {
  clearCompanionFocus,
  markCompanionUnread,
  minimizeCompanion,
  rememberCompanionProduct,
  scopeKeyOf,
  setCompanionDocked,
  setCompanionDraft,
  setCompanionHistoryOpen,
  setCompanionOpen,
  setCompanionScopeOverride,
  setCompanionThread,
  startNewCompanionChat,
  toggleCompanion,
  useCompanionState,
} from './store.ts';

type Thread = DataOf<'main', 'chat.thread_get'>;
type ThreadRow = DataOf<'main', 'chat.thread_list'>['items'][number];
type Run = Thread['runs'][number];
type Message = Thread['messages'][number];

const companionEvents = [
  'chat.*',
  'run.*',
  'pause.*',
  'budget.*',
  'plan_item.*',
  'product.*',
  'fact.*',
  'draft.*',
  'campaign.*',
  'task.*',
  'decision.*',
  'standing.*',
] as const;

const isWriting = ({ state }: Pick<Run, 'state'>): boolean => state === 'queued' || state === 'running';

const effectLooks = { READ: 'plain', WRITE: 'shallows', DANGER: 'ink' } as const;

const CompanionEnabledContext = createContext(false);

/** Provides keyboard shortcuts (`⌘J`/`Ctrl+J` to toggle, `Escape` to minimize floating/full sheet). */
export function CompanionProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const { width } = useTheme();
  const state = useCompanionState();
  const pageOpen = useCompanionPageOpen();

  useEffect(() => {
    if (!enabled || pageOpen) return;
    return onWindow('keydown', (event) => {
      const key = event.key.toLowerCase();
      if ((event.metaKey || event.ctrlKey) && key === 'j' && !event.altKey && !event.shiftKey) {
        event.preventDefault();
        toggleCompanion(width === 'phone');
        return;
      }
      if (
        event.key === 'Escape' &&
        !event.defaultPrevented &&
        !event.repeat &&
        state.open !== 'closed' &&
        !(width === 'wide' && state.docked) &&
        overlaysOpen() === 0
      ) {
        event.preventDefault();
        minimizeCompanion();
      }
    });
  }, [enabled, pageOpen, state.open, state.docked, width]);

  return <CompanionEnabledContext value={enabled}>{children}</CompanionEnabledContext>;
}

/** True when the desktop Companion panel is actively docked beside the page. */
export function useCompanionDockedOpen(): boolean {
  const enabled = useContext(CompanionEnabledContext);
  const pageOpen = useCompanionPageOpen();
  const { width } = useTheme();
  const state = useCompanionState();
  return enabled && !pageOpen && width === 'wide' && state.open !== 'closed' && state.docked;
}

/** Launcher button placed in `TopBar`, `BareFrame` step banner, and `PhoneShell`. */
export function CompanionButton({ compact }: { compact?: boolean }) {
  const enabled = useContext(CompanionEnabledContext);
  const pageOpen = useCompanionPageOpen();
  if (!enabled || pageOpen) return null;
  return <CompanionButtonInner {...(compact === undefined ? {} : { compact })} />;
}

function CompanionButtonInner({ compact }: { compact?: boolean }) {
  const { colors, width } = useTheme();
  const { t } = useFrameWords();
  const state = useCompanionState();
  const isPhone = compact ?? width === 'phone';
  const asked = useMainRead(
    'chat.thread_list',
    { opened_by: 'agent', whose: 'mine', limit: 20 },
    { events: ['chat.*'] },
  );

  const waiting =
    asked.state === 'ready' ? asked.data.items.filter((row) => row.answered_at === null).length : 0;
  const isOpen = state.open !== 'closed';
  const badgeText =
    waiting > 0
      ? t('shell.companion.waiting', { count: waiting })
      : state.unread
        ? t('shell.companion.answer_ready')
        : null;
  const a11y =
    badgeText === null
      ? t('shell.companion.open_label')
      : `${t('shell.companion.open_label')} · ${badgeText}`;

  if (isPhone) {
    return (
      <View style={{ position: 'relative' }}>
        <IconButton
          icon="spark"
          label={a11y}
          kind={isOpen ? 'ink' : 'ghost'}
          anchor="companion-launcher"
          onPress={() => toggleCompanion(true)}
        />
        {waiting > 0 || state.unread ? (
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              top: 6,
              end: 6,
              width: 8,
              height: 8,
              borderRadius: 4,
              backgroundColor: colors.magenta,
            }}
          />
        ) : null}
      </View>
    );
  }
  return (
    <Row gap={4}>
      <Button
        label={
          waiting > 0
            ? `${t('shell.companion.open')} (${waiting})`
            : state.unread
              ? `${t('shell.companion.open')} ·`
              : t('shell.companion.open')
        }
        name={a11y}
        icon="spark"
        size="small"
        kind={isOpen ? 'ink' : 'plain'}
        anchor="companion-launcher"
        onPress={() => toggleCompanion(false)}
      />
    </Row>
  );
}

function starterPrompts(screenName: string | null, anchorKind: string | null, t: Translator): string[] {
  if (anchorKind === 'plan_item') {
    return [
      t('shell.companion.prompt.item.1'),
      t('shell.companion.prompt.item.2'),
      t('shell.companion.prompt.item.3'),
    ];
  }
  if (screenName === 'Onboard4Plan' || screenName === 'ProductPlan') {
    return [
      t('shell.companion.prompt.plan.1'),
      t('shell.companion.prompt.plan.2'),
      t('shell.companion.prompt.plan.3'),
    ];
  }
  if (screenName === 'Onboard3Profile' || screenName === 'ProductProfile') {
    return [t('shell.companion.prompt.profile.1'), t('shell.companion.prompt.profile.2')];
  }
  if (screenName === 'Draft' || screenName === 'Brief') {
    return [t('shell.companion.prompt.draft.1'), t('shell.companion.prompt.draft.2')];
  }
  return [
    t('shell.companion.prompt.default.1'),
    t('shell.companion.prompt.default.2'),
    t('shell.companion.prompt.default.3'),
  ];
}

function LiveAnswerText({ runId }: { runId: string }) {
  const answer = useChatAnswer(runId);
  if (answer.text === '') return null;
  return (
    <View testID={`companion-stream-${runId}`}>
      <MarkdownProse>{answer.text}</MarkdownProse>
    </View>
  );
}

function ChangedPill({
  change,
  productKey,
  onConfirmFact,
  confirmAct,
}: {
  change: Run['changed'][number];
  productKey: string | null;
  onConfirmFact: (factId: string) => void;
  confirmAct: ReturnType<typeof useActOperation>;
}) {
  const { app } = useEngine();
  const { t } = useFrameWords();
  const { operation, record } = change;
  const { kind, id, name } = record;
  const label = name ?? operation;

  const href = useMemo(() => {
    const goTo = (screen: string, params: Record<string, string>) => {
      const target = screenOf(app, screen);
      return target === undefined ? undefined : addressOf(target, params);
    };
    if (kind === 'draft') return goTo('Draft', { draft: id });
    if (kind === 'plan_item' && productKey !== null)
      return goTo('ProductPlan', { product: productKey, item: id });
    if (kind === 'standing_approval') return goTo('StandingApprovalDetail', { standing: id });
    if (kind === 'run') return goTo('RunDetail', { run: id });
    if ((kind === 'fact' || kind === 'never_say' || kind === 'product') && productKey !== null) {
      return goTo('ProductProfile', { product: productKey });
    }
    return undefined;
  }, [app, kind, id, productKey]);

  if (kind === 'fact' && operation === 'fact.propose') {
    return (
      <Panel look="well" gap={8} anchor={`companion-changed-${id}`}>
        <Text size="small" weight={600}>
          {label}
        </Text>
        <Row gap={8} wrap>
          <ActButton
            act={confirmAct}
            input={{ fact_id: id }}
            label={t('shell.companion.confirm_fact')}
            size="small"
            icon="check"
            elsewhere
          />
          {href === undefined ? null : (
            <Link size="small" href={href}>
              {t('shell.companion.open_record')}
            </Link>
          )}
        </Row>
      </Panel>
    );
  }
  return (
    <Row gap={6} wrap align="center">
      <Tag>{operation}</Tag>
      <Text size="small">{label}</Text>
      {href === undefined ? null : (
        <Link size="small" href={href} onPress={() => onConfirmFact('')}>
          {t('shell.companion.open_record')}
        </Link>
      )}
    </Row>
  );
}

function RunSummary({
  run,
  productKey,
  confirmAct,
}: {
  run: Run;
  productKey: string | null;
  confirmAct: ReturnType<typeof useActOperation>;
}) {
  const { app, words } = useEngine();
  const { t } = useFrameWords();
  const [expanded, setExpanded] = useState(false);
  const writing = isWriting(run);
  const runDetail = screenOf(app, 'RunDetail');
  const traceHref = runDetail === undefined ? undefined : addressOf(runDetail, { run: run.id });
  const didSteps = isHidden(run.did) ? null : run.did;
  const stepCount = didSteps?.length ?? 0;
  return (
    <Stack gap={6}>
      {writing ? (
        <Note
          state="sea"
          title={
            run.now !== null
              ? t('shell.companion.running_now', { step: run.now.name })
              : t('shell.companion.running')
          }
        />
      ) : run.state === 'failed' ? (
        <Note state="foul" title={t('shell.companion.failed')}>
          {run.state_reason === null ? null : <Text size="small">{run.state_reason}</Text>}
        </Note>
      ) : run.state === 'stopped' || run.state === 'stopped_budget' ? (
        <Note state="watch" title={t('shell.companion.stopped')}>
          {run.state_reason === null ? null : <Text size="small">{run.state_reason}</Text>}
        </Note>
      ) : null}
      {writing ? <LiveAnswerText runId={run.id} /> : null}
      {didSteps !== null && stepCount > 0 ? (
        <Stack gap={4}>
          <Row gap={8} align="center" wrap>
            <Pressable
              accessibilityRole="button"
              onPress={() => setExpanded((prev) => !prev)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
            >
              <Icon name={expanded ? 'up' : 'down'} size={14} />
              <Text size="tiny" tone="dim">
                {t('shell.companion.did_toggle', { count: stepCount })}
              </Text>
            </Pressable>
            <Mono size="tiny" tone="faint">
              {words.format.money(run.cost_with_subagents_micros)}
            </Mono>
            {traceHref === undefined ? null : (
              <Link size="small" href={traceHref}>
                {t('shell.companion.open_run')}
              </Link>
            )}
          </Row>
          {expanded ? (
            <Panel look="well" gap={8}>
              {didSteps.map((step) => (
                <Row key={step.seq} gap={6} wrap align="center">
                  <Mono size="tiny">{step.operation}</Mono>
                  {step.effect === null ? null : <Tag look={effectLooks[step.effect]}>{step.effect}</Tag>}
                  {step.line === null ? null : (
                    <Text size="tiny" tone="dim">
                      {step.line}
                    </Text>
                  )}
                </Row>
              ))}
            </Panel>
          ) : null}
        </Stack>
      ) : null}
      {run.changed.length > 0 ? (
        <Stack gap={4}>
          <Text size="tiny" tone="faint">
            {t('shell.companion.changed')}
          </Text>
          {run.changed.map((change) => (
            <ChangedPill
              key={`${change.operation}-${change.record.id}`}
              change={change}
              productKey={productKey}
              onConfirmFact={() => {}}
              confirmAct={confirmAct}
            />
          ))}
        </Stack>
      ) : null}
    </Stack>
  );
}

interface CompanionSurfaceProps {
  readonly screen: ScreenInfo | null;
  readonly product: { readonly id: string; readonly key: string; readonly name: string } | null;
  readonly pageRegistry: AnchorRegistry | null;
  readonly viewId: string | null;
}

export function CompanionSurface(props: CompanionSurfaceProps) {
  const enabled = useContext(CompanionEnabledContext);
  const pageOpen = useCompanionPageOpen();
  if (!enabled || pageOpen) return null;
  return <CompanionSurfaceInner {...props} />;
}

function CompanionSurfaceInner({ screen, product, pageRegistry, viewId }: CompanionSurfaceProps) {
  const enabled = true;
  const pageOpen = false;
  const engine = useEngine();
  const { app } = engine;
  const { colors, width } = useTheme();
  const insets = useInsets();
  const { height: windowHeight } = useWindowDimensions();
  const { t, locale } = useFrameWords();
  const { address } = usePlace();
  const title = useStore(engine.title);
  const state = useCompanionState();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);

  const isPhone = width === 'phone';
  const isDocked = width === 'wide' && state.docked;
  const pathOnly = address.split('?')[0] ?? address;
  const lastPathRef = useRef(pathOnly);
  useEffect(() => {
    if (lastPathRef.current !== pathOnly) {
      lastPathRef.current = pathOnly;
      clearCompanionFocus();
    }
  }, [pathOnly]);
  useEffect(() => {
    if (product !== null) rememberCompanionProduct(product);
  }, [product]);
  const rememberedProduct =
    product ??
    (state.lastActiveProductId !== null ? (state.knownProducts[state.lastActiveProductId] ?? null) : null);
  const carriedProduct =
    product === null &&
    state.scopeOverride !== 'org' &&
    state.lastActiveProductId !== null &&
    state.threadByScope[scopeKeyOf(state.lastActiveProductId)] !== undefined
      ? (state.knownProducts[state.lastActiveProductId] ?? null)
      : null;
  const effectiveProduct = state.scopeOverride === 'org' ? null : (product ?? carriedProduct);
  const effectiveProductId = effectiveProduct?.id ?? null;
  const scopeKey = scopeKeyOf(effectiveProductId);
  const activeThreadId = state.threadByScope[scopeKey] ?? null;
  const draft = state.draftByScope[scopeKey] ?? '';

  const [runRecords, setRunRecords] = useState<readonly { readonly kind: 'run'; readonly id: string }[]>([]);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const threadRead = useReadOperation(
    'chat.thread_get',
    enabled && !pageOpen && state.open !== 'closed' && activeThreadId !== null
      ? { thread_id: activeThreadId }
      : null,
    { events: companionEvents, records: runRecords },
  );
  const thread = threadRead.state === 'ready' ? (threadRead.data as Thread) : null;

  const recentRead = useReadPagesOperation(
    'chat.thread_list',
    enabled && !pageOpen && state.open !== 'closed' && state.historyOpen
      ? {
          ...(effectiveProductId === null ? {} : { product_id: effectiveProductId }),
          limit: 20,
        }
      : null,
    { events: ['chat.*'] },
  );
  const recentThreads = recentRead.items as readonly ThreadRow[];

  const runningRun = thread?.runs.findLast(isWriting) ?? null;
  const runningIds = runningRun === null ? '' : runningRun.id;
  useEffect(() => {
    setRunRecords(runningIds === '' ? [] : [{ kind: 'run', id: runningIds }]);
  }, [runningIds]);

  const wasBusyRef = useRef(false);
  useEffect(() => {
    const busyNow = runningRun !== null;
    if (wasBusyRef.current && !busyNow && state.open === 'closed') {
      markCompanionUnread();
    }
    wasBusyRef.current = busyNow;
  }, [runningRun, state.open]);

  // Refresh the underlying screen automatically when a thread run finishes mutating records.
  const lastDoneIdRef = useRef<string | null>(null);
  const latestDone = thread?.runs.findLast((r) => !isWriting(r)) ?? null;
  useEffect(() => {
    if (latestDone === null || latestDone.id === lastDoneIdRef.current) return;
    if (lastDoneIdRef.current !== null && latestDone.changed.length > 0) {
      engine.cache.refresh();
    }
    lastDoneIdRef.current = latestDone.id;
  }, [latestDone, engine.cache]);

  const stopAct = useActOperation('run.stop', { refresh: ['chat.thread_get', 'chat.thread_list'] } as never);
  const confirmAct = useActOperation('fact.confirm', { refresh: ['chat.thread_get', 'fact.list'] } as never);

  const handle = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderRelease: (_, g) => {
          if (g.dy < -48) setCompanionOpen('full');
          else if (g.dy > 48) {
            setCompanionOpen(state.open === 'full' ? 'half' : 'closed');
          } else if (Math.abs(g.dy) < 6) {
            setCompanionOpen(state.open === 'full' ? 'half' : 'full');
          }
        },
      }),
    [state.open],
  );

  // Scroll to bottom when new messages arrive.
  const messageCount = thread?.messages.length ?? 0;
  useEffect(() => {
    void messageCount;
    void runningIds;
    if (state.open !== 'closed' && !state.historyOpen) {
      scrollRef.current?.scrollToEnd({ animated: false });
    }
  }, [messageCount, runningIds, state.open, state.historyOpen]);

  if (!enabled || pageOpen || state.open === 'closed') return null;

  const agentName =
    thread?.agent.name ??
    (effectiveProduct !== null ? `${effectiveProduct.name} supervisor` : 'Orchestrator');
  const screenLabel = screen !== null ? screenName(locale, screen.name as never) : title || 'SuperSEO';
  const contextLine = product !== null ? `${screenLabel} · ${product.name}` : screenLabel;
  const focused = state.focusedAnchor;
  const prompts = starterPrompts(screen?.name ?? null, focused?.kind ?? null, t);

  const chatsScreen = screenOf(app, 'Chats');
  const fullChatHref =
    chatsScreen === undefined
      ? undefined
      : addressOf(chatsScreen, activeThreadId === null ? {} : { thread: activeThreadId });

  async function sendText(rawText: string): Promise<void> {
    const body = rawText.trim();
    if (body === '' || sending || runningRun !== null) return;
    setSending(true);
    setSendError(null);
    try {
      let threadId = activeThreadId;
      if (threadId === null) {
        const opened = await engine.cache.call('chat.thread_open', {
          ...(effectiveProductId === null
            ? { agent_type: 'orchestrator' }
            : { product_id: effectiveProductId }),
          ...(focused === null ? {} : { anchor: { kind: focused.kind, id: focused.id } }),
        });
        if (opened.status !== 'ok') {
          setSendError(
            opened.status === 'refused'
              ? (opened.refusal.next?.text ?? opened.refusal.reason)
              : t('shell.companion.failed'),
          );
          return;
        }
        threadId = (opened.data as DataOf<'main', 'chat.thread_open'>).thread_id;
        setCompanionThread(scopeKey, threadId);
      }
      const context = snapshotCompanionContext({
        screen,
        address,
        title,
        productId: effectiveProductId,
        anchor: focused,
        viewId,
        pageRegistry,
      });
      const sent = await engine.cache.call('chat.send', { thread_id: threadId, body, context });
      if (sent.status !== 'ok') {
        setSendError(
          sent.status === 'refused'
            ? (sent.refusal.next?.text ?? sent.refusal.reason)
            : t('shell.companion.failed'),
        );
        return;
      }
      setCompanionDraft(scopeKey, '');
      engine.cache.refresh();
    } catch {
      setSendError(t('shell.companion.failed'));
    } finally {
      setSending(false);
    }
  }

  const turns = (thread?.messages ?? []).map((message: Message) => {
    const run = thread?.runs.find((one) => one.id === message.run_id) ?? null;
    const answeredBy = thread?.messages.find(
      (one) => one.author === 'agent' && one.run_id !== null && one.run_id === message.run_id,
    );
    const showRun = run !== null && (answeredBy === undefined || answeredBy.id === message.id);
    return { message, run: showRun ? run : null };
  });

  const panelBody = (
    <View
      testID="companion-surface"
      accessibilityLabel={t('shell.companion.name')}
      style={{
        flex: 1,
        minHeight: 0,
        backgroundColor: colors.paper,
      }}
    >
      {/* Head */}
      <View
        style={{
          borderBottomWidth: 1,
          borderColor: colors.line,
          backgroundColor: colors.chart,
          paddingHorizontal: 12,
          paddingTop: isPhone ? 8 : 12,
          paddingBottom: 12,
          gap: 8,
        }}
      >
        {isPhone ? (
          <View
            {...handle.panHandlers}
            testID="companion-handle"
            style={{ alignItems: 'center', paddingVertical: 4 }}
          >
            <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: colors.line }} />
          </View>
        ) : null}
        <Row gap={8} align="center">
          <AgentBadge name={agentName} size="small" beside live={runningRun !== null} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              state.historyOpen ? t('shell.companion.back_to_chat') : t('shell.companion.threads')
            }
            onPress={() => setCompanionHistoryOpen(!state.historyOpen)}
            style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 4 }}
          >
            <Text weight={600} lines={1}>
              {t('shell.companion.name')}
            </Text>
            <Icon name={state.historyOpen ? 'up' : 'down'} size={14} />
          </Pressable>
          <IconButton
            icon="plus"
            label={t('shell.companion.new_chat')}
            anchor="companion-new"
            onPress={() => startNewCompanionChat(scopeKey, product === null)}
          />
          {isPhone || width !== 'wide' ? null : (
            <IconButton
              icon={state.docked ? 'expand' : 'layers'}
              label={t(state.docked ? 'shell.companion.float' : 'shell.companion.dock')}
              anchor="companion-dock-toggle"
              onPress={() => setCompanionDocked(!state.docked)}
            />
          )}
          {fullChatHref === undefined ? null : (
            <IconButton
              icon="open"
              label={t('shell.companion.open_full')}
              anchor="companion-open-full"
              href={fullChatHref}
              onPress={() => minimizeCompanion()}
            />
          )}
          <IconButton
            icon={isPhone ? 'down' : 'x'}
            label={t('shell.companion.minimize')}
            anchor="companion-minimize"
            onPress={minimizeCompanion}
          />
        </Row>
        <Row gap={8} justify="spread" align="center">
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text size="tiny" tone="dim" lines={1} anchor="companion-context">
              {t('shell.companion.in_context', { where: contextLine })}
            </Text>
          </View>
          {product === null && carriedProduct !== null ? (
            <View style={{ flexShrink: 0 }}>
              <Button
                label={t('shell.companion.switch_orchestrator')}
                size="small"
                kind="plain"
                anchor="companion-switch-orchestrator"
                onPress={() => setCompanionScopeOverride('org')}
              />
            </View>
          ) : null}
        </Row>
        {focused === null ? null : (
          <Row gap={6} align="center">
            <View style={{ flex: 1, minWidth: 0 }}>
              <Chip state="sea">
                {t('shell.companion.focused', { what: focused.name ?? focused.kind.replaceAll('_', ' ') })}
              </Chip>
            </View>
            <View style={{ flexShrink: 0 }}>
              <IconButton
                icon="x"
                size="small"
                kind="ghost"
                label={t('shell.companion.clear_focus')}
                anchor="companion-clear-focus"
                onPress={clearCompanionFocus}
              />
            </View>
          </Row>
        )}
      </View>

      {/* History Switcher or Thread Conversation */}
      {state.historyOpen ? (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 12, gap: 12 }}>
          {rememberedProduct !== null ? (
            <Row gap={6} wrap>
              <Button
                label={t('shell.companion.switch_supervisor', { product: rememberedProduct.name })}
                size="small"
                kind={effectiveProductId !== null ? 'ink' : 'plain'}
                onPress={() => setCompanionScopeOverride(null)}
              />
              <Button
                label={t('shell.companion.switch_orchestrator')}
                size="small"
                kind={effectiveProductId === null ? 'ink' : 'plain'}
                onPress={() => setCompanionScopeOverride('org')}
              />
            </Row>
          ) : null}
          {recentThreads.length === 0 ? (
            <Text size="small" tone="dim">
              {t('shell.companion.no_threads')}
            </Text>
          ) : (
            <List label={t('shell.companion.threads')}>
              {recentThreads.map((row) => (
                <ListRow
                  key={row.id}
                  title={row.title === '' ? t('shell.companion.untitled') : row.title}
                  meta={
                    <Text size="tiny" tone="faint">
                      {row.agent.name}
                    </Text>
                  }
                  trail={
                    row.opened_by_agent && row.answered_at === null ? (
                      <Chip state="magenta">{t('shell.companion.asked_you')}</Chip>
                    ) : undefined
                  }
                  onPress={() => setCompanionThread(scopeKey, row.id)}
                />
              ))}
            </List>
          )}
        </ScrollView>
      ) : (
        <ScrollView
          ref={scrollRef}
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 12, gap: 16, flexGrow: 1 }}
          keyboardShouldPersistTaps="handled"
        >
          {turns.length === 0 ? (
            <Stack gap={12}>
              <Text weight={600}>{t('shell.companion.empty_title')}</Text>
              <Text size="small" tone="dim">
                {t('shell.companion.empty_body')}
              </Text>
              <Stack gap={6}>
                {prompts.map((prompt) => (
                  <Button
                    key={prompt}
                    label={prompt}
                    size="small"
                    kind="plain"
                    onPress={() => void sendText(prompt)}
                  />
                ))}
              </Stack>
            </Stack>
          ) : (
            turns.map(({ message, run }) => {
              const who =
                message.author === 'agent'
                  ? agentName
                  : message.author === 'system'
                    ? t('shell.companion.system')
                    : (message.by?.name ?? t('shell.companion.you'));
              return (
                <Stack key={message.id} gap={6} anchor={`companion-msg-${message.id}`}>
                  <Row gap={6} align="center">
                    {message.author === 'agent' ? (
                      <AgentBadge name={who} size="small" beside live={run !== null && isWriting(run)} />
                    ) : message.author === 'person' ? (
                      <Avatar name={who} size="small" beside />
                    ) : null}
                    <Strong>{who}</Strong>
                  </Row>
                  {message.author === 'person' ? (
                    <Panel>
                      <Prose>{message.body}</Prose>
                    </Panel>
                  ) : (
                    <MarkdownProse>{message.body}</MarkdownProse>
                  )}
                  {run === null ? null : (
                    <RunSummary
                      run={run}
                      productKey={effectiveProduct?.key ?? thread?.product?.key ?? null}
                      confirmAct={confirmAct}
                    />
                  )}
                </Stack>
              );
            })
          )}
          <ActAnswer act={confirmAct} label={t('shell.companion.confirm_fact')} />
        </ScrollView>
      )}

      {/* Composer */}
      <View
        style={{
          borderTopWidth: 1,
          borderColor: colors.line,
          backgroundColor: colors.chart,
          padding: 12,
          paddingBottom: 12 + (isPhone ? insets.bottom : 0),
          gap: 8,
        }}
      >
        {sendError === null ? null : <Note state="foul" title={sendError} />}
        <View
          onKeyDown={
            ((event: { metaKey?: boolean; ctrlKey?: boolean; key?: string; preventDefault?: () => void }) => {
              if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                event.preventDefault?.();
                void sendText(draft);
              }
            }) as never
          }
        >
          <Textarea
            value={draft}
            onChange={(text) => setCompanionDraft(scopeKey, text)}
            rows={2}
            placeholder={t('shell.companion.placeholder', { agent: agentName })}
            label={t('shell.companion.composer_label')}
            anchor="companion-composer"
          />
        </View>
        <Row gap={8} justify="spread" align="center">
          <Text size="tiny" tone="faint">
            {locale === 'en' ? '⌘Enter' : ''}
          </Text>
          <Row gap={6}>
            {runningRun === null ? null : (
              <ActButton
                act={stopAct}
                input={{ run_id: runningRun.id }}
                label={t('shell.companion.stop')}
                icon="stop"
                size="small"
                anchor="companion-stop"
                elsewhere
              />
            )}
            <Button
              label={sending ? t('shell.companion.sending') : t('shell.companion.send')}
              icon="send"
              size="small"
              kind="ink"
              anchor="companion-send"
              disabled={sending || runningRun !== null || draft.trim() === ''}
              onPress={() => void sendText(draft)}
            />
          </Row>
        </Row>
      </View>
    </View>
  );

  if (isPhone) {
    const sheetHeight = Math.round(Math.max(260, windowHeight * 0.48));
    return (
      <View
        pointerEvents="box-none"
        style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, zIndex: 40 }}
      >
        {state.open === 'full' ? (
          <Pressable
            accessibilityLabel={t('shell.companion.minimize')}
            onPress={minimizeCompanion}
            style={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              start: 0,
              end: 0,
              backgroundColor: colors.scrim,
            }}
          />
        ) : null}
        <View
          style={{
            position: 'absolute',
            start: 0,
            end: 0,
            bottom: 0,
            ...(state.open === 'full' ? { top: Math.max(24, insets.top + 8) } : { height: sheetHeight }),
            borderTopStartRadius: 16,
            borderTopEndRadius: 16,
            overflow: 'hidden',
            borderTopWidth: 1,
            borderColor: colors.line,
          }}
        >
          {panelBody}
        </View>
      </View>
    );
  }

  if (isDocked) {
    return (
      <View
        style={{
          width: 380,
          minWidth: 340,
          maxWidth: 400,
          borderStartWidth: 1,
          borderColor: colors.line,
          backgroundColor: colors.paper,
        }}
      >
        {panelBody}
      </View>
    );
  }

  return (
    <View
      style={{
        position: 'absolute',
        top: 52,
        bottom: 0,
        end: 0,
        width: 380,
        maxWidth: '92%',
        zIndex: 40,
        borderStartWidth: 1,
        borderColor: colors.line,
        backgroundColor: colors.paper,
      }}
    >
      {panelBody}
    </View>
  );
}
