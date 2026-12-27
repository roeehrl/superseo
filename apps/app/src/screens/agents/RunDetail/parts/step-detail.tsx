/** Selected step content and metadata cards for RunDetail. Chapter 18b section 2.3. */
import { isHidden, LevelPlaceholder, Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Outside } from '@superseo/screens/records';
import {
  Button,
  Card,
  Code,
  Empty,
  Facts,
  jsonParts,
  Link,
  List,
  ListRow,
  Note,
  Row,
  Segments,
  Stack,
  Tag,
  Text,
} from '@superseo/ui';
import {
  agentTypeWords,
  factStateWords,
  isRecord,
  layerWords,
  type RunDetailData,
  routeKindWords,
  runStateWords,
  stepKindWords,
} from './shared.ts';

const { useGo } = screenHooks('RunDetail');

type FormatMode = 'text' | 'json';

function formatReadableValue(value: unknown, depth = 0): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value === null || value === undefined) return '';
  if (depth >= 2) return JSON.stringify(value, null, 2);
  if (Array.isArray(value)) {
    return value.map((item) => `- ${formatReadableValue(item, depth + 1)}`).join('\n');
  }
  if (isRecord(value)) {
    return Object.entries(value)
      .map(
        ([k, v]) =>
          `${k}: ${isRecord(v) || Array.isArray(v) ? `\n${formatReadableValue(v, depth + 1)}` : String(v)}`,
      )
      .join('\n');
  }
  return String(value);
}

function ValueView({
  label,
  value,
  formatMode,
  emptyLabel,
  jsonNote,
}: {
  label: string;
  value: unknown;
  formatMode: FormatMode;
  emptyLabel: string;
  jsonNote: string;
}) {
  if (isHidden(value)) {
    return <LevelPlaceholder hidden={value} />;
  }
  if (value === null || value === undefined) {
    return (
      <Text size="small" tone="faint">
        {emptyLabel}
      </Text>
    );
  }
  if (formatMode === 'json') {
    return (
      <Code label={label} maxHeight={320}>
        {jsonParts(value)}
      </Code>
    );
  }
  if (typeof value === 'string') {
    return (
      <Code label={label} maxHeight={320}>
        {value}
      </Code>
    );
  }
  return (
    <Stack gap={4}>
      <Text size="small" tone="faint">
        {jsonNote}
      </Text>
      <Code label={label} maxHeight={320}>
        {formatReadableValue(value)}
      </Code>
    </Stack>
  );
}

export function StepDetailCard({
  stepRead,
  formatMode,
  onFormatChange,
  hasStep,
}: {
  stepRead: Read<DataOf<'main', 'run.step_get'>>;
  formatMode: FormatMode;
  onFormatChange: (next: FormatMode) => void;
  hasStep: boolean;
}) {
  const { t } = useWords();
  const go = useGo();

  if (!hasStep) {
    return (
      <Card level={2} title={t('runDetail.steps.title')} anchor="step-detail">
        <Empty>{t('runDetail.step.empty')}</Empty>
      </Card>
    );
  }

  const title =
    stepRead.state === 'ready'
      ? t('runDetail.step.title', { seq: stepRead.data.seq, name: stepRead.data.name })
      : t('runDetail.steps.title');

  return (
    <Card
      level={2}
      title={title}
      actions={
        <Segments<FormatMode>
          label={t('runDetail.step.format')}
          value={formatMode}
          onChange={onFormatChange}
          options={[
            { value: 'text', label: t('runDetail.step.format.text') },
            { value: 'json', label: t('runDetail.step.format.json') },
          ]}
          anchor="step-format"
        />
      }
      anchor="step-detail"
    >
      <Reading read={stepRead}>
        {(step) => {
          if (step.content === 'no_longer_kept') {
            return (
              <Note state="plain" title={t('runDetail.step.content_gone')}>
                <Text size="small">{t('runDetail.step.content_gone.detail')}</Text>
              </Note>
            );
          }
          if (step.content === 'private') {
            return <Note state="plain" title={t('runDetail.step.content_private')} />;
          }

          return (
            <Stack gap={16}>
              <Stack gap={8}>
                <Text weight={600} size="small">
                  {t('runDetail.step.input')}
                </Text>
                <ValueView
                  label={t('runDetail.step.input')}
                  value={step.input}
                  formatMode={formatMode}
                  emptyLabel={t('runDetail.step.empty_value')}
                  jsonNote={t('runDetail.step.text_json_note')}
                />
              </Stack>

              <Stack gap={8}>
                <Text weight={600} size="small">
                  {t('runDetail.step.output')}
                </Text>
                <ValueView
                  label={t('runDetail.step.output')}
                  value={step.output}
                  formatMode={formatMode}
                  emptyLabel={t('runDetail.step.empty_value')}
                  jsonNote={t('runDetail.step.text_json_note')}
                />
              </Stack>

              {step.knowledge !== null ? (
                <Stack gap={8}>
                  <Text weight={600} size="small">
                    {t('runDetail.step.knowledge')}
                  </Text>
                  <ValueView
                    label={t('runDetail.step.knowledge')}
                    value={step.knowledge}
                    formatMode={formatMode}
                    emptyLabel={t('runDetail.step.empty_value')}
                    jsonNote={t('runDetail.step.text_json_note')}
                  />
                </Stack>
              ) : null}

              {step.withheld !== null ? (
                <Stack gap={8}>
                  <Text weight={600} size="small">
                    {t('runDetail.step.withheld', { subject: step.withheld.subject })}
                  </Text>
                  <ValueView
                    label={t('runDetail.step.withheld', { subject: step.withheld.subject })}
                    value={step.withheld.content}
                    formatMode={formatMode}
                    emptyLabel={t('runDetail.step.empty_value')}
                    jsonNote={t('runDetail.step.text_json_note')}
                  />
                </Stack>
              ) : null}

              {step.handed_back !== null ? (
                <Stack gap={8}>
                  <Row wrap gap={8}>
                    <Text weight={600} size="small">
                      {t('runDetail.step.handed_back', {
                        type: t(agentTypeWords[step.handed_back.agent_type]),
                        state: t(runStateWords[step.handed_back.state]),
                      })}
                    </Text>
                    <Button
                      size="small"
                      kind="ghost"
                      label={t('runDetail.step.handed_back.open')}
                      href={go.to('RunDetail', { run: step.handed_back.run_id })}
                    />
                  </Row>
                  <ValueView
                    label={t('runDetail.step.handed_back', {
                      type: t(agentTypeWords[step.handed_back.agent_type]),
                      state: t(runStateWords[step.handed_back.state]),
                    })}
                    value={step.handed_back.result}
                    formatMode={formatMode}
                    emptyLabel={t('runDetail.step.empty_value')}
                    jsonNote={t('runDetail.step.text_json_note')}
                  />
                </Stack>
              ) : null}

              {stepRead.outside.length > 0 ? (
                <Stack gap={8}>
                  <Text weight={600} size="small">
                    {t('runDetail.step.outside')}
                  </Text>
                  {stepRead.outside.map((entry, idx) => (
                    <Outside key={`${entry.source}-${idx}`} text={entry} />
                  ))}
                </Stack>
              ) : null}

              {step.prompt.length > 0 ? (
                <Stack gap={8}>
                  <Text weight={600} size="small">
                    {t('runDetail.step.prompt')}
                  </Text>
                  {step.prompt.map((block, idx) => (
                    <Stack key={`${block.title}-${idx}`} gap={4}>
                      <Row wrap gap={8}>
                        <Text size="small" weight={600}>
                          {block.title}
                        </Text>
                        {block.layer !== null ? (
                          <Tag>{t('runDetail.step.prompt.layer', { layer: block.layer })}</Tag>
                        ) : null}
                      </Row>
                      {isHidden(block.text) ? (
                        <Stack gap={4}>
                          {block.summary !== null && !isHidden(block.summary) ? (
                            <Text size="small" tone="dim">
                              {block.summary}
                            </Text>
                          ) : null}
                          <LevelPlaceholder hidden={block.text} />
                        </Stack>
                      ) : (
                        <Code label={block.title} maxHeight={180}>
                          {block.text}
                        </Code>
                      )}
                    </Stack>
                  ))}
                </Stack>
              ) : null}

              {step.facts.length > 0 ? (
                <Stack gap={8}>
                  <Text weight={600} size="small">
                    {t('runDetail.step.facts')}
                  </Text>
                  <List label={t('runDetail.step.facts')}>
                    {step.facts.map((fact) => (
                      <ListRow
                        key={fact.id}
                        title={fact.statement}
                        trail={
                          <Tag>
                            {fact.state in factStateWords
                              ? t(factStateWords[fact.state as keyof typeof factStateWords])
                              : fact.state}
                          </Tag>
                        }
                      />
                    ))}
                  </List>
                </Stack>
              ) : null}
            </Stack>
          );
        }}
      </Reading>
    </Card>
  );
}

export function StepUsedCard({
  run,
  stepRead,
}: {
  run: RunDetailData;
  stepRead: Read<DataOf<'main', 'run.step_get'>>;
}) {
  const { t, format } = useWords();
  const go = useGo();

  if (stepRead.state === 'idle') {
    return null;
  }

  return (
    <Card level={2} title={t('runDetail.step.used.title')} anchor="step-used">
      <Reading read={stepRead}>
        {(step) => {
          const hiddenRoute = isHidden(step.route) ? step.route : null;
          return (
            <Stack gap={12}>
              <Facts
                items={[
                  { key: 'kind', term: t('runDetail.step.used.kind'), value: t(stepKindWords[step.kind]) },
                  ...(step.operation !== null
                    ? [{ key: 'op', term: t('runDetail.step.used.operation'), value: step.operation }]
                    : []),
                  ...(step.task !== null
                    ? [{ key: 'task', term: t('runDetail.step.used.task'), value: step.task }]
                    : []),
                  ...(step.provider !== null
                    ? [
                        {
                          key: 'provider',
                          term: t('runDetail.step.used.provider'),
                          value: step.tier !== null ? `${step.provider} · ${step.tier}` : step.provider,
                        },
                      ]
                    : []),
                  ...(step.usage !== null
                    ? [
                        {
                          key: 'tokens',
                          term: t('runDetail.step.used.tokens'),
                          value: t('runDetail.step.used.tokens_value', {
                            in: format.number(step.usage.input_tokens),
                            cached: format.number(step.usage.cached_tokens),
                            out: format.number(step.usage.output_tokens),
                          }),
                        },
                      ]
                    : []),
                  {
                    key: 'cost',
                    term: t('runDetail.step.used.cost'),
                    value: format.money(step.usage?.cost_micros ?? step.cost_micros),
                  },
                  ...(step.duration_ms !== null
                    ? [
                        {
                          key: 'duration',
                          term: t('runDetail.step.used.duration'),
                          value: format.duration(step.duration_ms, 'short'),
                        },
                      ]
                    : []),
                  {
                    key: 'attempt',
                    term: t('runDetail.step.used.attempt'),
                    value: format.number(step.attempt),
                  },
                ]}
              />

              {step.tries.length > 0 ? (
                <Stack gap={4}>
                  <Text weight={600} size="small">
                    {t('runDetail.step.used.tries')}
                  </Text>
                  {step.tries.map((tr, idx) => (
                    <Text key={`${tr.at}-${idx}`} size="small" tone="dim">
                      {`${tr.provider}${tr.tier !== null ? ` · ${tr.tier}` : ''} — ${tr.outcome}`}
                    </Text>
                  ))}
                </Stack>
              ) : null}

              {hiddenRoute !== null ? (
                <Stack gap={4}>
                  <Text weight={600} size="small">
                    {t('runDetail.step.used.route')}
                  </Text>
                  <LevelPlaceholder hidden={hiddenRoute} />
                </Stack>
              ) : step.route !== null && !isHidden(step.route) ? (
                <Stack gap={4}>
                  <Text weight={600} size="small">
                    {t('runDetail.step.used.route')}
                  </Text>
                  {step.route.kind !== null && step.route.version !== null ? (
                    <Text size="small" tone="dim">
                      {t('runDetail.step.used.route_kind', {
                        kind:
                          step.route.kind in routeKindWords
                            ? t(routeKindWords[step.route.kind as keyof typeof routeKindWords])
                            : step.route.kind,
                        version: step.route.version,
                      })}
                    </Text>
                  ) : null}
                  {step.route.reason !== null ? (
                    <Text size="small" tone="dim">
                      {step.route.reason}
                    </Text>
                  ) : null}
                  {step.route.changed_from_provider !== null ? (
                    <Text size="small" tone="dim">
                      {t('runDetail.step.used.route_changed', {
                        provider: step.route.changed_from_provider,
                      })}
                    </Text>
                  ) : null}
                  {step.route.candidates.length > 0 ? (
                    <Text size="small" tone="faint">
                      {t('runDetail.step.used.route_candidates', {
                        list: format.list(
                          step.route.candidates.map((c) =>
                            c.tier !== null ? `${c.provider} · ${c.tier}` : c.provider,
                          ),
                        ),
                      })}
                    </Text>
                  ) : null}
                  {step.route.rules.length > 0 ? (
                    <Text size="small" tone="faint">
                      {t('runDetail.step.used.route_rules', { count: step.route.rules.length })}
                    </Text>
                  ) : null}
                </Stack>
              ) : null}

              {run.instruction_versions.length > 0 ? (
                <Stack gap={4}>
                  <Row wrap gap={8}>
                    <Text weight={600} size="small">
                      {t('runDetail.step.used.instructions')}
                    </Text>
                    <Link href={go.to('Instructions', {})}>{t('runDetail.steps.open_instructions')}</Link>
                  </Row>
                  <Row wrap gap={4}>
                    {run.instruction_versions.map((ver) => (
                      <Tag key={ver.id}>
                        {`${t('runDetail.step.used.instruction_item', {
                          layer:
                            ver.layer in layerWords
                              ? t(layerWords[ver.layer as keyof typeof layerWords])
                              : ver.layer,
                          version: ver.version,
                        })} · ${
                          ver.is_platform ? t('runDetail.step.used.platform') : t('runDetail.step.used.org')
                        }`}
                      </Tag>
                    ))}
                  </Row>
                </Stack>
              ) : null}
            </Stack>
          );
        }}
      </Reading>
    </Card>
  );
}
