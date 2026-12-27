/** Organizations list and creation card for Products (org.list, org.create). */
import { ActAnswer, ActButton, ListReading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Card, Chip, Col, Field, Input, List, ListRow, Row, Stack } from '@superseo/ui';
import { useState } from 'react';

const { useReadPages, useAct } = screenHooks('Products');

export function OrganizationsCard() {
  const { t } = useWords();
  const [name, setName] = useState('');
  const orgs = useReadPages('org.list', { limit: 20 }, { events: [], idOf: (org) => org.org_id });
  const create = useAct('org.create', {
    refresh: ['org.list'],
    onDone: () => setName(''),
  });

  return (
    <Card title={t('products.orgs.title')} level={2} body="flush">
      <Stack gap={0}>
        <ActAnswer act={create} label={t('products.orgs.create')} done={t('products.orgs.created_ok')} />
        <ListReading read={orgs} empty={null}>
          {(items) => (
            <List label={t('products.orgs.title')}>
              {items.map((org, index) => (
                <ListRow
                  key={org.org_id}
                  last={index === items.length - 1}
                  title={org.name}
                  meta={org.role ?? undefined}
                  trail={org.is_current ? <Chip state="fair">{t('products.orgs.current')}</Chip> : null}
                />
              ))}
            </List>
          )}
        </ListReading>
        <Col pad={16} gap={8}>
          <Row gap={8} align="end" wrap>
            <Col grow>
              <Field label={t('products.orgs.name_label')}>
                <Input
                  anchor="org-create-name"
                  value={name}
                  onChange={setName}
                  placeholder={t('products.orgs.name_placeholder')}
                />
              </Field>
            </Col>
            <ActButton
              act={create}
              input={{ name: name.trim(), default_language: 'en' }}
              label={t('products.orgs.create')}
              size="small"
              anchor="org-create-submit"
              disabled={name.trim() === ''}
              elsewhere
            />
          </Row>
        </Col>
      </Stack>
    </Card>
  );
}
