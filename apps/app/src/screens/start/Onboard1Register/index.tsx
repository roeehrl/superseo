/** Register a product: `/products/new`. Chapter 18a section 7.2, section 14 row 26. */

import type { Refusal } from '@superseo/api-contract/primitives';
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { type DataOf, defineScreen, screenHooks, useHold, useWords } from '@superseo/screens/define';
import { useBareFrame, useProducts } from '@superseo/screens/shell';
import {
  AgentBadge,
  Button,
  Card,
  Chip,
  Col,
  Facts,
  Field,
  Link,
  List,
  ListRow,
  MainAside,
  PageHead,
  ProductDot,
  Row,
  Stack,
  Text,
  Textarea,
  Timeline,
} from '@superseo/ui';
import { productColor } from '@superseo/ui/tokens';
import { useEffect, useRef, useState } from 'react';
import { type CheckedLink, DraftLinksCard, RegisteredSourcesCard, splitLinks } from './parts/links.tsx';
import { type ProductType, TypePicker } from './parts/type-picker.tsx';

const { useRead, useAct, useGo } = screenHooks('Onboard1Register');

type Registered = DataOf<'main', 'product.register'>;

type ProductRow = DataOf<'main', 'product.list'>['items'][number];

const productStateKey = {
  registered: 'onboard1Register.existing.state.registered',
  learning: 'onboard1Register.existing.state.learning',
  profile_proposed: 'onboard1Register.existing.state.profile_proposed',
  planning: 'onboard1Register.existing.state.planning',
  plan_proposed: 'onboard1Register.existing.state.plan_proposed',
  planned: 'onboard1Register.existing.state.planned',
  archived: 'onboard1Register.existing.state.archived',
} as const satisfies Record<ProductRow['state'], string>;

const typeNameKey = {
  store_app: 'onboard1Register.type.store_app.name',
  browser_extension: 'onboard1Register.type.browser_extension.name',
  desktop_plugin: 'onboard1Register.type.desktop_plugin.name',
  open_source: 'onboard1Register.type.open_source.name',
  appliance: 'onboard1Register.type.appliance.name',
  business_platform: 'onboard1Register.type.business_platform.name',
} as const;

function Onboard1Register() {
  const { t } = useWords();
  const go = useGo();
  const existing = useProducts();

  const [name, setName] = useState('');
  const [draftInput, setDraftInput] = useState('');
  const [checkedLinks, setCheckedLinks] = useState<readonly CheckedLink[]>([]);
  const [pendingLinks, setPendingLinks] = useState<readonly string[] | null>(null);
  const seenPendingRef = useRef<readonly string[] | null>(null);
  const [checkError, setCheckError] = useState<string | undefined>(undefined);
  const [checkRefusal, setCheckRefusal] = useState<Refusal | null>(null);
  const [selectedType, setSelectedType] = useState<ProductType | null>(null);
  const [likelyType, setLikelyType] = useState<ProductType | null>(null);
  const [likelyBecause, setLikelyBecause] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [registered, setRegistered] = useState<Registered | null>(null);
  const [leavingTo, setLeavingTo] = useState<string | null>(null);

  const isDirty =
    registered === null &&
    leavingTo === null &&
    (name.trim() !== '' ||
      draftInput.trim() !== '' ||
      checkedLinks.length > 0 ||
      selectedType !== null ||
      note.trim() !== '');
  useHold('dirty', isDirty);
  useBareFrame({
    stepNotes: {
      1: t('onboard1Register.step.1.note'),
      2: t('onboard1Register.step.2.note'),
      3: t('onboard1Register.step.3.note'),
      4: t('onboard1Register.step.4.note'),
      5: t('onboard1Register.step.5.note'),
    },
  });

  useEffect(() => {
    if (leavingTo !== null) go('Onboard2Learning', { product: leavingTo });
  }, [leavingTo, go]);

  const checkRead = useRead(
    'product.links_check',
    pendingLinks === null ? null : { links: [...pendingLinks] },
    { events: [] },
  );

  // Merge results from `product.links_check` once per batch.
  useEffect(() => {
    if (pendingLinks === null || pendingLinks === seenPendingRef.current) return;
    if (checkRead.state === 'ready') {
      seenPendingRef.current = pendingLinks;
      setPendingLinks(null);
      setDraftInput('');
      setCheckedLinks((prev) => [...prev, ...checkRead.data.items]);
      setLikelyType(checkRead.data.likely_type);
      setLikelyBecause(checkRead.data.likely_because);
      setCheckError(undefined);
      setCheckRefusal(null);
    } else if (checkRead.state === 'refused') {
      seenPendingRef.current = pendingLinks;
      setPendingLinks(null);
      setCheckError(undefined);
      setCheckRefusal(checkRead.refusal);
    } else if (checkRead.state === 'failed') {
      seenPendingRef.current = pendingLinks;
      setPendingLinks(null);
      setCheckRefusal(null);
      setCheckError(checkRead.fault.message);
    }
  }, [pendingLinks, checkRead]);

  const register = useAct('product.register', {
    refresh: ['product.list'],
    onDone: (data) => {
      if (data.run_id !== null) {
        setLeavingTo(data.product.key);
      } else {
        setRegistered(data);
      }
    },
  });

  const handleAddLinks = (raw: string) => {
    const parsed = splitLinks(raw);
    if (parsed.length === 0) return;
    setCheckError(undefined);
    setCheckRefusal(null);
    setPendingLinks(parsed);
  };

  const handleRemoveLink = (index: number) => {
    setCheckedLinks((prev) => prev.filter((_, at) => at !== index));
  };

  const reachableLinks = checkedLinks.filter((item) => item.reachable);
  const unreachableCount = checkedLinks.length - reachableLinks.length;
  const checking = pendingLinks !== null && checkRead.state === 'loading';
  const canSubmit = name.trim() !== '' && reachableLinks.length > 0 && !checking;
  const registerInput = {
    name: name.trim(),
    links: reachableLinks.map((item) => item.link?.url ?? item.given),
    ...(selectedType === null ? {} : { type: selectedType }),
    ...(note.trim() === '' ? {} : { note: note.trim() }),
  };

  const accessLogWay = go.way('AccessLog');
  const productsWay = go.way('Products');
  const settingsWay = go.way('Settings');

  const aside = (
    <Stack>
      <Card title={t('onboard1Register.next.title')} level={2}>
        <Timeline
          label={t('onboard1Register.next.title')}
          items={[
            {
              key: 'read',
              when: t('onboard1Register.next.1.when'),
              title: t('onboard1Register.next.1.title'),
              detail: t('onboard1Register.next.1.detail'),
              state: 'sea',
              stateLabel: t('onboard1Register.steps.now'),
            },
            {
              key: 'profile',
              when: t('onboard1Register.next.2.when'),
              title: t('onboard1Register.next.2.title'),
              detail: t('onboard1Register.next.2.detail'),
              state: 'sea',
              stateLabel: t('onboard1Register.steps.ahead'),
            },
            {
              key: 'confirm',
              when: t('onboard1Register.next.3.when'),
              title: t('onboard1Register.next.3.title'),
              detail: t('onboard1Register.next.3.detail'),
              state: 'magenta',
              stateLabel: t('onboard1Register.steps.ahead'),
            },
            {
              key: 'plan',
              when: t('onboard1Register.next.4.when'),
              title: t('onboard1Register.next.4.title'),
              detail: t('onboard1Register.next.4.detail'),
            },
          ]}
        />
      </Card>

      <Card
        title={t('onboard1Register.limits.title')}
        level={2}
        actions={<AgentBadge name={t('onboard1Register.type.auto')} short="Le" size="small" beside />}
      >
        <Facts
          items={[
            {
              key: 'reads',
              term: t('onboard1Register.limits.reads'),
              value: t('onboard1Register.limits.reads_value'),
            },
            {
              key: 'writes',
              term: t('onboard1Register.limits.writes'),
              value: t('onboard1Register.limits.writes_value'),
            },
            {
              key: 'never',
              term: t('onboard1Register.limits.never'),
              value: t('onboard1Register.limits.never_value'),
            },
            {
              key: 'record',
              term: t('onboard1Register.limits.record'),
              value:
                accessLogWay.href !== undefined ? (
                  <Link href={accessLogWay.href}>{t('onboard1Register.limits.access_log')}</Link>
                ) : (
                  t('onboard1Register.limits.access_log')
                ),
            },
          ]}
        />
      </Card>

      <Card
        title={t('onboard1Register.existing.title')}
        level={2}
        body="flush"
        actions={
          <Button
            label={t('onboard1Register.existing.open_products')}
            size="small"
            kind="ghost"
            iconEnd="right"
            {...productsWay}
          />
        }
      >
        <Reading read={existing}>
          {(data) =>
            data.items.length > 0 ? (
              <List label={t('onboard1Register.existing.title')}>
                {data.items.slice(0, 5).map((item, index, list) => (
                  <ListRow
                    key={item.id}
                    last={index === list.length - 1}
                    lead={<ProductDot color={productColor(item.place)} />}
                    title={item.name}
                    meta={item.type !== null ? t(typeNameKey[item.type]) : undefined}
                    trail={
                      <Chip state={item.paused ? 'watch' : 'fair'}>
                        {item.paused && item.state !== 'archived'
                          ? t('onboard1Register.existing.state.paused')
                          : t(productStateKey[item.state])}
                      </Chip>
                    }
                    onPress={() => go('ProductOverview', { product: item.key })}
                  />
                ))}
              </List>
            ) : (
              <Col pad={16}>
                <Text size="small" tone="dim">
                  {t('onboard1Register.existing.empty')}
                </Text>
              </Col>
            )
          }
        </Reading>
      </Card>
    </Stack>
  );

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={
          registered === null
            ? t('onboard1Register.eyebrow')
            : t('onboard1Register.eyebrow_registered', { name: registered.product.name })
        }
        title={t('onboard1Register.title')}
        sub={t('onboard1Register.sub')}
        actions={<Button label={t('onboard1Register.save_and_leave')} {...productsWay} />}
      />

      <ActAnswer
        act={register}
        label={t('onboard1Register.start_learning')}
        done={
          registered === null
            ? undefined
            : t('onboard1Register.summary.paused', { name: registered.product.name })
        }
      />

      {register.now.state === 'refused' && register.now.refusal.reason === 'limit' ? (
        <Row>
          <Button label={t('onboard1Register.summary.settings')} size="small" {...settingsWay} />
        </Row>
      ) : null}

      <MainAside width="wide" aside={aside}>
        {registered !== null ? (
          <RegisteredSourcesCard productId={registered.product_id} />
        ) : (
          <Stack gap={20}>
            <DraftLinksCard
              name={name}
              onNameChange={setName}
              draftInput={draftInput}
              onDraftInputChange={setDraftInput}
              links={checkedLinks}
              checking={checking}
              checkError={checkError}
              checkRefusal={checkRefusal}
              onAddLinks={handleAddLinks}
              onRemoveLink={handleRemoveLink}
            />

            <TypePicker
              value={selectedType}
              likelyType={likelyType}
              likelyBecause={likelyBecause}
              onChange={setSelectedType}
            />

            <Card title={t('onboard1Register.note.title')} level={2} note={t('onboard1Register.note.tag')}>
              <Field label={t('onboard1Register.note.label')} hint={t('onboard1Register.note.hint')}>
                <Textarea
                  anchor="field-note"
                  value={note}
                  onChange={setNote}
                  rows={Math.max(5, Math.min(12, Math.ceil((note.length || 1) / 80)))}
                  placeholder={t('onboard1Register.note.placeholder')}
                />
              </Field>
            </Card>
          </Stack>
        )}
      </MainAside>

      <Card body="tight">
        <Row gap={16} wrap>
          <Col gap={2} grow>
            <Text weight={600}>
              {registered !== null
                ? t('onboard1Register.summary.paused', { name: registered.product.name })
                : reachableLinks.length === 0
                  ? t('onboard1Register.links.no_reachable')
                  : selectedType === null
                    ? t('onboard1Register.summary.ready_auto', { count: reachableLinks.length })
                    : t('onboard1Register.summary.ready_typed', {
                        count: reachableLinks.length,
                        type: t(typeNameKey[selectedType]),
                      })}
            </Text>
            <Text size="small" tone="dim">
              {unreachableCount > 0
                ? t('onboard1Register.summary.not_sent', { count: unreachableCount })
                : t('onboard1Register.summary.about')}
            </Text>
          </Col>
          <Button label={t('onboard1Register.finish_later')} size="large" {...productsWay} />
          {registered !== null ? (
            <Button
              label={t('onboard1Register.continue_to_learning')}
              kind="primary"
              size="large"
              iconEnd="arrow"
              onPress={() => go('Onboard2Learning', { product: registered.product.key })}
            />
          ) : (
            <ActButton
              act={register}
              input={registerInput}
              label={t('onboard1Register.start_learning')}
              kind="primary"
              size="large"
              iconEnd="arrow"
              anchor="register-submit"
              disabled={!canSubmit}
              elsewhere
            />
          )}
        </Row>
      </Card>
    </Stack>
  );
}

export default defineScreen('Onboard1Register', {
  Component: Onboard1Register,
  title: (t) => t('screen.Onboard1Register'),
});
