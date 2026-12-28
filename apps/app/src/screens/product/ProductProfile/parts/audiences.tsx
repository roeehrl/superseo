/** Who the product is for: each group with the traits that a public fact can check, and the campaigns that use it. */
import { stateWord } from '@superseo/i18n';
import { ActAnswer, ActButton, ListReading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import { DecidedWithoutYou, DecisionWaits } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import {
  Badge,
  Button,
  Card,
  Chip,
  Empty,
  Facts,
  Link,
  Row,
  SectionHead,
  Stack,
  Text,
  useTheme,
} from '@superseo/ui';
import { useState } from 'react';
import { View } from 'react-native';
import { Asking, LinesInput, useTold, WordsInput } from '../../ProductOverview/parts/shared.tsx';

const { useReadPages, useAct, useForm, useGo } = screenHooks('ProductProfile');

type Audience = DataOf<'main', 'audience.list'>['items'][number];
type Campaign = DataOf<'main', 'campaign.list'>['items'][number];

const refresh = ['audience.list', 'campaign.list', 'product.profile_get', 'product.list'] as const;

function Save({
  product,
  audience,
  onClose,
  onDone,
}: {
  product: Product;
  audience: Audience | null;
  onClose: () => void;
  onDone: (says: string) => void;
}) {
  const { t } = useWords();
  const source =
    audience === null
      ? undefined
      : {
          name: audience.name,
          description: audience.description,
          traits: [...audience.traits],
          roles: [...audience.roles],
          signals: [...audience.signals],
          disqualifiers: [...audience.disqualifiers],
        };
  const form = useForm('audience.save', {
    initial: {
      ...(audience === null ? { product_id: product.id, name: '' } : { audience_id: audience.id }),
      ...source,
    },
    ...(source === undefined ? {} : { source }),
    refresh,
    onDone: ({ name }) => onDone(t('productProfile.audience.saved', { name })),
  });
  const name = form.field('name');
  const isReady = (name.value ?? '').trim() !== '' && form.isDirty;
  return (
    <Asking
      title={t(audience === null ? 'productProfile.audience.add' : 'productProfile.audience.edit')}
      about={t('productProfile.audience.save_about')}
      size="large"
      onClose={onClose}
      anchor="save-audience"
      footer={
        <ActButton
          form={form}
          label={t('productProfile.audience.save')}
          kind="ink"
          anchor="save-audience-act"
          disabled={!isReady}
          reason={isReady ? undefined : t('productProfile.audience.needs_name')}
        />
      }
    >
      <ChangedNote
        changed={form.changed}
        labels={{
          name: t('productProfile.audience.name'),
          description: t('productProfile.audience.description'),
          traits: t('productProfile.audience.traits'),
          roles: t('productProfile.audience.roles'),
          signals: t('productProfile.audience.signals'),
          disqualifiers: t('productProfile.audience.never'),
        }}
      />
      <WordsInput
        field={name}
        label={t('productProfile.audience.name')}
        maxLength={200}
        anchor="field-audience"
      />
      <WordsInput
        field={form.field('description')}
        label={t('productProfile.audience.description')}
        rows={2}
        maxLength={2000}
        anchor="field-audience-description"
      />
      <LinesInput
        field={form.field('traits')}
        label={t('productProfile.audience.traits')}
        hint={t('productProfile.audience.traits_about')}
        anchor="field-audience-traits"
      />
      <LinesInput
        field={form.field('roles')}
        label={t('productProfile.audience.roles')}
        hint={t('productProfile.one_a_line')}
        rows={2}
        anchor="field-audience-roles"
      />
      <LinesInput
        field={form.field('signals')}
        label={t('productProfile.audience.signals')}
        hint={t('productProfile.audience.signals_about')}
        rows={2}
        anchor="field-audience-signals"
      />
      <LinesInput
        field={form.field('disqualifiers')}
        label={t('productProfile.audience.never')}
        hint={t('productProfile.one_a_line')}
        rows={2}
        anchor="field-audience-never"
      />
    </Asking>
  );
}

function OneAudience({
  audience,
  product,
  campaigns,
  onEdit,
  acts,
}: {
  audience: Audience;
  product: Product;
  campaigns: readonly Campaign[];
  onEdit: () => void;
  acts: ReturnType<typeof useAudienceActs>;
}) {
  const { t, format, locale } = useWords();
  const go = useGo();
  const { id, name, state } = audience;
  const nothing = t('productProfile.not_said');
  const lines = (list: readonly string[]) => (list.length === 0 ? nothing : format.list(list));
  // A campaign that ended has no hold on it any more, and is still told.
  const isUsed = audience.campaigns.some(
    (one) => one.state === 'proposed' || one.state === 'active' || one.state === 'paused',
  );
  // Matches backend undo-decision.ts: an audience cannot be undone once used by an active, paused or finished campaign.
  const canUndo =
    audience.defaulted_at !== null &&
    !audience.campaigns.some(
      (one) => one.state === 'active' || one.state === 'paused' || one.state === 'finished',
    );
  return (
    <Card
      title={name}
      level={3}
      anchor={`audience-${id}`}
      edge={state === 'proposed' ? 'magenta' : 'line'}
      actions={
        <Badge label={t('productProfile.audience.leads', { count: audience.leads })}>
          {t('productProfile.audience.leads', { count: audience.leads })}
        </Badge>
      }
      footer={
        <Row wrap gap={8}>
          {state === 'proposed' ? (
            <ActButton
              act={acts.confirm}
              input={{ audience_id: id }}
              label={t('productProfile.audience.confirm')}
              name={t('productProfile.audience.confirm_name', { name })}
              kind="primary"
              size="small"
              icon="check"
              disabled={product.state === 'archived'}
              reason={product.state === 'archived' ? t('productProfile.archived.about') : undefined}
              anchor={`confirm-audience-${id}`}
              elsewhere
            />
          ) : null}
          <Button
            label={t('productProfile.edit')}
            name={t('productProfile.audience.edit_name', { name })}
            size="small"
            anchor={`edit-audience-${id}`}
            disabled={product.state === 'archived' || acts.saveWhyNot !== null}
            reason={
              (product.state === 'archived' ? t('productProfile.archived.about') : undefined) ??
              acts.saveWhyNot ??
              undefined
            }
            call={{ operation: 'audience.save', input: { audience_id: id } }}
            onPress={onEdit}
          />
          <ActButton
            act={acts.remove}
            input={{ audience_id: id }}
            label={t('productProfile.audience.remove')}
            name={t('productProfile.audience.remove_name', { name })}
            size="small"
            kind="ghost"
            anchor={`remove-audience-${id}`}
            disabled={product.state === 'archived' || isUsed}
            reason={
              product.state === 'archived'
                ? t('productProfile.archived.about')
                : isUsed
                  ? t('productProfile.audience.is_used')
                  : undefined
            }
            elsewhere
          />
        </Row>
      }
    >
      <Stack gap={12}>
        {state === 'proposed' ? (
          <Row wrap gap={8}>
            <Chip state="magenta">{t('productProfile.audience.proposed')}</Chip>
            <DecisionWaits
              would={audience.default_action === 'accept' ? t('productProfile.audience.would') : null}
              answer_by={audience.answer_by}
            />
          </Row>
        ) : null}
        {audience.defaulted_at === null ? null : (
          <DecidedWithoutYou
            decision={{ id: `audience:${id}`, at: audience.defaulted_at, can_undo: canUndo }}
            name={name}
            refresh={['audience.list']}
          />
        )}
        <Text size="small" tone="dim">
          {audience.description === '' ? nothing : audience.description}
        </Text>
        <Facts
          termWidth={88}
          items={[
            { key: 'traits', term: t('productProfile.audience.traits'), value: lines(audience.traits) },
            { key: 'roles', term: t('productProfile.audience.roles'), value: lines(audience.roles) },
            { key: 'signals', term: t('productProfile.audience.signals'), value: lines(audience.signals) },
            ...(audience.disqualifiers.length === 0
              ? []
              : [
                  {
                    key: 'never',
                    term: t('productProfile.audience.never'),
                    value: lines(audience.disqualifiers),
                  },
                ]),
            {
              key: 'campaigns',
              term: t('productProfile.audience.campaigns'),
              value:
                audience.campaigns.length === 0 ? (
                  t('productProfile.audience.no_campaign')
                ) : (
                  <Stack gap={4}>
                    {audience.campaigns.map((one) => {
                      const campaign = campaigns.find((other) => other.id === one.id);
                      return (
                        <Row key={one.id} wrap gap={6}>
                          <Link
                            size="small"
                            href={go.to('Campaign', { product: product.key, campaign: one.id })}
                          >
                            {one.name}
                          </Link>
                          {campaign === undefined ? null : (
                            <Text size="tiny" tone="faint">
                              {stateWord(locale, 'campaigns', campaign.state)}
                            </Text>
                          )}
                        </Row>
                      );
                    })}
                  </Stack>
                ),
            },
          ]}
        />
      </Stack>
    </Card>
  );
}

function useAudienceActs(tell: (says: string) => void) {
  const { t } = useWords();
  const confirm = useAct('audience.confirm', {
    refresh,
    onDone: ({ name }) => tell(t('productProfile.audience.confirmed', { name })),
  });
  const remove = useAct('audience.remove', {
    refresh,
    onDone: ({ name, leads_kept }) =>
      tell(
        [
          t('productProfile.audience.removed', { name }),
          t('productProfile.audience.kept', { count: leads_kept }),
        ].join(' '),
      ),
  });
  const { whyNot: saveWhyNot } = useAct('audience.save');
  return { confirm, remove, saveWhyNot };
}

export function Audiences({ product }: { product: Product }) {
  const { t } = useWords();
  const { width } = useTheme();
  const [told, tell] = useTold();
  const [open, setOpen] = useState<'new' | Audience | null>(null);
  const acts = useAudienceActs(tell);
  const list = useReadPages(
    'audience.list',
    { product_id: product.id, limit: 200 },
    { events: ['product.*', 'campaign.*', 'decision.*', 'lead.found'] },
  );
  const campaigns = useReadPages(
    'campaign.list',
    { product_id: product.id, limit: 200 },
    { events: ['campaign.*'] },
  );
  const isWhole = useEveryPage(list);
  useEveryPage(campaigns);
  return (
    <Stack gap={12} anchor="audiences" label={t('productProfile.audience.heading')}>
      <SectionHead
        title={
          isWhole && list.items.length > 0
            ? t('productProfile.audience.title', { count: list.items.length })
            : t('productProfile.audience.heading')
        }
        actions={
          <Button
            label={t('productProfile.audience.add')}
            icon="plus"
            size="small"
            anchor="add-audience"
            disabled={product.state === 'archived' || acts.saveWhyNot !== null}
            reason={
              (product.state === 'archived' ? t('productProfile.archived.about') : undefined) ??
              acts.saveWhyNot ??
              undefined
            }
            call={{ operation: 'audience.save', input: { product_id: product.id } }}
            onPress={() => setOpen('new')}
          />
        }
      />
      {told}
      <ActAnswer act={acts.confirm} label={t('productProfile.audience.confirm')} />
      <ActAnswer act={acts.remove} label={t('productProfile.audience.remove')} />
      <ListReading read={list} empty={<Empty icon="people">{t('productProfile.audience.none')}</Empty>}>
        {(items) => {
          const perRow = width === 'phone' ? 1 : 2;
          const rows = Array.from({ length: Math.ceil(items.length / perRow) }, (_, index) =>
            items.slice(index * perRow, index * perRow + perRow),
          );
          return (
            <Stack gap={16}>
              {rows.map((rowItems, rowIndex) => (
                <View
                  key={`audience-row-${rowIndex}`}
                  style={{ flexDirection: 'row', gap: 16, alignItems: 'stretch' }}
                >
                  {rowItems.map((audience) => (
                    <View key={audience.id} style={{ flex: 1, minWidth: 0 }}>
                      <OneAudience
                        audience={audience}
                        product={product}
                        campaigns={campaigns.items}
                        acts={acts}
                        onEdit={() => setOpen(audience)}
                      />
                    </View>
                  ))}
                  {perRow === 2 && rowItems.length === 1 ? <View style={{ flex: 1, minWidth: 0 }} /> : null}
                </View>
              ))}
            </Stack>
          );
        }}
      </ListReading>
      {open === null ? null : (
        <Save
          key={open === 'new' ? 'new' : open.id}
          product={product}
          audience={open === 'new' ? null : (list.items.find(({ id }) => id === open.id) ?? open)}
          onClose={() => setOpen(null)}
          onDone={(says) => {
            setOpen(null);
            tell(says);
          }}
        />
      )}
    </Stack>
  );
}
