/** The head of a product and its tabs, over each of its pages. Chapter 18a sections 2.2 and 9. */
import { stateWord } from '@superseo/i18n';
import {
  Button,
  Chip,
  Field,
  Input,
  Modal,
  ProductMark,
  productColor,
  Row,
  Tabs,
  Tag,
  Text,
  useTheme,
} from '@superseo/ui';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { ActAnswer, ActButton } from '../answer/act.tsx';
import { useActOperation } from '../data/use-act.ts';
import { addressOf } from '../define/address.ts';
import { type ScreenInfo, screenOf } from '../define/app.ts';
import { useEngine } from '../define/engine.ts';
import type { DataOf } from '../define/types.ts';
import { hasTab, productTabs, stepScreens, tabsOf } from './product-tabs.ts';
import { type Product, useAllProducts } from './products.ts';
import { useMainRead } from './reads.ts';
import { useFrameWords } from './words.ts';

export interface ProductHeadProps {
  product: Product;
  screen: ScreenInfo;
}

export function ProductHead({ product, screen }: ProductHeadProps) {
  const engine = useEngine();
  const { app } = engine;
  const { colors } = useTheme();
  const { t, locale } = useFrameWords();
  const read = useMainRead('product.get', { product_id: product.id }, { events: ['product.*', 'pause.*'] });
  const full = read.state === 'ready' ? read.data : null;
  const surfaces = full?.surfaces ?? null;
  const tab = productTabs.find(({ key }) => key === screen.tab);

  // A tab that this type of product does not have opens its overview, and one line says so.
  const isMissing = surfaces !== null && tab !== undefined && !hasTab(tab, surfaces);
  const overview = screenOf(app, 'ProductOverview');
  useEffect(() => {
    if (!isMissing || overview === undefined || tab === undefined) return;
    const name = t(`screen.${tab.screen}`);
    engine.go(addressOf(overview, { product: product.key }), { replace: true });
    engine.said.set(t('page.no_tab', { product: product.name, tab: name }));
  }, [isMissing, overview, tab, engine, product.key, product.name, t]);

  // One that is still being set up opens the step it is at.
  const step = product.onboarding === null ? undefined : screenOf(app, stepScreens[product.onboarding]);
  useEffect(() => {
    if (step !== undefined) engine.go(addressOf(step, { product: product.key }), { replace: true });
  }, [step, engine, product.key]);

  return (
    <View style={{ backgroundColor: colors.chart }}>
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 12,
          paddingHorizontal: 24,
          paddingTop: 16,
        }}
      >
        <ProductMark name={product.name} color={productColor(product.place)} />
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 280, minWidth: 0, gap: 2 }}>
          <Row wrap gap={8}>
            <Text size="large" weight={600}>
              {product.name}
            </Text>
            {product.type === null ? null : <Tag>{t(`product_type.${product.type}`)}</Tag>}
            <Chip state={product.paused ? 'watch' : 'plain'} anchor="product-state">
              {product.paused
                ? t('shell.product.paused')
                : product.state === 'planned'
                  ? t('shell.product.plan_running')
                  : stateWord(locale, 'products', product.state)}
            </Chip>
          </Row>
          {product.one_line === null ? null : (
            <Text size="small" tone="dim" lines={1}>
              {product.one_line}
            </Text>
          )}
        </View>
        {product.state === 'archived' ? <Archived product={product} /> : <Acts product={product} />}
      </View>
      <Tabs
        label={t('shell.nav.product', { product: product.name })}
        current={screen.tab ?? ''}
        items={tabsOf(app, product.key, surfaces ?? []).map(({ key, screen: name, address }) => ({
          key,
          label: t(`screen.${name}`),
          href: address,
          anchor: `tab-${key}`,
        }))}
      />
    </View>
  );
}

function Archived({ product }: { product: Product }) {
  const { t } = useFrameWords();
  const act = useActOperation('product.restore', { refresh: ['product.list', 'product.get'] });
  return (
    <Row wrap gap={8}>
      <Text size="small" tone="dim">
        {t('shell.product.archived')}
      </Text>
      <ActButton
        act={act}
        input={{ product_id: product.id }}
        label={t('shell.product.restore')}
        size="small"
      />
    </Row>
  );
}

function Acts({ product }: { product: Product }) {
  const engine = useEngine();
  const { app, words } = engine;
  const { t } = useFrameWords();
  const [isNaming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const ask = useActOperation('chat.thread_open', {
    refresh: ['chat.thread_list'],
    onDone: (data: DataOf<'main', 'chat.thread_open'>) => {
      const chats = screenOf(app, 'Chats');
      if (chats !== undefined) engine.go(addressOf(chats, { thread: data.thread_id }));
    },
  } as never);
  const save = useActOperation('campaign.save', {
    refresh: ['campaign.list'],
    onDone: (data: { campaign_id?: string; id?: string }) => {
      setNaming(false);
      setName('');
      const campaign = screenOf(app, 'Campaign');
      const id = data.campaign_id ?? data.id;
      if (campaign !== undefined)
        engine.go(
          addressOf(campaign, { product: product.key, ...(id === undefined ? {} : { campaign: id }) }),
        );
    },
  } as never);
  return (
    <View style={{ gap: 8 }}>
      <Row wrap gap={8}>
        <ActButton
          act={ask}
          input={{ product_id: product.id }}
          label={t('shell.product.ask')}
          kind="plain"
          size="small"
          anchor="ask-supervisor"
        />
        <Button
          label={t('shell.product.new_campaign')}
          size="small"
          icon="plus"
          anchor="new-campaign"
          disabled={save.whyNot !== null}
          {...(save.whyNot === null ? {} : { reason: save.whyNot })}
          call={{ operation: 'campaign.save', input: { product_id: product.id } }}
          onPress={() => setNaming(true)}
        />
      </Row>
      <Modal
        open={isNaming}
        onClose={() => setNaming(false)}
        size="small"
        title={t('shell.product.new_campaign')}
        closeLabel={words('answer.close')}
        footer={
          <ActButton
            act={save}
            elsewhere
            input={{ product_id: product.id, name: name.trim() }}
            label={t('shell.product.propose_campaign')}
          />
        }
      >
        <Field label={t('shell.product.campaign_name')} hint={t('shell.product.campaign_hint')}>
          <Input value={name} onChange={setName} autoFocus />
        </Field>
        <ActAnswer act={save} label={t('shell.product.propose_campaign')} />
      </Modal>
    </View>
  );
}

/** The product of the address. An archived one is not in the menu, and its pages still open. */
export function useNamedProduct(key: string | null): { product: Product } | null {
  const { data } = useAllProducts();
  const product = data?.items.find((one) => one.key === key);
  return product === undefined ? null : { product };
}
