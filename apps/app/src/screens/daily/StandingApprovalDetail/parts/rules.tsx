/** 5. What makes it stop itself, and what it never does whatever its scope says. Chapter 28 sections 2.2 and 2.4. */
import {
  type NeverStanding,
  neverStanding,
  standingTripRules,
} from '@superseo/api-contract/manifest/standing-kinds';
import { useWords } from '@superseo/screens/define';
import { Card, Chip, List, ListRow, SectionHead, Stack, Text } from '@superseo/ui';
import type { Detail } from './detail.ts';

const neverWords = {
  billing_change: 'standingApprovalDetail.never.billing_change',
  data_deletion: 'standingApprovalDetail.never.data_deletion',
  experiment_start: 'standingApprovalDetail.never.experiment_start',
  complaint_answer: 'standingApprovalDetail.never.complaint_answer',
  first_account_use: 'standingApprovalDetail.never.first_account_use',
  breakpoint: 'standingApprovalDetail.never.breakpoint',
  agent_text: 'standingApprovalDetail.never.agent_text',
} as const satisfies Record<NeverStanding, string>;

export function Trips({ detail }: { detail: Detail }) {
  const { t } = useWords();
  const byKey = new Map(detail.trips.map((row) => [row.key, row]));
  const tripped = detail.state === 'paused' ? (detail.paused?.trip ?? null) : null;
  return (
    <Stack gap={12}>
      <SectionHead title={t('standingApprovalDetail.trips.title')} index="05" />
      <Card body="flush" label={t('standingApprovalDetail.trips.title')}>
        <Stack pad={16}>
          <Text tone="dim">{t('standingApprovalDetail.trips.about')}</Text>
        </Stack>
        <List label={t('standingApprovalDetail.trips.title')}>
          {standingTripRules.map((rule, place) => {
            const one = byKey.get(rule.key);
            const meta =
              one === undefined
                ? t('standingApprovalDetail.trips.not_applicable')
                : [
                    ...(one.also_pauses === null
                      ? []
                      : [t('standingApprovalDetail.trips.also', { what: one.also_pauses })]),
                    ...(one.resume_refused_while === null
                      ? []
                      : [t('standingApprovalDetail.trips.while', { what: one.resume_refused_while })]),
                  ].join(' ');
            return (
              <ListRow
                key={rule.key}
                title={one?.what ?? rule.what}
                anchor={`trip-${rule.key}`}
                top
                last={place === standingTripRules.length - 1}
                meta={
                  meta === '' ? null : (
                    <Text size="small" tone="dim">
                      {meta}
                    </Text>
                  )
                }
                trail={
                  rule.key === tripped ? (
                    <Chip state="foul">{t('standingApprovalDetail.trips.tripped')}</Chip>
                  ) : null
                }
              />
            );
          })}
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
      <Stack gap={12}>
        <Text tone="dim">{t('standingApprovalDetail.never.about')}</Text>
        <List label={t('standingApprovalDetail.never.title')}>
          {neverStanding.map(({ key }, place) => (
            <ListRow
              key={key}
              title={t(neverWords[key])}
              last={never_covers.length === 0 && place === neverStanding.length - 1}
            />
          ))}
        </List>
        {never_covers.length === 0 ? null : (
          <Stack gap={4}>
            <Text size="small" weight={600}>
              {t('standingApprovalDetail.never.kind_title')}
            </Text>
            <List label={t('standingApprovalDetail.never.kind_title')}>
              {never_covers.map((what, place) => (
                <ListRow key={what} title={what} last={place === never_covers.length - 1} />
              ))}
            </List>
          </Stack>
        )}
        <Text>{t('standingApprovalDetail.never.overrides')}</Text>
      </Stack>
    </Card>
  );
}
