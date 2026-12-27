/** The command box over the page. Chapter 18b section 4.5. */
import { screenName } from '@superseo/i18n';
import { Announce, Badge, Button, Input, Kbd, Modal, Row, Stack, Text, useTheme } from '@superseo/ui';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type HostInstance, Pressable, ScrollView, View } from 'react-native';
import { RefusalNote } from '../answer/refusal.tsx';
import { useShowCall } from '../call/context.tsx';
import type { OperationLine } from '../call/print.ts';
import { useReadOperation, useReadPagesOperation } from '../data/read.ts';
import { roleReaches, useRole } from '../data/use-act.ts';
import { addressOf as addressOfScreen } from '../define/address.ts';
import type { ScreenInfo } from '../define/app.ts';
import { useEngine } from '../define/engine.ts';
import { usePlace } from '../define/place.tsx';
import { usePerson } from '../session/use-session.ts';
import { productKeyOf, useProducts } from '../shell/products.ts';
import { isCommand, onWindow } from '../shell/window.ts';
import { useFrameWords } from '../shell/words.ts';
import { EffectTag } from './effect.tsx';
import type { Known } from './form.tsx';
import { type ChosenHandle, ChosenOperation } from './operation.tsx';
import {
  createRecent,
  type FoundScreen,
  findOperations,
  findScreens,
  type ManifestEntry,
  type RecentEntry,
} from './search.ts';

interface Hit {
  readonly kind: 'product' | 'task' | 'draft' | 'lead' | 'venue' | 'run';
  readonly id: string;
  readonly title: string;
  readonly detail: string | null;
  readonly product: { readonly name: string } | null;
  readonly open: { readonly screen: string; readonly params: Readonly<Record<string, string>> };
}

type Choice =
  | { readonly kind: 'operation'; readonly key: string; readonly line: OperationLine }
  | { readonly kind: 'screen'; readonly key: string; readonly found: FoundScreen }
  | { readonly kind: 'record'; readonly key: string; readonly hit: Hit }
  | { readonly kind: 'recent'; readonly key: string; readonly entry: RecentEntry };

interface Section {
  readonly key: 'recent' | 'operations' | 'screens' | 'records';
  readonly title: string;
  readonly note: string | null;
  readonly count: number;
  readonly choices: readonly Choice[];
}

const shownOf = { operations: 8, screens: 5, records: 8 } as const;
const noChoices: Readonly<Record<string, readonly Known[]>> = {};
/** A person who types is not asked about at each letter. */
const waitFor = 200;
const registryPage = 200;
/** React Native has no word for this role, and the browser gets it as it is. */
const listbox = { role: 'listbox' } as unknown as { readonly role: 'list' };

/** The whole registry, read once and kept: what is typed is then found without asking again. */
function useRegistry() {
  const { app } = useEngine();
  const read = useReadPagesOperation('mcp.operation_list', { limit: registryPage }, {
    events: [],
    idOf: (line: OperationLine) => line.name,
  } as never);
  const { hasMore, isReadingMore, more } = read;
  useEffect(() => {
    if (hasMore && !isReadingMore) more();
  }, [hasMore, isReadingMore, more]);
  const items = read.items as readonly OperationLine[];
  // An operation that this build does not know is run from a newer one.
  const lines = useMemo(() => items.filter(({ name }) => app.operations[name] !== undefined), [items, app]);
  return { read, lines };
}

function useRecords(words: string) {
  const { app, clock } = useEngine();
  const [asked, setAsked] = useState('');
  useEffect(() => {
    const later = new AbortController();
    void clock.wait(waitFor, later.signal).then(
      () => setAsked(words),
      () => {},
    );
    return () => later.abort();
  }, [clock, words]);
  const has = app.server === 'main' && asked.length >= 2;
  return useReadOperation('org.search', has ? { words: asked } : null, { events: [] });
}

export function Palette({ screen, onClose }: { screen: ScreenInfo | null; onClose: () => void }) {
  const engine = useEngine();
  const { app, words: say, platform, clock } = engine;
  const { t, locale } = useFrameWords();
  const { width } = useTheme();
  const { raw } = usePlace();
  const person = usePerson();
  const role = useRole();
  const showCall = useShowCall();
  const [typed, setTyped] = useState('');
  const [onlyRecords, setOnlyRecords] = useState(false);
  const [at, setAt] = useState(0);
  const { read: registry, lines } = useRegistry();
  const manifest = useReadOperation('gui.manifest', {}, { events: [] });
  const words = typed.trim();
  const records = useRecords(words);
  const products = useProducts();
  const handle = useRef<ChosenHandle | null>(null);

  const owner = `${person?.person.identity_id ?? ''}.${person?.org_id ?? app.server}`;
  const recent = useMemo(() => createRecent(platform.onDevice, owner), [platform, owner]);
  const [recents] = useState(recent.read);

  const entries = (manifest.data as { screens?: readonly ManifestEntry[] } | null)?.screens;
  const productKey = productKeyOf(screen, raw);
  const productList = products.data?.items;
  /** The parameters of the address, for a screen; and the fields that they are, for an operation. */
  const { inAddress, inFields } = useMemo(() => {
    const given = Object.fromEntries(
      Object.entries(raw).flatMap(([name, value]) => (typeof value === 'string' ? [[name, value]] : [])),
    );
    const product = productList?.find(({ key }) => key === productKey);
    const ids = Object.entries(given)
      .filter(([name]) => name !== 'product')
      .map(([name, value]) => [`${name}_id`, value] as const);
    return {
      inAddress: given,
      inFields: { ...Object.fromEntries(ids), ...(product === undefined ? {} : { product_id: product.id }) },
    };
  }, [raw, productList, productKey]);
  const choices = useMemo<Readonly<Record<string, readonly Known[]>>>(
    () =>
      productList === undefined || productList.length === 0
        ? noChoices
        : { product_id: productList.map(({ id, name }) => ({ value: id, label: name })) },
    [productList],
  );

  const sections = useMemo<readonly Section[]>(() => {
    const operations = (found: readonly OperationLine[], title: string): Section => ({
      key: 'operations',
      title,
      note:
        found.length > shownOf.operations
          ? t('palette.narrow', { count: found.length - shownOf.operations })
          : null,
      count: found.length,
      choices: found
        .slice(0, shownOf.operations)
        .map((line) => ({ kind: 'operation', key: `operation-${line.name}`, line })),
    });
    if (words === '') {
      const here = entries?.find(({ name }) => name === screen?.name)?.operations ?? [];
      return [
        {
          key: 'recent' as const,
          title: t('palette.recent'),
          note: t('palette.recent_note'),
          count: recents.length,
          choices: recents.map((entry) => ({ kind: 'recent' as const, key: `recent-${entry.key}`, entry })),
        },
        operations(
          here.flatMap((name) => lines.filter((line) => line.name === name)),
          t('palette.operations_here'),
        ),
      ].filter(({ count }) => count > 0);
    }
    const screens = onlyRecords
      ? []
      : findScreens({ app, manifest: entries ?? [], locale, words, known: inAddress });
    const hits = (records.data as { hits?: readonly Hit[] } | null)?.hits ?? [];
    return [
      operations(onlyRecords ? [] : findOperations(lines, words), t('palette.operations')),
      {
        key: 'screens' as const,
        title: t('palette.screens'),
        note: null,
        count: screens.length,
        choices: screens
          .slice(0, shownOf.screens)
          .map((found) => ({ kind: 'screen' as const, key: `screen-${found.screen.name}`, found })),
      },
      {
        key: 'records' as const,
        title: t('palette.records'),
        note: null,
        count: hits.length,
        choices: hits
          .slice(0, shownOf.records)
          .map((hit) => ({ kind: 'record' as const, key: `record-${hit.id}`, hit })),
      },
    ].filter(({ count }) => count > 0);
  }, [words, onlyRecords, lines, entries, records.data, recents, screen, app, locale, inAddress, t]);

  const all = sections.flatMap((section) => section.choices);
  const place = Math.min(at, Math.max(0, all.length - 1));
  const chosen = all[place];
  const chosenLine =
    chosen?.kind === 'operation'
      ? chosen.line
      : chosen?.kind === 'recent' && chosen.entry.kind === 'operation'
        ? lines.find(({ name }) => name === chosen.entry.key)
        : undefined;

  const go = useCallback(
    (address: string) => {
      onClose();
      engine.go(address);
    },
    [engine, onClose],
  );
  const remember = useCallback(
    (entry: Omit<RecentEntry, 'at'>) => recent.add({ ...entry, at: clock.now().toISOString() }),
    [recent, clock],
  );
  const ran = chosenLine?.name;
  const onRan = useCallback(() => {
    if (ran !== undefined) remember({ kind: 'operation', key: ran, label: ran });
  }, [ran, remember]);

  function open(choice: Choice | undefined): void {
    if (choice === undefined) return;
    if (choice.kind === 'screen') {
      const { screen: to, address, title } = choice.found;
      if (!roleReaches(app.server, role, to.role)) return;
      remember({ kind: 'address', key: address, label: title });
      go(address);
    } else if (choice.kind === 'record') {
      const { title, open: where } = choice.hit;
      const address = addressOfHit(where);
      if (address === null) return;
      remember({ kind: 'address', key: address, label: title });
      go(address);
    } else if (choice.kind === 'recent' && choice.entry.kind === 'address') go(choice.entry.key);
    else handle.current?.run();
  }
  const addressOfHit = ({ screen: name, params }: Hit['open']): string | null => {
    const to = app.screens.find((one) => one.name === name);
    if (to === undefined) return null;
    try {
      return engine.inside(addressOfScreen(to, params));
    } catch {
      return null;
    }
  };

  const latest = useRef({ open, count: all.length, chosen, chosenLine, place });
  useEffect(() => {
    latest.current = { open, count: all.length, chosen, chosenLine, place };
  });
  const search = useRef<HostInstance>(null);
  useEffect(
    () =>
      onWindow(
        'keydown',
        (event) => {
          // A key that is held is one press: held over a form or a button it would run the operation again and again.
          if (event.key === 'Enter' && event.repeat && !(event.target instanceof HTMLTextAreaElement)) {
            event.preventDefault();
            event.stopPropagation();
            return;
          }
          const { open: run, count, chosen: one, chosenLine: line, place: now } = latest.current;
          if (event.key === 'Enter' && isCommand(event)) {
            if (line === undefined || showCall === null) return;
            event.preventDefault();
            event.stopPropagation();
            showCall({
              kind: 'operation',
              control: line.name,
              operation: line.name,
              input: handle.current?.input() ?? {},
            });
            return;
          }
          const isInSearch =
            event.target instanceof Node &&
            (search.current as unknown as Node | null)?.contains(event.target);
          if (!isInSearch) return;
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            const step = event.key === 'ArrowDown' ? 1 : -1;
            if (count > 0) setAt((now + step + count) % count);
          } else if (event.key === 'Enter' && !event.isComposing) {
            event.preventDefault();
            run(one);
          }
        },
        true,
      ),
    [showCall],
  );

  const total = sections.reduce((sum, { count }) => sum + count, 0);
  const isLooking = registry.state === 'loading' || records.state === 'loading';
  const isNone = words !== '' && total === 0 && !isLooking;
  const where =
    app.server === 'admin'
      ? t('shell.admin.platform')
      : (person?.organizations.find(({ org_id }) => org_id === person.org_id)?.org_name ?? '');
  const isWide = width === 'wide';

  return (
    <Modal
      open
      onClose={onClose}
      size="large"
      title={t('palette.title')}
      closeLabel={say('answer.close')}
      anchor="palette"
      footer={<Keys />}
    >
      <Stack>
        <View ref={search}>
          <Input
            label={t('palette.title')}
            placeholder={t('palette.placeholder')}
            icon="search"
            type="search"
            autoFocus
            value={typed}
            onChange={(next) => {
              setTyped(next);
              setOnlyRecords(false);
              setAt(0);
            }}
          />
        </View>
        {words === '' ? null : (
          <Announce>
            <Text size="small" tone="faint">
              {t('palette.found', { count: total, place: where })}
            </Text>
          </Announce>
        )}
        {registry.state === 'refused' && registry.refusal !== null ? (
          <RefusalNote refusal={registry.refusal} />
        ) : null}
        {isNone ? (
          <Stack>
            <Text>{t('palette.none', { words })}</Text>
            {app.server === 'main' && !onlyRecords ? (
              <Row>
                <Button
                  label={t('palette.none_records')}
                  icon="search"
                  onPress={() => setOnlyRecords(true)}
                />
              </Row>
            ) : null}
          </Stack>
        ) : (
          <View style={{ flexDirection: isWide ? 'row' : 'column', gap: 16 }}>
            <View style={{ flex: isWide ? 1.3 : undefined, minWidth: 0 }}>
              <ScrollView style={{ maxHeight: isWide ? 520 : 260 }} keyboardShouldPersistTaps="handled">
                <View {...listbox} aria-label={t('palette.results')}>
                  {sections.map((section) => (
                    <SectionOf
                      key={section.key}
                      section={section}
                      chosen={chosen?.key}
                      onChoose={(choice) => {
                        setAt(all.indexOf(choice));
                        // A press on a place or a record goes there. An operation is only chosen by it.
                        if (
                          choice.kind === 'screen' ||
                          choice.kind === 'record' ||
                          (choice.kind === 'recent' && choice.entry.kind === 'address')
                        )
                          open(choice);
                      }}
                      role={role}
                    />
                  ))}
                </View>
              </ScrollView>
              <Announce>
                {chosen === undefined ? null : (
                  <Text size="small" tone="faint">
                    {t('palette.at', { what: nameOf(chosen), n: place + 1, of: all.length })}
                  </Text>
                )}
              </Announce>
            </View>
            {chosenLine === undefined ? null : (
              <ScrollView
                style={{ flex: isWide ? 1 : undefined, minWidth: 0, maxHeight: isWide ? 540 : undefined }}
              >
                <ChosenOperation
                  key={chosenLine.name}
                  line={chosenLine}
                  known={{ ...inAddress, ...inFields }}
                  choices={choices}
                  handle={handle}
                  onRan={onRan}
                  onGo={go}
                />
              </ScrollView>
            )}
          </View>
        )}
      </Stack>
    </Modal>
  );

  function nameOf(choice: Choice): string {
    switch (choice.kind) {
      case 'operation':
        return choice.line.name;
      case 'screen':
        return choice.found.title;
      case 'record':
        return choice.hit.title;
      case 'recent':
        return choice.entry.label;
    }
  }
}

function Keys() {
  const { t } = useFrameWords();
  const keys: readonly (readonly [string, string])[] = [
    ['↑↓', t('palette.keys.move')],
    ['tab', t('palette.keys.fill')],
    ['↵', t('palette.keys.run')],
    ['⌘↵', t('palette.keys.call')],
    ['esc', t('palette.keys.close')],
  ];
  return (
    <Row wrap gap={12}>
      {keys.map(([key, what]) => (
        <Row key={key} gap={4}>
          <Kbd>{key}</Kbd>
          <Text size="small" tone="faint">
            {what}
          </Text>
        </Row>
      ))}
    </Row>
  );
}

function SectionOf({
  section,
  chosen,
  role,
  onChoose,
}: {
  section: Section;
  chosen: string | undefined;
  role: string | null;
  onChoose: (choice: Choice) => void;
}) {
  return (
    <View role="group" aria-label={section.title} style={{ paddingBottom: 8 }}>
      <Row gap={8} padY={6} wrap>
        <Text size="small" weight={600} tone="dim">
          {section.title}
        </Text>
        <Badge>{String(section.count)}</Badge>
        {section.note === null ? null : (
          <Text size="small" tone="faint">
            {section.note}
          </Text>
        )}
      </Row>
      {section.choices.map((choice) => (
        <ChoiceRow
          key={choice.key}
          choice={choice}
          isChosen={choice.key === chosen}
          role={role}
          onChoose={() => onChoose(choice)}
        />
      ))}
    </View>
  );
}

function ChoiceRow({
  choice,
  isChosen,
  role,
  onChoose,
}: {
  choice: Choice;
  isChosen: boolean;
  role: string | null;
  onChoose: () => void;
}) {
  const { app, words } = useEngine();
  const { colors, radius } = useTheme();
  const { locale, t } = useFrameWords();
  const needs =
    choice.kind === 'operation' && !choice.line.in_role
      ? choice.line.role
      : choice.kind === 'screen' && !roleReaches(app.server, role, choice.found.screen.role)
        ? choice.found.screen.role
        : null;
  const row = (title: ReactNode, detail: string | null, trail: ReactNode) => (
    <>
      <View style={{ flex: 1, minWidth: 0 }}>
        {title}
        {detail === null || detail === '' ? null : (
          <Text size="small" tone="dim" lines={1}>
            {detail}
          </Text>
        )}
      </View>
      {needs === null ? (
        trail
      ) : (
        <Text size="small" tone="faint">
          {words('refused.role', { role: words.role(needs) })}
        </Text>
      )}
    </>
  );
  const name = (text: string) => (
    <Text weight={500} lines={1}>
      {text}
    </Text>
  );
  const body = (): ReactNode => {
    switch (choice.kind) {
      case 'operation':
        return row(name(choice.line.name), choice.line.sentence, <EffectTag effect={choice.line.effect} />);
      case 'screen':
        return row(
          name(choice.found.title),
          choice.found.sentence,
          <Text size="small" tone="faint">
            {choice.found.path}
          </Text>,
        );
      case 'record': {
        const { hit } = choice;
        const detail = [hit.product?.name, hit.detail].filter((one) => one != null).join(' · ');
        return row(
          name(hit.title),
          detail,
          <Text size="small" tone="faint">
            {t(`palette.kind.${hit.kind}`)}
          </Text>,
        );
      }
      case 'recent':
        return row(
          name(choice.entry.label),
          null,
          <Text size="small" tone="faint">
            {words.format.dateTime(choice.entry.at)}
          </Text>,
        );
    }
  };
  const label =
    choice.kind === 'operation'
      ? choice.line.name
      : choice.kind === 'screen'
        ? screenName(locale, choice.found.screen.name as never)
        : choice.kind === 'record'
          ? choice.hit.title
          : choice.entry.label;
  return (
    <Pressable
      role="option"
      aria-label={label}
      aria-selected={isChosen}
      aria-disabled={needs !== null}
      // The arrows move here while the words keep the focus, and Tab goes on to the parameters.
      tabIndex={-1}
      onPress={onChoose}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingVertical: 6,
        paddingHorizontal: 8,
        borderRadius: radius.control,
        backgroundColor: isChosen ? colors.wash : 'transparent',
        opacity: needs === null ? 1 : 0.6,
      }}
    >
      {body()}
    </Pressable>
  );
}
