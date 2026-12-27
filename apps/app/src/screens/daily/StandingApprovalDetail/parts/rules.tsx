/** 5. What makes it stop itself, and what it never does whatever its scope says. Chapter 28 sections 2.2 and 2.4. */
import { useWords } from '@superseo/screens/define';
import { Card, Chip, List, ListRow, SectionHead, Stack, Text } from '@superseo/ui';
import type { Detail } from './detail.ts';

export function Trips({ detail }: { detail: Detail }) {
  const { t } = useWords();
  const { trips } = detail;
  const tripped = detail.state === 'paused' ? (detail.paused?.trip ?? null) : null;
  return (
    <Stack gap={12}>
      <SectionHead title={t('standingApprovalDetail.trips.title')} index="05" />
      <Card body="flush" label={t('standingApprovalDetail.trips.title')}>
        <Stack pad={16}>
          <Text tone="dim">{t('standingApprovalDetail.trips.about')}</Text>
        </Stack>
        <List label={t('standingApprovalDetail.trips.title')}>
          {trips.map(({ key, what, also_pauses, resume_refused_while }, place) => (
            <ListRow
              key={key}
              title={what}
              anchor={`trip-${key}`}
              top
              last={place === trips.length - 1}
              meta={
                also_pauses === null && resume_refused_while === null ? null : (
                  <Text size="small" tone="dim">
                    {[
                      ...(also_pauses === null
                        ? []
                        : [t('standingApprovalDetail.trips.also', { what: also_pauses })]),
                      ...(resume_refused_while === null
                        ? []
                        : [t('standingApprovalDetail.trips.while', { what: resume_refused_while })]),
                    ].join(' ')}
                  </Text>
                )
              }
              trail={
                key === tripped ? <Chip state="foul">{t('standingApprovalDetail.trips.tripped')}</Chip> : null
              }
            />
          ))}
        </List>
      </Card>
    </Stack>
  );
}

export function Never({ detail }: { detail: Detail }) {
  const { t } = useWords();
  const { never_covers } = detail;
  return (
    <Card title={t('standingApprovalDetail.never.title')} anchor="never">
      <Stack gap={8}>
        <Text tone="dim">{t('standingApprovalDetail.never.about')}</Text>
        <List label={t('standingApprovalDetail.never.title')}>
          {never_covers.map((what, place) => (
            <ListRow key={what} title={what} last={place === never_covers.length - 1} />
          ))}
        </List>
        <Text>{t('standingApprovalDetail.never.overrides')}</Text>
      </Stack>
    </Card>
  );
}
