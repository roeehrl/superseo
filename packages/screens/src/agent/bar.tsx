/** The bar of a linked agent, over everything while the link lasts. 18b section 4.6. */
import type { Effect } from '@superseo/api-contract/registry';
import { type HeldReason, heldWord, screenName, showingWord } from '@superseo/i18n';
import {
  AgentBar,
  type AgentBarAct,
  Drawer,
  IconButton,
  Link,
  List,
  ListRow,
  Menu,
  Mono,
  Row,
  SectionHead,
  Stack,
  Text,
  useTheme,
} from '@superseo/ui';
import { useRef, useState } from 'react';
import { type HostInstance, View } from 'react-native';
import { ActAnswer } from '../answer/act.tsx';
import { Reading } from '../answer/read.tsx';
import { useReadOperation } from '../data/read.ts';
import { roleReaches, useRole } from '../data/use-act.ts';
import { addressOf } from '../define/address.ts';
import { type ScreenInfo, screenOf } from '../define/app.ts';
import { useEngine } from '../define/engine.ts';
import type { HoldReason } from '../define/holds.ts';
import { useStore } from '../define/store.ts';
import { EffectTag } from '../palette/effect.tsx';
import { setsPreference, usePreferences } from '../session/use-session.ts';
import { useFrameWords } from '../shell/words.ts';
import { useAgentState, useLinkedAgentPage } from './context.tsx';

const showingDetail = {
  off: 'shell.showing.off',
  result: 'shell.showing.result',
  checkpoints: 'shell.showing.checkpoints',
  steps: 'shell.showing.steps',
} as const;

const heldAs: Record<HoldReason, HeldReason> = {
  typing: 'typing',
  dialog: 'dialog',
  dirty: 'unsaved',
  session: 'browser_session',
};
export const showingLevels = ['off', 'result', 'checkpoints', 'steps'] as const;

/**
 * The words of the screen's own section, with the product in their place. A slot that only the screen knows, such
 * as the venue of a draft, makes room for the screen's title, which names the same record.
 */
export function barWords(words: string | null, title: string, product: string | null): string {
  if (words === null) return title;
  const filled = product === null ? words : words.replaceAll('<product>', product);
  return /<[a-z]+>|…/.test(filled) ? title : filled;
}

export interface LinkedBarProps {
  screen: ScreenInfo | null;
  product: string | null;
  onHeight: (height: number) => void;
}

export function LinkedBar({ screen, product, onHeight }: LinkedBarProps) {
  const engine = useEngine();
  const agent = useLinkedAgentPage();
  const { link, stopped, waiting, marks } = useAgentState();
  const { t, locale } = useFrameWords();
  const { width } = useTheme();
  const title = useStore(engine.title);
  const prefs = usePreferences();
  const [open, setOpen] = useState<'list' | 'level' | null>(null);
  /** Why Disconnect did not end this link, which goes on until it did. */
  const [fault, setFault] = useState<{ readonly linked_at: string; readonly why: string } | null>(null);
  const bar = useRef<HostInstance>(null);
  if (agent === null || link === null) return null;

  const isAdmin = engine.app.server === 'admin';
  const what = barWords(screen?.agent_bar ?? null, title, product);
  const sentence = stopped
    ? t('shell.agent.stopped')
    : waiting !== null
      ? heldWord(locale, heldAs[waiting.reason])
      : t(isAdmin ? 'shell.agent.administering' : 'shell.agent.showing', { what });

  const { words } = engine;
  const setting = prefs.act.now;
  const whyOf = (refusal: { readonly next?: { readonly text: string } | undefined }) =>
    refusal.next?.text ?? words('refused.no_reason');
  /** Said in the bar itself: what was pressed there did not happen. */
  const { linked_at } = link;
  const notDone =
    (fault?.linked_at === linked_at ? fault.why : undefined) ??
    (setting.state === 'refused'
      ? whyOf(setting.refusal)
      : setting.state === 'failed'
        ? words('fault.title')
        : undefined);
  async function disconnect(page: typeof agent): Promise<void> {
    setFault(null);
    const refusal = await page?.disconnect().catch(() => undefined);
    if (refusal === null) return;
    setFault({ linked_at, why: refusal === undefined ? words('fault.title') : whyOf(refusal) });
  }

  const acts: AgentBarAct[] = [];
  const add = (
    key: string,
    label: string,
    onPress: () => void,
    icon: AgentBarAct['icon'],
    /** Of one that changes something at the server. The others change only what is on the page. */
    operation?: string,
  ) =>
    acts.push({
      key,
      label,
      onPress,
      icon,
      anchor: `agent-${key}`,
      ...(operation === undefined ? {} : { call: { operation, input: { view_id: agent.viewId() } } }),
    });
  if (waiting !== null && !stopped) add('go', t('shell.agent.go_now'), agent.goNow, 'right');
  if (stopped) add('resume', t('shell.agent.resume'), agent.resume, 'play', 'gui.showing_resume');
  else add('stop', t('shell.agent.stop'), agent.stop, 'pause', 'gui.showing_stop');
  if (marks.length > 0) add('clear', t('shell.agent.clear'), agent.clear, 'x');
  add('list', t('shell.agent.list'), () => setOpen('list'), 'list');
  // Until the person's own choice was read there is no level to say.
  if (prefs.showing_level !== null)
    add('level', showingWord(locale, prefs.showing_level), () => setOpen('level'), 'eye');
  add('disconnect', t('shell.agent.disconnect'), () => void disconnect(agent), 'stop', 'gui.link_remove');

  return (
    <View ref={bar}>
      <AgentBar
        name={link.name}
        sentence={sentence}
        detail={notDone}
        held={waiting !== null || stopped}
        administering={isAdmin}
        acts={acts}
        onHeight={onHeight}
        anchor="agent-bar"
      />
      <Menu
        open={open === 'level'}
        onClose={() => setOpen(null)}
        label={t('shell.person.showing')}
        closeLabel={engine.words('answer.close')}
        side="end"
        {...(width === 'phone' ? {} : { beside: bar })}
        items={showingLevels.map((level) => ({
          key: level,
          label: showingWord(locale, level),
          detail: t(showingDetail[level]),
          chosen: level === prefs.showing_level,
          call: setsPreference({ showing_level: level }),
          onPress: () => {
            prefs.set({ showing_level: level });
            setOpen(null);
          },
        }))}
      />
      <Drawer
        open={open === 'list'}
        onClose={() => setOpen(null)}
        title={t('shell.agent.list')}
        closeLabel={engine.words('answer.close')}
        anchor="agent-list"
      >
        <Stack>
          <ActAnswer act={prefs.act} label={t('shell.person.showing')} />
          <MarkList />
          <CallList login={link.login_id} onLeave={() => setOpen(null)} />
        </Stack>
      </Drawer>
    </View>
  );
}

function MarkList() {
  const agent = useLinkedAgentPage();
  const { marks } = useAgentState();
  const { t } = useFrameWords();
  return (
    <Stack>
      <SectionHead title={t('shell.agent.marks')} level={3} />
      {marks.length === 0 ? <Text tone="faint">{t('shell.agent.no_marks')}</Text> : null}
      <List label={t('shell.agent.marks')}>
        {marks.map(({ key, said, mark }) => (
          <ListRow
            key={key}
            title={said}
            {...(mark.text === undefined ? {} : { meta: mark.text })}
            trail={
              <IconButton
                icon="x"
                label={t('shell.agent.mark_close')}
                onPress={() => agent?.closeMark(key)}
              />
            }
          />
        ))}
      </List>
    </Stack>
  );
}

interface CallRow {
  readonly id: string;
  readonly at: string;
  readonly operation: string | null;
  readonly effect: Effect | null;
  readonly tool: string;
  readonly outcome: 'ok' | 'released' | 'pending_approval' | 'needs_confirm' | 'refused' | 'failed';
}
const callsShown = 20;
/** Each app has the calls of its own connector, and a page with all of them. */
const logs = {
  main: { operation: 'mcp.call_list', screen: 'AccessLog', params: {} },
  admin: { operation: 'audit.call_list', screen: 'AdminRecords', params: { part: 'logins' } },
} as const;

/** What the agent called last, with no body of a call: this list never has one. */
function CallList({ login, onLeave }: { login: string | null; onLeave: () => void }) {
  const engine = useEngine();
  const { app, words } = engine;
  const { t, locale } = useFrameWords();
  const role = useRole();
  const { operation: list, screen: name, params } = logs[app.server];
  const read = useReadOperation(list, login === null ? null : { login_id: login, limit: callsShown }, {
    events: [],
  });
  if (login === null) return null;
  const log = screenOf(app, name);
  return (
    <Stack>
      <SectionHead title={t('shell.agent.calls')} level={3} />
      <Reading read={read}>
        {(data) => {
          const { items } = data as { items: readonly CallRow[] };
          if (items.length === 0) return <Text tone="faint">{t('shell.agent.no_calls')}</Text>;
          return (
            <List label={t('shell.agent.calls')}>
              {items.map(({ id, at, operation, effect, tool, outcome }) => (
                <ListRow
                  key={id}
                  title={tool}
                  meta={
                    <>
                      {operation === null ? null : <Mono size="small">{operation}</Mono>}
                      <Text
                        size="small"
                        tone={outcome === 'refused' || outcome === 'failed' ? 'foul' : 'dim'}
                      >
                        {t(`call.outcome.${outcome}`)}
                      </Text>
                    </>
                  }
                  trail={
                    <>
                      {effect === null ? null : <EffectTag effect={effect} />}
                      <Text size="small" tone="faint">
                        {words.format.time(at)}
                      </Text>
                    </>
                  }
                />
              ))}
            </List>
          );
        }}
      </Reading>
      {log === undefined || !roleReaches(app.server, role, log.role) ? null : (
        <Row>
          <Link href={addressOf(log, params)} anchor="agent-log" onPress={onLeave}>
            {screenName(locale, name)}
          </Link>
        </Row>
      )}
    </Stack>
  );
}
