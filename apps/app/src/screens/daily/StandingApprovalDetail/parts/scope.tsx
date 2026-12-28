/** 1. The scope, in one plain sentence, and the fields that it is made of. */
import { screenHooks, useWords } from '@superseo/screens/define';
import { RouteMark, TierMark } from '@superseo/screens/records';
import { Button, Card, Facts, Link, Note, Row, SectionHead, Stack, Text } from '@superseo/ui';
import type { ReactNode } from 'react';
import { type Detail, plain } from './detail.ts';

const { useGo } = screenHooks('StandingApprovalDetail');

/** The words of a scope that are there, each with what it is called. */
function useParts(detail: Detail): readonly { key: string; term: string; value: ReactNode }[] {
  const { t, format } = useWords();
  const go = useGo();
  const { scope, place, account, mailbox, campaign, product } = detail;
  const words = (list: readonly string[] | undefined) =>
    list === undefined || list.length === 0 ? null : format.list(list.map(plain));
  const parts: readonly (readonly [key: string, term: string, value: ReactNode])[] = [
    ['product', t('standingApprovalDetail.scope.product'), product?.name ?? null],
    [
      'place',
      t('standingApprovalDetail.scope.place'),
      place === null ? null : <Link href={go.to('VenueDetail', { venue: place.id })}>{place.name}</Link>,
    ],
    [
      'account',
      t('standingApprovalDetail.scope.account'),
      account === null ? null : (
        <Link href={go.to('Accounts', { account: account.id })}>{account.handle}</Link>
      ),
    ],
    [
      'mailbox',
      t('standingApprovalDetail.scope.mailbox'),
      mailbox === null ? null : (
        <Link href={go.to('Mailboxes', { mailbox: mailbox.id })}>{mailbox.address}</Link>
      ),
    ],
    [
      'route',
      t('standingApprovalDetail.scope.route'),
      <Row key="route" wrap>
        <RouteMark route={detail.route} postsAsYou={detail.kind === 'browser_post'} />
        {detail.text_tier === null ? null : <TierMark tier={detail.text_tier} />}
      </Row>,
    ],
    ['text_kinds', t('standingApprovalDetail.scope.text_kinds'), words(scope.text_kinds)],
    ['campaign', t('standingApprovalDetail.scope.campaign'), campaign?.name ?? null],
    [
      'stars',
      t('standingApprovalDetail.scope.stars'),
      scope.star_range === undefined ? null : t('standingApprovalDetail.scope.stars_range', scope.star_range),
    ],
    ['review_kinds', t('standingApprovalDetail.scope.review_kinds'), words(scope.review_kinds)],
    [
      'lead_kind',
      t('standingApprovalDetail.scope.lead_kind'),
      scope.lead_kind === undefined ? null : plain(scope.lead_kind),
    ],
    ['traits', t('standingApprovalDetail.scope.traits'), words(scope.audience_rule?.traits)],
    ['roles', t('standingApprovalDetail.scope.roles'), words(scope.audience_rule?.roles)],
    ['never', t('standingApprovalDetail.scope.never'), words(scope.audience_rule?.disqualifiers)],
    ['reply_details', t('standingApprovalDetail.scope.reply_details'), words(scope.reply_details)],
    [
      'store',
      t('standingApprovalDetail.scope.store'),
      scope.listing?.store === undefined || scope.listing.store === null ? null : plain(scope.listing.store),
    ],
    ['locale', t('standingApprovalDetail.scope.locale'), scope.locale ?? null],
    ['fields', t('standingApprovalDetail.scope.fields'), words(scope.fields)],
    [
      'directory_kind',
      t('standingApprovalDetail.scope.directory_kind'),
      scope.directory_kind === undefined ? null : plain(scope.directory_kind),
    ],
  ];
  return parts.flatMap(([key, term, value]) => (value === null ? [] : [{ key, term, value }]));
}

export function Scope({ detail }: { detail: Detail }) {
  const { t, format } = useWords();
  const go = useGo();
  const parts = useParts(detail);
  const placeRule = detail.place_rule;
  return (
    <Stack gap={12}>
      <SectionHead title={t('standingApprovalDetail.scope.title')} index="01" />
      {detail.kind !== 'browser_post' ? null : (
        <Note
          state="watch"
          title={t('standingApprovalDetail.browser.title')}
          anchor="account-risk"
          actions={
            detail.venue_id === null ? null : (
              <Button
                label={t('standingApprovalDetail.browser.rule')}
                size="small"
                href={go.to('VenueDetail', { venue: detail.venue_id })}
              />
            )
          }
        >
          <Stack gap={4}>
            <Text>{t('standingApprovalDetail.browser.about')}</Text>
            {placeRule?.automation_rule == null ? null : <Text>{placeRule.automation_rule}</Text>}
            {placeRule?.automation_rule_read_on == null ? null : (
              <Text size="small" tone="dim">
                {t('standingApprovalDetail.browser.rule_read', {
                  day: format.day(placeRule.automation_rule_read_on),
                })}
              </Text>
            )}
            {placeRule?.account_risk == null ? null : (
              <Text size="small">
                {t('standingApprovalDetail.browser.risk', { risk: placeRule.account_risk })}
              </Text>
            )}
          </Stack>
        </Note>
      )}
      <Card title={t('standingApprovalDetail.scope.one')} anchor="scope">
        <Stack>
          <Text size="large" selectable>
            {detail.sentence}
          </Text>
          <Text tone="dim">{t('standingApprovalDetail.scope.inside')}</Text>
          <Facts items={parts} />
        </Stack>
      </Card>
    </Stack>
  );
}
