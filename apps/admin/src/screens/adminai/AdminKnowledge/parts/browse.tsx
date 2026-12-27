/** Knowledge items browser and single-item detail drawer with history and retire_now. */
import { ActButton, ListReading, Reading } from '@superseo/screens/answer';
import { screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import { Outside } from '@superseo/screens/records';
import {
  Card,
  Checkbox,
  Chip,
  Col,
  Drawer,
  Empty,
  Facts,
  Field,
  Input,
  Link,
  List,
  ListRow,
  Note,
  Row,
  Select,
  Stack,
  Table,
  Tag,
  Text,
  Textarea,
} from '@superseo/ui';
import { useEffect, useState } from 'react';
import {
  allProductTypes,
  allSurfaces,
  confidenceWords,
  fieldLabel,
  formatFieldValue,
  itemKindWords,
  itemStateWords,
  type KnowledgeItem,
  type KnowledgeList,
  type KnowledgeSurface,
  kindWords,
  type ProductType,
  productTypeWords,
  proposalStateTone,
  proposalStateWords,
  retiredReasonWords,
  strengthWords,
  surfaceWords,
} from './types.ts';

const { useRead, useReadPages, useAct, useParams, useGo } = screenHooks('AdminKnowledge');

export function BrowseCard({ onNumbers }: { onNumbers?: (numbers: KnowledgeList['numbers']) => void }) {
  const { t, format } = useWords();
  const { words } = useEngine();
  const [, setParams] = useParams();
  const [search, setSearch] = useState('');
  const [surface, setSurface] = useState<string>('');
  const [productType, setProductType] = useState<string>('');
  const [staleOnly, setStaleOnly] = useState(false);

  const list = useReadPages(
    'knowledge.list',
    {
      limit: 20,
      stale: staleOnly,
      ...(search.trim() === '' ? {} : { q: search.trim() }),
      ...(surface === '' ? {} : { surface: surface as KnowledgeSurface }),
      ...(productType === '' ? {} : { product_type: productType as ProductType }),
    },
    { events: ['knowledge.changed', 'knowledge.due', 'knowledge.verified', 'knowledge.retired'] },
  );

  const browseNumbers = list.beside?.numbers;
  useEffect(() => {
    if (browseNumbers !== undefined && onNumbers !== undefined) {
      onNumbers(browseNumbers);
    }
  }, [browseNumbers, onNumbers]);

  return (
    <Card title={t('adminKnowledge.browse.title')} level={3} anchor="browse-knowledge">
      <Stack gap={12}>
        <Row wrap gap={12} align="end">
          <Field label={t('adminKnowledge.browse.search_label')}>
            <Input
              value={search}
              onChange={setSearch}
              placeholder={t('adminKnowledge.browse.search_placeholder')}
              anchor="browse-search"
            />
          </Field>
          <Field label={t('adminKnowledge.browse.surface_label')}>
            <Select
              value={surface}
              onChange={setSurface}
              closeLabel={words('answer.close')}
              options={[
                { value: '', label: t('adminKnowledge.browse.all') },
                ...allSurfaces.map((s) => ({ value: s, label: t(surfaceWords[s]) })),
              ]}
            />
          </Field>
          <Field label={t('adminKnowledge.browse.type_label')}>
            <Select
              value={productType}
              onChange={setProductType}
              closeLabel={words('answer.close')}
              options={[
                { value: '', label: t('adminKnowledge.browse.all') },
                ...allProductTypes.map((pt) => ({ value: pt, label: t(productTypeWords[pt]) })),
              ]}
            />
          </Field>
          <Checkbox
            label={t('adminKnowledge.browse.stale_only')}
            checked={staleOnly}
            onChange={setStaleOnly}
            anchor="browse-stale"
          />
        </Row>

        <ListReading read={list} empty={<Empty icon="library">{t('adminKnowledge.browse.empty')}</Empty>}>
          {(rows) => (
            <Table
              label={t('adminKnowledge.browse.title')}
              rows={rows}
              keyOf={(row) => row.id}
              anchorOf={(row) => `item-${row.id}`}
              onOpen={(row) => setParams({ item: row.id })}
              minWidth={720}
              columns={[
                {
                  key: 'title',
                  head: t('adminKnowledge.browse.col_title'),
                  share: 3,
                  cell: (row) => row.title,
                },
                {
                  key: 'surface',
                  head: t('adminKnowledge.browse.col_surface'),
                  share: 1.2,
                  cell: (row) => <Tag>{t(surfaceWords[row.surface])}</Tag>,
                  text: (row) => t(surfaceWords[row.surface]),
                },
                {
                  key: 'state',
                  head: t('adminKnowledge.browse.col_state'),
                  share: 1,
                  cell: (row) => (
                    <Chip state={row.state === 'live' ? 'fair' : row.state === 'due' ? 'watch' : 'plain'}>
                      {t(itemStateWords[row.state])}
                    </Chip>
                  ),
                  text: (row) => t(itemStateWords[row.state]),
                },
                {
                  key: 'evidence',
                  head: t('adminKnowledge.browse.col_evidence'),
                  share: 1.2,
                  cell: (row) => t(strengthWords[row.evidence_strength]),
                },
                {
                  key: 'support',
                  head: t('adminKnowledge.browse.col_support'),
                  share: 1.4,
                  cell: (row) =>
                    t('adminKnowledge.browse.support_pair', {
                      supports: row.support.supports,
                      contradicts: row.support.contradicts,
                    }),
                },
                {
                  key: 'touches',
                  head: t('adminKnowledge.browse.col_touches'),
                  numeric: true,
                  share: 1,
                  cell: (row) => format.number(row.touches.plan_items),
                },
              ]}
            />
          )}
        </ListReading>
      </Stack>
    </Card>
  );
}

function ItemBody({
  item,
  outside,
}: {
  item: KnowledgeItem;
  outside: readonly { from: string; source: string; read_at: string; text: string }[];
}) {
  const { t, format, locale } = useWords();
  const { words } = useEngine();
  const go = useGo();
  const [because, setBecause] = useState<'rule_changed' | 'dated_change_arrived'>('rule_changed');
  const [reason, setReason] = useState('');
  const [replacedBy, setReplacedBy] = useState('');

  useHold('dirty', reason.trim().length > 0 || replacedBy.trim().length > 0);

  const history = useReadPages(
    'knowledge.history',
    { knowledge_item_id: item.id, limit: 10 },
    { events: ['knowledge.changed', 'knowledge.retired'] },
  );

  const retire = useAct('knowledge.retire_now', {
    refresh: ['knowledge.list', 'knowledge.get', 'knowledge.history'],
    onDone: () => {
      setReason('');
      setReplacedBy('');
    },
  });

  const retiredReasonLabel =
    item.retired === null
      ? ''
      : item.retired.note !== null && item.retired.note !== ''
        ? item.retired.note
        : item.retired.reason !== null
          ? t(retiredReasonWords[item.retired.reason])
          : '';

  return (
    <Stack gap={16}>
      <Row wrap gap={8}>
        <Chip state={item.state === 'live' ? 'fair' : item.state === 'due' ? 'watch' : 'plain'}>
          {t(itemStateWords[item.state])}
        </Chip>
        {item.stale ? <Chip state="watch">{t('adminKnowledge.item.stale_badge')}</Chip> : null}
        <Tag>{t(itemKindWords[item.kind])}</Tag>
        <Tag>{t(surfaceWords[item.surface])}</Tag>
        <Tag>{t(strengthWords[item.evidence_strength])}</Tag>
        {item.product_types.map((pt) => (
          <Tag key={pt}>{t(productTypeWords[pt])}</Tag>
        ))}
      </Row>

      {item.retired === null ? null : (
        <Note state="foul" title={t('adminKnowledge.item.retired_title')}>
          <Text size="small">
            {t('adminKnowledge.item.retired_meta', {
              at: format.dateTime(item.retired.at),
              reason: retiredReasonLabel,
            })}
          </Text>
        </Note>
      )}

      <Facts
        termWidth={160}
        items={[
          { key: 'statement', term: t('adminKnowledge.item.statement'), value: item.statement },
          { key: 'works', term: t('adminKnowledge.item.works_when'), value: item.works_when },
          { key: 'fails', term: t('adminKnowledge.item.fails_when'), value: item.fails_when },
          { key: 'mech', term: t('adminKnowledge.item.mechanism'), value: item.mechanism },
          { key: 'check', term: t('adminKnowledge.item.mechanism_check'), value: item.mechanism_check },
          {
            key: 'confidence',
            term: t('adminKnowledge.item.confidence'),
            value: t(confidenceWords[item.confidence]),
          },
          {
            key: 'verified',
            term: t('adminKnowledge.item.verified'),
            value:
              item.last_verified_at === null
                ? t('adminKnowledge.item.never_verified')
                : format.dateTime(item.last_verified_at),
          },
          {
            key: 'verify_every',
            term: t('adminKnowledge.item.verify_every'),
            value: t('adminKnowledge.item.every_days', { days: item.verify_every_days }),
          },
          ...(item.verify_due_at === null
            ? []
            : [
                {
                  key: 'verify_due',
                  term: t('adminKnowledge.item.verify_due'),
                  value: format.dateTime(item.verify_due_at),
                },
              ]),
          ...(item.effective_on === null
            ? []
            : [
                {
                  key: 'effective',
                  term: t('adminKnowledge.item.effective_on'),
                  value: format.day(item.effective_on),
                },
              ]),
          ...(item.effort_minutes === null
            ? []
            : [
                {
                  key: 'effort',
                  term: t('adminKnowledge.item.effort_minutes'),
                  value: t('adminKnowledge.item.minutes', { count: item.effort_minutes }),
                },
              ]),
          ...(item.lead_time_days === null
            ? []
            : [
                {
                  key: 'lead_time',
                  term: t('adminKnowledge.item.lead_time_days'),
                  value: t('adminKnowledge.item.days', { count: item.lead_time_days }),
                },
              ]),
          ...(item.gates.length === 0
            ? []
            : [
                {
                  key: 'gates',
                  term: t('adminKnowledge.item.gates'),
                  value: format.list(item.gates),
                },
              ]),
          {
            key: 'support',
            term: t('adminKnowledge.item.support'),
            value: t('adminKnowledge.browse.support_pair', {
              supports: item.support.supports,
              contradicts: item.support.contradicts,
            }),
          },
          {
            key: 'say',
            term: t('adminKnowledge.item.say'),
            value: t('adminKnowledge.item.say_pair', {
              pinned: item.say.pinned,
              vetoed: item.say.vetoed,
            }),
          },
          {
            key: 'touches',
            term: t('adminKnowledge.item.touches'),
            value: t('adminKnowledge.item.touches_summary', {
              plan_items: item.touches.plan_items,
              organizations: item.touches.organizations,
              campaigns: item.touches.campaigns,
              lessons: item.touches.lessons,
              playbooks: item.touches.playbooks,
            }),
          },
        ]}
      />

      <Stack gap={6}>
        <Text size="small" weight={600}>
          {t('adminKnowledge.item.playbooks')}
        </Text>
        {item.playbooks.length === 0 ? (
          <Text size="small" tone="faint">
            {t('adminKnowledge.item.playbooks_empty')}
          </Text>
        ) : (
          item.playbooks.map((pb) => (
            <Text key={`${pb.product_type}-${pb.version}`} size="small" tone="dim">
              {t('adminKnowledge.item.playbook_row', {
                type: t(productTypeWords[pb.product_type]),
                version: pb.version,
                itemVersion: pb.item_version,
              })}
            </Text>
          ))
        )}
      </Stack>

      <Stack gap={6}>
        <Text size="small" weight={600}>
          {t('adminKnowledge.item.sources', { count: item.sources.length })}
        </Text>
        {item.sources.length === 0 ? (
          <Text size="small" tone="faint">
            {t('adminKnowledge.item.sources_empty')}
          </Text>
        ) : (
          <List label={t('adminKnowledge.item.sources', { count: item.sources.length })}>
            {item.sources.map((src, idx) => {
              const quote =
                src.quoted_as === null
                  ? undefined
                  : outside.find((o) => o.source === src.quoted_as || o.from === src.quoted_as);
              return (
                <ListRow
                  key={`${src.url}-${idx}`}
                  title={src.publisher || src.url}
                  last={idx === item.sources.length - 1}
                  meta={<Tag>{t(strengthWords[src.source_kind])}</Tag>}
                >
                  {quote === undefined ? null : <Outside text={quote} short />}
                </ListRow>
              );
            })}
          </List>
        )}
      </Stack>

      <Card title={t('adminKnowledge.item.history_title')} level={4}>
        <ListReading
          read={history}
          empty={
            <Text size="small" tone="faint">
              {t('adminKnowledge.item.history_empty')}
            </Text>
          }
        >
          {(versions) => (
            <List label={t('adminKnowledge.item.history_title')}>
              {versions.map((v, idx) => (
                <ListRow
                  key={v.id}
                  title={t('adminKnowledge.item.history_version', { version: v.version })}
                  last={idx === versions.length - 1}
                  meta={
                    <Row wrap gap={6}>
                      <Text size="small" tone="dim">
                        {format.dateTime(v.at)}
                      </Text>
                      {v.sources.length > 0 ? (
                        <Tag>{t('adminKnowledge.item.history_sources', { count: v.sources.length })}</Tag>
                      ) : null}
                      {v.is_current ? (
                        <Chip state="fair">{t('adminKnowledge.item.history_current')}</Chip>
                      ) : null}
                    </Row>
                  }
                >
                  <Stack gap={4}>
                    {v.changes.length === 0 ? null : (
                      <Col gap={2}>
                        <Text size="small" weight={600}>
                          {t('adminKnowledge.item.history_changes')}
                        </Text>
                        {v.changes.map((chg) => (
                          <Text key={chg.field} size="small" tone="dim">
                            {`${fieldLabel(chg.field, t)}: ${formatFieldValue(chg.field, chg.before, t, locale)} → ${formatFieldValue(chg.field, chg.after, t, locale)}`}
                          </Text>
                        ))}
                      </Col>
                    )}
                    {v.proposal === null ? null : (
                      <Row wrap gap={6} align="center">
                        <Link href={go.to('AdminKnowledge', { proposal: v.proposal.id })}>
                          {t('adminKnowledge.item.history_proposal', {
                            kind: t(kindWords[v.proposal.kind]),
                            state: t(proposalStateWords[v.proposal.state]),
                          })}
                        </Link>
                        <Chip state={proposalStateTone(v.proposal.state)}>
                          {t(proposalStateWords[v.proposal.state])}
                        </Chip>
                      </Row>
                    )}
                  </Stack>
                </ListRow>
              ))}
            </List>
          )}
        </ListReading>
      </Card>

      {item.state === 'retired' ? null : (
        <Card title={t('adminKnowledge.item.retire_title')} level={4}>
          <Stack gap={12}>
            <Text size="small" tone="dim">
              {t('adminKnowledge.item.retire_sub')}
            </Text>
            <Field label={t('adminKnowledge.item.retire_because')}>
              <Select
                value={because}
                onChange={(value) => setBecause(value as 'rule_changed' | 'dated_change_arrived')}
                closeLabel={words('answer.close')}
                options={[
                  { value: 'rule_changed', label: t('adminKnowledge.item.retire_rule_changed') },
                  { value: 'dated_change_arrived', label: t('adminKnowledge.item.retire_dated_change') },
                ]}
              />
            </Field>
            <Field label={t('adminKnowledge.item.retire_reason')}>
              <Textarea value={reason} onChange={setReason} anchor="retire-now-reason" />
            </Field>
            <Field label={t('adminKnowledge.item.retire_replaced_by')}>
              <Input value={replacedBy} onChange={setReplacedBy} anchor="retire-now-replaced" />
            </Field>
            <Col>
              <ActButton
                act={retire}
                input={{
                  knowledge_item_id: item.id,
                  because,
                  reason: reason.trim(),
                  ...(replacedBy.trim() === '' ? {} : { replaced_by: replacedBy.trim() }),
                }}
                label={t('adminKnowledge.item.retire_submit')}
                kind="danger"
                anchor="retire-now-submit"
                reason={reason.trim().length < 3 ? t('adminKnowledge.item.retire_reason') : undefined}
                done={t('adminKnowledge.item.retire_done')}
              />
            </Col>
          </Stack>
        </Card>
      )}
    </Stack>
  );
}

export function ItemDrawer({ itemId, onClose }: { itemId: string; onClose: () => void }) {
  const { t } = useWords();
  const { words } = useEngine();
  const read = useRead(
    'knowledge.get',
    { knowledge_item_id: itemId },
    { events: ['knowledge.changed', 'knowledge.due', 'knowledge.verified', 'knowledge.retired'] },
  );
  const isGone = read.state === 'refused' && read.refusal.reason === 'not_found';

  return (
    <Drawer
      open
      title={read.state === 'ready' ? read.data.title : t('adminKnowledge.browse.title')}
      width="wide"
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="item-drawer"
    >
      {isGone ? (
        <Text>{t('adminKnowledge.item.gone')}</Text>
      ) : (
        <Reading read={read}>
          {(item) => <ItemBody item={item} outside={read.state === 'ready' ? read.outside : []} />}
        </Reading>
      )}
    </Drawer>
  );
}
