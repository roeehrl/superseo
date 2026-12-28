/** The command box over the page. Chapter 18b section 4.5. */
import {
  Announce,
  Badge,
  Button,
  Eyebrow,
  Icon,
  type IconName,
  Input,
  Kbd,
  Modal,
  Mono,
  Row,
  Stack,
  Text,
  useTheme,
} from '@superseo/ui';
import { type ReactNode, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { type HostInstance, Pressable, ScrollView, View } from 'react-native';
import { NoReading, RefusalNote } from '../answer/refusal.tsx';
import { useShowCall } from '../call/context.tsx';
import type { OperationLine } from '../call/print.ts';
import { type Read, type ReadPages, useReadOperation, useReadPagesOperation } from '../data/read.ts';
import { roleReaches, useRole } from '../data/use-act.ts';
import { useEveryPage } from '../data/use-every-page.ts';
import { addressOf as addressOfScreen } from '../define/address.ts';
import type { ScreenInfo } from '../define/app.ts';
import { useEngine } from '../define/engine.ts';
import { usePlace } from '../define/place.tsx';
import { usePerson } from '../session/use-session.ts';
import { productKeyOf, useProducts } from '../shell/products.ts';
import { isCommand, onWindow } from '../shell/window.ts';
import { useFrameWords } from '../shell/words.ts';
import { EffectTag, ReleaseChip } from './effect.tsx';
import type { Known } from './form.tsx';
import { type ChosenHandle, ChosenOperation } from './operation.tsx';
import {
  createRecent,
  type FoundScreen,
  findOperations,
  findScreens,
  inParts,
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
const enterKey = '↵';
const noChoices: Readonly<Record<string, readonly Known[]>> = {};
/** A person who types is not asked about at each letter. */
const waitFor = 200;
const registryPage = 200;
/** `org.search` looks for no word shorter than this. */
const shortestSearch = 2;
const mostRecords = 50;
/** React Native has no word for this role, and the browser gets it as it is. */
const listbox = { role: 'listbox' } as unknown as { readonly role: 'list' };

/** The first thing in the parameters that takes the focus: a field, or the button that runs it where it has none. */
const firstField = (box: Element | null): HTMLElement | null =>
  box?.querySelector<HTMLElement>(
    'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]):not([aria-disabled="true"])',
  ) ?? null;

/** The whole registry, read once and kept: what is typed is then found without asking again. */
function useRegistry() {
  const { app } = useEngine();
  const read = useReadPagesOperation('mcp.operation_list', { limit: registryPage }, {
    events: [],
    idOf: (line: OperationLine) => line.name,
  } as never);
  const isWhole = useEveryPage(read);
  const items = read.items as readonly OperationLine[];
  // An operation that this build does not know is run from a newer one.
  const lines = useMemo(() => items.filter(({ name }) => app.operations[name] !== undefined), [items, app]);
  return { read, lines, isWhole };
}

function useRecords(words: string, isAlone: boolean) {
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
  const has = app.server === 'main' && asked.length >= shortestSearch;
  // Whoever looks for records alone gets as many as there is room for, now that nothing else stands there.
  const read = useReadOperation(
    'org.search',
    has ? { words: asked, ...(isAlone ? { limit: mostRecords } : {}) } : null,
    { events: [] },
  );
  const found = read.data as { readonly hits: readonly Hit[]; readonly total: number } | null;
  // What came for the letters before says nothing of those that stand there now.
  const isMine = asked === words;
  return {
    read,
    hits: isMine ? (found?.hits ?? []) : [],
    total: isMine ? (found?.total ?? 0) : 0,
    isLooking: read.state === 'loading' || (app.server === 'main' && !isMine),
  };
}

/** What did not come is said, and what came stands under it. */
function NotFound({ reads }: { reads: readonly Pick<Read<unknown>, 'refusal' | 'fault' | 'retry'>[] }) {
  const refused = reads.find(({ refusal }) => refusal !== null)?.refusal ?? null;
  const failed = reads.filter(({ fault }) => fault !== null);
  const [first] = failed;
  return (
    <>
      {refused === null ? null : <RefusalNote refusal={refused} />}
      {first?.fault == null ? null : (
        <NoReading
          fault={first.fault}
          onRetry={() => {
            for (const { retry } of failed) retry();
          }}
        />
      )}
    </>
  );
}
/** A page of the registry that did not come is as good as none: what stands in it would not be found. */
const wholeRead = ({ refusal, fault, retry, moreFault, more }: ReadPages<unknown>) => ({
  refusal,
  fault: fault ?? moreFault,
  retry: fault === null ? more : retry,
});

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
  const { read: registry, lines, isWhole } = useRegistry();
  const manifest = useReadOperation('gui.manifest', {}, { events: [] });
  const words = typed.trim();
  const records = useRecords(words, onlyRecords);
  const products = useProducts();
  const handle = useRef<ChosenHandle | null>(null);

  const owner = `${person?.person.identity_id ?? ''}.${person?.org_id ?? app.server}`;
  const recent = useMemo(() => createRecent(platform.onDevice, owner), [platform, owner]);
  const [kept] = useState(recent.read);
  // An operation that is gone from the registry has nothing to run.
  const recents = useMemo(
    () =>
      kept.filter(
        ({ kind, key }) => kind !== 'operation' || !isWhole || lines.some(({ name }) => name === key),
      ),
    [kept, isWhole, lines],
  );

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

  const screenKnown = useMemo(
    () =>
      inAddress.product === undefined && productList?.length === 1 && productList[0] !== undefined
        ? { ...inAddress, product: productList[0].key }
        : inAddress,
    [inAddress, productList],
  );
  const { hits, total: hitCount } = records;
  const sections = useMemo<readonly Section[]>(() => {
    const more = (count: number, shown: number) =>
      count > shown ? t('palette.narrow', { count: count - shown }) : null;
    const operations = (found: readonly OperationLine[], title: string): Section => ({
      key: 'operations',
      title,
      note: more(found.length, shownOf.operations),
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
      : findScreens({ app, manifest: entries ?? [], locale, words, known: screenKnown });
    const hitsShown = hits.slice(0, onlyRecords ? mostRecords : shownOf.records);
    return [
      operations(onlyRecords ? [] : findOperations(lines, words), t('palette.operations')),
      {
        key: 'screens' as const,
        title: t('palette.screens'),
        note: more(screens.length, shownOf.screens),
        count: screens.length,
        choices: screens
          .slice(0, shownOf.screens)
          .map((found) => ({ kind: 'screen' as const, key: `screen-${found.screen.name}`, found })),
      },
      {
        key: 'records' as const,
        title: t('palette.records'),
        note: more(hitCount, hitsShown.length),
        count: hitCount,
        choices: hitsShown.map((hit) => ({ kind: 'record' as const, key: `record-${hit.id}`, hit })),
      },
    ].filter(({ count }) => count > 0);
  }, [words, onlyRecords, lines, entries, hits, hitCount, recents, screen, app, locale, screenKnown, t]);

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
  const parameters = useRef<HostInstance>(null);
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
          // Tab goes to the parameters of the operation that is chosen, past whatever stands between.
          if (event.key === 'Tab' && !event.shiftKey && line !== undefined) {
            const first = firstField(parameters.current as unknown as Element | null);
            if (first === null) return;
            event.preventDefault();
            event.stopPropagation();
            first.focus();
            return;
          }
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
  const reads = [wholeRead(registry), manifest, records.read];
  // Without the manifest every screen is still found by its name, so what is said to be nowhere is nowhere.
  const isMissing = [reads[0], records.read].some((one) => one?.refusal != null || one?.fault != null);
  const isLooking = !(isWhole || isMissing) || records.isLooking;
  const isNone = words !== '' && total === 0 && !isLooking && !isMissing;
  const where =
    app.server === 'admin'
      ? t('shell.admin.platform')
      : (person?.organizations.find(({ org_id }) => org_id === person.org_id)?.org_name ?? '');
  const isWide = width === 'wide';
  const baseId = useId();
  const listboxId = `${baseId}-results`;
  const optionIdOf = (key: string) => `${baseId}-opt-${key}`;
  const activeOptionId = chosen === undefined || isNone ? undefined : optionIdOf(chosen.key);
  const hasListbox = !isNone;
  useEffect(() => {
    const root = search.current as unknown as Element | null;
    const input = root?.querySelector('input');
    if (input == null) return;
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-expanded', String(hasListbox && all.length > 0));
    if (hasListbox) input.setAttribute('aria-controls', listboxId);
    else input.removeAttribute('aria-controls');
    if (activeOptionId !== undefined) input.setAttribute('aria-activedescendant', activeOptionId);
    else input.removeAttribute('aria-activedescendant');
  }, [hasListbox, all.length, listboxId, activeOptionId]);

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
            anchor="palette-search"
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
        <NotFound reads={reads} />
        {isNone ? (
          <Stack>
            <Text>{t('palette.none', { words })}</Text>
            {app.server === 'main' && !onlyRecords ? (
              <Row>
                <Button
                  label={t('palette.none_records')}
                  icon="search"
                  anchor="palette-only-records"
                  onPress={() => setOnlyRecords(true)}
                />
              </Row>
            ) : null}
          </Stack>
        ) : (
          <View style={{ flexDirection: isWide ? 'row' : 'column', gap: 16 }}>
            <View style={{ flex: isWide ? 1.3 : undefined, minWidth: 0 }}>
              <ScrollView
                // The arrows move in it from the words, so it is no stop of its own.
                tabIndex={-1}
                style={{ maxHeight: isWide ? 520 : 260 }}
                keyboardShouldPersistTaps="handled"
              >
                <View nativeID={listboxId} {...listbox} aria-label={t('palette.results')}>
                  {sections.map((section) => (
                    <SectionOf
                      key={section.key}
                      section={section}
                      chosen={chosen?.key}
                      optionIdOf={optionIdOf}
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
                      words={words}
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
                <View ref={parameters}>
                  <ChosenOperation
                    key={chosenLine.name}
                    line={chosenLine}
                    known={{ ...inAddress, ...inFields }}
                    choices={choices}
                    handle={handle}
                    onRan={onRan}
                    onGo={go}
                  />
                </View>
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
    [enterKey, t('palette.keys.run')],
    [`⌘${enterKey}`, t('palette.keys.call')],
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
  optionIdOf,
  role,
  words,
  onChoose,
}: {
  section: Section;
  chosen: string | undefined;
  optionIdOf: (key: string) => string;
  role: string | null;
  words: string;
  onChoose: (choice: Choice) => void;
}) {
  const { format } = useEngine().words;
  return (
    <View role="group" aria-label={section.title} style={{ paddingBottom: 8 }}>
      <Row gap={8} padY={6} wrap>
        <Eyebrow>{section.title}</Eyebrow>
        <Badge>{format.number(section.count)}</Badge>
        {section.note === null ? null : (
          <Text size="small" tone="faint">
            {section.note}
          </Text>
        )}
      </Row>
      {section.choices.map((choice) => (
        <ChoiceRow
          key={choice.key}
          id={optionIdOf(choice.key)}
          choice={choice}
          isChosen={choice.key === chosen}
          role={role}
          typed={words}
          onChoose={() => onChoose(choice)}
        />
      ))}
    </View>
  );
}

/** Before the words of every row, so that the names stand under one another. */
const leadWidth = 60;
const kindLabels = {
  product: 'palette.kind.product',
  task: 'palette.kind.task',
  draft: 'palette.kind.draft',
  lead: 'palette.kind.lead',
  venue: 'palette.kind.venue',
  run: 'palette.kind.run',
} as const;

const icons = {
  product: 'box',
  task: 'list',
  draft: 'edit',
  lead: 'user',
  venue: 'pin',
  run: 'pulse',
} as const satisfies Record<Hit['kind'], IconName>;

function ChoiceRow({
  id,
  choice,
  isChosen,
  role,
  typed,
  onChoose,
}: {
  id: string;
  choice: Choice;
  isChosen: boolean;
  role: string | null;
  typed: string;
  onChoose: () => void;
}) {
  const { app, words } = useEngine();
  const { colors, radius } = useTheme();
  const { t } = useFrameWords();
  const needs =
    choice.kind === 'operation' && !choice.line.in_role
      ? choice.line.role
      : choice.kind === 'screen' && !roleReaches(app.server, role, choice.found.screen.role)
        ? choice.found.screen.role
        : null;
  const small = (text: string) => (
    <Text size="small" tone="faint">
      {text}
    </Text>
  );
  const drawn = (): {
    readonly lead: ReactNode;
    readonly name: string;
    readonly detail: string | null;
    readonly trail: ReactNode;
  } => {
    switch (choice.kind) {
      case 'operation': {
        const { name, sentence, effect, release } = choice.line;
        return {
          lead: <EffectTag effect={effect} />,
          name,
          detail: sentence,
          trail: <ReleaseChip release={release} />,
        };
      }
      case 'screen': {
        const { title, sentence, path, needsProduct } = choice.found;
        return {
          lead: <Icon name="doc" size={14} tone="faint" />,
          name: title,
          detail: needsProduct ? t('palette.pick_product') : sentence,
          trail: small(path),
        };
      }
      case 'record': {
        const { kind, title, product, detail } = choice.hit;
        return {
          lead: <Icon name={icons[kind]} size={14} tone="faint" />,
          name: title,
          detail: [product?.name, detail].filter((one) => one != null).join(' · '),
          trail: small(t(kindLabels[kind])),
        };
      }
      case 'recent':
        return {
          lead: <Icon name="history" size={14} tone="faint" />,
          name: choice.entry.label,
          detail: null,
          trail: small(words.format.dateTime(choice.entry.at)),
        };
    }
  };
  const { lead, name, detail, trail } = drawn();
  const isOperation =
    choice.kind === 'operation' || (choice.kind === 'recent' && choice.entry.kind === 'operation');
  // What was typed stands out in the name that it was found by.
  const title = inParts(name, typed).map(({ text, isTyped }, place) => (
    <Text key={place} weight={isTyped ? 600 : 400}>
      {text}
    </Text>
  ));
  return (
    <Pressable
      nativeID={id}
      role="option"
      aria-label={name}
      aria-selected={isChosen}
      // It can be chosen, to read what it does and who may. react-native-web says "disabled" only of what cannot.
      ref={(node) => {
        if (node !== null && 'setAttribute' in node)
          (node as unknown as Element).setAttribute('aria-disabled', String(needs !== null));
      }}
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
      <View style={{ width: leadWidth, alignItems: isOperation ? 'flex-start' : 'center' }}>{lead}</View>
      <View style={{ flex: 1, minWidth: 0 }}>
        {isOperation ? <Mono lines={1}>{title}</Mono> : <Text lines={1}>{title}</Text>}
        {detail === null || detail === '' ? null : (
          <Text size="small" tone="dim" lines={1}>
            {detail}
          </Text>
        )}
      </View>
      {needs === null ? trail : small(words('refused.role', { role: words.role(needs) }))}
      {isChosen ? <Kbd>{enterKey}</Kbd> : null}
    </Pressable>
  );
}
