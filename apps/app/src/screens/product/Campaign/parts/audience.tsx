/** The audience of one campaign, with traits, roles, signals, and confirm when proposed. Chapter 18a §9.4. */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { DecidedWithoutYou, DecisionWaits } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import { Button, Card, Chip, Facts, Heading, Row, Stack, Text } from '@superseo/ui';
import { type CampaignFull, type DecisionItem, refresh } from './campaign.ts';

const { useRead, useAct, useGo } = screenHooks('Campaign');

export function AudienceCard({
  product,
  campaign,
  decisions,
  onDone,
}: {
  product: Product;
  campaign: CampaignFull;
  decisions: readonly DecisionItem[];
  onDone: (says: string) => void;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const read = useRead(
    'audience.get',
    { audience_id: campaign.audience.id },
    { events: ['product.*', 'decision.*', 'lead.found'] },
  );
  const confirm = useAct('audience.confirm', {
    refresh,
    onDone: ({ name }) => onDone(t('campaign.audience.confirmed', { name })),
  });
  const nothing = t('campaign.audience.not_said');

  return (
    <Card
      title={t('campaign.audience.title')}
      level={2}
      anchor="audience"
      actions={
        <Button
          label={t('campaign.audience.profile')}
          kind="ghost"
          size="small"
          iconEnd="right"
          href={go.to('ProductProfile', { product: product.key })}
          anchor="open-profile"
        />
      }
    >
      <Stack gap={12}>
        <ActAnswer act={confirm} label={t('campaign.audience.confirm')} />
        <Reading read={read}>
          {(audience) => {
            const list = (items: readonly string[]) => (items.length === 0 ? nothing : format.list(items));
            const decision = decisions.find(
              ({ record_kind, record_id }) => record_kind === 'audience' && record_id === audience.id,
            );
            return (
              <Stack gap={12}>
                <Stack gap={4}>
                  <Row wrap gap={8} align="center">
                    <Heading level={3} size="heading">
                      {audience.name}
                    </Heading>
                    {audience.state === 'proposed' ? (
                      <Chip state="magenta">{t('campaign.audience.proposed')}</Chip>
                    ) : null}
                  </Row>
                  {audience.description === '' ? null : (
                    <Text size="small" tone="dim">
                      {audience.description}
                    </Text>
                  )}
                </Stack>
                {audience.state === 'proposed' ? (
                  <Stack gap={8}>
                    <DecisionWaits
                      would={audience.default_action === 'accept' ? t('campaign.audience.would') : null}
                      answer_by={audience.answer_by}
                    />
                    <Row>
                      <ActButton
                        act={confirm}
                        input={{ audience_id: audience.id }}
                        label={t('campaign.audience.confirm')}
                        kind="primary"
                        size="small"
                        icon="check"
                        disabled={product.state === 'archived'}
                        reason={product.state === 'archived' ? t('campaign.archived.about') : undefined}
                        anchor={`confirm-audience-${audience.id}`}
                        elsewhere
                      />
                    </Row>
                  </Stack>
                ) : null}
                {audience.defaulted_at === null ? null : (
                  <DecidedWithoutYou
                    decision={{
                      id: decision?.id ?? `audience:${audience.id}`,
                      at: audience.defaulted_at,
                      can_undo: decision?.can_undo ?? false,
                    }}
                    name={audience.name}
                    refresh={[...refresh]}
                  />
                )}
                <Facts
                  termWidth={92}
                  items={[
                    { key: 'traits', term: t('campaign.audience.traits'), value: list(audience.traits) },
                    { key: 'roles', term: t('campaign.audience.roles'), value: list(audience.roles) },
                    { key: 'signals', term: t('campaign.audience.signals'), value: list(audience.signals) },
                    ...(audience.disqualifiers.length === 0
                      ? []
                      : [
                          {
                            key: 'never',
                            term: t('campaign.audience.never'),
                            value: list(audience.disqualifiers),
                          },
                        ]),
                    {
                      key: 'known',
                      term: t('campaign.audience.known'),
                      value: t('campaign.audience.leads', { count: audience.leads }),
                    },
                  ]}
                />
              </Stack>
            );
          }}
        </Reading>
      </Stack>
    </Card>
  );
}
