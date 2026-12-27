/** Detail card for an opened Knowledge tactic, with sources, playbook, used_by, pin/veto/clear, and version compare. */
import { ActAnswer, ActButton, isHidden, LevelPlaceholder, Reading } from '@superseo/screens/answer';
import { roleReaches, useRole } from '@superseo/screens/data';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Outside, RecordLink } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import {
  Button,
  Card,
  Chip,
  Del,
  Field,
  Ins,
  List,
  ListRow,
  Modal,
  Note,
  Row,
  Select,
  Stack,
  Tag,
  Text,
  Textarea,
  Timeline,
} from '@superseo/ui';
import { useState } from 'react';
import {
  evidenceWords,
  type KnowledgeItem,
  originWords,
  productTypeWords,
  stateWords,
  surfaceWords,
} from './shared.ts';

const { useRead, useAct, useForm, useGo } = screenHooks('Knowledge');

function CompareModal({
  open,
  versions,
  onClose,
}: {
  open: boolean;
  versions: Extract<KnowledgeItem['versions'], readonly unknown[]>;
  onClose: () => void;
}) {
  const { t, format } = useWords();
  const [leftVersion, setLeftVersion] = useState<string>(
    String(versions[1]?.version ?? versions[0]?.version ?? ''),
  );
  const [rightVersion, setRightVersion] = useState<string>(String(versions[0]?.version ?? ''));

  const left = versions.find((v) => String(v.version) === leftVersion);
  const right = versions.find((v) => String(v.version) === rightVersion);

  const fields = ['title', 'summary', 'statement', 'works_when', 'fails_when'] as const;

  return (
    <Modal
      open={open}
      title={t('knowledge.detail.compare_title')}
      closeLabel={t('knowledge.detail.compare_close')}
      onClose={onClose}
      anchor="compare-modal"
      footer={<Button label={t('knowledge.detail.compare_close')} onPress={onClose} />}
    >
      {versions.length < 2 ? (
        <Text size="small" tone="dim">
          {t('knowledge.detail.compare_empty')}
        </Text>
      ) : (
        <Stack gap={16}>
          <Row wrap gap={12}>
            <Field label={t('knowledge.detail.compare_left')}>
              <Select
                options={versions.map((v) => ({
                  value: String(v.version),
                  label: `v${v.version} · ${format.date(v.at)}`,
                }))}
                value={leftVersion}
                onChange={setLeftVersion}
                closeLabel={t('knowledge.detail.compare_close')}
              />
            </Field>
            <Field label={t('knowledge.detail.compare_right')}>
              <Select
                options={versions.map((v) => ({
                  value: String(v.version),
                  label: `v${v.version} · ${format.date(v.at)}`,
                }))}
                value={rightVersion}
                onChange={setRightVersion}
                closeLabel={t('knowledge.detail.compare_close')}
              />
            </Field>
          </Row>
          <Stack gap={12}>
            {fields.map((field) => {
              const before = left?.content[field] ?? '';
              const after = right?.content[field] ?? '';
              if (before === '' && after === '') return null;
              return (
                <Stack key={field} gap={4}>
                  <Text size="label" face="mono" tone="faint">
                    {field}
                  </Text>
                  {before === after ? (
                    <Text size="small">{after}</Text>
                  ) : (
                    <Stack gap={2}>
                      {before === '' ? null : (
                        <Text size="small">
                          <Del>{before}</Del>
                        </Text>
                      )}
                      {after === '' ? null : (
                        <Text size="small">
                          <Ins>{after}</Ins>
                        </Text>
                      )}
                    </Stack>
                  )}
                </Stack>
              );
            })}
          </Stack>
        </Stack>
      )}
    </Modal>
  );
}

function VetoModal({
  open,
  itemId,
  productId,
  onClose,
  onDone,
}: {
  open: boolean;
  itemId: string;
  productId: string | undefined;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { t } = useWords();
  const form = useForm('knowledge.veto', {
    initial: {
      knowledge_item_id: itemId,
      ...(productId === undefined ? {} : { product_id: productId }),
      reason: '',
    },
    refresh: ['knowledge.list', 'knowledge.get', 'knowledge.used_by'],
    onDone: () => {
      onDone(t('knowledge.act.vetoed'));
      onClose();
    },
  });
  const reason = form.field('reason');

  return (
    <Modal
      open={open}
      title={t('knowledge.act.veto_title')}
      closeLabel={t('knowledge.detail.compare_close')}
      onClose={onClose}
      anchor="veto-modal"
      footer={
        <>
          <Button label={t('knowledge.detail.compare_close')} kind="ghost" onPress={onClose} />
          <ActButton form={form} label={t('knowledge.act.veto_submit')} kind="danger" anchor="veto-submit" />
        </>
      }
    >
      <Field label={t('knowledge.act.veto_reason')} error={reason.error}>
        <Textarea value={reason.value ?? ''} onChange={reason.onChange} anchor="field-veto-reason" />
      </Field>
    </Modal>
  );
}

export function KnowledgeDetailCard({
  itemId,
  products,
  onDone,
}: {
  itemId: string;
  products: readonly Product[];
  onDone: (message: string) => void;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const role = useRole();
  const [scope, setScope] = useState<string>('org');
  const [vetoOpen, setVetoOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);

  const selectedProductId = scope === 'org' ? undefined : scope;
  const isAdmin = roleReaches('main', role, 'admin');
  const isMember = roleReaches('main', role, 'member');
  const canSay = selectedProductId === undefined ? isAdmin : isMember;
  const sayReason =
    selectedProductId === undefined
      ? isAdmin
        ? undefined
        : t('knowledge.act.needs_admin')
      : isMember
        ? undefined
        : t('knowledge.act.needs_member');

  const itemRead = useRead('knowledge.get', { knowledge_item_id: itemId }, { events: ['knowledge.*'] });
  const usedBy = useRead(
    'knowledge.used_by',
    { knowledge_item_id: itemId, limit: 20 },
    { events: ['knowledge.*'] },
  );

  const pin = useAct('knowledge.pin', {
    refresh: ['knowledge.list', 'knowledge.get', 'knowledge.used_by'],
    onDone: () => onDone(t('knowledge.act.pinned')),
  });
  const clear = useAct('knowledge.clear', {
    refresh: ['knowledge.list', 'knowledge.get', 'knowledge.used_by'],
    onDone: () => onDone(t('knowledge.act.cleared')),
  });

  if (itemRead.state === 'refused' && itemRead.refusal.reason === 'not_found') {
    return (
      <Card level={2} title={t('knowledge.detail.not_found')}>
        <Button label={t('knowledge.detail.back_to_list')} href={go.to('Knowledge', {})} />
      </Card>
    );
  }

  return (
    <Card
      level={2}
      anchor="knowledge-detail"
      footer={
        <Text size="small" tone="dim">
          {t('knowledge.detail.footer')}
        </Text>
      }
    >
      <Reading read={itemRead}>
        {(item) => {
          const currentSay = item.say.find((s) =>
            selectedProductId === undefined ? s.product === null : s.product?.id === selectedProductId,
          );
          const outsideBySource = new Map(itemRead.outside.map((o) => [o.source, o]));

          return (
            <Stack gap={16}>
              <Row wrap gap={8}>
                <Tag>{t(surfaceWords[item.surface])}</Tag>
                {item.product_types.map((pt) => (
                  <Text key={pt} size="tiny" tone="faint">
                    {t(productTypeWords[pt])}
                  </Text>
                ))}
                <Chip state={item.state === 'retired' ? 'foul' : item.state === 'due' ? 'watch' : 'plain'}>
                  {t(stateWords[item.state])}
                </Chip>
              </Row>

              {isHidden(item.title) ? (
                <LevelPlaceholder hidden={item.title} />
              ) : (
                <Text size="large" weight={600}>
                  {item.title}
                </Text>
              )}

              <Row wrap gap={8}>
                {isHidden(item.evidence_strength) ? (
                  <LevelPlaceholder hidden={item.evidence_strength} height={32} />
                ) : (
                  <Tag>{t(evidenceWords[item.evidence_strength])}</Tag>
                )}
                {isHidden(item.last_verified_at) || item.last_verified_at === null ? null : (
                  <Text size="tiny" face="mono" tone="faint">
                    {t('knowledge.detail.checked_on', { day: format.date(item.last_verified_at) })}
                  </Text>
                )}
                {isHidden(item.verify_due_at) || item.verify_due_at === null ? null : (
                  <Text size="tiny" face="mono" tone="faint">
                    {t('knowledge.detail.next_check', { day: format.date(item.verify_due_at) })}
                  </Text>
                )}
              </Row>

              <Stack gap={8} anchor="say">
                <Field label={t('knowledge.act.scope')}>
                  <Select
                    options={[
                      { value: 'org', label: t('knowledge.act.scope_org') },
                      ...products.map((p) => ({ value: p.id, label: p.name })),
                    ]}
                    value={scope}
                    onChange={setScope}
                    closeLabel={t('knowledge.detail.compare_close')}
                    anchor="field-say-scope"
                  />
                </Field>
                <Row wrap gap={8}>
                  <ActButton
                    act={pin}
                    input={{
                      knowledge_item_id: item.id,
                      ...(selectedProductId === undefined ? {} : { product_id: selectedProductId }),
                    }}
                    label={t('knowledge.act.pin')}
                    icon="pin"
                    kind={currentSay?.kind === 'pin' ? 'ink' : 'plain'}
                    disabled={!canSay}
                    reason={sayReason}
                    anchor="pin"
                    elsewhere
                  />
                  <Button
                    label={t('knowledge.act.veto')}
                    icon="stop"
                    kind="danger"
                    disabled={!canSay}
                    reason={sayReason}
                    onPress={() => setVetoOpen(true)}
                    anchor="veto"
                  />
                  {currentSay === undefined ? null : (
                    <ActButton
                      act={clear}
                      input={{
                        knowledge_item_id: item.id,
                        ...(selectedProductId === undefined ? {} : { product_id: selectedProductId }),
                      }}
                      label={t('knowledge.act.clear')}
                      kind="ghost"
                      disabled={!canSay}
                      reason={sayReason}
                      anchor="clear-say"
                      elsewhere
                    />
                  )}
                </Row>
                <ActAnswer act={pin} label={t('knowledge.act.pin')} />
                <ActAnswer act={clear} label={t('knowledge.act.clear')} />
              </Stack>

              {isHidden(item.retired) || item.retired === null ? null : (
                <Note state="foul" title={t('knowledge.detail.retired')}>
                  {item.retired.replaced_by === null
                    ? (item.retired.note ?? undefined)
                    : t('knowledge.detail.retired_replaced', { title: item.retired.replaced_by.title })}
                </Note>
              )}

              <Stack gap={6}>
                <Text size="label" face="mono" tone="faint">
                  {t('knowledge.detail.statement')}
                </Text>
                {isHidden(item.statement) ? (
                  <LevelPlaceholder hidden={item.statement} />
                ) : (
                  <Text size="small">{item.statement}</Text>
                )}
              </Stack>

              <Stack gap={6}>
                <Text size="label" face="mono" tone="fair">
                  {t('knowledge.detail.works_when')}
                </Text>
                {isHidden(item.works_when) ? (
                  <LevelPlaceholder hidden={item.works_when} />
                ) : (
                  <Text size="small">{item.works_when}</Text>
                )}
              </Stack>

              <Stack gap={6}>
                <Text size="label" face="mono" tone="foul">
                  {t('knowledge.detail.fails_when')}
                </Text>
                {isHidden(item.fails_when) ? (
                  <LevelPlaceholder hidden={item.fails_when} />
                ) : (
                  <Text size="small">{item.fails_when}</Text>
                )}
              </Stack>

              <Stack gap={8}>
                <Text size="label" face="mono" tone="faint">
                  {t('knowledge.detail.sources')}
                </Text>
                {isHidden(item.sources) ? (
                  <LevelPlaceholder hidden={item.sources} />
                ) : item.sources.length === 0 ? (
                  <Text size="small" tone="dim">
                    {t('knowledge.detail.sources_empty')}
                  </Text>
                ) : (
                  <List label={t('knowledge.detail.sources')}>
                    {item.sources.map((src, index) => {
                      const quoted = src.quoted_as === null ? undefined : outsideBySource.get(src.quoted_as);
                      return (
                        <ListRow
                          key={`${src.url}-${index}`}
                          anchor={`source-${index}`}
                          title={src.publisher || src.url}
                          meta={`${t(evidenceWords[src.source_kind])} · ${
                            src.opened
                              ? t('knowledge.detail.source_opened')
                              : t('knowledge.detail.source_snippet')
                          } · ${t('knowledge.detail.source_read_on', { day: format.day(src.read_on) })}`}
                        >
                          {quoted === undefined ? null : <Outside text={quoted} short />}
                        </ListRow>
                      );
                    })}
                  </List>
                )}
              </Stack>

              <Stack gap={8}>
                <Text size="label" face="mono" tone="faint">
                  {t('knowledge.detail.used_by')}
                </Text>
                <Reading read={usedBy}>
                  {({ items }) =>
                    items.length === 0 ? (
                      <Text size="small" tone="dim">
                        {t('knowledge.detail.used_by_empty')}
                      </Text>
                    ) : (
                      <Stack anchor="used-by">
                        <List label={t('knowledge.detail.used_by')}>
                          {items.map((use) => (
                            <ListRow
                              key={`${use.kind}-${use.id}`}
                              title={use.title}
                              meta={`${
                                use.kind === 'lesson'
                                  ? t('knowledge.detail.used_by_lesson')
                                  : t('knowledge.detail.used_by_plan_item')
                              }${use.product === null ? '' : ` · ${use.product.name}`}`}
                              trail={<Tag>{use.state}</Tag>}
                            >
                              {use.kind === 'lesson' ? (
                                <RecordLink kind="lessons" id={use.id}>
                                  {t('knowledge.detail.used_by_lesson')}
                                </RecordLink>
                              ) : null}
                            </ListRow>
                          ))}
                        </List>
                      </Stack>
                    )
                  }
                </Reading>
              </Stack>

              <Stack gap={6}>
                <Text size="label" face="mono" tone="faint">
                  {t('knowledge.detail.playbook')}
                </Text>
                {item.playbook === null ? (
                  <Text size="small" tone="dim">
                    {t('knowledge.detail.playbook_empty')}
                  </Text>
                ) : isHidden(item.playbook) ? (
                  <LevelPlaceholder hidden={item.playbook} />
                ) : (
                  <Stack gap={6}>
                    {item.playbook.key === null ? null : (
                      <Text size="tiny" face="mono" tone="faint">
                        {t('knowledge.detail.playbook_key', { key: item.playbook.key })}
                      </Text>
                    )}
                    {item.playbook.held_by.map((hb) => (
                      <Text key={`${hb.product_type}-${hb.version}`} size="small">
                        {`${t(productTypeWords[hb.product_type])} v${hb.version}${
                          hb.text === null ? '' : ` — ${hb.text}`
                        }`}
                      </Text>
                    ))}
                  </Stack>
                )}
              </Stack>

              <Stack gap={6}>
                <Text size="label" face="mono" tone="faint">
                  {t('knowledge.detail.support')}
                </Text>
                {isHidden(item.support) ? (
                  <Stack gap={6}>
                    <LevelPlaceholder hidden={item.support} />
                    <Button
                      label={t('knowledge.detail.open_settings')}
                      size="small"
                      kind="ghost"
                      href={go.to('Settings', {})}
                    />
                  </Stack>
                ) : (
                  <Text size="small">
                    {t('knowledge.detail.support_counts', {
                      supports: format.number(item.support.supports),
                      contradicts: format.number(item.support.contradicts),
                    })}
                  </Text>
                )}
              </Stack>

              <Stack gap={8}>
                <Row wrap gap={8}>
                  <Text size="label" face="mono" tone="faint">
                    {t('knowledge.detail.versions')}
                  </Text>
                  {isHidden(item.versions) || item.versions.length < 2 ? null : (
                    <Button
                      label={t('knowledge.detail.compare')}
                      size="small"
                      kind="ghost"
                      onPress={() => setCompareOpen(true)}
                      anchor="compare"
                    />
                  )}
                </Row>
                {isHidden(item.versions) ? (
                  <LevelPlaceholder hidden={item.versions} />
                ) : (
                  <Timeline
                    label={t('knowledge.detail.versions')}
                    items={item.versions.map((v) => ({
                      key: String(v.version),
                      when: format.date(v.at),
                      title: `v${v.version} · ${t(originWords[v.came_from])}`,
                      detail: v.changes.length === 0 ? undefined : v.changes.map((c) => c.field).join(', '),
                    }))}
                  />
                )}
              </Stack>

              {isHidden(item.versions) ? null : (
                <CompareModal
                  open={compareOpen}
                  versions={item.versions}
                  onClose={() => setCompareOpen(false)}
                />
              )}

              <VetoModal
                open={vetoOpen}
                itemId={item.id}
                productId={selectedProductId}
                onClose={() => setVetoOpen(false)}
                onDone={onDone}
              />
            </Stack>
          );
        }}
      </Reading>
    </Card>
  );
}
