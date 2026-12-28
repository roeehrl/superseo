/** Runner enrollment and account sign-in code sources for Onboard5Connect (18a §7.6). */
import { ActAnswer, ActButton, ListReading } from '@superseo/screens/answer';
import { type ReadPages, useJobEnd } from '@superseo/screens/data';
import { type DataOf, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { CopyButton } from '@superseo/screens/records';
import {
  Button,
  Card,
  Chip,
  Code,
  Col,
  Empty,
  Field,
  Input,
  List,
  ListRow,
  Note,
  Row,
  Segments,
  Stack,
  Text,
  Unread,
} from '@superseo/ui';
import { useEffect, useRef, useState } from 'react';

const { useAct, useGo } = screenHooks('Onboard5Connect');

type RunnerPage = DataOf<'main', 'runner.list'>;
type AccountPage = DataOf<'main', 'account.list'>;
type Account = AccountPage['items'][number];

const healthKey = {
  enrolling: 'onboard5Connect.runner.health.enrolling',
  online: 'onboard5Connect.runner.health.online',
  off: 'onboard5Connect.runner.health.off',
  refused: 'onboard5Connect.runner.health.refused',
  revoked: 'onboard5Connect.runner.health.revoked',
} as const;

const healthTone = {
  enrolling: 'watch',
  online: 'fair',
  off: 'plain',
  refused: 'foul',
  revoked: 'foul',
} as const;

export function RunnerCard({ runners }: { runners: ReadPages<RunnerPage> }) {
  const { t, format } = useWords();
  const { words } = useEngine();
  const isMountedRef = useRef(true);
  const [label, setLabel] = useState('');
  const [codeData, setCodeData] = useState<{
    readonly runnerId: string;
    readonly enrolledAt: string | null;
    readonly code: string;
    readonly expiresAt: string;
  } | null>(null);

  const enroll = useAct('runner.enroll_start', {
    refresh: ['runner.list'],
    forgets: true,
    forgetsAnswer: true,
    onDone: (data) => {
      setLabel('');
      if (isMountedRef.current && data.code !== undefined) {
        setCodeData({
          runnerId: data.runner.id,
          enrolledAt: data.runner.enrolled_at,
          code: data.code,
          expiresAt: data.expires_at,
        });
      }
    },
  });
  const closeEnroll = enroll.close;
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      closeEnroll();
    };
  }, [closeEnroll]);
  const dismissCode = () => {
    setCodeData(null);
    closeEnroll();
  };

  const enrollingRunner =
    runners.state === 'ready' ? (runners.items.find((r) => r.health === 'enrolling') ?? null) : null;
  useJobEnd({
    since: codeData?.enrolledAt ?? enrollingRunner?.code_expires_at ?? null,
    isOpen: codeData !== null || enrollingRunner !== null,
    records:
      codeData !== null
        ? [{ kind: 'runner', id: codeData.runnerId }]
        : enrollingRunner !== null
          ? [{ kind: 'runner', id: enrollingRunner.id }]
          : [],
    refresh: ['runner.list'],
  });

  return (
    <Card
      title={t('onboard5Connect.runner.title')}
      level={2}
      note={t('onboard5Connect.runner.note')}
      anchor="runner"
      body="flush"
      actions={
        <Button
          label={t('onboard5Connect.runner.refresh')}
          size="small"
          kind="ghost"
          icon="refresh"
          onPress={runners.retry}
        />
      }
    >
      <Stack gap={0}>
        <ActAnswer
          act={enroll}
          label={t('onboard5Connect.runner.make_code')}
          done={t('onboard5Connect.runner.code_ready')}
        />
        {codeData !== null ? (
          <Col pad={16} gap={8}>
            <Note
              state="fair"
              title={t('onboard5Connect.runner.code_title')}
              actions={<Button label={words('answer.close')} size="small" onPress={dismissCode} />}
            >
              <Stack gap={8}>
                <Row gap={8} wrap>
                  <Unread>
                    <Text size="title" face="mono">
                      {codeData.code}
                    </Text>
                  </Unread>
                  <CopyButton text={codeData.code} label={t('onboard5Connect.runner.copy')} />
                </Row>
                <Code secret dark label={t('onboard5Connect.runner.code_title')}>
                  {t('onboard5Connect.runner.command', { code: codeData.code })}
                </Code>
                <Text size="tiny" tone="faint">
                  {t('onboard5Connect.runner.code_expires', {
                    at: format.dateTime(codeData.expiresAt),
                  })}
                </Text>
                <Text size="tiny" tone="dim">
                  {t('onboard5Connect.runner.refresh_hint')}
                </Text>
              </Stack>
            </Note>
          </Col>
        ) : null}

        <ListReading
          read={runners}
          empty={
            <Col pad={16}>
              <Empty icon="server">{t('onboard5Connect.runner.empty')}</Empty>
            </Col>
          }
        >
          {(items) => (
            <List label={t('onboard5Connect.runner.title')}>
              {items.map((runner, index) => (
                <ListRow
                  key={runner.id}
                  last={index === items.length - 1}
                  title={runner.label}
                  meta={runner.version ?? undefined}
                  trail={<Chip state={healthTone[runner.health]}>{t(healthKey[runner.health])}</Chip>}
                />
              ))}
            </List>
          )}
        </ListReading>

        <Col pad={16} gap={8}>
          <Row gap={8} align="end" wrap>
            <Col grow>
              <Field label={t('onboard5Connect.runner.label')}>
                <Input
                  anchor="runner-label"
                  value={label}
                  onChange={setLabel}
                  placeholder={t('onboard5Connect.runner.label_placeholder')}
                />
              </Field>
            </Col>
            <ActButton
              act={enroll}
              input={{ label: label.trim() }}
              label={t('onboard5Connect.runner.make_code')}
              kind="ink"
              size="small"
              anchor="runner-enroll"
              disabled={label.trim() === ''}
              elsewhere
            />
          </Row>
        </Col>
      </Stack>
    </Card>
  );
}

export function CodeSourcesCard({ accounts }: { accounts: ReadPages<AccountPage> }) {
  const { t } = useWords();
  const go = useGo();
  const [chosen, setChosen] = useState<Readonly<Record<string, Account['code_source']>>>({});

  const setSource = useAct('account.code_source_set', { refresh: ['account.list'] });
  const accountsWay = go.way('Accounts');

  return (
    <Card
      title={t('onboard5Connect.codes.title')}
      level={2}
      note={t('onboard5Connect.codes.note')}
      body="flush"
      actions={
        <Button label={t('onboard5Connect.open_accounts')} size="small" kind="ghost" {...accountsWay} />
      }
    >
      <ActAnswer
        act={setSource}
        label={t('onboard5Connect.codes.save')}
        done={t('onboard5Connect.codes.saved')}
      />
      <ListReading
        read={accounts}
        empty={
          <Col pad={16}>
            <Empty icon="key">{t('onboard5Connect.codes.empty')}</Empty>
          </Col>
        }
      >
        {(items) => (
          <List label={t('onboard5Connect.codes.title')}>
            {items.map((account, index) => {
              const nextValue = chosen[account.id] ?? account.code_source;
              return (
                <ListRow
                  key={account.id}
                  anchor={`code-source-${account.id}`}
                  top
                  last={index === items.length - 1}
                  title={account.handle}
                  meta={account.place.name}
                >
                  <Row gap={8} wrap align="center">
                    <Segments
                      label={t('onboard5Connect.codes.label')}
                      value={nextValue}
                      onChange={(value) => setChosen((prev) => ({ ...prev, [account.id]: value }))}
                      options={[
                        { value: 'none', label: t('onboard5Connect.codes.none') },
                        { value: 'authenticator', label: t('onboard5Connect.codes.authenticator') },
                        { value: 'mailbox_rule', label: t('onboard5Connect.codes.mailbox_rule') },
                        { value: 'both', label: t('onboard5Connect.codes.both') },
                      ]}
                    />
                    <ActButton
                      act={setSource}
                      input={{ account_id: account.id, code_source: nextValue }}
                      label={t('onboard5Connect.codes.save')}
                      size="small"
                      anchor={`code-source-save-${account.id}`}
                      disabled={nextValue === account.code_source}
                      elsewhere
                    />
                  </Row>
                  {nextValue === 'authenticator' || nextValue === 'both' ? (
                    <Note state="plain">
                      <Row gap={8} wrap align="center">
                        <Text size="small">{t('onboard5Connect.codes.vault_hint')}</Text>
                        <Button
                          label={t('onboard5Connect.open_accounts')}
                          size="small"
                          kind="ghost"
                          {...accountsWay}
                        />
                      </Row>
                    </Note>
                  ) : null}
                </ListRow>
              );
            })}
          </List>
        )}
      </ListReading>
    </Card>
  );
}
