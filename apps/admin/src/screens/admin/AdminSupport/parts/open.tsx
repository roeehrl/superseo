/** The open "view as" session, its non-dismissible banner preview, and write-enable/end controls. */
import { ActButton } from '@superseo/screens/answer';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Chip,
  Col,
  Facts,
  Field,
  List,
  ListRow,
  Note,
  Row,
  Stack,
  Text,
  Textarea,
} from '@superseo/ui';
import { useEffect, useState } from 'react';
import { mainRoleWords, refresh, type ViewAsSession } from './support.ts';

const { useAct, useForm, useGo } = screenHooks('AdminSupport');

function WriteEnableForm({ session }: { session: ViewAsSession }) {
  const { t } = useWords();
  const orgId = session.organization.id;
  const form = useForm('support.view_as_write_enable', {
    initial: { org_id: orgId ?? '', session_id: session.id, reason: '' },
    refresh,
  });
  const reason = form.field('reason');
  const trimmed = (reason.value ?? '').trim();
  const tooShort = trimmed.length < 3;

  if (orgId === null) return null;

  return (
    <Card title={t('adminSupport.open.write_title')} level={3} anchor="enable-writes">
      <Col gap={12}>
        <Text size="small" tone="dim">
          {t('adminSupport.open.write_about')}
        </Text>
        <Field
          label={t('adminSupport.open.write_reason')}
          hint={t('adminSupport.open.write_reason_hint')}
          error={reason.error}
        >
          <Textarea
            value={reason.value ?? ''}
            onChange={reason.onChange}
            rows={2}
            maxLength={1000}
            anchor="write-reason"
          />
        </Field>
        <ActButton
          form={form}
          label={t('adminSupport.open.write_allow')}
          done={t('adminSupport.open.write_done')}
          kind="ink"
          anchor="allow-writing"
          disabled={tooShort}
          reason={tooShort ? t('adminSupport.open.write_reason_first') : undefined}
        />
      </Col>
    </Card>
  );
}

export function SessionFacts({ session }: { session: ViewAsSession }) {
  const { t, format } = useWords();
  const roleLabel = t(mainRoleWords[session.reads_as.role]);
  const asText =
    session.reads_as.member === null
      ? roleLabel
      : t('adminSupport.open.as_member', { member: session.reads_as.member.name, role: roleLabel });
  return (
    <Facts
      items={[
        {
          key: 'org',
          term: t('adminSupport.history.organization'),
          value: session.organization.name,
        },
        {
          key: 'as',
          term: t('adminSupport.open.reading_as'),
          value: asText,
        },
        {
          key: 'mode',
          term: t('adminSupport.open.mode'),
          value:
            session.writing === null ? (
              <Chip state="sea">{t('adminSupport.open.mode_read_only')}</Chip>
            ) : (
              <Row wrap gap={8}>
                <Chip state="watch">
                  {t('adminSupport.open.mode_writes', { at: format.time(session.writing.enabled_at) })}
                </Chip>
              </Row>
            ),
        },
        ...(session.writing === null
          ? []
          : [
              {
                key: 'write_reason',
                term: t('adminSupport.open.writes_reason'),
                value: session.writing.reason,
              },
            ]),
        {
          key: 'writes',
          term: t('adminSupport.open.writes'),
          value: t('adminSupport.open.writes_counts', {
            made: session.writes.made,
            refused: session.writes.refused,
          }),
        },
        {
          key: 'reason',
          term: t('adminSupport.open.reason'),
          value: session.reason,
        },
        {
          key: 'customer_sees',
          term: t('adminSupport.open.customer_sees'),
          value:
            session.customer_sees === null
              ? t('adminSupport.open.customer_sees_none')
              : t('adminSupport.open.customer_sees_line', {
                  name: session.customer_sees.name,
                  at: format.dateTime(session.customer_sees.at),
                  reason: session.customer_sees.reason,
                }),
        },
      ]}
    />
  );
}

export function ScreensOpened({ session }: { session: ViewAsSession }) {
  const { t, format } = useWords();
  return (
    <Card title={t('adminSupport.open.screens', { count: session.screens.length })} level={3} body="flush">
      {session.screens.length === 0 ? (
        <Row>
          <Text tone="dim">{t('adminSupport.open.screens_none')}</Text>
        </Row>
      ) : (
        <List label={t('adminSupport.open.screens', { count: session.screens.length })}>
          {session.screens.map((entry, index) => (
            <ListRow
              key={`${entry.at}-${entry.screen}-${index}`}
              title={entry.screen}
              meta={
                <Text size="small" face="mono" tone="faint">
                  {format.time(entry.at)}
                </Text>
              }
              last={index === session.screens.length - 1}
            />
          ))}
        </List>
      )}
    </Card>
  );
}

function useRemainingMs(endsAt: string): number {
  const { clock } = useEngine();
  const endMs = new Date(endsAt).getTime();
  const [nowMs, setNowMs] = useState(() => clock.now().getTime());

  useEffect(() => {
    setNowMs(clock.now().getTime());
    if (endMs <= clock.now().getTime()) return undefined;
    const id = setInterval(() => {
      const next = clock.now().getTime();
      setNowMs(next);
      if (next >= endMs) clearInterval(id);
    }, 1000);
    return () => clearInterval(id);
  }, [clock, endMs]);

  return Math.max(0, endMs - nowMs);
}

export function OpenSessionCard({ session }: { session: ViewAsSession }) {
  const { t, format } = useWords();
  const go = useGo();
  const end = useAct('support.view_as_end', { refresh });
  const roleLabel = t(mainRoleWords[session.reads_as.role]);
  const remainingMs = useRemainingMs(session.ends_at);
  const totalSeconds = Math.ceil(remainingMs / 1000);
  const isExpired = remainingMs <= 0;
  const remainingText = isExpired
    ? t('adminSupport.open.expired')
    : totalSeconds < 60
      ? t('adminSupport.open.ends_in_seconds', { seconds: totalSeconds })
      : t('adminSupport.open.ends_in_minutes', {
          minutes: Math.floor(totalSeconds / 60),
          seconds: totalSeconds % 60,
        });

  return (
    <Stack gap={16}>
      <Note
        state={isExpired ? 'plain' : session.writing === null ? 'magenta' : 'watch'}
        title={`${t('adminSupport.open.banner_title')} · ${
          isExpired
            ? t('adminSupport.open.expired')
            : session.writing === null
              ? t('adminSupport.open.banner_read_only')
              : t('adminSupport.open.banner_writes')
        }`}
        anchor={`banner-${session.id}`}
      >
        <Col gap={4}>
          <Text size="small">
            {t('adminSupport.open.banner_body', { org: session.organization.name, role: roleLabel })}
          </Text>
          <Text size="small" tone="dim">
            {t('adminSupport.open.banner_note')}
          </Text>
        </Col>
      </Note>
      <Card
        title={t('adminSupport.open.title')}
        note={`${t('adminSupport.open.started_at', {
          at: format.dateTime(session.started_at),
          by: session.by.name,
        })} · ${remainingText} · ${t('adminSupport.open.ends_at', { at: format.time(session.ends_at) })}`}
        level={2}
        anchor={`open-session-${session.id}`}
        actions={
          session.organization.id === null || isExpired ? null : (
            <Row wrap gap={8}>
              <Button
                label={t('adminSupport.open.go_view')}
                kind="ink"
                iconEnd="right"
                anchor="go-open-view"
                href={go.to('AdminCustomers', { org: session.organization.id })}
              />
              <ActButton
                act={end}
                input={{ org_id: session.organization.id, session_id: session.id }}
                label={t('adminSupport.open.end')}
                done={t('adminSupport.open.ended')}
                kind="danger"
                anchor="end-session"
              />
            </Row>
          )
        }
      >
        <Stack gap={16}>
          <SessionFacts session={session} />
          <ScreensOpened session={session} />
          {session.writing === null && !isExpired ? <WriteEnableForm session={session} /> : null}
        </Stack>
      </Card>
    </Stack>
  );
}
