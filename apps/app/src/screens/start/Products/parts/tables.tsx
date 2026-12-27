/** Summary table and six playbooks reference table for Products (18a §7.7). */
import type { Read } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import type { Product } from '@superseo/screens/shell';
import {
  Button,
  Card,
  Chip,
  Icon,
  type IconName,
  Link,
  ProductDot,
  Row,
  Table,
  Tag,
  Text,
} from '@superseo/ui';
import { productColor } from '@superseo/ui/tokens';

const { useGo } = screenHooks('Products');

type AgentList = DataOf<'main', 'agent.list'>;
type AgentRow = AgentList['items'][number];

const typeKey = {
  store_app: 'products.type.store_app',
  browser_extension: 'products.type.browser_extension',
  desktop_plugin: 'products.type.desktop_plugin',
  open_source: 'products.type.open_source',
  appliance: 'products.type.appliance',
  business_platform: 'products.type.business_platform',
} as const;

const stateKey = {
  registered: 'products.state.registered',
  learning: 'products.state.learning',
  profile_proposed: 'products.state.profile_proposed',
  planning: 'products.state.planning',
  plan_proposed: 'products.state.plan_proposed',
  planned: 'products.state.planned',
  archived: 'products.state.archived',
} as const;

const playbooks = [
  {
    type: 'store_app',
    icon: 'store',
    nameKey: 'products.type.store_app',
    lineKey: 'products.playbooks.store_app.line',
    countedKey: 'products.playbooks.store_app.counted',
  },
  {
    type: 'browser_extension',
    icon: 'plug',
    nameKey: 'products.type.browser_extension',
    lineKey: 'products.playbooks.browser_extension.line',
    countedKey: 'products.playbooks.browser_extension.counted',
  },
  {
    type: 'desktop_plugin',
    icon: 'screen',
    nameKey: 'products.type.desktop_plugin',
    lineKey: 'products.playbooks.desktop_plugin.line',
    countedKey: 'products.playbooks.desktop_plugin.counted',
  },
  {
    type: 'open_source',
    icon: 'branch',
    nameKey: 'products.type.open_source',
    lineKey: 'products.playbooks.open_source.line',
    countedKey: 'products.playbooks.open_source.counted',
  },
  {
    type: 'appliance',
    icon: 'shield',
    nameKey: 'products.type.appliance',
    lineKey: 'products.playbooks.appliance.line',
    countedKey: 'products.playbooks.appliance.counted',
  },
  {
    type: 'business_platform',
    icon: 'building',
    nameKey: 'products.type.business_platform',
    lineKey: 'products.playbooks.business_platform.line',
    countedKey: 'products.playbooks.business_platform.counted',
  },
] as const satisfies readonly {
  type: NonNullable<Product['type']>;
  icon: IconName;
  nameKey: string;
  lineKey: string;
  countedKey: string;
}[];

export function ProductsSummaryTable({
  products,
  agentsRead,
}: {
  products: readonly Product[];
  agentsRead: Read<AgentList>;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const byProduct = new Map<string, AgentRow>();
  if (agentsRead.state === 'ready') {
    for (const agent of agentsRead.data.items) {
      if (agent.product_id !== null) byProduct.set(agent.product_id, agent);
    }
  }

  const hrefOf = (item: Product) =>
    item.onboarding === 'learning'
      ? go.way('Onboard2Learning', { product: item.key }).href
      : item.onboarding === 'profile'
        ? go.way('Onboard3Profile', { product: item.key }).href
        : item.onboarding === 'plan'
          ? go.way('Onboard4Plan', { product: item.key }).href
          : go.way('ProductOverview', { product: item.key }).href;

  return (
    <Card title={t('products.table.title')} level={2} note={t('products.table.note')} body="flush">
      <Table
        label={t('products.table.title')}
        rows={products}
        keyOf={(item) => item.id}
        minWidth={720}
        hrefOf={hrefOf}
        columns={[
          {
            key: 'name',
            head: t('products.table.col.product'),
            share: 2,
            text: (item) => item.name,
            cell: (item) => (
              <Row gap={8}>
                <ProductDot color={productColor(item.place)} />
                <Text weight={600}>{item.name}</Text>
              </Row>
            ),
          },
          {
            key: 'type',
            head: t('products.table.col.type'),
            share: 1.5,
            cell: (item) => (
              <Tag>{item.type !== null ? t(typeKey[item.type]) : t('products.type.unset')}</Tag>
            ),
          },
          {
            key: 'state',
            head: t('products.table.col.state'),
            share: 1.3,
            cell: (item) => (
              <Chip state={item.paused ? 'watch' : item.state === 'planned' ? 'fair' : 'sea'}>
                {item.paused && item.state !== 'archived'
                  ? t('products.state.paused')
                  : t(stateKey[item.state])}
              </Chip>
            ),
          },
          {
            key: 'needs',
            head: t('products.table.col.needs'),
            share: 1,
            numeric: true,
            cell: (item) => format.number(item.waits.total),
          },
          {
            key: 'spent',
            head: t('products.table.col.spent'),
            share: 1.2,
            numeric: true,
            cell: (item) => {
              if (agentsRead.state !== 'ready') return null;
              const agent = byProduct.get(item.id);
              return agent !== undefined
                ? format.money(agent.today.cost_micros)
                : t('products.table.no_spend');
            },
          },
        ]}
      />
    </Card>
  );
}

export function PlaybooksTable({ products }: { products: readonly Product[] }) {
  const { t } = useWords();
  const go = useGo();
  const knowledgeWay = go.way('Knowledge');
  const lessonsWay = go.way('Lessons');

  return (
    <Card
      title={t('products.playbooks.title')}
      level={2}
      note={t('products.playbooks.note')}
      body="flush"
      actions={
        <Button
          label={t('products.playbooks.knowledge')}
          size="small"
          kind="ghost"
          iconEnd="right"
          {...knowledgeWay}
        />
      }
      footer={
        <>
          <Text size="small" tone="dim">
            {t('products.playbooks.footer')}
          </Text>
          {lessonsWay.href !== undefined ? (
            <Link href={lessonsWay.href}>{t('products.playbooks.lessons')}</Link>
          ) : null}
        </>
      }
    >
      <Table
        label={t('products.playbooks.title')}
        rows={playbooks}
        keyOf={(row) => row.type}
        minWidth={760}
        columns={[
          {
            key: 'type',
            head: t('products.playbooks.col.type'),
            share: 1.8,
            text: (row) => t(row.nameKey),
            cell: (row) => (
              <Row gap={8}>
                <Icon name={row.icon} size={16} tone="dim" />
                <Text weight={600}>{t(row.nameKey)}</Text>
              </Row>
            ),
          },
          {
            key: 'line',
            head: t('products.playbooks.col.playbook'),
            share: 3.5,
            cell: (row) => t(row.lineKey),
          },
          {
            key: 'counted',
            head: t('products.playbooks.col.counted'),
            share: 1.5,
            cell: (row) => t(row.countedKey),
          },
          {
            key: 'yours',
            head: t('products.playbooks.col.yours'),
            share: 1.5,
            cell: (row) => {
              const matching = products.filter((p) => p.type === row.type);
              if (matching.length === 0) return t('products.playbooks.none_yet');
              return (
                <Row gap={6} wrap>
                  {matching.map((p) => (
                    <Row key={p.id} gap={4}>
                      <ProductDot color={productColor(p.place)} />
                      <Text size="small" weight={600}>
                        {p.name}
                      </Text>
                    </Row>
                  ))}
                </Row>
              );
            },
          },
        ]}
      />
    </Card>
  );
}
