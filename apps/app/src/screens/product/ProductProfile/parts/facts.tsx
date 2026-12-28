/**
 * The fact sheet: each claim that a draft may state, with where it comes from and who confirmed it. The check of it
 * cannot be switched off, and no agent of the platform can confirm a fact (23 section 4).
 */
import { stateWord } from '@superseo/i18n';
import { ActAnswer, ActButton, ListReading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { useEveryPage } from '@superseo/screens/data';
import { type DataOf, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { ActorName, RecordLink } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import {
  Button,
  Card,
  Checkbox,
  Chip,
  Col,
  DateInput,
  Empty,
  Field,
  Heading,
  Mono,
  Row,
  Segments,
  Select,
  Stack,
  Table,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import { Asking, separator, useTold, WordsInput } from '../../ProductOverview/parts/shared.tsx';
import type { Source } from './sources.tsx';

const { useReadPages, useAct, useForm, useParams, useGo } = screenHooks('ProductProfile');

export type Fact = DataOf<'main', 'fact.list'>['items'][number];
type Standing = DataOf<'main', 'standing.list'>['items'][number];

const standingStateWords = {
  active: 'productProfile.fact.standing_state.active',
  paused: 'productProfile.fact.standing_state.paused',
} as const satisfies Record<Fact['standing_approvals'][number]['state'], string>;

/** What a change of the sheet makes old: the profile counts what waits, and drafts are checked again. */
const refresh = ['fact.list', 'product.profile_get', 'product.list', 'draft.list', 'standing.list'] as const;

const filters = ['all', 'confirmed', 'proposed', 'changed'] as const;
type Filter = (typeof filters)[number];
const filterWords = {
  all: 'productProfile.fact.filter.all',
  confirmed: 'productProfile.fact.filter.confirmed',
  proposed: 'productProfile.fact.filter.proposed',
  changed: 'productProfile.fact.filter.changed',
} as const satisfies Record<Filter, string>;

export const isChanged = ({ source, state }: Fact): boolean =>
  source.changed_at !== null && state === 'confirmed';
const isOnSheet = ({ state }: Fact) => state === 'confirmed' || state === 'proposed';
const fits: Readonly<Record<Filter, (fact: Fact) => boolean>> = {
  all: isOnSheet,
  confirmed: ({ state }) => state === 'confirmed',
  proposed: ({ state }) => state === 'proposed',
  changed: isChanged,
};

/** A new fact, or other words for one that is there. That one stays in force until the change is confirmed. */
function Propose({
  product,
  fact,
  sources,
  onClose,
  onDone,
}: {
  product: Product;
  fact: Fact | null;
  sources: readonly Source[];
  onClose: () => void;
  onDone: (says: string) => void;
}) {
  const { t } = useWords();
  const { words } = useEngine();
  const form = useForm('fact.propose', {
    initial: {
      product_id: fact === null ? product.id : fact.product_id,
      statement: fact?.statement ?? '',
      source: {
        ...(fact?.source.source_id == null ? {} : { source_id: fact.source.source_id }),
        ...(fact?.source.place == null ? {} : { place: fact.source.place }),
      },
      is_public: fact?.is_public ?? true,
      valid_until: fact?.valid_until ?? null,
      ...(fact === null ? {} : { replaces_fact_id: fact.id }),
    },
    refresh,
    onDone: () => onDone(t('productProfile.fact.proposed')),
  });
  const source = form.values.source ?? {};
  const isPublic = form.field('is_public');
  const until = form.field('valid_until');
  const statement = form.field('statement');
  const isReady = (statement.value ?? '').trim() !== '';
  const setSource = (change: Partial<typeof source>) => {
    const next = { ...source, ...change };
    form.set({
      source: Object.fromEntries(
        Object.entries(next).filter(([, value]) => value !== '' && value !== undefined),
      ),
    });
  };
  return (
    <Asking
      title={t(fact === null ? 'productProfile.fact.add' : 'productProfile.fact.change')}
      about={t(fact === null ? 'productProfile.fact.add_about' : 'productProfile.fact.change_about')}
      onClose={onClose}
      anchor="propose-fact"
      footer={
        <ActButton
          form={form}
          label={t('productProfile.fact.propose')}
          kind="ink"
          anchor="propose-fact-act"
          disabled={!isReady}
          reason={isReady ? undefined : t('productProfile.fact.needs_words')}
        />
      }
    >
      <WordsInput
        field={statement}
        label={t('productProfile.fact.statement')}
        rows={2}
        maxLength={1000}
        anchor="field-statement"
      />
      <Field
        label={t('productProfile.fact.source')}
        note={t('ui.optional')}
        error={form.field('source').error}
      >
        <Select
          value={source.source_id ?? ''}
          onChange={(source_id) => setSource({ source_id })}
          closeLabel={words('answer.close')}
          options={[
            { value: '', label: t('productProfile.fact.no_source') },
            ...sources.map(({ id, name }) => ({ value: id, label: name })),
          ]}
          anchor="field-source"
        />
      </Field>
      <WordsInput
        field={{ value: source.place, onChange: (place) => setSource({ place }), error: undefined }}
        label={t('productProfile.fact.place')}
        hint={t('productProfile.fact.place_about')}
        maxLength={500}
        anchor="field-place"
      />
      <Field
        label={t('productProfile.fact.until')}
        hint={t('productProfile.fact.until_about')}
        error={until.error}
      >
        <DateInput
          value={until.value ?? ''}
          onChange={(day) => until.onChange(day === '' ? null : day)}
          anchor="field-until"
        />
      </Field>
      <Checkbox
        label={t('productProfile.fact.public')}
        detail={t('productProfile.fact.public_about')}
        checked={isPublic.value ?? true}
        onChange={isPublic.onChange}
        anchor="field-public"
      />
    </Asking>
  );
}

function Reject({
  fact,
  onClose,
  onDone,
}: {
  fact: Fact;
  onClose: () => void;
  onDone: (says: string) => void;
}) {
  const { t } = useWords();
  const form = useForm('fact.reject', {
    initial: { fact_id: fact.id, reason: '' },
    refresh,
    onDone: () => onDone(t('productProfile.fact.rejected')),
  });
  return (
    <Asking
      title={t('productProfile.fact.reject_title')}
      about={fact.statement}
      onClose={onClose}
      anchor="reject-fact"
      footer={
        <ActButton form={form} label={t('productProfile.fact.reject')} kind="ink" anchor="reject-fact-act" />
      }
    >
      <WordsInput
        field={form.field('reason')}
        label={t('productProfile.reason')}
        rows={2}
        maxLength={1000}
        anchor="field-reason"
      />
    </Asking>
  );
}

/** Where a fact was read: the name of the source, and the place in it. */
function Origin({ fact, sources }: { fact: Fact; sources: readonly Source[] }) {
  const { t } = useWords();
  const { source } = fact;
  const from = sources.find(({ id }) => id === source.source_id);
  const place = source.place ?? source.url;
  return (
    <Col gap={2}>
      <Text size="small">{from?.what ?? t('productProfile.fact.by_hand')}</Text>
      {place === null ? null : (
        <Mono size="tiny" tone="faint">
          {place}
        </Mono>
      )}
    </Col>
  );
}

export function FactSheet({
  product,
  list,
  isWhole,
  sources,
}: {
  product: Product;
  list: ReadPages<DataOf<'main', 'fact.list'>>;
  isWhole: boolean;
  sources: readonly Source[];
}) {
  const { t, format, locale } = useWords();
  const go = useGo();
  const [params, setParams] = useParams();
  const [told, tell] = useTold();
  const [open, setOpen] = useState<{
    readonly what: 'propose' | 'reject';
    readonly fact: Fact | null;
  } | null>(null);
  const [isOffShown, setOffShown] = useState(false);
  const checked = (count: number) => t('productProfile.checked_again', { count });
  const confirm = useAct('fact.confirm', {
    refresh,
    onDone: ({ drafts_checked_again }) =>
      tell([t('productProfile.fact.confirmed'), checked(drafts_checked_again)].join(' ')),
  });
  const retire = useAct('fact.retire', {
    refresh,
    onDone: ({ drafts_checked_again, standing_approvals_paused }) =>
      tell(
        [
          t('productProfile.fact.retired'),
          checked(drafts_checked_again),
          ...(standing_approvals_paused.length === 0
            ? []
            : [t('productProfile.fact.paused', { count: standing_approvals_paused.length })]),
        ].join(' '),
      ),
  });
  const learn = useAct('product.learn', {
    refresh: ['product.profile_get', 'source.list'],
    onDone: () => tell(t('productProfile.source.reading')),
  });
  const { whyNot: proposeWhyNot } = useAct('fact.propose');
  const { whyNot: rejectWhyNot } = useAct('fact.reject');
  const standings = useReadPages(
    'standing.list',
    { product_id: product.id, limit: 100 },
    { events: ['standing.*'] },
  );
  useEveryPage(standings);
  const standingById = new Map<string, Standing>(standings.items.map((one) => [one.id, one]));

  const facts = list.items;
  const factNoById = new Map(facts.map((fact, index) => [fact.id, `F${format.number(index + 1)}`]));
  const filter = params.facts ?? 'all';
  const shown = facts.filter(fits[filter]);
  const off = facts.filter((fact) => !isOnSheet(fact));
  const first = facts.find(({ state }) => state === 'proposed') ?? null;
  const replaced = first === null ? undefined : facts.find(({ id }) => id === first.replaces_fact_id);
  const isArchived = product.state === 'archived';
  const archivedReason = isArchived ? t('productProfile.archived.about') : undefined;
  const done = (says: string) => {
    setOpen(null);
    tell(says);
  };
  const buttons = (fact: Fact, isLarge: boolean) => (
    <Row wrap gap={6}>
      {fact.state !== 'proposed' ? null : (
        <Row wrap gap={6} align="center">
          <ActButton
            act={confirm}
            input={{ fact_id: fact.id }}
            label={t('productProfile.fact.confirm')}
            name={t('productProfile.fact.confirm_name', { fact: fact.statement })}
            kind={isLarge ? 'primary' : 'plain'}
            size="small"
            icon="check"
            disabled={isArchived}
            reason={archivedReason}
            anchor={`confirm-${fact.id}`}
            elsewhere
          />
          <Text size="tiny" tone="faint">
            {t('productProfile.person_only')}
          </Text>
        </Row>
      )}
      {isOnSheet(fact) ? (
        <Button
          label={t(isLarge ? 'productProfile.fact.change' : 'productProfile.fact.change_short')}
          name={t(isLarge ? 'productProfile.fact.change_name' : 'productProfile.fact.change_short_name', {
            fact: fact.statement,
          })}
          size="small"
          kind={isLarge ? 'plain' : 'ghost'}
          anchor={`change-${fact.id}`}
          disabled={isArchived || proposeWhyNot !== null}
          reason={archivedReason ?? proposeWhyNot ?? undefined}
          call={{ operation: 'fact.propose', input: { replaces_fact_id: fact.id } }}
          onPress={() => setOpen({ what: 'propose', fact })}
        />
      ) : null}
      {fact.state === 'proposed' ? (
        <Button
          label={t('productProfile.fact.reject')}
          name={t('productProfile.fact.reject_name', { fact: fact.statement })}
          size="small"
          kind={isLarge ? 'plain' : 'ghost'}
          anchor={`reject-${fact.id}`}
          disabled={isArchived || rejectWhyNot !== null}
          reason={archivedReason ?? rejectWhyNot ?? undefined}
          call={{ operation: 'fact.reject', input: { fact_id: fact.id } }}
          onPress={() => setOpen({ what: 'reject', fact })}
        />
      ) : null}
      {fact.state === 'confirmed' ? (
        <ActButton
          act={retire}
          input={{ fact_id: fact.id }}
          label={t('productProfile.fact.retire')}
          name={t('productProfile.fact.retire_name', { fact: fact.statement })}
          size="small"
          kind="ghost"
          disabled={isArchived}
          reason={archivedReason}
          anchor={`retire-${fact.id}`}
          elsewhere
        />
      ) : null}
    </Row>
  );

  /** What else is true of a fact, under its words. */
  const marks = (fact: Fact) => {
    const { source, standing_approvals: standing } = fact;
    const said = [
      ...(fact.product_id === null ? [t('productProfile.fact.of_all')] : []),
      ...(fact.is_public ? [] : [t('productProfile.fact.not_public')]),
      ...(source.from_outside ? [t('productProfile.fact.from_outside')] : []),
      ...(fact.valid_until === null
        ? []
        : [t('productProfile.fact.valid_until', { day: format.date(fact.valid_until) })]),
      ...(fact.rejected === null ? [] : [fact.rejected.reason]),
    ];
    return (
      <>
        {said.length === 0 ? null : (
          <Text size="small" tone="faint">
            {said.join(separator)}
          </Text>
        )}
        {source.changed_at === null ? null : (
          <Row wrap gap={8}>
            <Chip state="watch">
              {t('productProfile.fact.changed', { day: format.day(source.changed_at) })}
            </Chip>
            {source.source_id === null || fact.state !== 'confirmed' ? null : (
              <ActButton
                act={learn}
                input={{ product_id: product.id, source_id: source.source_id }}
                label={t('productProfile.fact.check')}
                name={t('productProfile.fact.check_name', { fact: fact.statement })}
                size="small"
                kind="ghost"
                disabled={isArchived}
                reason={archivedReason}
                anchor={`check-${fact.id}`}
                elsewhere
              />
            )}
          </Row>
        )}
        {(() => {
          const active = standing.filter(({ state }) => state === 'active');
          const paused = standing.filter(({ state }) => state === 'paused');
          const renderOne = ({ id, sentence, state }: Fact['standing_approvals'][number]) => {
            const detail = standingById.get(id);
            const label =
              detail === undefined
                ? sentence
                : t('productProfile.fact.standing_until', { sentence, day: format.day(detail.ends_at) });
            return (
              <Row key={id} wrap gap={6} align="center">
                <Chip state={state === 'active' ? 'sea' : 'watch'}>{t(standingStateWords[state])}</Chip>
                <RecordLink kind="standing_approvals" id={id}>
                  {label}
                </RecordLink>
              </Row>
            );
          };
          return (
            <>
              {active.length === 0 ? null : (
                <Stack gap={4}>
                  <Text size="small" tone="watch">
                    {t('productProfile.fact.standing', { count: active.length })}
                  </Text>
                  {active.map(renderOne)}
                </Stack>
              )}
              {paused.length === 0 ? null : (
                <Stack gap={4}>
                  <Text size="small" tone="dim">
                    {t('productProfile.fact.standing_paused', { count: paused.length })}
                  </Text>
                  {paused.map(renderOne)}
                </Stack>
              )}
            </>
          );
        })()}
      </>
    );
  };

  return (
    <Card
      title={t('productProfile.fact.title')}
      level={2}
      note={isWhole ? format.number(facts.filter(isOnSheet).length) : undefined}
      body="flush"
      anchor="fact-sheet"
      actions={
        <Row wrap gap={8}>
          <Segments
            label={t('productProfile.fact.filters')}
            value={filter}
            onChange={(next) => setParams({ facts: next === 'all' ? null : next })}
            options={filters.map((value) => ({
              value,
              label: t(filterWords[value]),
              ...(isWhole ? { count: format.number(facts.filter(fits[value]).length) } : {}),
            }))}
            anchor="facts-filter"
          />
          <Button
            label={t('productProfile.fact.add')}
            icon="plus"
            size="small"
            anchor="add-fact"
            disabled={isArchived || proposeWhyNot !== null}
            reason={archivedReason ?? proposeWhyNot ?? undefined}
            call={{ operation: 'fact.propose', input: { product_id: product.id } }}
            onPress={() => setOpen({ what: 'propose', fact: null })}
          />
        </Row>
      }
      footer={
        <Stack gap={8}>
          <Text size="small" tone="dim">
            {t('productProfile.fact.about')}
          </Text>
          {off.length === 0 ? null : (
            <Row>
              <Button
                label={t('productProfile.fact.off', { count: off.length })}
                size="small"
                kind="ghost"
                expanded={isOffShown}
                iconEnd={isOffShown ? 'up' : 'down'}
                anchor="facts-off"
                onPress={() => setOffShown(!isOffShown)}
              />
            </Row>
          )}
          {isOffShown
            ? off.map((fact) => (
                <Stack key={fact.id} gap={2} anchor={`fact-${fact.id}`} label={fact.statement}>
                  <Row wrap gap={8}>
                    <Chip>{stateWord(locale, 'facts', fact.state)}</Chip>
                    <Text size="small">{fact.statement}</Text>
                  </Row>
                  {marks(fact)}
                </Stack>
              ))
            : null}
        </Stack>
      }
    >
      <Stack gap={0}>
        {told}
        <ActAnswer act={confirm} label={t('productProfile.fact.confirm')} />
        <ActAnswer act={retire} label={t('productProfile.fact.retire')} />
        <ActAnswer act={learn} label={t('productProfile.fact.check')} />
        <ListReading read={list} empty={<Empty icon="check">{t('productProfile.fact.none')}</Empty>}>
          {() => (
            <Stack gap={0}>
              {first === null || filter === 'confirmed' || filter === 'changed' ? null : (
                <Stack gap={12} pad={16} anchor="waiting-fact" label={first.statement}>
                  <Row wrap gap={8}>
                    <Chip state="magenta">{t('productProfile.waits_for_you')}</Chip>
                    <Text size="small" tone="dim">
                      {t('productProfile.fact.proposed_by', {
                        name: first.proposed.by?.name ?? t('productProfile.platform'),
                        day: format.day(first.proposed.at),
                      })}
                    </Text>
                  </Row>
                  <Heading level={3} size="heading">
                    {first.statement}
                  </Heading>
                  {replaced === undefined ? null : (
                    <Text size="small" tone="dim">
                      {t('productProfile.fact.replaces', { fact: replaced.statement })}
                    </Text>
                  )}
                  <Text size="small" tone="dim">
                    {t('productProfile.fact.confirm_about')}
                  </Text>
                  <Row wrap gap={8}>
                    {buttons(first, true)}
                    <Button
                      label={t('productProfile.fact.ask')}
                      icon="chat"
                      size="small"
                      kind="ghost"
                      href={go.to('Chats', {})}
                      anchor="ask-learner"
                    />
                  </Row>
                </Stack>
              )}
              {shown.length === 0 ? (
                <Empty icon="filter">{t('productProfile.fact.no_match')}</Empty>
              ) : (
                <Table
                  label={t('productProfile.fact.title')}
                  rows={shown}
                  keyOf={({ id }) => id}
                  anchorOf={({ id }) => `fact-${id}`}
                  minWidth={960}
                  columns={[
                    {
                      key: 'no',
                      head: t('productProfile.fact.no'),
                      share: 0.45,
                      text: ({ id }) => factNoById.get(id) ?? '',
                      cell: ({ id }) => (
                        <Mono size="small" tone="faint">
                          {factNoById.get(id) ?? ''}
                        </Mono>
                      ),
                    },
                    {
                      key: 'claim',
                      head: t('productProfile.fact.claim'),
                      share: 3.1,
                      text: ({ statement }) => statement,
                      cell: (fact) => (
                        <Col gap={4}>
                          <Text weight={fact.state === 'proposed' ? 600 : 400}>{fact.statement}</Text>
                          {marks(fact)}
                        </Col>
                      ),
                    },
                    {
                      key: 'from',
                      head: t('productProfile.fact.from'),
                      share: 1.5,
                      text: ({ source }) => source.place ?? source.url ?? t('productProfile.fact.by_hand'),
                      cell: (fact) => <Origin fact={fact} sources={sources} />,
                    },
                    {
                      key: 'drafts',
                      head: t('productProfile.fact.drafts'),
                      share: 1.1,
                      text: ({ standing_approvals }) =>
                        standing_approvals.length === 0
                          ? t('productProfile.fact.drafts_none')
                          : t('productProfile.fact.drafts_standing', { count: standing_approvals.length }),
                      cell: ({ standing_approvals }) =>
                        standing_approvals.length === 0 ? (
                          <Text size="small" tone="faint">
                            {t('productProfile.fact.drafts_none')}
                          </Text>
                        ) : (
                          <Text size="small" face="mono">
                            {t('productProfile.fact.drafts_standing', { count: standing_approvals.length })}
                          </Text>
                        ),
                    },
                    {
                      key: 'by',
                      head: t('productProfile.fact.by'),
                      share: 1.2,
                      text: ({ confirmed }) => confirmed?.by?.name ?? t('productProfile.waits_for_you'),
                      cell: ({ confirmed }) =>
                        confirmed === null ? (
                          <Chip state="magenta">{t('productProfile.waits_for_you')}</Chip>
                        ) : confirmed.by === null ? (
                          <Text size="small">{t('productProfile.platform')}</Text>
                        ) : (
                          <ActorName actor={confirmed.by} />
                        ),
                    },
                    {
                      key: 'when',
                      head: t('productProfile.fact.when'),
                      share: 0.85,
                      cell: ({ confirmed }) => (confirmed === null ? '' : format.date(confirmed.at)),
                    },
                    {
                      key: 'acts',
                      head: t('productProfile.fact.acts'),
                      share: 1.6,
                      quiet: true,
                      text: () => '',
                      cell: (fact) =>
                        fact.id === first?.id && filter !== 'confirmed' && filter !== 'changed'
                          ? null
                          : buttons(fact, false),
                    },
                  ]}
                />
              )}
            </Stack>
          )}
        </ListReading>
      </Stack>
      {open?.what === 'propose' ? (
        <Propose
          key={open.fact?.id ?? 'new'}
          product={product}
          fact={open.fact}
          sources={sources}
          onClose={() => setOpen(null)}
          onDone={done}
        />
      ) : null}
      {open?.what === 'reject' && open.fact !== null ? (
        <Reject fact={open.fact} onClose={() => setOpen(null)} onDone={done} />
      ) : null}
    </Card>
  );
}
