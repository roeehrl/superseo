/** Beside the requests: who may approve, what would go out on which day, and what a yes is bound to. */
import { Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Avatar, Card, Chip, Icon, Link, List, ListRow, Row, Stack, Text, Timeline } from '@superseo/ui';
import { noonOf } from '../../ApprovalDetail/parts/request.ts';
import type { Listed } from './request.ts';

const { useRead, useGo } = screenHooks('Approvals');

type Rule = DataOf<'main', 'settings.get'>['approver_rule'];
type Approver = DataOf<'main', 'approval.list'>['approver'];

const rules = {
  any_member: { title: 'approvals.rule.any_member', about: 'approvals.rule.any_member_about' },
  admins: { title: 'approvals.rule.admins', about: 'approvals.rule.admins_about' },
  account_owner: { title: 'approvals.rule.account_owner', about: 'approvals.rule.account_owner_about' },
} as const satisfies Record<Rule, { title: string; about: string }>;

/** Settled change 18a §14 row 17: show the current rule and link to Settings, where it is changed. */
export function WhoMayApprove({ approver }: { approver: Approver | null }) {
  const { t } = useWords();
  const go = useGo();
  const settings = useRead('settings.get', {}, { events: [] });
  return (
    <Card title={t('approvals.rule.title')} level={2} anchor="approver-rule">
      <Reading read={settings}>
        {({ approver_rule: rule }) => (
          <Stack gap={12}>
            <Text weight={600}>{t(rules[rule].title)}</Text>
            <Text size="small" tone="dim">
              {t(rules[rule].about)}
            </Text>
            {approver === null ? null : (
              <List label={t('approvals.rule.may')}>
                {approver.members.map(({ id, name }, index) => (
                  <ListRow
                    key={id ?? name}
                    lead={<Avatar name={name} size="small" beside />}
                    title={name}
                    meta={t(rules[rule].title)}
                    trail={<Chip state="fair">{t('approvals.rule.can_approve')}</Chip>}
                    last={index === approver.members.length - 1}
                  />
                ))}
              </List>
            )}
            <Row gap={8} justify="spread" wrap>
              <Text size="small" tone="dim">
                {t('approvals.rule.agents')}
              </Text>
              <Chip>{t('approvals.rule.asks_never')}</Chip>
            </Row>
            <Row>
              <Link size="small" href={go.to('Settings', {})}>
                {t('screen.Settings')}
              </Link>
            </Row>
          </Stack>
        )}
      </Reading>
    </Card>
  );
}

/** The requests of this page by the day of their task. */
export function IfAllApproved({
  product_id,
  requests,
}: {
  product_id: string | undefined;
  requests: readonly Listed[];
}) {
  const { t, format } = useWords();
  const go = useGo();
  const read = useRead('queue.calendar', product_id === undefined ? {} : { product_id }, {
    events: ['approval.*', 'task.*'],
  });
  return (
    <Card
      title={t('approvals.all.title')}
      level={2}
      actions={
        <Link size="small" href={go.to('Calendar', {})}>
          {t('screen.Calendar')}
        </Link>
      }
    >
      <Reading read={read}>
        {({ days }) => {
          const items = days.flatMap(({ date, tasks }) =>
            tasks
              .filter(({ id }) => requests.some(({ task_id }) => task_id === id))
              .map(({ id, title, venue }) => ({
                key: id,
                when: format.day(noonOf(date)),
                title,
                detail: venue?.name,
              })),
          );
          return items.length === 0 ? (
            <Text size="small" tone="dim">
              {t('approvals.all.nothing')}
            </Text>
          ) : (
            <Stack gap={12}>
              <Timeline label={t('approvals.all.title')} items={items} />
              <Text size="small" tone="faint">
                {t('approvals.all.about')}
              </Text>
            </Stack>
          );
        }}
      </Reading>
    </Card>
  );
}

const bound = [
  { icon: 'doc', word: 'approvals.bound.text' },
  { icon: 'people', word: 'approvals.bound.list' },
  { icon: 'user', word: 'approvals.bound.account' },
  { icon: 'route', word: 'approvals.bound.caps' },
] as const;

export function BoundTo() {
  const { t } = useWords();
  const go = useGo();
  return (
    <Card title={t('approvals.bound.title')} level={2}>
      <Stack gap={12}>
        {bound.map(({ icon, word }) => (
          <Row key={word} gap={8}>
            <Icon name={icon} size={16} />
            <Text size="small">{t(word)}</Text>
          </Row>
        ))}
        <Text size="small" tone="dim">
          {t('approvals.bound.about')}
        </Text>
        <Text size="small" tone="dim">
          {t('approvals.bound.one')}
        </Text>
        <Link size="small" href={go.to('StandingApprovals', {})}>
          {t('approvals.bound.standing')}
        </Link>
      </Stack>
    </Card>
  );
}
