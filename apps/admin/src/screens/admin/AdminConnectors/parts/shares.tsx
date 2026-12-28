/** Who may take how much of a quota. What is left goes to whoever comes first. */
import { ActButton } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import { Button, Card, Col, Field, Input, Row, Text } from '@superseo/ui';
import { useState } from 'react';
import { type Detail, refresh } from './connector.ts';

const { useForm } = screenHooks('AdminConnectors');

const isWhole = (percent: number) => Number.isInteger(percent) && percent >= 1 && percent <= 100;
const isId = (text: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(text);

export function Shares({ detail }: { detail: Detail }) {
  const { t, format } = useWords();
  const source = { shares: detail.quota_shares.map(({ org_id, percent }) => ({ org_id, percent })) };
  const form = useForm('connector.quota_set', {
    initial: { connector_id: detail.id, ...source },
    source,
    refresh,
  });
  const field = form.field('shares');
  const [id, setId] = useState('');
  const shares = field.value ?? [];
  const names = new Map(
    [...detail.quota_shares, ...detail.quotas.flatMap(({ most_used_by }) => most_used_by)].map(
      ({ org_id, org_name }) => [org_id, org_name],
    ),
  );
  const nameOf = (org: string) => names.get(org) ?? org;
  const known = [...names].filter(([org]) => !shares.some(({ org_id }) => org_id === org));
  const add = (org_id: string) => field.onChange([...shares, { org_id, percent: 10 }]);
  const sum = shares.reduce((all, { percent }) => all + (Number.isNaN(percent) ? 0 : percent), 0);
  const wrong = !shares.every(({ percent }) => isWhole(percent))
    ? t('adminConnectors.shares.bad')
    : sum > 100
      ? t('adminConnectors.shares.too_many', { sum: format.number(sum) })
      : undefined;
  const typed = id.trim();
  return (
    <Card title={t('adminConnectors.shares.title')} level={3} anchor="shares">
      <Col gap={12}>
        <ChangedNote changed={form.changed} labels={{ shares: t('adminConnectors.shares.title') }} />
        <Text size="small" tone="dim">
          {t(shares.length === 0 ? 'adminConnectors.shares.none' : 'adminConnectors.shares.about')}
        </Text>
        {shares.map(({ org_id, percent }, place) => (
          <Row key={org_id} align="end" wrap gap={8}>
            <Field label={t('adminConnectors.shares.percent', { name: nameOf(org_id) })}>
              <Input
                type="number"
                value={Number.isNaN(percent) ? '' : String(percent)}
                onChange={(text) =>
                  field.onChange(
                    shares.map((share, at) =>
                      at === place ? { ...share, percent: text === '' ? Number.NaN : Number(text) } : share,
                    ),
                  )
                }
                unit="%"
                anchor={`share-${org_id}`}
              />
            </Field>
            <Button
              label={t('adminConnectors.shares.remove')}
              name={t('adminConnectors.shares.remove_one', { name: nameOf(org_id) })}
              kind="ghost"
              onPress={() => field.onChange(shares.filter((share) => share.org_id !== org_id))}
            />
          </Row>
        ))}
        {known.length === 0 ? null : (
          <Row wrap gap={8}>
            {known.map(([org, name]) => (
              <Button
                key={org}
                label={t('adminConnectors.shares.add', { name })}
                size="small"
                icon="plus"
                onPress={() => add(org)}
              />
            ))}
          </Row>
        )}
        <Row align="end" wrap gap={8}>
          <Field label={t('adminConnectors.shares.id')}>
            <Input value={id} onChange={setId} mono autoComplete="off" anchor="share-id" />
          </Field>
          <Button
            label={t('adminConnectors.shares.add_id')}
            disabled={!isId(typed) || shares.some(({ org_id }) => org_id === typed)}
            onPress={() => {
              add(typed);
              setId('');
            }}
          />
        </Row>
        <Text size="small" tone="faint">
          {t('adminConnectors.shares.id_hint')}
        </Text>
        {field.error === undefined ? null : (
          <Text size="small" tone="foul">
            {field.error}
          </Text>
        )}
        <ActButton
          form={form}
          label={t('adminConnectors.shares.save')}
          done={t('adminConnectors.shares.saved')}
          kind="ink"
          anchor="save-shares"
          disabled={!form.isDirty || wrong !== undefined}
          reason={wrong}
        />
      </Col>
    </Card>
  );
}
