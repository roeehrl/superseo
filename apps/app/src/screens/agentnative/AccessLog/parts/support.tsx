/** Each "view as" session of the platform's team, with its reason, from the moment it starts (D48). */
import { roleWord } from '@superseo/i18n';
import { useWords } from '@superseo/screens/define';
import { Card, Chip, Empty, Facts, Mono, Stack, Text } from '@superseo/ui';
import type { AccessList } from './filter.ts';
import { useScreenName } from './reads.tsx';

type Session = AccessList['support_sessions'][number];

const howEnded = {
  by_hand: 'accessLog.support.by_hand',
  ran_out: 'accessLog.support.ran_out',
} as const satisfies Record<NonNullable<Session['how_ended']>, string>;

/** One session. An open one stands at the top of the page. */
export function SupportSession({ session, level }: { session: Session; level: 2 | 3 }) {
  const { t, format, locale } = useWords();
  const nameOf = useScreenName();
  const { name, is_open: isOpen, reads_as: as, writing, screens, operations } = session;
  const span = { from: format.dateTime(session.started_at), to: format.dateTime(session.ends_at) };
  const role = roleWord(locale, as.role);
  const lasted = t('accessLog.support.lasted', { time: format.duration(session.duration_seconds * 1000) });
  return (
    <Card
      title={t(isOpen ? 'accessLog.support.open_title' : 'accessLog.support.ended_title', { name })}
      level={level}
      anchor={`support-${session.id}`}
      actions={
        <Chip state={isOpen ? 'watch' : 'plain'}>
          {t(isOpen ? 'accessLog.support.open' : 'accessLog.support.ended')}
        </Chip>
      }
      footer={<Text size="small">{t('accessLog.support.cannot')}</Text>}
    >
      <Stack gap={12}>
        <Text>{t(isOpen ? 'accessLog.support.until' : 'accessLog.support.span', span)}</Text>
        <Text size="small" tone="dim">
          {[
            as.member === null
              ? t('accessLog.support.as_role', { role })
              : t('accessLog.support.as_member', { name: as.member.name, role }),
            ...(isOpen ? [] : [lasted]),
            ...(session.how_ended === null ? [] : [t(howEnded[session.how_ended])]),
          ].join(' · ')}
        </Text>
        <Facts
          items={[
            { key: 'reason', term: t('accessLog.support.reason'), value: session.reason },
            {
              key: 'changed',
              term: t('accessLog.support.changed'),
              value:
                writing === null
                  ? t('accessLog.support.read_only')
                  : `${t('accessLog.support.writing', { at: format.dateTime(writing.enabled_at) })}: ${writing.reason}`,
            },
            {
              key: 'screens',
              term: t('accessLog.support.screens'),
              value:
                screens.length === 0 ? t('accessLog.support.nothing_yet') : format.list(screens.map(nameOf)),
            },
            {
              key: 'read',
              term: t('accessLog.support.read'),
              value:
                operations.length === 0 ? (
                  t('accessLog.support.nothing_yet')
                ) : (
                  <Mono size="small">{operations.join(' · ')}</Mono>
                ),
            },
          ]}
        />
      </Stack>
    </Card>
  );
}

export function SupportSessions({ sessions }: { sessions: readonly Session[] }) {
  const { t, format } = useWords();
  // One that is open stands at the top of the page.
  const ended = sessions.filter(({ is_open }) => !is_open);
  return (
    <Card
      title={t('accessLog.support.title')}
      note={ended.length === 0 ? undefined : format.number(ended.length)}
      level={2}
      anchor="support"
    >
      {ended.length === 0 ? (
        <Empty>{t(sessions.length === 0 ? 'accessLog.support.none' : 'accessLog.support.only_open')}</Empty>
      ) : (
        <Stack>
          {ended.map((session) => (
            <SupportSession key={session.id} session={session} level={3} />
          ))}
        </Stack>
      )}
    </Card>
  );
}
