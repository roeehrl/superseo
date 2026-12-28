/** How our own names are written, and which other products a draft may name (23 section 5). */
import { ActButton, Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import type { Product } from '@superseo/screens/shell';
import { Button, Card, Eyebrow, List, ListRow, Row, Rule, Stack, Tag, Text } from '@superseo/ui';
import { useState } from 'react';
import { Asking, LinesInput, separator, useTold } from '../../ProductOverview/parts/shared.tsx';

const { useRead, useAct, useForm } = screenHooks('ProductProfile');

type NamesOf = DataOf<'main', 'fact.names_get'>;
type Trademark = DataOf<'main', 'fact.never_say_list'>['trademarks'][number];

function Edit({
  product,
  names,
  onClose,
  onDone,
}: {
  product: Product;
  names: NamesOf;
  onClose: () => void;
  onDone: (says: string) => void;
}) {
  const { t } = useWords();
  // The names of the organization hold for every product, and are not changed from one of them.
  const own = (list: NamesOf['own_names']) =>
    list.filter(({ product_id }) => product_id === product.id).map(({ spelling }) => spelling);
  const source = { own_names: own(names.own_names), other_products: own(names.other_products) };
  const form = useForm('fact.names_set', {
    initial: { product_id: product.id, ...source },
    source,
    refresh: ['fact.names_get', 'fact.never_say_list', 'draft.list'],
    onDone: ({ drafts_checked_again }) =>
      onDone(
        [
          t('productProfile.names.saved'),
          t('productProfile.checked_again', { count: drafts_checked_again }),
        ].join(' '),
      ),
  });
  return (
    <Asking
      title={t('productProfile.names.edit')}
      about={t('productProfile.names.edit_about')}
      onClose={onClose}
      anchor="edit-names"
      footer={
        <ActButton
          form={form}
          label={t('productProfile.names.save')}
          kind="ink"
          anchor="save-names"
          disabled={!form.isDirty}
          reason={form.isDirty ? undefined : t('productProfile.nothing_changed')}
        />
      }
    >
      <ChangedNote
        changed={form.changed}
        labels={{
          own_names: t('productProfile.names.own'),
          other_products: t('productProfile.names.others'),
        }}
      />
      <LinesInput
        field={form.field('own_names')}
        label={t('productProfile.names.own')}
        hint={t('productProfile.one_a_line')}
        anchor="field-own-names"
      />
      <LinesInput
        field={form.field('other_products')}
        label={t('productProfile.names.others')}
        hint={t('productProfile.names.others_about')}
        anchor="field-other-products"
      />
    </Asking>
  );
}

export function Names({ product, trademarks }: { product: Product; trademarks: readonly Trademark[] }) {
  const { t, format } = useWords();
  const isArchived = product.state === 'archived';
  const archivedReason = isArchived ? t('productProfile.archived.about') : undefined;
  const [told, tell] = useTold();
  const [isOpen, setOpen] = useState(false);
  const { whyNot } = useAct('fact.names_set');
  const read = useRead('fact.names_get', { product_id: product.id }, { events: ['product.*'] });
  return (
    <Card
      title={t('productProfile.names.title')}
      level={2}
      anchor="names"
      actions={
        <Row wrap gap={8} align="center">
          <Text size="tiny" tone="faint">
            {t('productProfile.person_only')}
          </Text>
          <Button
            label={t('productProfile.edit')}
            name={t('productProfile.names.edit_name')}
            icon="edit"
            size="small"
            anchor="open-edit-names"
            disabled={isArchived || whyNot !== null || read.state !== 'ready'}
            reason={
              archivedReason ??
              whyNot ??
              (read.state !== 'ready'
                ? t(
                    read.state === 'loading'
                      ? 'productProfile.names.loading'
                      : 'productProfile.names.unavailable',
                  )
                : undefined)
            }
            call={{ operation: 'fact.names_set', input: { product_id: product.id } }}
            onPress={() => setOpen(true)}
          />
        </Row>
      }
    >
      <Stack gap={12}>
        {told}
        <Reading read={read}>
          {(names) => (
            <Stack gap={12}>
              <Eyebrow>{t('productProfile.names.own')}</Eyebrow>
              {names.own_names.length === 0 ? (
                <Text size="small" tone="dim">
                  {t('productProfile.names.no_own')}
                </Text>
              ) : (
                <Row wrap gap={8}>
                  {names.own_names.map(({ id, spelling }) => (
                    <Tag key={id} look="shallows">
                      {spelling}
                    </Tag>
                  ))}
                </Row>
              )}
              <Text size="small" tone="dim">
                {t('productProfile.names.own_about')}
              </Text>
              <Rule />
              <Eyebrow>{t('productProfile.names.others')}</Eyebrow>
              {names.other_products.length === 0 ? (
                <Text size="small" tone="dim">
                  {t('productProfile.names.no_others')}
                </Text>
              ) : (
                <Row wrap gap={8}>
                  {names.other_products.map(({ id, spelling }) => (
                    <Tag key={id}>{spelling}</Tag>
                  ))}
                </Row>
              )}
              <Text size="small" tone="dim">
                {t('productProfile.names.rule')}
              </Text>
            </Stack>
          )}
        </Reading>
        {trademarks.length === 0 ? null : (
          <>
            <Rule />
            <Eyebrow>{t('productProfile.names.marks')}</Eyebrow>
            <List label={t('productProfile.names.marks')}>
              {trademarks.map(({ mark, spelling, not_in }, at) => (
                <ListRow
                  key={mark}
                  title={spelling}
                  last={at === trademarks.length - 1}
                  meta={
                    <Text size="small" tone="dim">
                      {[
                        ...(not_in.length === 0
                          ? []
                          : [
                              t('productProfile.names.not_in', {
                                places: format.list(not_in, 'disjunction'),
                              }),
                            ]),
                        t('productProfile.names.platform'),
                      ].join(separator)}
                    </Text>
                  }
                />
              ))}
            </List>
          </>
        )}
        <Text size="small" tone="faint">
          {t('productProfile.person_only')}
        </Text>
      </Stack>
      {isOpen && read.state === 'ready' ? (
        <Edit
          product={product}
          names={read.data}
          onClose={() => setOpen(false)}
          onDone={(says) => {
            setOpen(false);
            tell(says);
          }}
        />
      ) : null}
    </Card>
  );
}
