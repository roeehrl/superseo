/** Detail card for an opened Knowledge tactic, with sources, playbook, used_by, pin/veto/clear, and version compare. */
import {
  ActAnswer,
  ActButton,
  isHidden,
  LevelPlaceholder,
  ListReading,
  Reading,
} from '@superseo/screens/answer';
import { roleReaches, useRole } from '@superseo/screens/data';
import { screenHooks, useHold, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import { ActorName, Outside, RecordLink } from '@superseo/screens/records';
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
  fieldWordKey,
  fieldWords,
  type KnowledgeItem,
  originWords,
  productTypeWords,
  stateWords,
  surfaceWords,
  useStateWords,
} from './shared.ts';

const { useRead, useReadPages, useAct, useForm, useGo } = screenHooks('Knowledge');

function humanizeField(t: ReturnType<typeof useWords>['t'], field: string): string {
  const key = fieldWordKey(field);
  return key === null ? field.replaceAll('_', ' ') : t(key);
}

function CompareModal({
  open,
  itemId,
  versions,
  onClose,
}: {
  open: boolean;
  itemId: string;
  versions: Extract<KnowledgeItem['versions'], readonly unknown[]>;
  onClose: () => void;
}) {
  useHold('dialog', open);
  if (!open) return null;
  return <CompareModalBody key={itemId} versions={versions} onClose={onClose} />;
}

function CompareModalBody({
  versions,
  onClose,
}: {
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
      open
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
                  label: `${t('knowledge.detail.version_label', { version: v.version })} · ${format.date(v.at)}`,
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
                  label: `${t('knowledge.detail.version_label', { version: v.version })} · ${format.date(v.at)}`,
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
                    {t(fieldWords[field])}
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
  useHold('dialog', open);
  if (!open) return null;
  return (
    <VetoModalBody
      key={`${itemId}:${productId ?? 'org'}`}
      itemId={itemId}
      productId={productId}
      onClose={onClose}
      onDone={onDone}
    />
  );
}

function VetoModalBody({
  itemId,
  productId,
  onClose,
  onDone,
}: {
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
  const handleClose = () => {
    form.reset();
    onClose();
  };

  return (
    <Modal
      open
      title={t('knowledge.act.veto_title')}
      closeLabel={t('knowledge.act.veto_close')}
      onClose={handleClose}
      anchor="veto-modal"
      footer={
        <>
          <Button label={t('knowledge.act.veto_cancel')} kind="ghost" onPress={handleClose} />
          <ActButton form={form} label={t('knowledge.act.veto_submit')} kind="danger" anchor="veto-submit" />
        </>
      }
    >
      <Stack gap={12}>
        <ChangedNote changed={form.changed} labels={{ reason: t('knowledge.act.veto_reason') }} />
        <Field label={t('knowledge.act.veto_reason')} error={reason.error}>
          <Textarea value={reason.value ?? ''} onChange={reason.onChange} anchor="field-veto-reason" />
        </Field>
      </Stack>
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
  const usedBy = useReadPages(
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
                {!canSay && sayReason !== undefined ? (
                  <Text size="small" tone="dim" anchor="say-role-note">
                    {sayReason}
                  </Text>
                ) : null}
                {currentSay === undefined ? null : (
                  <Note
                    state={currentSay.kind === 'veto' ? 'foul' : 'fair'}
                    anchor="say-current"
                    title={
                      currentSay.kind === 'veto'
                        ? t('knowledge.detail.say_veto_label')
                        : t('knowledge.detail.say_pin_label')
                    }
                  >
                    <Stack gap={4}>
                      {currentSay.reason === null || currentSay.reason === '' ? null : (
                        <Text size="small">{currentSay.reason}</Text>
                      )}
                      <Row wrap gap={8}>
                        {currentSay.set_by === null ? null : <ActorName actor={currentSay.set_by} />}
                        <Text size="tiny" face="mono" tone="faint">
                          {format.dateTime(currentSay.set_at)}
                        </Text>
                      </Row>
                    </Stack>
                  </Note>
                )}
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

              {isHidden(item.mechanism) || item.mechanism === '' ? null : (
                <Stack gap={6}>
                  <Text size="label" face="mono" tone="faint">
                    {t('knowledge.detail.mechanism')}
                  </Text>
                  <Text size="small">{item.mechanism}</Text>
                </Stack>
              )}

              {isHidden(item.mechanism_check) || item.mechanism_check === '' ? null : (
                <Stack gap={6}>
                  <Text size="label" face="mono" tone="faint">
                    {t('knowledge.detail.mechanism_check')}
                  </Text>
                  <Text size="small">{item.mechanism_check}</Text>
                </Stack>
              )}

              {isHidden(item.results) || item.results === null ? null : (
                <Note
                  state="sea"
                  anchor="results-badge"
                  title={
                    item.results === 'several_organizations'
                      ? t('knowledge.detail.results.several_organizations')
                      : t('knowledge.detail.results.early_results')
                  }
                />
              )}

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
                      let host = src.url;
                      try {
                        host = new URL(src.url).hostname;
                      } catch {
                        host = src.url;
                      }
                      const displayTitle = src.publisher || host;
                      return (
                        <ListRow
                          key={`${src.url}-${index}`}
                          anchor={`source-${index}`}
                          title={displayTitle}
                          meta={
                            <Stack gap={2}>
                              <Row wrap gap={6} align="center">
                                <Tag>{t(evidenceWords[src.source_kind])}</Tag>
                                <Text size="tiny" tone="faint">
                                  {`${
                                    src.opened
                                      ? t('knowledge.detail.source_opened')
                                      : t('knowledge.detail.source_snippet')
                                  } · ${t('knowledge.detail.source_read_on', { day: format.day(src.read_on) })}`}
                                </Text>
                              </Row>
                              <Text size="tiny" face="mono" tone="faint">
                                {src.url}
                              </Text>
                            </Stack>
                          }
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
                <ListReading
                  read={usedBy}
                  empty={
                    <Text size="small" tone="dim">
                      {t('knowledge.detail.used_by_empty')}
                    </Text>
                  }
                >
                  {(items) => (
                    <Stack gap={8} anchor="used-by">
                      <List label={t('knowledge.detail.used_by')}>
                        {items.map((use) => {
                          const productKey =
                            use.product === null
                              ? undefined
                              : products.find((p) => p.id === use.product?.id)?.key;
                          return (
                            <ListRow
                              key={`${use.kind}-${use.id}`}
                              title={use.title}
                              meta={`${
                                use.kind === 'lesson'
                                  ? t('knowledge.detail.used_by_lesson')
                                  : t('knowledge.detail.used_by_plan_item')
                              }${use.product === null ? '' : ` · ${use.product.name}`}`}
                              trail={<Tag>{t(useStateWords[use.state])}</Tag>}
                            >
                              {use.kind === 'lesson' ? (
                                <RecordLink kind="lessons" id={use.id}>
                                  {t('knowledge.detail.used_by_lesson')}
                                </RecordLink>
                              ) : productKey !== undefined ? (
                                <RecordLink kind="plan_items" id={use.id} product={productKey}>
                                  {t('knowledge.detail.used_by_plan_item')}
                                </RecordLink>
                              ) : null}
                            </ListRow>
                          );
                        })}
                      </List>
                      {usedBy.hasMore ? (
                        <Row>
                          <Button
                            label={t('knowledge.detail.used_by_show_more')}
                            size="small"
                            busy={usedBy.isReadingMore}
                            onPress={usedBy.more}
                          />
                        </Row>
                      ) : null}
                    </Stack>
                  )}
                </ListReading>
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
                        {`${t(productTypeWords[hb.product_type])} ${t('knowledge.detail.version_label', {
                          version: hb.version,
                        })}${hb.text === null ? '' : ` — ${hb.text}`}`}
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
                      title: `${t('knowledge.detail.version_label', { version: v.version })} · ${t(originWords[v.came_from])}`,
                      detail:
                        v.changes.length === 0
                          ? undefined
                          : v.changes.map((c) => humanizeField(t, c.field)).join(', '),
                    }))}
                  />
                )}
              </Stack>

              {isHidden(item.versions) ? null : (
                <CompareModal
                  open={compareOpen}
                  itemId={item.id}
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
