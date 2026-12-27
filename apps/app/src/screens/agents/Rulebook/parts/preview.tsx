/** Quick rules preview drawer on Rulebook (uses venue.get). Chapter 18b section 2.7. */
import { Reading } from '@superseo/screens/answer';
import { screenHooks, useHold, useWords } from '@superseo/screens/define';
import { Button, Drawer, List, ListRow, Note, Row, Stack, Tag, Text } from '@superseo/ui';
import { tierWords } from './shared.ts';

const { useRead, useGo } = screenHooks('Rulebook');

export function VenuePreviewDrawer({ venueId, onClose }: { venueId: string; onClose: () => void }) {
  const { t } = useWords();
  const go = useGo();
  useHold('dialog', true);
  const read = useRead('venue.get', { venue_id: venueId }, { events: ['venue.*'] });

  return (
    <Drawer
      open
      title={read.state === 'ready' ? read.data.name : t('rulebook.preview.title')}
      closeLabel={t('rulebook.preview.close')}
      onClose={onClose}
      anchor="preview-drawer"
      footer={
        <Row wrap gap={8}>
          <Button
            label={t('rulebook.preview.open_full')}
            kind="ink"
            href={go.to('VenueDetail', { venue: venueId })}
            anchor="preview-open-full"
          />
          <Button label={t('rulebook.preview.close')} onPress={onClose} />
        </Row>
      }
    >
      <Reading read={read}>
        {(venue) => (
          <Stack gap={16}>
            <Row wrap gap={8}>
              <Tag>{t(tierWords[venue.text_tier])}</Tag>
              <Text size="small" tone="dim">
                {venue.network}
              </Text>
            </Row>
            {venue.rules_source === 'third_party' ? (
              <Note state="watch" title={t('rulebook.preview.third_party')} />
            ) : null}
            <Stack gap={4}>
              <Text size="small" weight={600}>
                {t('rulebook.preview.tier_reason')}
              </Text>
              <Text size="small">{venue.tier_reason}</Text>
            </Stack>
            <Stack gap={4}>
              <Text size="small" weight={600}>
                {t('rulebook.preview.works_there')}
              </Text>
              <Text size="small">{venue.works_there}</Text>
            </Stack>
            <Stack gap={4}>
              <Text size="small" weight={600}>
                {t('rulebook.preview.gets_removed')}
              </Text>
              <Text size="small">{venue.gets_removed}</Text>
            </Stack>
            {venue.automation_rule === null ? null : (
              <Stack gap={4}>
                <Text size="small" weight={600}>
                  {t('rulebook.preview.automation_rule')}
                </Text>
                <Text size="small">{venue.automation_rule}</Text>
              </Stack>
            )}
            <Stack gap={8}>
              <Text size="small" weight={600}>
                {t('rulebook.preview.rules_heading')}
              </Text>
              {venue.rules.length === 0 ? (
                <Text size="small" tone="dim">
                  {t('rulebook.preview.no_rules')}
                </Text>
              ) : (
                <List label={t('rulebook.preview.rules_heading')}>
                  {venue.rules.map((rule, index) => (
                    <ListRow key={`${index}-${rule.text.slice(0, 20)}`} title={rule.text} />
                  ))}
                </List>
              )}
            </Stack>
          </Stack>
        )}
      </Reading>
    </Drawer>
  );
}
