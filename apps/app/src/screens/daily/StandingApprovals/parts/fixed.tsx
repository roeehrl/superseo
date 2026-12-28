/** The closed lists of chapter 28 section 2, and who may give one. */
import {
  type NeverStanding,
  neverStanding,
  type StandingKind,
  standingKinds,
  standingTripRules,
} from '@superseo/api-contract/manifest/standing-kinds';
import { Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Button, Card, Chip, Icon, type IconName, List, ListRow, Mono, Row, Stack, Text } from '@superseo/ui';
import type { Standing } from './standing.ts';

const { useRead, useGo } = screenHooks('StandingApprovals');

const covers = {
  post_api: 'standingApprovals.covers.post_api',
  reply_api: 'standingApprovals.covers.reply_api',
  review_reply: 'standingApprovals.covers.review_reply',
  email_first: 'standingApprovals.covers.email_first',
  email_answer: 'standingApprovals.covers.email_answer',
  listing_change: 'standingApprovals.covers.listing_change',
  directory_form: 'standingApprovals.covers.directory_form',
  browser_post: 'standingApprovals.covers.browser_post',
} as const satisfies Record<StandingKind, string>;
const never = {
  billing_change: 'standingApprovals.never.billing_change',
  data_deletion: 'standingApprovals.never.data_deletion',
  experiment_start: 'standingApprovals.never.experiment_start',
  complaint_answer: 'standingApprovals.never.complaint_answer',
  first_account_use: 'standingApprovals.never.first_account_use',
  breakpoint: 'standingApprovals.never.breakpoint',
  agent_text: 'standingApprovals.never.agent_text',
} as const satisfies Record<NeverStanding, string>;
const trips = {
  removed: 'standingApprovals.trip.removed',
  account_warning: 'standingApprovals.trip.account_warning',
  complaint: 'standingApprovals.trip.complaint',
  mail_health: 'standingApprovals.trip.mail_health',
  sent_back: 'standingApprovals.trip.sent_back',
  fact_changed: 'standingApprovals.trip.fact_changed',
  rule_changed: 'standingApprovals.trip.rule_changed',
  budget: 'standingApprovals.trip.budget',
} as const satisfies Record<(typeof standingTripRules)[number]['key'], string>;
const conditions = [
  'standingApprovals.when.scope',
  'standingApprovals.when.checks',
  'standingApprovals.when.reader',
  'standingApprovals.when.room',
  'standingApprovals.when.free',
  'standingApprovals.when.writer',
] as const;

function Fixed({
  title,
  about,
  anchor,
  icon,
  lines,
}: {
  title: string;
  about?: string;
  anchor: string;
  icon: IconName;
  lines: readonly string[];
}) {
  return (
    <Card title={title} level={2} anchor={anchor} body="flush">
      {about === undefined ? null : (
        <Stack pad={16}>
          <Text tone="dim">{about}</Text>
        </Stack>
      )}
      <List label={title}>
        {lines.map((line, at) => (
          <ListRow
            key={line}
            title={line}
            lead={<Icon name={icon} size={14} tone="dim" />}
            top
            last={at === lines.length - 1}
          />
        ))}
      </List>
    </Card>
  );
}

export function Trips({ items = [] }: { items?: readonly Standing[] }) {
  const { t } = useWords();
  const fired = new Set(items.flatMap((one) => (one.paused?.trip != null ? [one.paused.trip] : [])));
  return (
    <Card title={t('standingApprovals.trips.title')} level={2} anchor="trips" body="flush">
      <Stack pad={16}>
        <Text tone="dim">{t('standingApprovals.trips.about')}</Text>
      </Stack>
      <List label={t('standingApprovals.trips.title')}>
        {standingTripRules.map(({ key }, at) => {
          const isTripped = fired.has(key);
          return (
            <ListRow
              key={key}
              title={t(trips[key])}
              lead={<Icon name="pause" size={14} tone={isTripped ? 'foul' : 'dim'} />}
              meta={
                <Row gap={6} align="center" wrap>
                  <Mono size="tiny" tone="faint">
                    {key}
                  </Mono>
                  {isTripped ? <Chip state="foul">{t('standingApprovals.trips.tripped')}</Chip> : null}
                </Row>
              }
              top
              last={at === standingTripRules.length - 1}
            />
          );
        })}
      </List>
    </Card>
  );
}

export function Kinds() {
  const { t } = useWords();
  return (
    <Fixed
      title={t('standingApprovals.kinds.title')}
      about={t('standingApprovals.kinds.about')}
      anchor="kinds"
      icon="shieldok"
      lines={standingKinds.map(({ key }) => t(covers[key]))}
    />
  );
}

export function Never() {
  const { t } = useWords();
  return (
    <Fixed
      title={t('standingApprovals.never.title')}
      anchor="never"
      icon="hand"
      lines={neverStanding.map(({ key }) => t(never[key]))}
    />
  );
}

export function When() {
  const { t } = useWords();
  return (
    <Fixed
      title={t('standingApprovals.when.title')}
      about={t('standingApprovals.when.about')}
      anchor="when"
      icon="check"
      lines={conditions.map((key) => t(key))}
    />
  );
}

const rules = {
  any_member: 'standingApprovals.who.any_member',
  admins: 'standingApprovals.who.admins',
  account_owner: 'standingApprovals.who.account_owner',
} as const satisfies Record<DataOf<'main', 'settings.get'>['approver_rule'], string>;

export function WhoMayGive({ members }: { members: readonly { name: string }[] }) {
  const { t, format } = useWords();
  const go = useGo();
  const read = useRead('settings.get', {}, { events: [] });
  return (
    <Card title={t('standingApprovals.who.title')} level={2} anchor="who">
      <Stack gap={12}>
        <Reading read={read}>
          {({ approver_rule }) => <Text weight={600}>{t(rules[approver_rule])}</Text>}
        </Reading>
        {members.length === 0 ? null : (
          <Text>
            {t('standingApprovals.who.today', { names: format.list(members.map(({ name }) => name)) })}
          </Text>
        )}
        <Text tone="dim">{t('standingApprovals.who.agents')}</Text>
        <Button label={t('standingApprovals.who.settings')} size="small" {...go.way('Settings')} />
        <Stack gap={8} anchor="pause-all">
          <Text weight={600}>{t('standingApprovals.control.title')}</Text>
          <Text>{t('standingApprovals.control.about')}</Text>
          <Button label={t('standingApprovals.control.open')} size="small" {...go.way('Control')} />
        </Stack>
      </Stack>
    </Card>
  );
}
