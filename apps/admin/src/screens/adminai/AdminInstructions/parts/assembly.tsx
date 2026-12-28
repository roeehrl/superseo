/** Four-column prompt assembly overview and full 11-layer modal. Chapter 18b section 5.11. */
import { screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import {
  Card,
  Chip,
  Col,
  Cols,
  Empty,
  Icon,
  Link,
  List,
  ListRow,
  Modal,
  Placeholder,
  Row,
  Stack,
  Tag,
  Text,
} from '@superseo/ui';
import { ScrollView } from 'react-native';
import {
  type InstructionList,
  type OpenTarget,
  type PlaybookList,
  productTypeIcon,
  productTypeWords,
} from './types.ts';

const { useGo, useParams } = screenHooks('AdminInstructions');

export function AssemblyCard({
  instructions,
  playbooks,
  selected,
}: {
  instructions: InstructionList;
  playbooks: PlaybookList;
  selected: OpenTarget | null;
}) {
  const { t } = useWords();
  const [, setParams] = useParams();
  const go = useGo();

  const locked = instructions.layers.filter((l) => l.locked);
  const bases = instructions.layers.filter((l) => !l.locked);

  return (
    <Card
      title={t('adminInstructions.assembly.title')}
      note={t('adminInstructions.assembly.note')}
      level={2}
      anchor="assembly"
    >
      <Cols min={240} gap={16}>
        <Col gap={8}>
          <Text size="small" weight={600}>
            {t('adminInstructions.assembly.col_locked')}
          </Text>
          {locked.length === 0 ? (
            <Empty icon="lock">{t('adminInstructions.assembly.empty')}</Empty>
          ) : (
            <ScrollView style={{ maxHeight: 340 }} tabIndex={0}>
              <List label={t('adminInstructions.assembly.col_locked')}>
                {locked.map((layer, index) => (
                  <ListRow
                    key={layer.layer}
                    anchor={`layer-${layer.layer}`}
                    lead={<Icon name="lock" size={14} tone="dim" />}
                    title={layer.name}
                    selected={selected?.kind === 'layer' && selected.layer.layer === layer.layer}
                    last={index === locked.length - 1}
                    onPress={() =>
                      setParams({ layer: layer.layer, playbook: null, version: null, compare: null })
                    }
                    trail={
                      <Row gap={4}>
                        <Tag look="plain">{t('adminInstructions.assembly.locked_badge')}</Tag>
                        {layer.live_version === null ? null : (
                          <Tag>
                            {t('adminInstructions.assembly.version_tag', { version: layer.live_version })}
                          </Tag>
                        )}
                      </Row>
                    }
                  />
                ))}
              </List>
            </ScrollView>
          )}
          <Text size="small" tone="dim">
            {t('adminInstructions.assembly.col_locked_note')}
          </Text>
        </Col>

        <Col gap={8}>
          <Text size="small" weight={600}>
            {t('adminInstructions.assembly.col_base')}
          </Text>
          {bases.length === 0 ? (
            <Empty icon="layers">{t('adminInstructions.assembly.empty')}</Empty>
          ) : (
            <ScrollView style={{ maxHeight: 340 }} tabIndex={0}>
              <List label={t('adminInstructions.assembly.col_base')}>
                {bases.map((layer, index) => (
                  <ListRow
                    key={layer.layer}
                    anchor={`layer-${layer.layer}`}
                    title={layer.name}
                    selected={selected?.kind === 'layer' && selected.layer.layer === layer.layer}
                    last={index === bases.length - 1}
                    onPress={() =>
                      setParams({ layer: layer.layer, playbook: null, version: null, compare: null })
                    }
                    trail={
                      layer.live_version === null ? (
                        <Text size="small" tone="faint">
                          {t('adminInstructions.assembly.no_live')}
                        </Text>
                      ) : (
                        <Tag>
                          {t('adminInstructions.assembly.version_tag', { version: layer.live_version })}
                        </Tag>
                      )
                    }
                  />
                ))}
              </List>
            </ScrollView>
          )}
        </Col>

        <Col gap={8}>
          <Text size="small" weight={600}>
            {t('adminInstructions.assembly.col_playbooks')}
          </Text>
          {playbooks.playbooks.length === 0 ? (
            <Empty icon="book">{t('adminInstructions.assembly.playbooks_empty')}</Empty>
          ) : (
            <List label={t('adminInstructions.assembly.col_playbooks')}>
              {playbooks.playbooks.map((pb, index) => {
                const waiting = pb.waiting[0];
                return (
                  <ListRow
                    key={pb.product_type}
                    anchor={`playbook-${pb.product_type}`}
                    lead={<Icon name={productTypeIcon(pb.product_type)} size={14} tone="dim" />}
                    title={t(productTypeWords[pb.product_type])}
                    selected={
                      selected?.kind === 'playbook' && selected.playbook.product_type === pb.product_type
                    }
                    last={index === playbooks.playbooks.length - 1}
                    onPress={() =>
                      setParams({
                        playbook: pb.product_type,
                        layer: null,
                        version: waiting ?? null,
                        compare: null,
                      })
                    }
                    meta={
                      <Col gap={4}>
                        <Text size="small" tone="dim">
                          {waiting === undefined
                            ? pb.products === 0
                              ? t('adminInstructions.assembly.no_products')
                              : t('adminInstructions.assembly.products_count', { count: pb.products })
                            : t('adminInstructions.assembly.waiting_note', { version: waiting })}
                        </Text>
                        <Row wrap gap={6}>
                          {pb.is_untried ? (
                            <Tag look="plain" anchor={`untried-${pb.product_type}`}>
                              {t('adminInstructions.assembly.untried_badge')}
                            </Tag>
                          ) : null}
                          {waiting === undefined ? null : (
                            <Chip state="magenta">{t('adminInstructions.versions.state_waiting')}</Chip>
                          )}
                          {pb.live_version === null ? null : (
                            <Tag>
                              {t('adminInstructions.assembly.version_tag', { version: pb.live_version })}
                            </Tag>
                          )}
                        </Row>
                      </Col>
                    }
                  />
                );
              })}
            </List>
          )}
          <Text size="small" tone="dim">
            {t('adminInstructions.assembly.col_playbooks_note')}
          </Text>
        </Col>

        <Col gap={8}>
          <Text size="small" weight={600}>
            {t('adminInstructions.assembly.col_theirs')}
          </Text>
          <Placeholder height={120}>{t('adminInstructions.assembly.col_theirs_box')}</Placeholder>
          <Text size="small" tone="dim">
            {t('adminInstructions.assembly.col_theirs_note')}
          </Text>
          <Link href={go.to('AdminCustomers', {})}>{t('adminInstructions.assembly.customers_link')}</Link>
        </Col>
      </Cols>
    </Card>
  );
}

export function AssembledOrderModal({
  open,
  order,
  onClose,
}: {
  open: boolean;
  order: InstructionList['order'];
  onClose: () => void;
}) {
  const { t } = useWords();
  const { words } = useEngine();
  useHold('dialog', open);
  return (
    <Modal
      open={open}
      size="large"
      title={t('adminInstructions.assembled.title')}
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="assembled-order"
    >
      <Stack gap={12}>
        <Text tone="dim">{t('adminInstructions.assembled.sub')}</Text>
        <List label={t('adminInstructions.assembled.title')}>
          {order.map((entry, index) => (
            <ListRow
              key={entry.number}
              title={`${t('adminInstructions.assembled.layer_num', { number: entry.number })} · ${entry.name}`}
              last={index === order.length - 1}
              meta={
                <Col gap={4}>
                  <Text size="small" tone="dim">
                    {entry.holds}
                  </Text>
                  <Row wrap gap={6}>
                    {entry.locked ? (
                      <Chip state="watch">{t('adminInstructions.assembled.locked')}</Chip>
                    ) : null}
                    <Tag>
                      {entry.is_platform
                        ? t('adminInstructions.assembled.platform')
                        : t('adminInstructions.assembled.organization')}
                    </Tag>
                    <Text size="small" tone="faint">
                      {t('adminInstructions.assembled.written_by', { who: entry.written_by })}
                    </Text>
                  </Row>
                </Col>
              }
            />
          ))}
        </List>
      </Stack>
    </Modal>
  );
}
