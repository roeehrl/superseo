/** Webhooks list, add/edit with shownOnce signing secret, test, resume, remove, and delivery log. Chapter 18b section 3.5. */
import { ActAnswer, ActButton, ListReading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useHold, useWords } from '@superseo/screens/define';
import { CopyButton } from '@superseo/screens/records';
import {
  Button,
  Card,
  Checkbox,
  Chip,
  Code,
  Col,
  Field,
  Input,
  Note,
  Row,
  Stack,
  Table,
  Tag,
  Text,
} from '@superseo/ui';
import { useEffect, useRef, useState } from 'react';

const { useReadPages, useAct } = screenHooks('Data');

type WebhookRow = DataOf<'main', 'event.webhook_list'>['items'][number];
type DeliveryRow = DataOf<'main', 'event.webhook_delivery_list'>['items'][number];

const stateWords = {
  active: 'data.webhooks.state.active',
  failing: 'data.webhooks.state.failing',
  paused: 'data.webhooks.state.paused',
} as const satisfies Record<WebhookRow['state'], string>;

const stateChip = {
  active: 'fair',
  failing: 'watch',
  paused: 'foul',
} as const satisfies Record<WebhookRow['state'], 'fair' | 'watch' | 'foul'>;

const defaultEventsDraft = 'approval.requested, handoff.opened';

const deliveryStateWords = {
  delivered: 'data.webhooks.deliveries.state.delivered',
  retrying: 'data.webhooks.deliveries.state.retrying',
  failed: 'data.webhooks.deliveries.state.failed',
} as const satisfies Record<DeliveryRow['state'], string>;

export function WebhooksSection() {
  const { t, format } = useWords();
  const list = useReadPages('event.webhook_list', { limit: 20 }, { events: ['webhook.*'] });
  const deliveries = useReadPages('event.webhook_delivery_list', { limit: 15 }, { events: ['webhook.*'] });

  const isMountedRef = useRef(true);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [urlDraft, setUrlDraft] = useState('');
  const [eventsDraft, setEventsDraft] = useState(defaultEventsDraft);
  const [newSecret, setNewSecret] = useState(false);
  const [shownSecret, setShownSecret] = useState<string | null>(null);
  const [resumedText, setResumedText] = useState<string | undefined>(undefined);

  const resetForm = () => {
    setEditingId(undefined);
    setUrlDraft('');
    setEventsDraft(defaultEventsDraft);
    setNewSecret(false);
  };

  useHold(
    'dirty',
    editingId !== undefined || urlDraft.trim() !== '' || eventsDraft !== defaultEventsDraft || newSecret,
  );
  useHold('dialog', shownSecret !== null);

  const saveAct = useAct('event.webhook_save', {
    forgets: true,
    forgetsAnswer: true,
    refresh: ['event.webhook_list'],
    onDone: (data) => {
      if (isMountedRef.current) setShownSecret(data.signing_secret ?? null);
      resetForm();
    },
  });
  const closeSave = saveAct.close;
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      closeSave();
    };
  }, [closeSave]);
  const dismissSecret = () => {
    setShownSecret(null);
    closeSave();
  };
  const testAct = useAct('event.webhook_test', {
    refresh: ['event.webhook_delivery_list', 'event.webhook_list'],
  });
  const resumeAct = useAct('event.webhook_resume', {
    refresh: ['event.webhook_list'],
    onDone: (data) =>
      setResumedText(t('data.webhooks.resumed', { cursor: format.number(data.read_missed_after) })),
  });
  const removeAct = useAct('event.webhook_remove', {
    refresh: ['event.webhook_list'],
  });

  const eventsList = eventsDraft
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  return (
    <Card level={2} title={t('data.webhooks.title')} note={t('data.webhooks.sub')} anchor="webhooks-card">
      <Stack gap={16}>
        {shownSecret === null ? null : (
          <Note
            state="magenta"
            anchor="webhook-secret-once"
            title={t('data.webhooks.secret_once.title')}
            actions={
              <Button label={t('data.webhooks.secret_once.dismiss')} size="small" onPress={dismissSecret} />
            }
          >
            <Stack gap={8}>
              <Text size="small">{t('data.webhooks.secret_once.about')}</Text>
              <Row wrap gap={8} align="center">
                <Code secret label={t('data.webhooks.secret_once.title')}>
                  {shownSecret}
                </Code>
                <CopyButton text={shownSecret} />
              </Row>
            </Stack>
          </Note>
        )}

        <ActAnswer act={saveAct} label={t('data.webhooks.form.save')} />
        <ActAnswer act={testAct} label={t('data.webhooks.test')} done={t('data.webhooks.tested')} />
        <ActAnswer act={resumeAct} label={t('data.webhooks.resume')} done={resumedText} />
        <ActAnswer act={removeAct} label={t('data.webhooks.remove')} done={t('data.webhooks.removed')} />

        <ListReading read={list} empty={<Text tone="dim">{t('data.webhooks.empty')}</Text>}>
          {(items: readonly WebhookRow[]) => (
            <Stack gap={8}>
              <Table
                label={t('data.webhooks.title')}
                rows={items}
                keyOf={(row) => row.id}
                anchorOf={(row) => `webhook-${row.id}`}
                columns={[
                  {
                    key: 'url',
                    head: t('data.webhooks.col.url'),
                    cell: (row) => (
                      <Col gap={2}>
                        <Text size="small" face="mono">
                          {row.url}
                        </Text>
                        {row.signing_secret_set_at === null ? null : (
                          <Text size="tiny" tone="faint">
                            {t('data.webhooks.secret_set', {
                              at: format.date(row.signing_secret_set_at),
                            })}
                          </Text>
                        )}
                      </Col>
                    ),
                  },
                  {
                    key: 'events',
                    head: t('data.webhooks.col.events'),
                    cell: (row) => (
                      <Row wrap gap={4}>
                        {row.events.map((event) => (
                          <Tag key={event}>{event}</Tag>
                        ))}
                      </Row>
                    ),
                  },
                  {
                    key: 'state',
                    head: t('data.webhooks.col.state'),
                    cell: (row) => <Chip state={stateChip[row.state]}>{t(stateWords[row.state])}</Chip>,
                  },
                  {
                    key: 'last',
                    head: t('data.webhooks.col.last'),
                    cell: (row) => (
                      <Text size="small" face="mono">
                        {t('data.webhooks.ratio', {
                          arrived: format.number(row.last_7_days.arrived),
                          tries: format.number(row.last_7_days.tries),
                        })}
                      </Text>
                    ),
                  },
                  {
                    key: 'action',
                    head: t('data.webhooks.col.action'),
                    quiet: true,
                    cell: (row) => (
                      <Row wrap gap={4}>
                        <Button
                          label={t('data.webhooks.edit_one', { url: row.url })}
                          size="small"
                          kind="ghost"
                          anchor={`webhook-edit-${row.id}`}
                          onPress={() => {
                            setEditingId(row.id);
                            setUrlDraft(row.url);
                            setEventsDraft(row.events.join(', '));
                            setNewSecret(false);
                          }}
                        />
                        <ActButton
                          act={testAct}
                          input={{ webhook_id: row.id }}
                          label={t('data.webhooks.test_one', { url: row.url })}
                          size="small"
                          anchor={`webhook-test-${row.id}`}
                          elsewhere
                        />
                        {row.state === 'paused' ? (
                          <ActButton
                            act={resumeAct}
                            input={{ webhook_id: row.id }}
                            label={t('data.webhooks.resume_one', { url: row.url })}
                            size="small"
                            kind="ink"
                            anchor={`webhook-resume-${row.id}`}
                            elsewhere
                          />
                        ) : null}
                        <ActButton
                          act={removeAct}
                          input={{ webhook_id: row.id }}
                          label={t('data.webhooks.remove_one', { url: row.url })}
                          size="small"
                          kind="ghost"
                          anchor={`webhook-remove-${row.id}`}
                          elsewhere
                        />
                      </Row>
                    ),
                  },
                ]}
              />
            </Stack>
          )}
        </ListReading>

        <Stack gap={8} anchor="webhook-form">
          <Text size="small" weight={600}>
            {editingId === undefined ? t('data.webhooks.form.title_add') : t('data.webhooks.form.title_edit')}
          </Text>
          <Row wrap align="end" gap={12}>
            <Field label={t('data.webhooks.form.url')}>
              <Input value={urlDraft} onChange={setUrlDraft} anchor="webhook-url" maxLength={2000} />
            </Field>
            <Field label={t('data.webhooks.form.events')} hint={t('data.webhooks.form.events_hint')}>
              <Input value={eventsDraft} onChange={setEventsDraft} anchor="webhook-events" maxLength={1000} />
            </Field>
            {editingId === undefined ? null : (
              <Checkbox
                label={t('data.webhooks.form.new_secret')}
                checked={newSecret}
                onChange={setNewSecret}
                anchor="webhook-new-secret"
              />
            )}
            <ActButton
              act={saveAct}
              input={{
                ...(editingId === undefined ? {} : { webhook_id: editingId }),
                url: urlDraft.trim(),
                events: eventsList,
                new_secret: newSecret,
              }}
              label={t('data.webhooks.form.save')}
              kind="ink"
              size="small"
              anchor="webhook-save"
              disabled={urlDraft.trim() === '' || eventsList.length === 0}
              elsewhere
            />
            {editingId === undefined ? null : (
              <Button
                label={t('data.webhooks.form.cancel_edit')}
                size="small"
                kind="ghost"
                anchor="webhook-cancel-edit"
                onPress={resetForm}
              />
            )}
          </Row>
        </Stack>

        <Stack gap={8}>
          <Text size="small" weight={600}>
            {t('data.webhooks.deliveries.title')}
          </Text>
          <ListReading
            read={deliveries}
            empty={
              <Text size="small" tone="dim">
                {t('data.webhooks.deliveries.empty')}
              </Text>
            }
          >
            {(items: readonly DeliveryRow[]) => (
              <Stack gap={4}>
                {items.map((delivery) => (
                  <Row key={delivery.id} wrap gap={12} anchor={`webhook-delivery-${delivery.id}`}>
                    <Text size="tiny" face="mono" tone="faint">
                      {format.dateTime(delivery.at)}
                    </Text>
                    <Text size="small" face="mono">
                      {delivery.is_test
                        ? t('data.webhooks.deliveries.test_badge')
                        : (delivery.event_name ?? '—')}
                    </Text>
                    <Tag>{t(deliveryStateWords[delivery.state])}</Tag>
                    <Text size="tiny" face="mono">
                      {delivery.response_code === null
                        ? t('data.webhooks.deliveries.no_answer')
                        : format.number(delivery.response_code)}
                    </Text>
                    <Text size="tiny" tone="faint">
                      {t('data.webhooks.deliveries.try', { count: delivery.try })}
                    </Text>
                  </Row>
                ))}
              </Stack>
            )}
          </ListReading>
        </Stack>
      </Stack>
    </Card>
  );
}
