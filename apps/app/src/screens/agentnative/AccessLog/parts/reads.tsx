/** The reads that deserve a record. The row of a sign-in code has its account, site and time, and never the code. */
import { screenName } from '@superseo/i18n';
import { ListReading } from '@superseo/screens/answer';
import { type ScreenName, screenHooks, screenOf, useEngine, useWords } from '@superseo/screens/define';
import { Card, Col, Empty, Icon, type IconName, Link, List, ListRow, Mono, Text } from '@superseo/ui';
import { type AccessList, type Actor, byActor } from './filter.ts';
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
  isNarrowed,
  events,
}: {
  from: string;
  actor: Actor | null;
  /** The log has also an outcome or an operation chosen, which a read has none of. */
  isNarrowed: boolean;
  events: Parameters<typeof useReadPages>[2]['events'];
}) {
  const { t } = useWords();
  const reads = useReadPages('org.access_list', { from, limit: 20, ...byActor(actor) }, { events });
  return (
    <Card
      title={t('accessLog.reads.title')}
      level={2}
      body="flush"
      anchor="reads"
      footer={isNarrowed ? <Text size="small">{t('accessLog.reads.by_actor')}</Text> : undefined}
    >
      <ListReading
        read={reads}
        empty={<Empty>{t(actor === null ? 'accessLog.reads.none' : 'accessLog.reads.none_match')}</Empty>}
      >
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

/** The page's own name of a screen. One that this app does not know, such as one that is gone, by the name on record. */
export function useScreenName(): (name: string) => string {
  const { app } = useEngine();
  const { locale } = useWords();
  return (name) => (screenOf(app, name) === undefined ? name : screenName(locale, name as ScreenName));
}

function ReadRow({ read, last }: { read: Read; last: boolean }) {
  const { t, format } = useWords();
  const go = useGo();
  const nameOf = useScreenName();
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
          {/* A path or a sender: a name from outside, so it stands alone and in no sentence of ours. */}
          {read.subject === '' ? null : step === 'screen_opened' ? (
            <Text size="small">{nameOf(read.subject)}</Text>
          ) : (
            <Mono size="small">{read.subject}</Mono>
          )}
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
