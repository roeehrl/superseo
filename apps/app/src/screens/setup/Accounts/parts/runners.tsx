/** Runners list, enrol modal (one-time code shown once), and runner detail drawer (rename + revoke). */
import { ActButton, ListReading, Reading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { type DataOf, screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import { CopyButton } from '@superseo/screens/records';
import {
  Button,
  Card,
  Chip,
  Col,
  Drawer,
  Empty,
  Facts,
  Field,
  Input,
  List,
  ListRow,
  Modal,
  Mono,
  Note,
  Row,
  Stack,
  Text,
  Unread,
} from '@superseo/ui';
import { useEffect, useRef, useState } from 'react';
import { accountRefresh, type RunnerFull, runnerColor } from './shared.ts';

const { useRead, useAct, useForm, useGo, useParams } = screenHooks('Accounts');

const healthWords = {
  enrolling: 'accounts.runner_health.enrolling',
  online: 'accounts.runner_health.online',
  off: 'accounts.runner_health.off',
  refused: 'accounts.runner_health.refused',
  revoked: 'accounts.runner_health.revoked',
} as const;

export function useRunnerRevoke() {
  const { t } = useWords();
  const [, setParams] = useParams();
  const act = useAct('runner.revoke', {
    refresh: accountRefresh,
    onDone: () => setParams({ runner: null }),
  });
  const data = act.now.state === 'ok' ? act.now.data : null;
  const done =
    data === null
      ? undefined
      : data.recordings_lost > 0
        ? `${t('accounts.runners.revoked')} ${t('accounts.runners.revoked_lost', { count: data.recordings_lost })}`
        : t('accounts.runners.revoked');
  return { act, done };
}
export type RunnerRevoke = ReturnType<typeof useRunnerRevoke>;

export function EnrollRunnerModal({ onClose }: { onClose: () => void }) {
  const { t, format } = useWords();
  const { words } = useEngine();
  useHold('dialog', true);
  const isMountedRef = useRef(true);
  const [label, setLabel] = useState('');
  const [created, setCreated] = useState<{ readonly code: string; readonly expires_at: string } | null>(null);
  const act = useAct('runner.enroll_start', {
    refresh: ['runner.list', ...accountRefresh],
    forgets: true,
    forgetsAnswer: true,
    onDone: (data) => {
      if (isMountedRef.current) setCreated({ code: data.code ?? '', expires_at: data.expires_at });
    },
  });
  const closeAct = act.close;
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      closeAct();
    };
  }, [closeAct]);
  const close = () => {
    closeAct();
    setCreated(null);
    setLabel('');
    onClose();
  };
  return (
    <Modal
      open
      strict
      title={t('accounts.runners.enroll_title')}
      closeLabel={words('answer.close')}
      onClose={close}
      anchor="enroll-runner-modal"
    >
      {created !== null ? (
        <Col gap={12}>
          <Note state="fair" title={t('accounts.runners.enroll_code_label')} told />
          <Row wrap gap={8}>
            <Unread>
              <Mono size="body">{created.code}</Mono>
            </Unread>
            <CopyButton text={created.code} label={t('accounts.runners.enroll_code_label')} />
          </Row>
          <Text size="small" tone="dim">
            {t('accounts.runners.enroll_expires', { at: format.dateTime(created.expires_at) })}
          </Text>
          <Button label={t('accounts.runners.enroll_close')} kind="ink" onPress={close} />
        </Col>
      ) : (
        <Col gap={12}>
          <Text size="small" tone="dim">
            {t('accounts.runners.enroll_about')}
          </Text>
          <Field label={t('accounts.runners.enroll_label')}>
            <Input value={label} onChange={setLabel} maxLength={100} anchor="enroll-runner-label" />
          </Field>
          <ActButton
            act={act}
            input={{ label: label.trim() }}
            label={t('accounts.runners.enroll_submit')}
            kind="primary"
            anchor="enroll-runner-submit"
            disabled={label.trim() === ''}
          />
        </Col>
      )}
    </Modal>
  );
}

export function RunnersCard({
  runners,
  onEnroll,
}: {
  runners: ReadPages<DataOf<'main', 'runner.list'>>;
  onEnroll: () => void;
}) {
  const { t, format } = useWords();
  const go = useGo();
  return (
    <Card
      title={t('accounts.runners.title')}
      level={3}
      body="flush"
      actions={<Button label={t('accounts.enrol_runner')} size="small" icon="plus" onPress={onEnroll} />}
    >
      <ListReading read={runners} empty={<Empty icon="screen">{t('accounts.runners.empty')}</Empty>}>
        {(items) => (
          <List label={t('accounts.runners.title')}>
            {items.map((runner, index) => (
              <ListRow
                key={runner.id}
                anchor={`runner-${runner.id}`}
                title={runner.label}
                last={index === items.length - 1}
                meta={
                  <Col gap={2}>
                    <Text size="small" tone="dim">
                      {[
                        runner.version === null
                          ? null
                          : t('accounts.runners.version', { version: runner.version }),
                        runner.last_seen_at === null
                          ? t('accounts.runners.never_seen')
                          : t('accounts.runners.seen', { at: format.dateTime(runner.last_seen_at) }),
                      ]
                        .filter((part): part is string => part !== null)
                        .join(' · ')}
                    </Text>
                    <Text size="tiny" tone="faint">
                      {`${t('accounts.runners.holds', {
                        profiles: runner.holds.profiles,
                        vault: runner.holds.vault_entries,
                        recordings: runner.holds.recordings,
                      })} · ${t('accounts.runners.queue', {
                        live: runner.sessions_live,
                        waiting: runner.sessions_waiting,
                      })}`}
                    </Text>
                  </Col>
                }
                trail={
                  <Row wrap gap={8}>
                    <Chip state={runnerColor[runner.health]}>{t(healthWords[runner.health])}</Chip>
                    <Button
                      label={t('accounts.runners.manage')}
                      name={t('accounts.runners.manage_one', { name: runner.label })}
                      size="small"
                      href={go.to('Accounts', { runner: runner.id })}
                    />
                  </Row>
                }
              />
            ))}
          </List>
        )}
      </ListReading>
    </Card>
  );
}

function OpenedRunner({ detail, revoke }: { detail: RunnerFull; revoke: RunnerRevoke }) {
  const { t, format } = useWords();
  const source = { label: detail.label };
  const form = useForm('runner.update', {
    initial: { runner_id: detail.id, ...source },
    source,
    refresh: accountRefresh,
  });
  const label = form.field('label');
  return (
    <Stack gap={16}>
      <Facts
        items={[
          {
            key: 'health',
            term: t('accounts.runners.col.health'),
            value: <Chip state={runnerColor[detail.health]}>{t(healthWords[detail.health])}</Chip>,
          },
          ...(detail.version === null
            ? []
            : [
                {
                  key: 'version',
                  term: t('accounts.runners.col.version'),
                  value: detail.version,
                },
              ]),
          {
            key: 'seen',
            term: t('accounts.runners.col.last_seen'),
            value:
              detail.last_seen_at === null
                ? t('accounts.runners.never_seen')
                : format.dateTime(detail.last_seen_at),
          },
        ]}
      />
      <Card title={t('accounts.runners.drawer_label')} level={3}>
        <Col gap={12}>
          <ChangedNote changed={form.changed} labels={{ label: t('accounts.runners.drawer_label') }} />
          <Field label={t('accounts.runners.drawer_label')} error={label.error}>
            <Input
              value={label.value ?? ''}
              onChange={label.onChange}
              maxLength={100}
              anchor="runner-label"
            />
          </Field>
          <Row wrap gap={8}>
            <ActButton
              form={form}
              label={t('accounts.runners.save')}
              done={t('accounts.runners.saved')}
              kind="ink"
              anchor="runner-save"
              disabled={!form.isDirty}
            />
            {detail.health === 'revoked' ? null : (
              <ActButton
                act={revoke.act}
                input={{ runner_id: detail.id }}
                label={t('accounts.runners.revoke')}
                kind="danger"
                elsewhere
                anchor="runner-revoke"
              />
            )}
          </Row>
        </Col>
      </Card>
      <Card title={t('accounts.runners.accounts')} level={3} body="flush">
        {detail.accounts.length === 0 ? (
          <Empty icon="user">{t('accounts.runners.accounts_empty')}</Empty>
        ) : (
          <List label={t('accounts.runners.accounts')}>
            {detail.accounts.map((account, index) => (
              <ListRow
                key={account.profile_id}
                title={account.handle}
                last={index === detail.accounts.length - 1}
                meta={
                  <Text size="small" tone="dim">
                    {account.label}
                  </Text>
                }
              />
            ))}
          </List>
        )}
      </Card>
      <Card title={t('accounts.runners.queue_title')} level={3} body="flush">
        {detail.queue.length === 0 ? (
          <Empty icon="eye">{t('accounts.runners.queue_empty')}</Empty>
        ) : (
          <List label={t('accounts.runners.queue_title')}>
            {detail.queue.map((item, index) => (
              <ListRow
                key={item.session_id}
                title={item.task?.title ?? item.account?.handle ?? item.kind}
                last={index === detail.queue.length - 1}
                meta={
                  <Text size="small" tone="dim">
                    {format.dateTime(item.queued_at)}
                  </Text>
                }
              />
            ))}
          </List>
        )}
      </Card>
      {detail.off_7d.length === 0 ? null : (
        <Card title={t('accounts.runners.off_periods')} level={3} body="flush">
          <List label={t('accounts.runners.off_periods')}>
            {detail.off_7d.map((period, index) => (
              <ListRow
                key={period.from}
                title={format.dateTime(period.from)}
                last={index === detail.off_7d.length - 1}
                meta={
                  <Text size="small" tone="dim">
                    {period.until === null ? '—' : format.dateTime(period.until)}
                  </Text>
                }
              />
            ))}
          </List>
        </Card>
      )}
    </Stack>
  );
}

export function RunnerDrawer({
  id,
  revoke,
  onClose,
}: {
  id: string;
  revoke: RunnerRevoke;
  onClose: () => void;
}) {
  const { t } = useWords();
  const { words } = useEngine();
  const read = useRead('runner.get', { runner_id: id }, { events: ['session.*', 'handoff.*'] });
  const isGone = read.state === 'refused' && read.refusal.reason === 'not_found';
  return (
    <Drawer
      open
      width="wide"
      title={read.state === 'ready' ? read.data.label : t('accounts.runners.title')}
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="runner-drawer"
    >
      {isGone ? (
        <Text>{t('accounts.runners.gone')}</Text>
      ) : (
        <Reading read={read}>{(detail) => <OpenedRunner detail={detail} revoke={revoke} />}</Reading>
      )}
    </Drawer>
  );
}
