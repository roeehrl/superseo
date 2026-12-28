/** Rules summary and tagged link for PhonePostByHand. Chapter 18b section 6.4. */
import { Reading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { CopyButton } from '@superseo/screens/records';
import { Card, Icon, Link, Mono, Note, Row, Stack, Text } from '@superseo/ui';
import type { LinkRecord, Venue } from './post.ts';

const { useGo } = screenHooks('PhonePostByHand');

const selfPromotionLabels = {
  welcome: 'phonePostByHand.rules.self_promotion.welcome',
  case_by_case: 'phonePostByHand.rules.self_promotion.case_by_case',
  limited: 'phonePostByHand.rules.self_promotion.limited',
  banned: 'phonePostByHand.rules.self_promotion.banned',
} as const satisfies Record<NonNullable<Venue['self_promotion']>, string>;

export function RulesCard({
  venueRead,
  venueId,
  venueName,
}: {
  venueRead: Parameters<typeof Reading<Venue>>[0]['read'];
  venueId: string;
  venueName: string;
}) {
  const { t, format } = useWords();
  const go = useGo();
  return (
    <Card
      title={t('phonePostByHand.rules.title', { venue: venueName })}
      level={2}
      anchor="rules"
      actions={
        <Link size="small" href={go.to('VenueDetail', { venue: venueId })} anchor="open-venue">
          {t('phonePostByHand.rules.open_venue')}
        </Link>
      }
    >
      <Reading read={venueRead}>
        {(venue) => {
          const communityPace = venue.pace_left?.community ?? null;
          return (
            <Stack gap={6}>
              {venue.is_paused ? (
                <Note state="watch" anchor="venue-paused">
                  {t('phonePostByHand.rules.paused')}
                </Note>
              ) : null}
              {venue.self_promotion === null ? null : (
                <Row gap={8} align="start">
                  <Icon name="scale" size={14} tone="dim" />
                  <Text size="small">{t(selfPromotionLabels[venue.self_promotion])}</Text>
                </Row>
              )}
              {venue.disclosure_maker?.required ? (
                <Row gap={8} align="start">
                  <Icon name="info" size={14} tone="dim" />
                  <Text size="small">
                    {venue.disclosure_maker.how ?? t('phonePostByHand.rules.disclosure')}
                  </Text>
                </Row>
              ) : null}
              {communityPace === null ? null : (
                <Row gap={8} align="start">
                  <Icon name="clock" size={14} tone="dim" />
                  <Text size="small">
                    {communityPace.left === 0
                      ? communityPace.free_at === null
                        ? t('phonePostByHand.rules.pace_full')
                        : t('phonePostByHand.rules.pace_full_until', {
                            at: format.dateTime(communityPace.free_at),
                          })
                      : t('phonePostByHand.rules.pace_left', { count: communityPace.left })}
                  </Text>
                </Row>
              )}
              {venue.rules.slice(0, 2).map((rule, index) => (
                <Text key={`${index}-${rule.text}`} size="small" tone="dim">
                  {rule.text}
                </Text>
              ))}
              {venue.rules.length > 2 ? (
                <Text size="tiny" tone="faint" anchor="rules-more">
                  {t('phonePostByHand.rules.more', { count: venue.rules.length - 2 })}
                </Text>
              ) : null}
            </Stack>
          );
        }}
      </Reading>
    </Card>
  );
}

export function TaggedLinkCard({
  linkRead,
}: {
  linkRead: Parameters<typeof Reading<LinkRecord>>[0]['read'];
}) {
  const { t } = useWords();
  return (
    <Card title={t('phonePostByHand.link.title')} level={2} body="tight" anchor="tagged-link">
      <Reading read={linkRead}>
        {(link) => (
          <Row justify="spread" gap={8} wrap>
            <Row gap={6}>
              <Icon name="link" size={14} tone="faint" />
              <Mono size="small">{link.url}</Mono>
            </Row>
            <CopyButton text={link.url} label={t('phonePostByHand.link.copy')} anchor="copy-link" />
          </Row>
        )}
      </Reading>
    </Card>
  );
}
