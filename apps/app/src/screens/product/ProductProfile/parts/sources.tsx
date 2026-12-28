/** The links and papers that the profile was read from: when each was read last, and what was learned from it. */
import { ActAnswer, ActButton, ListReading, Reading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { type DataOf, screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import { Outside } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import {
  Button,
  Card,
  Checkbox,
  Chip,
  type ChipProps,
  Drawer,
  Empty,
  Facts,
  Field,
  Row,
  Rule,
  Select,
  Stack,
  Table,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import { Asking, LinesInput, useTold, WordsInput } from '../../ProductOverview/parts/shared.tsx';

const { useRead, useAct, useForm, useGo } = screenHooks('ProductProfile');

export type Source = DataOf<'main', 'source.list'>['items'][number];

const refresh = ['source.list', 'fact.list', 'product.profile_get', 'product.get'] as const;

const kindWords = {
  site: 'productProfile.source.kind.site',
  store_listing: 'productProfile.source.kind.store_listing',
  repository: 'productProfile.source.kind.repository',
  documents: 'productProfile.source.kind.documents',
} as const satisfies Record<Source['kind'], string>;
const readWords = {
  site: 'productProfile.source.pages',
  documents: 'productProfile.source.pages',
  repository: 'productProfile.source.files',
  store_listing: 'productProfile.source.entries',
} as const satisfies Record<Source['kind'], string>;
const stateWords = {
  pending: 'productProfile.source.state.pending',
  reading: 'productProfile.source.state.reading',
  read: 'productProfile.source.state.read',
  failed: 'productProfile.source.state.failed',
  needs_sign_in: 'productProfile.source.state.needs_sign_in',
} as const satisfies Record<Source['read_state'], string>;
const looks = {
  pending: 'plain',
  reading: 'sea',
  read: 'fair',
  failed: 'foul',
  needs_sign_in: 'magenta',
} as const satisfies Record<Source['read_state'], ChipProps['state']>;
const routeWords = {
  api: 'productProfile.source.route.api',
  fetch: 'productProfile.source.route.fetch',
  github_app: 'productProfile.source.route.github_app',
  browser: 'productProfile.source.route.browser',
} as const satisfies Record<NonNullable<Source['read_route']>, string>;

function Add({
  product,
  onClose,
  onDone,
}: {
  product: Product;
  onClose: () => void;
  onDone: (says: string) => void;
}) {
  const { t } = useWords();
  const { words } = useEngine();
  const form = useForm('source.add', {
    initial: { product_id: product.id, url: '', is_demo: false },
    refresh,
    onDone: ({ name }) => onDone(t('productProfile.source.added', { name })),
  });
  const kind = form.field('kind');
  const demo = form.field('is_demo');
  const url = form.field('url');
  const isReady = (url.value ?? '').trim() !== '';
  return (
    <Asking
      title={t('productProfile.source.add')}
      about={t('productProfile.source.add_about')}
      onClose={onClose}
      anchor="add-source"
      footer={
        <ActButton
          form={form}
          label={t('productProfile.source.add')}
          kind="ink"
          anchor="add-source-act"
          disabled={!isReady}
          reason={isReady ? undefined : t('productProfile.source.needs_link')}
        />
      }
    >
      <WordsInput
        field={url}
        label={t('productProfile.source.link')}
        type="url"
        maxLength={2000}
        anchor="field-url"
      />
      <Field label={t('productProfile.source.is')} error={kind.error}>
        <Select
          value={kind.value ?? ''}
          onChange={(next) => kind.onChange(next === '' ? undefined : next)}
          closeLabel={words('answer.close')}
          options={[
            { value: '', label: t('productProfile.source.by_address') },
            { value: 'site', label: t('productProfile.source.kind.site') },
            { value: 'documents', label: t('productProfile.source.kind.documents') },
          ]}
          anchor="field-source-kind"
        />
      </Field>
      <Checkbox
        label={t('productProfile.source.demo')}
        detail={t('productProfile.source.demo_about')}
        checked={demo.value ?? false}
        onChange={demo.onChange}
        anchor="field-demo"
      />
    </Asking>
  );
}

/** What a pull request may touch, for a repository, and whether the source holds demo data. */
function Settings({ source: one }: { source: Source }) {
  const { t } = useWords();
  const isRepository = one.kind === 'repository';
  const source = {
    is_demo: one.is_demo,
    ...(isRepository
      ? {
          repository: one.repository ?? '',
          pr_paths: [...one.pull_requests.paths],
          pr_base_branch: one.pull_requests.base_branch,
        }
      : {}),
  };
  const form = useForm('source.update', { initial: { source_id: one.id, ...source }, source, refresh });
  const demo = form.field('is_demo');
  const branch = form.field('pr_base_branch');
  return (
    <Card title={t('productProfile.source.settings')} level={3}>
      <Stack gap={12}>
        <ChangedNote
          changed={form.changed}
          labels={{
            repository: t('productProfile.source.repository'),
            pr_paths: t('productProfile.source.paths'),
            pr_base_branch: t('productProfile.source.branch'),
            is_demo: t('productProfile.source.demo'),
          }}
        />
        {isRepository ? (
          <>
            <WordsInput
              field={form.field('repository')}
              label={t('productProfile.source.repository')}
              maxLength={200}
              anchor="field-repository"
            />
            <LinesInput
              field={form.field('pr_paths')}
              label={t('productProfile.source.paths')}
              hint={t('productProfile.source.paths_about')}
              anchor="field-paths"
            />
            <WordsInput
              field={{ ...branch, onChange: (text) => branch.onChange(text === '' ? null : text) }}
              label={t('productProfile.source.branch')}
              hint={t('productProfile.source.branch_about')}
              maxLength={200}
              anchor="field-branch"
            />
          </>
        ) : null}
        <Checkbox
          label={t('productProfile.source.demo')}
          detail={t('productProfile.source.demo_about')}
          checked={demo.value ?? false}
          onChange={demo.onChange}
          anchor="field-is-demo"
        />
        <ActButton
          form={form}
          label={t('productProfile.source.save')}
          done={t('productProfile.source.saved')}
          kind="ink"
          anchor="save-source"
          disabled={!form.isDirty}
          reason={form.isDirty ? undefined : t('productProfile.nothing_changed')}
        />
      </Stack>
    </Card>
  );
}

/** The text of the source as it stands there now. Every word of it is from outside. */
function SourceText({ source }: { source: Source }) {
  const { t, format } = useWords();
  const [path, setPath] = useState('');
  const [asked, setAsked] = useState<string | null>(null);
  const read = useRead(
    'source.read',
    asked === null ? null : { source_id: source.id, ...(asked === '' ? {} : { path: asked }) },
    { events: [] },
  );
  return (
    <Stack gap={12}>
      {source.kind === 'site' || source.kind === 'repository' ? (
        <WordsInput
          field={{ value: path, onChange: setPath, error: undefined }}
          label={t('productProfile.source.path')}
          hint={t('productProfile.source.path_about')}
          maxLength={2000}
          anchor="field-path"
        />
      ) : null}
      <Row>
        <Button
          label={t('productProfile.source.show')}
          icon="eye"
          size="small"
          anchor="read-source"
          busy={read.state === 'loading'}
          call={{ operation: 'source.read', input: { source_id: source.id } }}
          onPress={() => setAsked(path.trim())}
        />
      </Row>
      <Reading read={read}>
        {(data) => (
          <Stack gap={8} anchor="source-text" label={data.path}>
            <Text size="small" tone="dim">
              {t('productProfile.source.read_now', { path: data.path, at: format.dateTime(data.read_at) })}
            </Text>
            {read.outside.map((text) => (
              <Outside key={text.source} text={text} />
            ))}
            {read.outside.length === 0 ? (
              <Text size="small">{t('productProfile.source.no_text')}</Text>
            ) : null}
            {data.is_cut ? (
              <Text size="small" tone="watch">
                {t('productProfile.source.cut')}
              </Text>
            ) : null}
          </Stack>
        )}
      </Reading>
    </Stack>
  );
}

function OneSource({
  source,
  acts,
  product,
  onClose,
}: {
  source: Source;
  acts: ReturnType<typeof useSourceActs>;
  product: Product;
  onClose: () => void;
}) {
  const { t, format } = useWords();
  const { words } = useEngine();
  useHold('dialog', true);
  return (
    <Drawer
      open
      title={source.name}
      eyebrow={t(kindWords[source.kind])}
      closeLabel={words('answer.close')}
      onClose={onClose}
      width="wide"
      anchor="source"
    >
      <Stack gap={16}>
        {source.read_error === null ? null : (
          <Text tone="foul" anchor="source-error">
            {source.read_error}
          </Text>
        )}
        <Facts
          items={[
            ...(source.url === null
              ? []
              : [{ key: 'address', term: t('productProfile.source.address'), value: source.url }]),
            {
              key: 'route',
              term: t('productProfile.source.by'),
              value:
                source.read_route === null ? t('productProfile.not_said') : t(routeWords[source.read_route]),
            },
            {
              key: 'added',
              term: t('productProfile.source.added_by'),
              value: t('productProfile.source.added_at', {
                name: source.added.by?.name ?? t('productProfile.platform'),
                day: format.date(source.added.at),
              }),
            },
            {
              key: 'facts',
              term: t('productProfile.source.learned'),
              value: t('productProfile.source.facts', {
                confirmed: format.number(source.facts.confirmed),
                proposed: format.number(source.facts.proposed),
                changed: format.number(source.facts.source_changed),
              }),
            },
          ]}
        />
        <Row wrap gap={8}>
          <ActButton
            act={acts.learn}
            input={{ product_id: product.id, source_id: source.id }}
            label={t('productProfile.source.again')}
            icon="refresh"
            size="small"
            disabled={product.state === 'archived'}
            reason={product.state === 'archived' ? t('productProfile.archived.about') : undefined}
            anchor="read-again"
          />
          <ActButton
            act={acts.remove}
            input={{ source_id: source.id }}
            label={t('productProfile.source.remove')}
            icon="trash"
            size="small"
            kind="danger"
            disabled={product.state === 'archived'}
            reason={product.state === 'archived' ? t('productProfile.archived.about') : undefined}
            anchor="remove-source"
          />
        </Row>
        <Rule />
        <SourceText source={source} />
        <Settings source={source} />
      </Stack>
    </Drawer>
  );
}

function useSourceActs(tell: (says: string) => void, onGone: () => void) {
  const { t } = useWords();
  const learn = useAct('product.learn', { refresh });
  const remove = useAct('source.remove', {
    refresh,
    onDone: ({ source, facts_marked }) => {
      onGone();
      tell(
        [
          t('productProfile.source.removed', { name: source.name }),
          t('productProfile.source.marked', { count: facts_marked }),
        ].join(' '),
      );
    },
  });
  return { learn, remove };
}

export function Sources({
  product,
  list,
}: {
  product: Product;
  list: ReadPages<DataOf<'main', 'source.list'>>;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const [told, tell] = useTold();
  const [open, setOpen] = useState<string | null>(null);
  const [isAdding, setAdding] = useState(false);
  const acts = useSourceActs(tell, () => setOpen(null));
  const { whyNot: addWhyNot } = useAct('source.add');
  const chosen = list.items.find(({ id }) => id === open);
  const state = ({ read_state, facts }: Source): { look: ChipProps['state']; says: string } =>
    read_state === 'read' && facts.source_changed > 0
      ? { look: 'watch', says: t('productProfile.source.changed', { count: facts.source_changed }) }
      : read_state === 'read' && facts.proposed > 0
        ? { look: 'magenta', says: t('productProfile.source.new', { count: facts.proposed }) }
        : { look: looks[read_state], says: t(stateWords[read_state]) };
  return (
    <Card
      title={t('productProfile.source.title')}
      level={2}
      body="flush"
      anchor="sources"
      actions={
        <Button
          label={t('productProfile.source.add')}
          icon="plus"
          size="small"
          anchor="open-add-source"
          disabled={product.state === 'archived' || addWhyNot !== null}
          reason={
            (product.state === 'archived' ? t('productProfile.archived.about') : undefined) ??
            addWhyNot ??
            undefined
          }
          call={{ operation: 'source.add', input: { product_id: product.id } }}
          onPress={() => setAdding(true)}
        />
      }
      footer={
        <Row wrap gap={12}>
          <Text size="small" tone="dim">
            {t('productProfile.source.log')}
          </Text>
          <Button
            label={t('productProfile.source.open_log')}
            size="small"
            kind="ghost"
            anchor="open-access-log"
            {...go.way('AccessLog', {})}
          />
        </Row>
      }
    >
      {told}
      {chosen === undefined ? (
        <ActAnswer act={acts.remove} label={t('productProfile.source.remove')} />
      ) : null}
      <ListReading read={list} empty={<Empty icon="link">{t('productProfile.source.none')}</Empty>}>
        {(items) => (
          <Table
            label={t('productProfile.source.title')}
            rows={items}
            keyOf={({ id }) => id}
            anchorOf={({ id }) => `source-${id}`}
            onOpen={({ id }) => setOpen(id)}
            selected={open ?? undefined}
            minWidth={560}
            columns={[
              {
                key: 'source',
                head: t('productProfile.source.source'),
                share: 2.4,
                text: ({ name }) => name,
                cell: ({ name, kind, read_count }) => (
                  <Stack gap={2}>
                    <Text weight={600}>{name}</Text>
                    <Text size="small" tone="faint">
                      {t(readWords[kind], { count: read_count })}
                    </Text>
                  </Stack>
                ),
              },
              { key: 'kind', head: t('productProfile.source.what'), share: 1.2, cell: ({ what }) => what },
              {
                key: 'learned',
                head: t('productProfile.source.learned'),
                share: 1,
                cell: ({ facts }) => t('productProfile.source.fact_count', { count: facts.confirmed }),
              },
              {
                key: 'read',
                head: t('productProfile.source.last'),
                share: 1.2,
                cell: ({ last_read_at }) =>
                  last_read_at === null ? t('productProfile.source.never') : format.dateTime(last_read_at),
              },
              {
                key: 'state',
                head: t('productProfile.source.state'),
                share: 1.2,
                text: (source) => state(source).says,
                cell: (source) => <Chip state={state(source).look}>{state(source).says}</Chip>,
              },
            ]}
          />
        )}
      </ListReading>
      {chosen === undefined ? null : (
        <OneSource
          key={chosen.id}
          source={chosen}
          acts={acts}
          product={product}
          onClose={() => setOpen(null)}
        />
      )}
      {isAdding ? (
        <Add
          product={product}
          onClose={() => setAdding(false)}
          onDone={(says) => {
            setAdding(false);
            tell(says);
          }}
        />
      ) : null}
    </Card>
  );
}
