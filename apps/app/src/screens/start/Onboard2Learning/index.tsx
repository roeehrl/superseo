/** The Learner reads the product: `/p/[product]/setup/learn`. Chapter 18a section 7.3. */
import { ActAnswer, ActButton, LevelPlaceholder, Reading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { type DataOf, defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { useBareFrame, useProducts } from '@superseo/screens/shell';
import {
  AgentBadge,
  AgentCard,
  Button,
  Card,
  Col,
  Empty,
  Facts,
  MainAside,
  Note,
  PageHead,
  ProductMark,
  Progress,
  Row,
  Stack,
  Text,
  Way,
  type WayStep,
} from '@superseo/ui';
import { Contours } from '@superseo/ui/charts';
import { productColor } from '@superseo/ui/tokens';
import { useEffect } from 'react';
import { FoundFactsCard } from './parts/facts.tsx';
import { SourcesCard } from './parts/sources.tsx';

const { useRead, useReadPages, useAct, useParams, useGo } = screenHooks('Onboard2Learning');

type Run = DataOf<'main', 'run.get'>;

const runStateKey = {
  queued: 'onboard2Learning.run.state.queued',
  running: 'onboard2Learning.run.state.running',
  waiting: 'onboard2Learning.run.state.waiting_person',
  done: 'onboard2Learning.run.state.done',
  failed: 'onboard2Learning.run.state.failed',
  stopped_budget: 'onboard2Learning.run.state.stopped_budget',
  stopped: 'onboard2Learning.run.state.stopped_person',
} as const satisfies Record<Run['state'], string>;

const isActiveRun = (state: Run['state']) => state === 'queued' || state === 'running' || state === 'waiting';

const isFailedRun = (state: Run['state']) => state === 'failed' || state === 'stopped_budget';

function formatElapsed(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

const isProfileProposedOrBeyond = (state: DataOf<'main', 'product.list'>['items'][number]['state']) =>
  state === 'profile_proposed' || state === 'planning' || state === 'plan_proposed' || state === 'planned';

function learnerStages(run: Run, t: ReturnType<typeof useWords>['t']): WayStep[] {
  const defs = [
    { key: 'open_links', label: t('onboard2Learning.stages.open_links'), match: /link|open|url|fetch/i },
    { key: 'repository', label: t('onboard2Learning.stages.repository'), match: /repo|github|git/i },
    {
      key: 'site_packages',
      label: t('onboard2Learning.stages.site_packages'),
      match: /site|package|npm|pypi|crate|store|listing/i,
    },
    { key: 'docs', label: t('onboard2Learning.stages.docs'), match: /doc|readme|guide/i },
    { key: 'issues', label: t('onboard2Learning.stages.issues'), match: /issue|pr|pull|release/i },
    {
      key: 'write_profile',
      label: t('onboard2Learning.stages.write_profile'),
      match: /profile|save|propos|write/i,
    },
  ] as const;
  const flatSteps = run.steps.flatMap((step) => [step, ...step.steps]);
  const failed = isFailedRun(run.state) || run.state === 'stopped';
  let foundCurrent = false;
  return defs.map((def, idx) => {
    const matched = flatSteps.filter(
      (step) => def.match.test(step.name) || (step.operation !== null && def.match.test(step.operation)),
    );
    let state: WayStep['state'];
    if (run.state === 'done') {
      state = 'done';
    } else if (matched.some((step) => step.state === 'failed')) {
      state = 'failed';
      foundCurrent = true;
    } else if (matched.some((step) => step.state === 'running' || step.state === 'waiting')) {
      state = 'now';
      foundCurrent = true;
    } else if (matched.length > 0 && matched.every((step) => step.state === 'done')) {
      state = 'done';
    } else if (!foundCurrent && isActiveRun(run.state) && idx === 0 && flatSteps.length === 0) {
      state = 'now';
      foundCurrent = true;
    } else if (!foundCurrent && isActiveRun(run.state) && run.now !== null && def.match.test(run.now.name)) {
      state = 'now';
      foundCurrent = true;
    } else if (failed && !foundCurrent && idx === defs.length - 1) {
      state = 'failed';
      foundCurrent = true;
    } else {
      state = 'ahead';
    }
    return { key: def.key, label: def.label, state };
  });
}

function Onboard2Learning() {
  const { t, format } = useWords();
  const [params] = useParams();
  const go = useGo();
  const products = useProducts();

  const product =
    products.state === 'ready'
      ? (products.data.items.find((item) => item.key === params.product) ?? null)
      : null;

  const sources = useReadPages(
    'source.list',
    product === null ? null : { product_id: product.id, limit: 50 },
    { events: ['product.*'] },
  );
  const sourcesAll = useEveryPage(sources);
  const facts = useReadPages(
    'fact.list',
    product === null ? null : { product_id: product.id, states: ['proposed'], limit: 50 },
    { events: ['product.*'] },
  );
  const factsAll = useEveryPage(facts);
  const productRead = useRead('product.get', product === null ? null : { product_id: product.id }, {
    events: ['product.*', 'run.*'],
  });
  const learn = useAct('product.learn', {
    refresh: ['product.get', 'source.list', 'fact.list', 'product.list'],
  });
  const stop = useAct('run.stop', {
    refresh: ['run.get', 'product.get', 'source.list', 'fact.list'],
  });

  const activeRunId =
    learn.now.state === 'ok'
      ? learn.now.data.run_id
      : productRead.state === 'ready'
        ? (productRead.data.learner_run?.id ?? null)
        : null;
  const runRead = useRead('run.get', activeRunId === null ? null : { run_id: activeRunId }, {
    events: ['run.*', 'product.*'],
  });

  const productsWay = go.way('Products');
  const profileWay = go.way('Onboard3Profile', { product: params.product });
  const run = runRead.state === 'ready' ? runRead.data : null;
  const factsCount = factsAll ? facts.items.length : null;
  const isDone =
    product !== null &&
    product.state !== 'registered' &&
    product.state !== 'learning' &&
    (run === null || !isActiveRun(run.state));
  const isLearning = product?.state === 'learning' || (run !== null && isActiveRun(run.state));
  const isStopped = run !== null && (isFailedRun(run.state) || run.state === 'stopped');
  const shouldAutoAdvance =
    product !== null &&
    productRead.state === 'ready' &&
    isProfileProposedOrBeyond(productRead.data.state) &&
    !isLearning &&
    !isStopped &&
    learn.now.state === 'idle' &&
    (activeRunId === null || run?.state === 'done');

  const { address, to } = go;
  const profileHref = to('Onboard3Profile', { product: params.product });
  useEffect(() => {
    if (shouldAutoAdvance) {
      address(profileHref, { replace: true });
    }
  }, [shouldAutoAdvance, address, profileHref]);

  useBareFrame({
    stepNotes: {
      1: t('onboard2Learning.step.1.note'),
      2:
        isDone && factsCount !== null
          ? t('onboard2Learning.step.2.note_done', { count: factsCount })
          : t('onboard2Learning.step.2.note'),
      3: t('onboard2Learning.step.3.note'),
      4: t('onboard2Learning.step.4.note'),
      5: t('onboard2Learning.step.5.note'),
    },
  });

  if (products.state !== 'ready') {
    return (
      <Stack gap={24}>
        <PageHead title={t('screen.Onboard2Learning')} />
        <Reading read={products}>{() => null}</Reading>
      </Stack>
    );
  }

  if (product === null) {
    return (
      <Stack gap={24}>
        <PageHead title={t('screen.Onboard2Learning')} />
        <Empty icon="alert" action={<Button label={t('onboard2Learning.back_products')} {...productsWay} />}>
          {t('onboard2Learning.not_found')}
        </Empty>
      </Stack>
    );
  }

  const title = isDone
    ? t('onboard2Learning.title_done', { name: product.name })
    : isStopped
      ? t('onboard2Learning.title_stopped', { name: product.name })
      : isLearning
        ? t('onboard2Learning.title_learning', { name: product.name })
        : t('onboard2Learning.title_idle', { name: product.name });

  const sourcesReadCount = sourcesAll ? sources.items.reduce((sum, item) => sum + item.read_count, 0) : null;
  const runDetailWay = run !== null ? go.way('RunDetail', { run: run.id }) : null;

  const traceHidden =
    runRead.state === 'ready'
      ? (runRead.placeholder.find((item) => item.subject === 'run_trace') ?? null)
      : null;
  const stepShare = run !== null && run.max_steps > 0 ? run.steps_used / run.max_steps : 0;

  return (
    <Stack gap={24}>
      <Row gap={16} wrap align="center">
        <ProductMark name={product.name} color={productColor(product.place)} />
        <Col grow>
          <PageHead
            eyebrow={t('onboard2Learning.eyebrow', { name: product.name })}
            title={title}
            actions={<Button label={t('onboard2Learning.save_and_leave')} {...productsWay} />}
          />
        </Col>
      </Row>

      <ActAnswer act={stop} label={t('onboard2Learning.stop_run')} done={t('onboard2Learning.stopped_ok')} />
      <ActAnswer
        act={learn}
        label={t('onboard2Learning.read_again')}
        done={t('onboard2Learning.read_again_ok')}
      />

      <Card anchor="run-progress" label={t('onboard2Learning.run.progress_label')} ground="card">
        <Contours>
          <Stack gap={16}>
            {run !== null ? (
              <Reading read={runRead}>
                {(current) => (
                  <Stack gap={16}>
                    <Row gap={24} wrap align="start">
                      <Col gap={8} grow>
                        <Text size="tiny" face="mono" tone="sea">
                          {t(runStateKey[current.state])}
                        </Text>
                        <Row gap={12} align="center">
                          <AgentBadge
                            name={t('onboard2Learning.who.learner')}
                            short="Le"
                            size="large"
                            live={isActiveRun(current.state)}
                            beside
                          />
                          <Col gap={2} grow>
                            {traceHidden !== null ? (
                              <LevelPlaceholder hidden={traceHidden} />
                            ) : (
                              <Text weight={600} size="large">
                                {current.now !== null && isActiveRun(current.state)
                                  ? t('onboard2Learning.run.reading', { name: current.now.name })
                                  : current.state === 'done'
                                    ? t('onboard2Learning.run.done')
                                    : !isActiveRun(current.state)
                                      ? t('onboard2Learning.run.stopped')
                                      : t('onboard2Learning.run.working')}
                              </Text>
                            )}
                            {current.state_reason !== null ? (
                              <Text size="small" tone="foul">
                                {current.state_reason}
                              </Text>
                            ) : null}
                          </Col>
                        </Row>
                      </Col>

                      <Row gap={24} wrap align="start">
                        <Col gap={4}>
                          <Text size="tiny" tone="faint">
                            {t('onboard2Learning.run.time')}
                          </Text>
                          <Text size="title" face="mono">
                            {formatElapsed(current.active_ms)}
                          </Text>
                        </Col>
                        <Col gap={4}>
                          <Text size="tiny" tone="faint">
                            {t('onboard2Learning.run.cost')}
                          </Text>
                          <Text size="title" face="mono">
                            {format.money(current.cost_micros)}
                          </Text>
                          <Text size="tiny" tone="faint">
                            {t('onboard2Learning.run.budget', {
                              amount: format.money(current.budget_micros),
                            })}
                          </Text>
                        </Col>
                        <Col gap={4}>
                          <Text size="tiny" tone="faint">
                            {t('onboard2Learning.run.read')}
                          </Text>
                          {sourcesReadCount !== null ? (
                            <Text size="title" face="mono">
                              {format.number(sourcesReadCount)}
                            </Text>
                          ) : sources.state === 'failed' ? (
                            <Text size="small" tone="foul">
                              {t('onboard2Learning.run.read_failed')}
                            </Text>
                          ) : sources.state === 'refused' ? (
                            <Text size="small" tone="dim">
                              {t('onboard2Learning.run.read_refused')}
                            </Text>
                          ) : (
                            <Text size="small" tone="dim">
                              {t('onboard2Learning.run.read_loading')}
                            </Text>
                          )}
                        </Col>
                      </Row>
                    </Row>

                    <Progress
                      label={t('onboard2Learning.run.progress_label')}
                      share={stepShare}
                      value={t('onboard2Learning.run.steps_count', {
                        used: current.steps_used,
                        max: current.max_steps,
                      })}
                      state={
                        isFailedRun(current.state) ? 'foul' : isActiveRun(current.state) ? 'sea' : 'fair'
                      }
                    />

                    <Way
                      label={t('onboard2Learning.stages.label')}
                      steps={learnerStages(current, t)}
                      words={{
                        done: t('onboard2Learning.steps.done'),
                        now: t('onboard2Learning.steps.now'),
                        ahead: t('onboard2Learning.steps.ahead'),
                        failed: t('onboard2Learning.steps.failed'),
                      }}
                    />

                    <Row gap={8} wrap>
                      {runDetailWay !== null ? (
                        <Button label={t('onboard2Learning.open_trace')} icon="pulse" {...runDetailWay} />
                      ) : null}
                      {isActiveRun(current.state) ? (
                        <ActButton
                          act={stop}
                          input={{ run_id: current.id }}
                          label={t('onboard2Learning.stop_run')}
                          kind="ghost"
                          icon="stop"
                          anchor="run-stop"
                          elsewhere
                        />
                      ) : (
                        <ActButton
                          act={learn}
                          input={{ product_id: product.id }}
                          label={t('onboard2Learning.read_again')}
                          icon="refresh"
                          anchor="read-again"
                          elsewhere
                        />
                      )}
                    </Row>
                  </Stack>
                )}
              </Reading>
            ) : (
              <Stack gap={12}>
                <Row gap={12} align="center">
                  <AgentBadge
                    name={t('onboard2Learning.who.learner')}
                    short="Le"
                    size="large"
                    live={isLearning}
                    beside
                  />
                  <Col gap={2} grow>
                    <Text weight={600} size="large">
                      {isDone
                        ? t('onboard2Learning.title_done', { name: product.name })
                        : isLearning
                          ? t('onboard2Learning.run.working')
                          : t('onboard2Learning.run.no_run')}
                    </Text>
                    {product.state_reason !== null ? (
                      <Text size="small" tone="dim">
                        {product.state_reason}
                      </Text>
                    ) : null}
                  </Col>
                </Row>
                <Row gap={8} wrap>
                  <ActButton
                    act={learn}
                    input={{ product_id: product.id }}
                    label={t('onboard2Learning.read_again')}
                    icon="refresh"
                    anchor="read-again"
                    elsewhere
                  />
                </Row>
              </Stack>
            )}
          </Stack>
        </Contours>
      </Card>

      <MainAside
        width="normal"
        aside={
          <Stack>
            <Card title={t('onboard2Learning.who.title')} level={2}>
              <Stack gap={8}>
                <AgentCard
                  name={`${product.name} ${t('onboard2Learning.who.supervisor')}`}
                  short={product.name.slice(0, 2)}
                  line={t('onboard2Learning.who.supervisor_about')}
                  state="idle"
                  stateLabel={t('onboard2Learning.who.idle')}
                />
                <AgentCard
                  name={t('onboard2Learning.who.learner')}
                  short="Le"
                  line={isLearning ? t('onboard2Learning.run.working') : t('onboard2Learning.who.idle')}
                  state={isLearning ? 'live' : 'idle'}
                  stateLabel={
                    isLearning ? t('onboard2Learning.run.state.running') : t('onboard2Learning.who.idle')
                  }
                />
              </Stack>
            </Card>

            {run !== null ? (
              <Card title={t('onboard2Learning.details.title')} level={2}>
                <Facts
                  items={[
                    {
                      key: 'steps',
                      term: t('onboard2Learning.details.steps'),
                      value: t('onboard2Learning.details.steps_value', {
                        done: run.steps_by_state.done,
                        running: run.steps_by_state.running,
                        failed: run.steps_by_state.failed,
                      }),
                    },
                    {
                      key: 'calls',
                      term: t('onboard2Learning.details.calls'),
                      value: format.number(run.usage.model_calls),
                    },
                    {
                      key: 'budget',
                      term: t('onboard2Learning.details.budget'),
                      value: t('onboard2Learning.details.budget_value', {
                        spent: format.money(run.cost_micros),
                        limit: format.money(run.budget_micros),
                      }),
                    },
                  ]}
                />
              </Card>
            ) : null}

            <Card title={t('onboard2Learning.leave.title')} level={2}>
              <Text size="small" tone="dim">
                {t('onboard2Learning.leave.body')}
              </Text>
            </Card>

            <Note title={t('onboard2Learning.never.title')}>{t('onboard2Learning.never.body')}</Note>
          </Stack>
        }
      >
        <SourcesCard productId={product.id} sources={sources} learn={learn} />
        <FoundFactsCard facts={facts} />
      </MainAside>

      <Card body="tight">
        <Row gap={16} wrap>
          <Col gap={2} grow>
            <Text weight={600}>
              {isDone
                ? t('onboard2Learning.footer.done')
                : isStopped
                  ? t('onboard2Learning.footer.stopped')
                  : isLearning
                    ? t('onboard2Learning.footer.learning')
                    : t('onboard2Learning.footer.idle')}
            </Text>
            <Text size="small" tone="dim">
              {t('onboard2Learning.will_tell_note')}
            </Text>
          </Col>
          <Button label={t('onboard2Learning.leave_to_products')} size="large" {...productsWay} />
          <Button
            label={t('onboard2Learning.confirm_profile')}
            kind={isDone ? 'primary' : 'plain'}
            size="large"
            iconEnd="arrow"
            {...profileWay}
          />
        </Row>
      </Card>
    </Stack>
  );
}

export default defineScreen('Onboard2Learning', {
  Component: Onboard2Learning,
  title: (t) => t('screen.Onboard2Learning'),
});
