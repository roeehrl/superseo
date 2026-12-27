/** One connector, opened beside the table: what it is for, how its checks went, and what can be done to it. */
import { ActButton, Reading } from '@superseo/screens/answer';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { Card, Col, Drawer, Facts, List, ListRow, Mono, Row, Stack, Text } from '@superseo/ui';
import { useState } from 'react';
import { Health, KeyState } from './apps.tsx';
import { type Check, CheckNote } from './check.tsx';
import { type Detail, dot, nameOf } from './connector.ts';
import { KeyForm } from './key.tsx';
import { QuotaUse } from './quota.tsx';
import { Shares } from './shares.tsx';
import { type Direction, Switch, SwitchedNote } from './switch.tsx';

const { useRead } = screenHooks('AdminConnectors');

function Lines({ title, lines, mono = false }: { title: string; lines: readonly string[]; mono?: boolean }) {
  const { t } = useWords();
  const Line = mono ? Mono : Text;
  return (
    <Col gap={4}>
      <Text size="small" weight={600}>
        {title}
      </Text>
      {lines.length === 0 ? (
        <Text size="small" tone="faint">
          {t('adminConnectors.one.nothing')}
        </Text>
      ) : (
        lines.map((line) => (
          <Line key={line} size="small" tone="dim">
            {line}
          </Line>
        ))
      )}
    </Col>
  );
}

function Known({ detail }: { detail: Detail }) {
  const { t, format } = useWords();
  const { key, switched, connected, serves, host } = detail;
  return (
    <Facts
      items={[
        { key: 'health', term: t('adminConnectors.one.health'), value: <Health connector={detail} /> },
        {
          key: 'key',
          term: t('adminConnectors.apps.key'),
          value: (
            <Col gap={2}>
              <KeyState connector={detail} />
              {key.set_at === null || key.set_by === null ? null : (
                <Text size="small" tone="dim">
                  {t('adminConnectors.one.key_by', { at: format.date(key.set_at), name: key.set_by })}
                </Text>
              )}
              {key.replace_by === null ? null : (
                <Text size="small" tone="dim">
                  {t('adminConnectors.one.key_replace', { at: format.date(key.replace_by) })}
                </Text>
              )}
            </Col>
          ),
        },
        ...(switched === null
          ? []
          : [
              {
                key: 'switched',
                term: t('adminConnectors.one.switched'),
                value: [
                  switched.by === null
                    ? t('adminConnectors.one.switched_at', { at: format.dateTime(switched.at) })
                    : t('adminConnectors.one.switched_by', {
                        at: format.dateTime(switched.at),
                        name: switched.by,
                      }),
                  ...(switched.reason === null ? [] : [switched.reason]),
                ].join(dot),
              },
            ]),
        ...(host === null ? [] : [{ key: 'host', term: t('adminConnectors.one.host'), value: host }]),
        {
          key: 'serves',
          term: t('adminConnectors.one.serves'),
          value: format.list(serves.map(({ name }) => name)),
        },
        {
          key: 'connected',
          term: t('adminConnectors.one.connected'),
          value: [
            t('adminConnectors.one.organizations', { count: connected.organizations }),
            t('adminConnectors.one.connections', { count: connected.connections }),
            t('adminConnectors.one.mailboxes', { count: connected.mailboxes }),
            t('adminConnectors.one.resources', { count: connected.resources }),
          ].join(dot),
        },
      ]}
    />
  );
}

function Checks({ checks }: { checks: Detail['checks'] }) {
  const { t, format } = useWords();
  return (
    <Card title={t('adminConnectors.one.checks')} level={3} body="flush" anchor="checks">
      {checks.length === 0 ? (
        <Row>
          <Text tone="dim">{t('adminConnectors.one.checks_none')}</Text>
        </Row>
      ) : (
        <List label={t('adminConnectors.one.checks')}>
          {checks.map(({ day, checks: count, failed, failed_at }, place) => (
            <ListRow
              key={day}
              title={format.day(day)}
              last={place === checks.length - 1}
              meta={
                <Text size="small" tone={failed === 0 ? 'dim' : 'foul'}>
                  {failed === 0
                    ? t('adminConnectors.one.day_ok', { count })
                    : [
                        t('adminConnectors.one.day_failed', { failed, count }),
                        ...(failed_at.length === 0
                          ? []
                          : [
                              t('adminConnectors.one.day_at', {
                                times: format.list(failed_at.map((at) => format.time(at))),
                              }),
                            ]),
                      ].join(', ')}
                </Text>
              }
            />
          ))}
        </List>
      )}
    </Card>
  );
}

function Opened({ detail, check }: { detail: Detail; check: Check }) {
  const { t } = useWords();
  const [switched, setSwitched] = useState<Direction | null>(null);
  const to: Direction = detail.is_enabled ? 'off' : 'on';
  const { used_for, limits, quotas, dated_changes } = detail;
  return (
    <Stack>
      <SwitchedNote to={switched} />
      {detail.is_enabled && detail.key.is_set ? (
        <ActButton
          act={check.act}
          input={{ connector_id: detail.id }}
          label={t('adminConnectors.one.check')}
          icon="refresh"
          anchor="check-one"
          elsewhere
        />
      ) : null}
      <CheckNote check={check} label={t('adminConnectors.one.check')} />
      <Known detail={detail} />
      <Checks checks={detail.checks} />
      {quotas.length === 0 ? null : (
        <Card title={t('adminConnectors.one.quotas')} level={3}>
          <Col gap={16}>
            {quotas.map((quota) => (
              <QuotaUse key={`${quota.name} ${quota.unit}`} quota={quota} whole />
            ))}
          </Col>
        </Card>
      )}
      <Lines title={t('adminConnectors.one.reads')} lines={used_for.reads} />
      <Lines title={t('adminConnectors.one.writes')} lines={used_for.writes} />
      <Lines title={t('adminConnectors.one.scopes')} lines={used_for.scopes} mono />
      <Lines title={t('adminConnectors.one.limits')} lines={limits} />
      {dated_changes.length === 0 ? null : (
        <Lines
          title={t('adminConnectors.one.changes')}
          lines={dated_changes.map(({ when, change }) => [when, change].join(dot))}
        />
      )}
      <KeyForm detail={detail} />
      <Shares detail={detail} />
      <Switch key={to} detail={detail} to={to} onDone={setSwitched} />
    </Stack>
  );
}

export function OneConnector({ id, check, onClose }: { id: string; check: Check; onClose: () => void }) {
  const { t } = useWords();
  const { words } = useEngine();
  // The platform has no event for its own apps. An act reads this again, and so does the end of a check.
  const read = useRead('connector.get', { connector_id: id }, { events: [] });
  const isGone = read.state === 'refused' && read.refusal.reason === 'not_found';
  return (
    <Drawer
      open
      title={read.state === 'ready' ? nameOf(read.data) : t('screen.AdminConnectors')}
      width="wide"
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="one-connector"
    >
      {isGone ? (
        <Text>{t('adminConnectors.one.gone')}</Text>
      ) : (
        <Reading read={read}>{(detail) => <Opened detail={detail} check={check} />}</Reading>
      )}
    </Drawer>
  );
}
