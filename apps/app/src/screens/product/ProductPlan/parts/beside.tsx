/** Beside the items: what is in dispute, what the plan rests on, what was left out, and the versions before. */
import { ListReading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { usePreferences } from '@superseo/screens/session';
import type { Product } from '@superseo/screens/shell';
import {
  Avatar,
  Button,
  Card,
  Chip,
  Empty,
  Grow,
  List,
  ListRow,
  Panel,
  Row,
  Stack,
  Text,
} from '@superseo/ui';
import { humanizeLeftOutText } from '../../../start/Onboard4Plan/parts/left-out.tsx';
import { Asking, separator } from '../../ProductOverview/parts/shared.tsx';
import { type Plan, useItemPage } from './plan.ts';
import { Rests, useIsOff } from './record.tsx';

const { useReadPages, useGo } = screenHooks('ProductPlan');

export function InDispute({ plan, product }: { plan: Plan; product: Product }) {
  const { t, format } = useWords();
  const go = useGo();
  const pageOf = useItemPage(product);
  const disputed = plan.items.filter(({ state }) => state === 'disputed');
  if (disputed.length === 0) return null;
  return (
    <Card
      title={t('productPlan.dispute.title')}
      level={2}
      anchor="in-dispute"
      actions={<Chip state="watch">{t('productPlan.dispute.on_hold', { count: disputed.length })}</Chip>}
    >
      <Stack gap={16}>
        {disputed.map(({ id, title, dispute_reason, disputed: by, thread_id }) => (
          <Stack key={id} gap={8}>
            <Text weight={600}>{title}</Text>
            {by === null ? null : (
              <Text size="small" tone="faint">
                {t('productPlan.dispute.by', {
                  name: by.by?.name ?? t('productPlan.somebody'),
                  day: format.day(by.at),
                })}
              </Text>
            )}
            {dispute_reason === null ? null : (
              <Row gap={8} align="start">
                {by?.by == null ? null : <Avatar name={by.by.name} size="small" />}
                <Panel>
                  <Text size="small">{dispute_reason}</Text>
                </Panel>
              </Row>
            )}
            <Row wrap gap={8}>
              {thread_id === null ? null : (
                <Button
                  label={t('productPlan.dispute.chat')}
                  name={t('productPlan.dispute.chat_name', { title })}
                  size="small"
                  href={go.to('Chats', { thread: thread_id })}
                />
              )}
              <Grow />
              <Button
                label={t('productPlan.dispute.record')}
                name={t('productPlan.dispute.record_name', { title })}
                size="small"
                kind="ghost"
                href={pageOf(id)}
              />
            </Row>
          </Stack>
        ))}
      </Stack>
    </Card>
  );
}

export function RestsOn({ plan }: { plan: Plan }) {
  const { t } = useWords();
  const go = useGo();
  const isOff = useIsOff();
  const { rests_on: rests } = plan;
  if (rests.length === 0) return null;
  const title = t('productPlan.rests.title');
  return (
    <Card
      title={title}
      level={2}
      body="flush"
      anchor="rests-on"
      actions={
        <Button
          label={t('productPlan.rests.knowledge')}
          kind="ghost"
          size="small"
          iconEnd="right"
          href={go.to('Knowledge', {})}
          anchor="open-knowledge"
        />
      }
      footer={
        <Text size="small" tone="dim">
          {t('productPlan.rests.about')}
        </Text>
      }
    >
      <List label={title}>
        {rests.map((one, at) => (
          <Rests
            key={one.id}
            id={one.id}
            title={one.title}
            isOff={isOff(one)}
            note={t('productPlan.rests.items', { count: one.items })}
            last={at === rests.length - 1}
          />
        ))}
      </List>
    </Card>
  );
}

/** Tactics that this version considered and did not propose, and items that were taken back. */
export function LeftOut({ plan, product }: { plan: Plan; product: Product }) {
  const { t, format } = useWords();
  const { mode } = usePreferences();
  const pageOf = useItemPage(product);
  const { left_out, earlier_items: earlier } = plan;
  return (
    <>
      {left_out.length === 0 ? null : (
        <Card title={t('productPlan.left_out.title')} level={2} body="flush" anchor="left-out">
          <List label={t('productPlan.left_out.title')}>
            {left_out.map(({ what, why }, at) => (
              <ListRow
                key={what}
                title={mode === 'power' ? what : humanizeLeftOutText(what)}
                last={at === left_out.length - 1}
                meta={
                  <Text size="small" tone="dim">
                    {mode === 'power' ? why : humanizeLeftOutText(why)}
                  </Text>
                }
              />
            ))}
          </List>
        </Card>
      )}
      {earlier.length === 0 ? null : (
        <Card
          title={t('productPlan.earlier.title')}
          level={2}
          note={format.number(earlier.length)}
          body="flush"
          anchor="earlier-items"
          footer={
            earlier.length === 50 ? (
              <Text size="small" tone="dim">
                {t('productPlan.earlier.cap_note')}
              </Text>
            ) : undefined
          }
        >
          <List label={t('productPlan.earlier.title')}>
            {earlier.map(({ id, title, withdrawn, withdrawn_reason }, at) => (
              <ListRow
                key={id}
                title={title}
                href={pageOf(id)}
                last={at === earlier.length - 1}
                meta={
                  <Text size="small" tone="dim">
                    {[
                      ...(withdrawn === null ? [] : [format.day(withdrawn.at)]),
                      ...(withdrawn_reason === null ? [] : [withdrawn_reason]),
                    ].join(separator)}
                  </Text>
                }
              />
            ))}
          </List>
        </Card>
      )}
    </>
  );
}

const changeWords = {
  proposed: 'productPlan.change.proposed',
  revised: 'productPlan.change.revised',
  withdrawn: 'productPlan.change.withdrawn',
} as const;

/** The versions, the current one first. The one of the address shows what it changed. */
export function Versions({
  product,
  plan,
  open,
  onOpen,
  onClose,
}: {
  product: Product;
  plan: Plan;
  open: number | null;
  onOpen: (version: number) => void;
  onClose: () => void;
}) {
  const { t, format } = useWords();
  const list = useReadPages(
    'plan.version_list',
    { product_id: product.id, limit: 50 },
    { events: ['plan_item.*'], idOf: ({ version }) => String(version) },
  );
  const row = (one: Pick<NonNullable<Plan['plan']>, 'version' | 'made' | 'change_summary' | 'changes'>) => (
    <ListRow
      key={one.version}
      title={t('productPlan.version', { version: format.number(one.version) })}
      anchor={`version-${one.version}`}
      selected={one.version === open}
      top
      onPress={() => onOpen(one.version)}
      meta={
        <Text size="small" tone="dim">
          {[
            t('productPlan.made', {
              name: one.made.by?.name ?? t('productPlan.planner'),
              at: format.dateTime(one.made.at),
            }),
            ...(one.change_summary === null ? [] : [one.change_summary]),
          ].join(separator)}
        </Text>
      }
    >
      {one.version !== open ? null : one.changes.length === 0 ? (
        <Text size="small" tone="dim">
          {t('productPlan.change.none')}
        </Text>
      ) : (
        <Stack gap={4}>
          {one.changes.map(({ item_id, title, change }) => (
            <Text key={`${item_id} ${change}`} size="small">
              {t(changeWords[change], { title })}
            </Text>
          ))}
        </Stack>
      )}
    </ListRow>
  );
  return (
    <Asking title={t('productPlan.versions')} onClose={onClose} anchor="versions" size="large">
      <List label={t('productPlan.versions')}>{plan.plan === null ? null : row(plan.plan)}</List>
      <ListReading read={list} empty={<Empty icon="history">{t('productPlan.first_version')}</Empty>}>
        {(items) => <List label={t('productPlan.earlier_versions')}>{items.map(row)}</List>}
      </ListReading>
    </Asking>
  );
}
