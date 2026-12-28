/**
 * The requests that wait for the platform owner: what is asked, who asked and why, and what happens after a yes. Only
 * the owner's own press gives or refuses one, and never an agent's (D34).
 */
import { stateWord } from '@superseo/i18n';
import { ActAnswer, ActButton, ListReading, Reading } from '@superseo/screens/answer';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Chip,
  Col,
  Drawer,
  Facts,
  Link,
  List,
  ListRow,
  Mono,
  Note,
  Stack,
  type State,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import { amount } from './amount.tsx';
import { dot, isBlank, orgReadings, type Request, type RequestDetail } from './customer.ts';
import { ReasonField } from './reason.tsx';

const { useReadPages, useRead, useAct, useForm, useGo } = screenHooks('AdminCustomers');

const refresh = ['approval.list', 'approval.get', ...orgReadings] as const;

const colours = {
  pending: 'magenta',
  approved: 'fair',
  used: 'fair',
  rejected: 'plain',
  expired: 'plain',
} as const satisfies Record<Request['state'], State>;

function useAsked(): (request: Request) => string {
  const { t, format } = useWords();
  return ({ asked_by: { name, via }, asked_at }) =>
    via === null
      ? t('adminCustomers.requests.asked', { name, at: format.dateTime(asked_at) })
      : t('adminCustomers.requests.asked_via', { name, via, at: format.dateTime(asked_at) });
}

function Decide({ request }: { request: RequestDetail }) {
  const { t } = useWords();
  const approve = useAct('approval.approve', { refresh });
  const reject = useForm('approval.reject', { initial: { approval_id: request.id }, refresh });
  const reason = reject.field('reason');
  const isEmpty = isBlank(reason.value);
  const waits = request.state === 'pending';
  return (
    <Stack>
      <ActAnswer
        act={approve}
        label={t('adminCustomers.requests.approve')}
        done={t('adminCustomers.requests.approved')}
      />
      <ActAnswer
        act={reject.act}
        label={t('adminCustomers.requests.reject')}
        done={t('adminCustomers.requests.rejected')}
      />
      {waits ? (
        <>
          <Card title={t('adminCustomers.requests.yes')} level={3} edge="magenta">
            <Col gap={12}>
              <Text size="small" tone="dim">
                {t('adminCustomers.requests.yes_about')}
              </Text>
              <ActButton
                act={approve}
                input={{ approval_id: request.id, fingerprint: request.fingerprint }}
                label={t('adminCustomers.requests.approve')}
                kind="danger"
                anchor="request-approve"
                elsewhere
              />
            </Col>
          </Card>
          <Card title={t('adminCustomers.requests.no')} level={3}>
            <Col gap={12}>
              <ReasonField
                label={t('adminCustomers.reason.label')}
                hint={t('adminCustomers.requests.no_hint')}
                field={reason}
                anchor="request-reason"
              />
              <ActButton
                form={reject}
                label={t('adminCustomers.requests.reject')}
                anchor="request-reject"
                disabled={isEmpty}
                reason={isEmpty ? t('adminCustomers.reason.first') : undefined}
                elsewhere
              />
            </Col>
          </Card>
        </>
      ) : null}
    </Stack>
  );
}

function OneRequest({ id, org, onClose }: { id: string; org: string; onClose: () => void }) {
  const { t, format, locale } = useWords();
  const { words } = useEngine();
  const asked = useAsked();
  const read = useRead('approval.get', { approval_id: id, org_id: org }, { events: [] });
  const isGone = read.state === 'refused' && read.refusal.reason === 'not_found';
  return (
    <Drawer
      open
      title={read.state === 'ready' ? read.data.operation : t('adminCustomers.requests.one')}
      width="wide"
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="one-request"
    >
      {isGone ? (
        <Text>{t('adminCustomers.requests.gone')}</Text>
      ) : (
        <Reading read={read}>
          {(request) => (
            <Stack>
              <Facts
                items={[
                  { key: 'does', term: t('adminCustomers.requests.does'), value: request.does },
                  { key: 'asked', term: t('adminCustomers.requests.who'), value: asked(request) },
                  { key: 'reason', term: t('adminCustomers.requests.why'), value: request.reason },
                  {
                    key: 'state',
                    term: t('adminCustomers.list.state'),
                    value: (
                      <Chip state={colours[request.state]}>
                        {stateWord(locale, 'platform_approvals', request.state)}
                      </Chip>
                    ),
                  },
                  ...(request.state === 'pending'
                    ? [
                        {
                          key: 'expires',
                          term: t('adminCustomers.requests.expires'),
                          value: format.dateTime(request.expires_at),
                        },
                      ]
                    : []),
                  ...(request.decided === null
                    ? []
                    : [
                        {
                          key: 'decided',
                          term: t('adminCustomers.requests.decided'),
                          value: [
                            request.decided.by === null
                              ? format.dateTime(request.decided.at)
                              : t('adminCustomers.requests.decided_by', {
                                  at: format.dateTime(request.decided.at),
                                  name: request.decided.by,
                                }),
                            ...(request.decided.reason === null ? [] : [request.decided.reason]),
                          ].join(dot),
                        },
                      ]),
                  {
                    key: 'fingerprint',
                    term: t('adminCustomers.requests.fingerprint'),
                    value: <Mono size="small">{request.fingerprint}</Mono>,
                  },
                ]}
              />
              {request.counts.length === 0 ? null : (
                <Card title={t('adminCustomers.requests.counts')} level={3} anchor="request-counts">
                  <Facts
                    items={request.counts.map(({ kind, row_count, size_bytes }) => ({
                      key: kind,
                      term: kind,
                      value: [
                        format.number(row_count),
                        ...(size_bytes === null ? [] : [amount(format, 'bytes', size_bytes)]),
                      ].join(dot),
                    }))}
                  />
                </Card>
              )}
              <Note
                state="watch"
                icon="info"
                title={t('adminCustomers.requests.happens')}
                anchor="what-happens"
              >
                <Col gap={4}>
                  {request.what_happens.map((line) => (
                    <Text key={line}>{line}</Text>
                  ))}
                </Col>
              </Note>
              <Decide key={request.id} request={request} />
            </Stack>
          )}
        </Reading>
      )}
    </Drawer>
  );
}

export function Requests({ org }: { org: string }) {
  const { t, format, locale } = useWords();
  const go = useGo();
  const asked = useAsked();
  // The platform has no event for its own requests. An act of the page reads them again.
  const list = useReadPages('approval.list', { org_id: org, limit: 10 }, { events: [] });
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Card
      title={t('adminCustomers.requests.title')}
      level={2}
      body="flush"
      edge={list.items.some(({ state }) => state === 'pending') ? 'magenta' : 'line'}
      note={t('adminCustomers.requests.about')}
      anchor="requests"
      footer={
        <Link href={go.to('AdminRecords', { part: 'requests', org })} size="small">
          {t('adminCustomers.requests.all')}
        </Link>
      }
    >
      <ListReading
        read={list}
        empty={
          <Col pad={16}>
            <Text tone="dim">{t('adminCustomers.requests.none')}</Text>
          </Col>
        }
      >
        {(requests) => (
          <List label={t('adminCustomers.requests.title')}>
            {requests.map((request, place) => (
              <ListRow
                key={request.id}
                title={request.operation}
                last={place === requests.length - 1}
                anchor={`request-${request.id}`}
                lead={
                  <Chip state={colours[request.state]}>
                    {stateWord(locale, 'platform_approvals', request.state)}
                  </Chip>
                }
                meta={
                  <Text size="small" tone="dim">
                    {[
                      asked(request),
                      ...(request.state === 'pending'
                        ? [
                            t('adminCustomers.requests.until', {
                              at: format.dateTime(request.expires_at),
                            }),
                          ]
                        : []),
                    ].join(dot)}
                  </Text>
                }
                trail={
                  <Button
                    label={t('adminCustomers.requests.read')}
                    name={t('adminCustomers.requests.read_one', {
                      operation: request.operation,
                      at: format.dateTime(request.asked_at),
                    })}
                    size="small"
                    anchor={`read-${request.id}`}
                    onPress={() => setOpen(request.id)}
                  />
                }
              >
                <Text size="small">{request.reason}</Text>
              </ListRow>
            ))}
          </List>
        )}
      </ListReading>
      {open === null ? null : <OneRequest key={open} id={open} org={org} onClose={() => setOpen(null)} />}
    </Card>
  );
}
