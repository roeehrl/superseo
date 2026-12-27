/** Beside the requests: who may approve, what would go out on which day, and what a yes is bound to. */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import {
  Avatar,
  Button,
  Card,
  Icon,
  Link,
  List,
  ListRow,
  Radios,
  Row,
  Stack,
  Text,
  Timeline,
} from '@superseo/ui';
import { useState } from 'react';
import { noonOf } from '../../ApprovalDetail/parts/request.ts';
import type { Listed } from './request.ts';

const { useRead, useAct, useGo } = screenHooks('Approvals');

type Rule = DataOf<'main', 'settings.get'>['approver_rule'];
type Approver = DataOf<'main', 'approval.list'>['approver'];

const rules = {
  any_member: { title: 'approvals.rule.any_member', about: 'approvals.rule.any_member_about' },
  admins: { title: 'approvals.rule.admins', about: 'approvals.rule.admins_about' },
  account_owner: { title: 'approvals.rule.account_owner', about: 'approvals.rule.account_owner_about' },
} as const satisfies Record<Rule, { title: string; about: string }>;

const order = ['any_member', 'admins', 'account_owner'] as const satisfies readonly Rule[];

function ChangeRule({ now }: { now: Rule }) {
  const { t } = useWords();
  const go = useGo();
  const [rule, setRule] = useState<Rule>(now);
  const [isOpen, setOpen] = useState(false);
  const act = useAct('settings.approver_rule_set', {
    refresh: ['settings.get', 'approval.list', 'standing.list'],
  });
  const paused = act.now.state === 'ok' ? act.now.data.standing_approvals_paused : 0;
  return (
    <Stack gap={12}>
      <Row wrap gap={12}>
        <Button
          label={t('approvals.rule.change')}
          size="small"
          expanded={isOpen}
          disabled={act.whyNot !== null}
          reason={act.whyNot ?? undefined}
          anchor="change-rule"
          onPress={() => setOpen(!isOpen)}
        />
        <Link size="small" href={go.to('Settings', {})}>
          {t('screen.Settings')}
        </Link>
      </Row>
      {isOpen ? (
        <>
          <Radios
            label={t('approvals.rule.choose')}
            value={rule}
            onChange={setRule}
            options={order.map((value) => ({
              value,
              label: t(rules[value].title),
              hint: t(rules[value].about),
            }))}
            anchor="rules"
          />
          <ActButton
            act={act}
            input={{ approver_rule: rule }}
            label={t('approvals.rule.set')}
            anchor="set-rule"
            disabled={rule === now}
            reason={rule === now ? t('approvals.rule.same') : undefined}
            elsewhere
          />
        </>
      ) : null}
      <ActAnswer act={act} label={t('approvals.rule.set')} done={t('approvals.rule.done')} />
      {paused === 0 ? null : <Text size="small">{t('approvals.rule.paused', { count: paused })}</Text>}
    </Stack>
  );
}

export function WhoMayApprove({ approver }: { approver: Approver | null }) {
  const { t } = useWords();
  const settings = useRead('settings.get', {}, { events: [] });
  return (
    <Card title={t('approvals.rule.title')} anchor="approver-rule">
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
                    last={index === approver.members.length - 1}
                  />
                ))}
              </List>
            )}
            <Text size="small" tone="dim">
              {t('approvals.rule.agents')}
            </Text>
            <ChangeRule key={rule} now={rule} />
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
    <Card title={t('approvals.bound.title')}>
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
