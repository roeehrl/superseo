/** 6. Who is asking, and why. 7. The fingerprint. */
import { stateWord } from '@superseo/i18n';
import { Reading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { ActorName, CopyButton } from '@superseo/screens/records';
import { Button, Card, Col, Cols, List, ListRow, Mono, SectionHead, Stack, Text } from '@superseo/ui';
import type { Detail } from './detail.ts';
import { useSome } from './some.tsx';

const { useRead, useGo } = screenHooks('StandingApprovalDetail');

function TheRun({ id }: { id: string }) {
  const { t, locale } = useWords();
  const go = useGo();
  const read = useRead('run.get', { run_id: id }, { events: ['run.*'] });
  return (
    <Col gap={8}>
      <Text weight={600}>{t('standingApprovalDetail.asked.run')}</Text>
      <Reading read={read}>
        {(run) => (
          <Col gap={4}>
            <Text>
              {t('standingApprovalDetail.asked.run_of', {
                name: run.agent_name,
                state: stateWord(locale, 'runs', run.state),
              })}
            </Text>
            {run.what === null ? null : (
              <Text size="small" tone="dim">
                {run.what}
              </Text>
            )}
          </Col>
        )}
      </Reading>
      <Button
        label={t('standingApprovalDetail.asked.show_work')}
        size="small"
        icon="terminal"
        anchor="show-work"
        {...go.way('RunDetail', { run: id })}
      />
    </Col>
  );
}

function LikeIt({ detail }: { detail: Detail }) {
  const { t, format } = useWords();
  const go = useGo();
  const { approved_like_it: requests } = detail;
  const { shown, more } = useSome(requests, 5);
  if (requests.length === 0) return <Text tone="dim">{t('standingApprovalDetail.asked.like_none')}</Text>;
  const title = t('standingApprovalDetail.asked.like_it', { count: requests.length });
  return (
    <Col gap={4}>
      <Text weight={600}>{title}</Text>
      <List label={title}>
        {shown.map((request, place) => (
          <ListRow
            key={request.id}
            title={request.title}
            href={go.to('ApprovalDetail', { approval: request.id })}
            anchor={`request-${request.id}`}
            last={place === shown.length - 1}
            meta={
              <Text size="small" tone="dim">
                {format.dateTime(request.decided?.at ?? request.created_at)}
              </Text>
            }
          />
        ))}
      </List>
      {more}
    </Col>
  );
}

export function Asked({ detail }: { detail: Detail }) {
  const { t } = useWords();
  const { by, kind, reason, run_id } = detail.proposed;
  return (
    <Stack gap={12}>
      <SectionHead title={t('standingApprovalDetail.asked.title')} index="06" />
      <Card anchor="asked-by" label={t('standingApprovalDetail.asked.title')}>
        <Cols min={280} gap={24}>
          <Col gap={12}>
            {by === null ? (
              <Text>{t('standingApprovalDetail.asked.someone')}</Text>
            ) : (
              <ActorName actor={by} isAgent={kind === 'platform_agent' || kind === 'job'} />
            )}
            <Col gap={4}>
              <Text weight={600}>{t('standingApprovalDetail.asked.reason')}</Text>
              <Text>{reason}</Text>
            </Col>
            {run_id === null ? null : <TheRun id={run_id} />}
          </Col>
          <LikeIt detail={detail} />
        </Cols>
      </Card>
    </Stack>
  );
}

export function Fingerprint({ detail }: { detail: Detail }) {
  const { t } = useWords();
  return (
    <Stack gap={12}>
      <SectionHead title={t('standingApprovalDetail.fingerprint.title')} index="07" />
      <Card anchor="fingerprint" label={t('standingApprovalDetail.fingerprint.title')}>
        <Stack gap={8}>
          <Mono size="heading" selectable>
            {detail.fingerprint}
          </Mono>
          <Text tone="dim">{t('standingApprovalDetail.fingerprint.about')}</Text>
          <CopyButton
            text={detail.scope_hash}
            label={t('standingApprovalDetail.fingerprint.copy')}
            anchor="copy-hash"
          />
        </Stack>
      </Card>
    </Stack>
  );
}
