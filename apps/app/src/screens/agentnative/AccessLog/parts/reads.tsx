/** The reads that deserve a record. The row of a sign-in code has its account, site and time, and never the code. */
import { ListReading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Card, Col, Empty, Icon, type IconName, Link, List, ListRow, Mono, Text } from '@superseo/ui';
import type { AccessList, Actor } from './filter.ts';
import { useThrough } from './who.tsx';

const { useReadPages, useGo } = screenHooks('AccessLog');

type Read = AccessList['items'][number];

const kinds = {
  repository_file: { words: 'accessLog.reads.repository_file', icon: 'doc' },
  mail_thread: { words: 'accessLog.reads.mail_thread', icon: 'mail' },
  recording: { words: 'accessLog.reads.recording', icon: 'eye' },
  support_session: { words: 'accessLog.reads.support_session', icon: 'user' },
  admin_operation: { words: 'accessLog.reads.admin_operation', icon: 'shield' },
  sign_in_code: { words: 'accessLog.reads.sign_in_code', icon: 'lock' },
} as const satisfies Record<Read['kind'], { words: string; icon: IconName }>;
const steps = {
  started: 'accessLog.reads.step.started',
  screen_opened: 'accessLog.reads.step.screen_opened',
  writing_enabled: 'accessLog.reads.step.writing_enabled',
  ended: 'accessLog.reads.step.ended',
} as const satisfies Record<NonNullable<Read['support_step']>, string>;

export function WhatWasRead({
  from,
  actor,
  events,
}: {
  from: string;
  actor: Actor | null;
  events: Parameters<typeof useReadPages>[2]['events'];
}) {
  const { t } = useWords();
  const reads = useReadPages(
    'org.access_list',
    { from, limit: 20, ...(actor?.by === 'kind' ? { caller_kind: actor.value } : {}) },
    { events },
  );
  return (
    <Card
      title={t('accessLog.reads.title')}
      level={2}
      body="flush"
      anchor="reads"
      footer={
        actor === null || actor.by === 'kind' ? undefined : (
          <Text size="small">{t('accessLog.reads.not_narrowed')}</Text>
        )
      }
    >
      <ListReading read={reads} empty={<Empty>{t('accessLog.reads.none')}</Empty>}>
        {(items) => (
          <List label={t('accessLog.reads.title')}>
            {items.map((read, index) => (
              <ReadRow key={read.id} read={read} last={index === items.length - 1} />
            ))}
          </List>
        )}
      </ListReading>
    </Card>
  );
}

function ReadRow({ read, last }: { read: Read; last: boolean }) {
  const { t, format } = useWords();
  const go = useGo();
  const { caller, kind, support_step: step } = read;
  const through = useThrough()(caller);
  const isCode = kind === 'sign_in_code';
  const about = [
    step === null ? null : t(steps[step]),
    read.reason,
    read.duration_seconds === null
      ? null
      : t('accessLog.reads.lasted', { time: format.duration(read.duration_seconds * 1000) }),
  ].filter((one) => one !== null);
  return (
    <ListRow
      title={t(kinds[kind].words)}
      anchor={`read-${read.id}`}
      last={last}
      lead={<Icon name={kinds[kind].icon} size={16} tone="faint" />}
      meta={
        <Col gap={2}>
          {/* A path, a sender or a screen: a name from outside, so it stands alone and in no sentence of ours. */}
          {read.subject === '' ? null : <Mono size="small">{read.subject}</Mono>}
          {isCode && read.account?.name != null ? (
            <Text size="small">{`${t('accessLog.reads.account')}: ${read.account.name}`}</Text>
          ) : null}
          {read.site === null ? null : (
            <Text size="small">{`${t('accessLog.reads.site')}: ${read.site}`}</Text>
          )}
          {about.length === 0 ? null : <Text size="small">{about.join(' · ')}</Text>}
          {isCode ? (
            <Text size="small" tone="dim">
              {t('accessLog.reads.code_about')}
            </Text>
          ) : null}
          <Text size="small" tone="dim">
            {[caller.name, through].filter((one) => one !== null).join(' · ')}
          </Text>
        </Col>
      }
      trail={
        <Col gap={2} align="end">
          <Text size="tiny" tone="faint" face="mono">
            {format.dateTime(read.at)}
          </Text>
          {caller.run_id === null ? null : (
            <Link href={go.to('RunDetail', { run: caller.run_id })}>{t('accessLog.who.run')}</Link>
          )}
        </Col>
      }
    />
  );
}
