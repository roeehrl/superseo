/** Aside cards for Onboard3Profile: learner run, type picker, never-say list, alternatives (18a §7.4). */
import { ActAnswer, ActButton, ListReading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import {
  AgentCard,
  Button,
  Card,
  Checkbox,
  Chip,
  Col,
  Empty,
  Field,
  Input,
  List,
  ListRow,
  Row,
  Select,
  Stack,
  Tag,
  Text,
  Waiting,
} from '@superseo/ui';
import { useState } from 'react';
import type { ReadItem } from './format.ts';

const { useAct, useGo } = screenHooks('Onboard3Profile');

type Product = DataOf<'main', 'product.get'>;
type Run = DataOf<'main', 'run.get'>;
type Profile = NonNullable<DataOf<'main', 'product.profile_get'>['profile']>;
type NeverSayPage = DataOf<'main', 'fact.never_say_list'>;

const typeKeys = [
  'store_app',
  'browser_extension',
  'desktop_plugin',
  'open_source',
  'appliance',
  'business_platform',
] as const;

const typeLabelKey = {
  store_app: 'onboard3Profile.type.store_app',
  browser_extension: 'onboard3Profile.type.browser_extension',
  desktop_plugin: 'onboard3Profile.type.desktop_plugin',
  open_source: 'onboard3Profile.type.open_source',
  appliance: 'onboard3Profile.type.appliance',
  business_platform: 'onboard3Profile.type.business_platform',
} as const;

const neverStateKey = {
  proposed: 'onboard3Profile.never.state.proposed',
  confirmed: 'onboard3Profile.never.state.confirmed',
  rejected: 'onboard3Profile.never.state.rejected',
} as const;

const surfaceLabelKey = {
  search: 'onboard3Profile.surface.search',
  answers: 'onboard3Profile.surface.answers',
  stores: 'onboard3Profile.surface.stores',
  oss: 'onboard3Profile.surface.oss',
  communities: 'onboard3Profile.surface.communities',
  outreach: 'onboard3Profile.surface.outreach',
  site: 'onboard3Profile.surface.site',
} as const;

export function ProfileAside({
  product,
  productKey,
  run,
  runLoading = false,
  readItems = [],
  profile,
  neverSay,
  excludedNeverSayIds,
  onToggleNeverSay,
}: {
  product: Product;
  productKey: string;
  run: Run | null;
  runLoading?: boolean;
  readItems?: readonly ReadItem[];
  profile: Profile | null;
  neverSay: ReadPages<NeverSayPage>;
  excludedNeverSayIds: ReadonlySet<string>;
  onToggleNeverSay: (id: string) => void;
}) {
  const { t, format } = useWords();
  const go = useGo();

  const [editingType, setEditingType] = useState(false);
  const [nextType, setNextType] = useState<Product['type']>(product.type);
  const [phrase, setPhrase] = useState('');
  const [reason, setReason] = useState('');

  const learn = useAct('product.learn', {
    refresh: ['product.get', 'source.list'],
    onDone: () => go('Onboard2Learning', { product: productKey }),
  });
  const updateType = useAct('product.update', {
    refresh: ['product.get', 'product.profile_get'],
    onDone: () => setEditingType(false),
  });
  const addNever = useAct('fact.never_say_add', {
    refresh: ['fact.never_say_list', 'product.profile_get'],
    onDone: () => {
      setPhrase('');
      setReason('');
    },
  });
  const proposeNever = useAct('fact.never_say_propose', {
    refresh: ['fact.never_say_list', 'product.profile_get'],
    onDone: () => {
      setPhrase('');
      setReason('');
    },
  });

  return (
    <Stack>
      <Card body="tight" level={2}>
        <Stack gap={12}>
          <ActAnswer
            act={learn}
            label={t('onboard3Profile.read_again')}
            done={t('onboard3Profile.read_again_ok')}
          />
          <Row gap={12} wrap>
            <Col grow>
              {runLoading ? (
                <Waiting label={t('onboard3Profile.learner.loading')} lines={2} />
              ) : (
                <AgentCard
                  name={t('onboard3Profile.learner.title')}
                  short="Le"
                  line={
                    run !== null
                      ? t('onboard3Profile.learner.summary', {
                          pages: format.number(readItems.length > 0 ? readItems.length : run.steps_used),
                          cost: format.money(run.cost_micros),
                        })
                      : t('onboard3Profile.learner.no_run')
                  }
                  state="idle"
                  stateLabel={
                    run !== null ? format.money(run.cost_micros) : t('onboard3Profile.learner.title')
                  }
                />
              )}
            </Col>
            <Row gap={6} wrap>
              {run !== null ? (
                <Button
                  label={t('onboard3Profile.learner.view_trace')}
                  size="small"
                  kind="ghost"
                  {...go.way('RunDetail', { run: run.id })}
                />
              ) : null}
              <ActButton
                act={learn}
                input={{ product_id: product.id }}
                label={t('onboard3Profile.read_again')}
                size="small"
                icon="refresh"
                anchor="read-again"
                elsewhere
              />
            </Row>
          </Row>
          {readItems.length > 0 ? (
            <Col gap={4} anchor="learner-read-list">
              <Text size="tiny" tone="faint">
                {t('onboard3Profile.learner.read_list')}
              </Text>
              <List label={t('onboard3Profile.learner.read_list')}>
                {readItems.map((item, index) => (
                  <ListRow
                    key={item.key}
                    top
                    last={index === readItems.length - 1}
                    title={item.title}
                    {...(item.href !== undefined ? { href: item.href } : {})}
                    meta={item.meta}
                  />
                ))}
              </List>
            </Col>
          ) : null}
        </Stack>
      </Card>

      <Card
        title={t('onboard3Profile.type.title')}
        level={2}
        anchor="type"
        actions={
          <Button
            label={t('onboard3Profile.type.change')}
            size="small"
            kind="ghost"
            onPress={() => {
              setNextType(product.type);
              setEditingType((open) => !open);
            }}
          />
        }
      >
        <Stack gap={12}>
          <ActAnswer
            act={updateType}
            label={t('onboard3Profile.type.save')}
            done={t('onboard3Profile.type.saved')}
          />
          <Text weight={600}>
            {product.type !== null ? t(typeLabelKey[product.type]) : t('onboard3Profile.type.unset')}
          </Text>
          {profile !== null && profile.type_reasons !== '' ? (
            <Text size="small" tone="dim">
              {profile.type_reasons}
            </Text>
          ) : null}
          {editingType ? (
            <Stack gap={8}>
              <Select
                label={t('onboard3Profile.type.title')}
                anchor="type-select"
                value={nextType}
                onChange={setNextType}
                closeLabel={t('onboard3Profile.back')}
                options={typeKeys.map((key) => ({ value: key, label: t(typeLabelKey[key]) }))}
              />
              {nextType !== null ? (
                <ActButton
                  act={updateType}
                  input={{ product_id: product.id, type: nextType }}
                  label={t('onboard3Profile.type.save')}
                  size="small"
                  kind="ink"
                  elsewhere
                />
              ) : null}
            </Stack>
          ) : null}
          {profile !== null && profile.surfaces.length > 0 ? (
            <Col gap={4}>
              <Text size="tiny" tone="faint">
                {t('onboard3Profile.type.where')}
              </Text>
              <Row gap={4} wrap>
                {profile.surfaces.map((surface) => {
                  const key =
                    surface in surfaceLabelKey
                      ? surfaceLabelKey[surface as keyof typeof surfaceLabelKey]
                      : null;
                  return <Tag key={surface}>{key !== null ? t(key) : surface}</Tag>;
                })}
              </Row>
            </Col>
          ) : null}
        </Stack>
      </Card>

      <Card
        title={t('onboard3Profile.never.title')}
        level={2}
        body="flush"
        footer={t('onboard3Profile.never.footer')}
      >
        <Stack gap={0}>
          <ActAnswer
            act={addNever}
            label={t('onboard3Profile.never.add')}
            done={t('onboard3Profile.never.added_ok')}
          />
          <ActAnswer
            act={proposeNever}
            label={t('onboard3Profile.never.propose')}
            done={t('onboard3Profile.never.proposed_ok')}
          />
          <ListReading
            read={neverSay}
            empty={
              <Col pad={16}>
                <Empty>{t('onboard3Profile.never.empty')}</Empty>
              </Col>
            }
          >
            {(items) => (
              <List label={t('onboard3Profile.never.title')}>
                {items.map((entry, index) => {
                  const isProposed = entry.state === 'proposed';
                  const kept = !excludedNeverSayIds.has(entry.id);
                  return (
                    <ListRow
                      key={entry.id}
                      anchor={`never-say-${entry.id}`}
                      top
                      last={index === items.length - 1}
                      title={entry.value}
                      meta={entry.reason !== '' ? entry.reason : undefined}
                      trail={
                        <Row gap={8}>
                          {entry.product_id === null ? (
                            <Tag>{t('onboard3Profile.never.org_scope')}</Tag>
                          ) : (
                            <Chip state={isProposed ? 'sea' : 'fair'}>{t(neverStateKey[entry.state])}</Chip>
                          )}
                          {isProposed ? (
                            <Checkbox
                              bare
                              label={t('onboard3Profile.never.keep_one', { value: entry.value })}
                              checked={kept}
                              onChange={() => onToggleNeverSay(entry.id)}
                            />
                          ) : null}
                        </Row>
                      }
                    />
                  );
                })}
              </List>
            )}
          </ListReading>
          <Col pad={16} gap={8}>
            <Field label={t('onboard3Profile.never.add_label')}>
              <Input
                anchor="never-say-input"
                value={phrase}
                onChange={setPhrase}
                placeholder={t('onboard3Profile.never.add_placeholder')}
              />
            </Field>
            <Field label={t('onboard3Profile.never.reason_label')}>
              <Input
                anchor="never-say-reason"
                value={reason}
                onChange={setReason}
                placeholder={t('onboard3Profile.never.reason_placeholder')}
              />
            </Field>
            <Row gap={8} wrap>
              <ActButton
                act={addNever}
                input={{
                  product_id: product.id,
                  kind: 'phrase',
                  value: phrase.trim(),
                  reason: reason.trim(),
                }}
                label={t('onboard3Profile.never.add')}
                size="small"
                kind="ink"
                disabled={phrase.trim() === ''}
                elsewhere
              />
              <ActButton
                act={proposeNever}
                input={{
                  product_id: product.id,
                  kind: 'phrase',
                  value: phrase.trim(),
                  reason: reason.trim(),
                }}
                label={t('onboard3Profile.never.propose')}
                size="small"
                kind="ghost"
                disabled={phrase.trim() === ''}
                elsewhere
              />
            </Row>
          </Col>
        </Stack>
      </Card>

      <Card title={t('onboard3Profile.alts.title')} level={2} body="flush">
        {profile !== null && profile.alternatives.length > 0 ? (
          <List label={t('onboard3Profile.alts.title')}>
            {profile.alternatives.map((alt, index) => (
              <ListRow
                key={alt.name}
                top
                last={index === profile.alternatives.length - 1}
                title={alt.name}
                meta={alt.how_it_differs ?? undefined}
                trail={
                  alt.named_in !== null ? (
                    <Text size="tiny" face="mono" tone="faint">
                      {t('onboard3Profile.alts.named_in', { count: alt.named_in })}
                    </Text>
                  ) : undefined
                }
              />
            ))}
          </List>
        ) : (
          <Col pad={16}>
            <Empty>{t('onboard3Profile.alts.empty')}</Empty>
          </Col>
        )}
      </Card>
    </Stack>
  );
}
